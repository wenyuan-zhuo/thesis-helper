import {
  RULE4_REPORT_ONLY_OPTION,
  createEmptyPilotDraft,
  evaluatePilot,
} from '../core/pilotcheck.js';
import { putRecord } from '../store.js';
import { STRINGS } from '../strings.js';

let currentSubTab = 'check';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function getGroupNames(snapshot) {
  const metaList = (snapshot && Array.isArray(snapshot.meta) && snapshot.meta) || [];
  const info = metaList.find((m) => m && m.id === 'project_info');
  return {
    g1: (info && info.group1Name) || '组1',
    g2: (info && info.group2Name) || '组2',
  };
}

function getPilotState(snapshot) {
  const list = (snapshot && Array.isArray(snapshot.pilot) && snapshot.pilot) || [];
  const draftRec = list.find((r) => r && r.id === 'pilot_draft');
  const draft = draftRec
    ? { ...createEmptyPilotDraft(), ...draftRec }
    : createEmptyPilotDraft();
  const ruleChanges = list
    .filter((r) => r && r.kind === 'rule_change')
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const versions = list
    .filter((r) => r && r.kind === 'version')
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return { draft, ruleChanges, versions };
}

function statusBadge(status) {
  if (status === 'green') return el('span', 'badge badge-ok', '通过');
  if (status === 'red') return el('span', 'badge badge-err', '未通过');
  if (status === 'yellow') return el('span', 'badge badge-warn', '待定');
  return el('span', 'badge badge-muted', '还没填');
}

function renderSubTabs(reRender) {
  const S = STRINGS.pilot;
  const bar = el('div', 'subtab-bar');
  const tabs = [
    { key: 'check', label: S.tabCheck },
    { key: 'rules', label: S.tabRules },
    { key: 'versions', label: S.tabVersions },
  ];
  for (const t of tabs) {
    const btn = el('button', `subtab-btn ${currentSubTab === t.key ? 'is-active' : ''}`, t.label);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      currentSubTab = t.key;
      reRender();
    });
    bar.appendChild(btn);
  }
  return bar;
}

function renderItemInputs(titleText, items, onUpdate) {
  const sec = el('div', '');
  sec.style.marginTop = '10px';
  sec.appendChild(el('strong', '', titleText));

  const grid = el('div', '');
  grid.style.display = 'grid';
  grid.style.gap = '6px';
  grid.style.marginTop = '6px';

  items.forEach((it, idx) => {
    const row = el('div', '');
    row.style.display = 'grid';
    row.style.gridTemplateColumns = '54px 1fr 1fr 64px';
    row.style.gap = '6px';
    row.style.alignItems = 'center';

    row.appendChild(el('span', 'field-hint', `第 ${idx + 1} 题`));

    const cIn = el('input', 'input');
    cIn.type = 'number';
    cIn.min = '0';
    cIn.placeholder = '答对';
    cIn.value = it.correct ?? '';

    const tIn = el('input', 'input');
    tIn.type = 'number';
    tIn.min = '1';
    tIn.placeholder = '作答';
    tIn.value = it.total ?? '';

    const rateSpan = el('span', 'field-hint', '');
    rateSpan.style.textAlign = 'right';
    const updateRate = () => {
      const c = Number(cIn.value);
      const t = Number(tIn.value);
      if (cIn.value !== '' && tIn.value !== '' && t > 0 && Number.isFinite(c) && Number.isFinite(t)) {
        rateSpan.textContent = `${((c / t) * 100).toFixed(0)}%`;
      } else {
        rateSpan.textContent = '-';
      }
    };
    updateRate();

    cIn.addEventListener('input', () => {
      items[idx].correct = cIn.value;
      updateRate();
      onUpdate();
    });
    tIn.addEventListener('input', () => {
      items[idx].total = tIn.value;
      updateRate();
      onUpdate();
    });

    row.appendChild(cIn);
    row.appendChild(tIn);
    row.appendChild(rateSpan);
    grid.appendChild(row);
  });

  sec.appendChild(grid);
  return sec;
}

function renderGroupStatBlock(label, statsObj, groupNames) {
  const wrap = el('div', '');
  wrap.style.marginTop = '10px';
  wrap.style.padding = '8px';
  wrap.style.background = '#f7f8fa';
  wrap.style.borderRadius = '8px';
  wrap.appendChild(el('strong', '', label));

  for (const gKey of ['g1', 'g2']) {
    const row = el('div', '');
    row.style.display = 'grid';
    row.style.gridTemplateColumns = '90px 1fr 1fr 1fr';
    row.style.gap = '6px';
    row.style.alignItems = 'center';
    row.style.marginTop = '6px';

    row.appendChild(el('span', 'field-hint', groupNames[gKey]));
    const meanIn = el('input', 'input');
    meanIn.type = 'number';
    meanIn.step = 'any';
    meanIn.placeholder = '均值';
    meanIn.value = statsObj[gKey].mean ?? '';
    meanIn.addEventListener('input', () => {
      statsObj[gKey].mean = meanIn.value;
    });

    const sdIn = el('input', 'input');
    sdIn.type = 'number';
    sdIn.step = 'any';
    sdIn.min = '0';
    sdIn.placeholder = '标准差';
    sdIn.value = statsObj[gKey].sd ?? '';
    sdIn.addEventListener('input', () => {
      statsObj[gKey].sd = sdIn.value;
    });

    const nIn = el('input', 'input');
    nIn.type = 'number';
    nIn.min = '2';
    nIn.placeholder = '人数';
    nIn.value = statsObj[gKey].n ?? '';
    nIn.addEventListener('input', () => {
      statsObj[gKey].n = nIn.value;
    });

    row.appendChild(meanIn);
    row.appendChild(sdIn);
    row.appendChild(nIn);
    wrap.appendChild(row);
  }
  return wrap;
}

function renderCheckTab(draft, ruleChanges, groupNames, onDataChanged) {
  const S = STRINGS.pilot;
  const wrap = el('div', 'page-stack');

  // 提示卡片
  const tipCard = el('section', 'card');
  tipCard.appendChild(el('h2', 'card-title', S.title));
  tipCard.appendChild(el('p', 'card-text', S.abBalanceHint));
  tipCard.appendChild(el('p', 'field-hint', S.sample62Hint));
  wrap.appendChild(tipCard);

  // 五条判定与总结论
  const evalRes = evaluatePilot(draft, ruleChanges);
  const resultCard = el('section', 'card');
  resultCard.appendChild(el('h3', 'card-title', S.verdictTitle));

  const origRow = el('p', 'card-text', `${S.originalVerdictLabel}${evalRes.originalSummary}`);
  origRow.style.fontWeight = '600';
  resultCard.appendChild(origRow);

  if (evalRes.rule4ReportOnly) {
    const newRow = el('p', 'card-text', `${S.newRuleVerdictLabel}${evalRes.effectiveSummary}`);
    newRow.style.fontWeight = '700';
    newRow.style.color = evalRes.effectivePass ? '#1e7e34' : '#c0392b';
    resultCard.appendChild(newRow);
  }

  for (const r of evalRes.rules) {
    const item = el('div', '');
    item.style.borderTop = '1px solid #eceef2';
    item.style.padding = '8px 0';
    const top = el('div', 'row-between');
    top.appendChild(el('strong', '', r.title));
    top.appendChild(statusBadge(r.status));
    item.appendChild(top);
    item.appendChild(el('p', 'field-hint', r.message));
    if (r.action) {
      const act = el('p', 'field-hint', `${S.fixFirstLabel}${r.action}`);
      act.style.color = r.status === 'red' ? '#c0392b' : '#8a6d3b';
      item.appendChild(act);
    }
    if (Array.isArray(r.warnings) && r.warnings.length > 0) {
      const w = el('p', 'field-hint', `${S.singleItemWarnPrefix}${r.warnings.join('、')}`);
      w.style.color = '#8a6d3b';
      item.appendChild(w);
    }
    resultCard.appendChild(item);
  }
  wrap.appendChild(resultCard);

  // 录入表单
  const formCard = el('section', 'card');
  formCard.appendChild(el('h3', 'card-title', S.inputTitle));

  const basicRow = el('div', '');
  basicRow.style.display = 'grid';
  basicRow.style.gridTemplateColumns = '1fr 1fr 1fr';
  basicRow.style.gap = '8px';

  const recIn = el('input', 'input');
  recIn.type = 'number';
  recIn.min = '1';
  recIn.placeholder = S.recruitedPlaceholder;
  recIn.value = draft.recruited ?? '';
  recIn.addEventListener('input', () => {
    draft.recruited = recIn.value;
  });

  const d5In = el('input', 'input');
  d5In.type = 'number';
  d5In.min = '0';
  d5In.placeholder = S.day5Placeholder;
  d5In.value = draft.day5Attended ?? '';
  d5In.addEventListener('input', () => {
    draft.day5Attended = d5In.value;
  });

  const durIn = el('input', 'input');
  durIn.type = 'number';
  durIn.min = '0';
  durIn.placeholder = S.durationPlaceholder;
  durIn.value = draft.durationMin ?? '';
  durIn.addEventListener('input', () => {
    draft.durationMin = durIn.value;
  });

  basicRow.appendChild(recIn);
  basicRow.appendChild(d5In);
  basicRow.appendChild(durIn);
  formCard.appendChild(basicRow);

  const modeRow = el('div', '');
  modeRow.style.marginTop = '10px';
  modeRow.appendChild(el('label', 'field-hint', S.rule1ModeLabel));
  const modeSel = el('select', 'input');
  const m1 = el('option', '', S.rule1Overall);
  m1.value = 'overall';
  const m2 = el('option', '', S.rule1Each);
  m2.value = 'each';
  modeSel.appendChild(m1);
  modeSel.appendChild(m2);
  modeSel.value = draft.rule1Mode || 'overall';
  modeSel.addEventListener('change', () => {
    draft.rule1Mode = modeSel.value;
  });
  modeRow.appendChild(modeSel);
  formCard.appendChild(modeRow);

  const noop = () => {};
  formCard.appendChild(renderItemInputs(S.learnItemsTitle, draft.learningItems, noop));
  formCard.appendChild(renderItemInputs(S.formAItemsTitle, draft.formAItems, noop));
  formCard.appendChild(renderItemInputs(S.formBItemsTitle, draft.formBItems, noop));

  formCard.appendChild(renderGroupStatBlock(S.completenessTitle, draft.completeness, groupNames));
  formCard.appendChild(renderGroupStatBlock(S.comprehensionTitle, draft.comprehension, groupNames));
  formCard.appendChild(renderGroupStatBlock(S.credibilityTitle, draft.credibility, groupNames));

  const btnRow = el('div', 'btn-row');
  btnRow.style.marginTop = '12px';
  const saveBtn = el('button', 'btn btn-primary', S.saveAndJudgeBtn);
  saveBtn.type = 'button';
  const msgP = el('p', 'field-hint', '');

  saveBtn.addEventListener('click', async () => {
    const toSave = {
      ...draft,
      id: 'pilot_draft',
      kind: 'draft',
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    await putRecord('pilot', toSave);
    msgP.textContent = S.draftSavedMsg;
    await onDataChanged();
  });

  btnRow.appendChild(saveBtn);
  formCard.appendChild(btnRow);
  formCard.appendChild(msgP);
  wrap.appendChild(formCard);

  return wrap;
}

function renderRulesTab(ruleChanges, onDataChanged) {
  const S = STRINGS.pilot;
  const wrap = el('div', 'page-stack');

  const formCard = el('section', 'card');
  formCard.appendChild(el('h2', 'card-title', S.ruleChangeTitle));
  formCard.appendChild(el('p', 'field-hint', S.ruleChangeDesc));

  const dateIn = el('input', 'input');
  dateIn.type = 'date';
  dateIn.value = new Date().toISOString().slice(0, 10);
  dateIn.style.marginTop = '6px';

  const ruleSel = el('select', 'input');
  ruleSel.style.marginTop = '6px';
  const opt4 = el('option', '', S.rule4SelectLabel);
  opt4.value = 'rule4';
  const opt1 = el('option', '', S.rule1SelectLabel);
  opt1.value = 'rule1';
  ruleSel.appendChild(opt4);
  ruleSel.appendChild(opt1);

  const oldIn = el('input', 'input');
  oldIn.type = 'text';
  oldIn.placeholder = S.oldRulePlaceholder;
  oldIn.value = '等价检验 90% 置信区间全在 [−0.3, 0.3] 内';
  oldIn.style.marginTop = '6px';

  const newIn = el('input', 'input');
  newIn.type = 'text';
  newIn.placeholder = S.newRulePlaceholder;
  newIn.value = RULE4_REPORT_ONLY_OPTION;
  newIn.style.marginTop = '6px';

  const presetBtn = el('button', 'btn btn-secondary btn-sm', S.usePresetRule4Btn);
  presetBtn.type = 'button';
  presetBtn.style.marginTop = '6px';
  presetBtn.addEventListener('click', () => {
    ruleSel.value = 'rule4';
    oldIn.value = '等价检验 90% 置信区间全在 [−0.3, 0.3] 内';
    newIn.value = RULE4_REPORT_ONLY_OPTION;
  });

  const whoIn = el('input', 'input');
  whoIn.type = 'text';
  whoIn.placeholder = S.approvedByPlaceholder;
  whoIn.style.marginTop = '6px';

  const errP = el('p', 'field-hint', '');
  errP.style.color = '#c0392b';

  const addBtn = el('button', 'btn btn-primary', S.addRuleChangeBtn);
  addBtn.type = 'button';
  addBtn.style.marginTop = '8px';
  addBtn.addEventListener('click', async () => {
    const date = dateIn.value.trim();
    const who = whoIn.value.trim();
    const newRule = newIn.value.trim();
    if (!date || !who || !newRule) {
      errP.textContent = S.ruleChangeMissingMsg;
      return;
    }
    const rec = {
      id: `rc-${Date.now()}`,
      kind: 'rule_change',
      ruleId: ruleSel.value,
      date,
      oldRule: oldIn.value.trim() || '原标准',
      newRule,
      approvedBy: who,
    };
    await putRecord('pilot', rec);
    await onDataChanged();
  });

  formCard.appendChild(dateIn);
  formCard.appendChild(ruleSel);
  formCard.appendChild(oldIn);
  formCard.appendChild(newIn);
  formCard.appendChild(presetBtn);
  formCard.appendChild(whoIn);
  formCard.appendChild(errP);
  formCard.appendChild(addBtn);
  wrap.appendChild(formCard);

  const histCard = el('section', 'card');
  histCard.appendChild(el('h3', 'card-title', S.ruleHistoryTitle));
  if (ruleChanges.length === 0) {
    histCard.appendChild(el('p', 'field-hint', S.noHistoryYet));
  } else {
    for (const c of ruleChanges) {
      const row = el('div', '');
      row.style.borderTop = '1px solid #eceef2';
      row.style.padding = '8px 0';
      row.appendChild(el('strong', '', `${c.date} · ${c.approvedBy}`));
      row.appendChild(el('p', 'field-hint', `原：${c.oldRule}`));
      row.appendChild(el('p', 'card-text', `新：${c.newRule}`));
      histCard.appendChild(row);
    }
  }
  wrap.appendChild(histCard);
  return wrap;
}

function renderVersionsTab(versions, onDataChanged) {
  const S = STRINGS.pilot;
  const wrap = el('div', 'page-stack');

  const formCard = el('section', 'card');
  formCard.appendChild(el('h2', 'card-title', S.versionTitle));
  formCard.appendChild(el('p', 'field-hint', S.versionDesc));

  const verIn = el('input', 'input');
  verIn.type = 'text';
  verIn.placeholder = S.versionNoPlaceholder;
  verIn.style.marginTop = '6px';

  const dateIn = el('input', 'input');
  dateIn.type = 'date';
  dateIn.value = new Date().toISOString().slice(0, 10);
  dateIn.style.marginTop = '6px';

  const reasonIn = el('input', 'input');
  reasonIn.type = 'text';
  reasonIn.placeholder = S.versionReasonPlaceholder;
  reasonIn.style.marginTop = '6px';

  const contentIn = el('textarea', 'input');
  contentIn.rows = 4;
  contentIn.placeholder = S.versionContentPlaceholder;
  contentIn.style.marginTop = '6px';

  const errP = el('p', 'field-hint', '');
  errP.style.color = '#c0392b';

  const hasFrozen = versions.some((v) => v.frozen);
  const saveBtn = el('button', 'btn btn-primary', S.addVersionBtn);
  saveBtn.type = 'button';
  saveBtn.style.marginTop = '8px';
  saveBtn.addEventListener('click', async () => {
    const versionNo = verIn.value.trim();
    const date = dateIn.value.trim();
    const reason = reasonIn.value.trim();
    const content = contentIn.value.trim();
    if (!versionNo || !date || !content) {
      errP.textContent = S.versionMissingMsg;
      return;
    }
    if (hasFrozen && !reason) {
      errP.textContent = S.versionNeedReasonMsg;
      return;
    }
    await putRecord('pilot', {
      id: `ver-${Date.now()}`,
      kind: 'version',
      versionNo,
      date,
      reason: reason || '首次创建',
      content,
      frozen: false,
      createdAt: new Date().toISOString(),
    });
    await onDataChanged();
  });

  formCard.appendChild(verIn);
  formCard.appendChild(dateIn);
  formCard.appendChild(reasonIn);
  formCard.appendChild(contentIn);
  formCard.appendChild(errP);
  formCard.appendChild(saveBtn);
  wrap.appendChild(formCard);

  const listCard = el('section', 'card');
  listCard.appendChild(el('h3', 'card-title', S.versionHistoryTitle));
  if (versions.length === 0) {
    listCard.appendChild(el('p', 'field-hint', S.noHistoryYet));
  } else {
    for (const v of versions) {
      const row = el('div', '');
      row.style.borderTop = '1px solid #eceef2';
      row.style.padding = '8px 0';
      const top = el('div', 'row-between');
      top.appendChild(el('strong', '', `${v.versionNo}（${v.date}）`));
      top.appendChild(el('span', `badge ${v.frozen ? 'badge-ok' : 'badge-warn'}`, v.frozen ? '已冻结' : '未冻结'));
      row.appendChild(top);
      row.appendChild(el('p', 'field-hint', `原因：${v.reason || '-'}`));
      const contentP = el('p', 'card-text', v.content);
      contentP.style.whiteSpace = 'pre-wrap';
      row.appendChild(contentP);

      if (!v.frozen) {
        const freezeBtn = el('button', 'btn btn-secondary btn-sm', S.freezeBtn);
        freezeBtn.type = 'button';
        freezeBtn.addEventListener('click', async () => {
          await putRecord('pilot', { ...v, frozen: true });
          await onDataChanged();
        });
        row.appendChild(freezeBtn);
      }
      listCard.appendChild(row);
    }
  }
  wrap.appendChild(listCard);
  return wrap;
}

export function renderPilotPage({ snapshot, onDataChanged }) {
  const container = el('div', 'page-stack');
  const rerenderLocal = () => {
    const fresh = renderPilotPage({ snapshot, onDataChanged });
    container.replaceWith(fresh);
  };

  container.appendChild(renderSubTabs(rerenderLocal));

  const groupNames = getGroupNames(snapshot);
  const { draft, ruleChanges, versions } = getPilotState(snapshot);

  if (currentSubTab === 'rules') {
    container.appendChild(renderRulesTab(ruleChanges, onDataChanged));
  } else if (currentSubTab === 'versions') {
    container.appendChild(renderVersionsTab(versions, onDataChanged));
  } else {
    container.appendChild(renderCheckTab(draft, ruleChanges, groupNames, onDataChanged));
  }

  return container;
}
