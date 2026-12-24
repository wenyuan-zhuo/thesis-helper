import { isDatasetEmpty, shouldRemindBackup } from '../core/merge.js';
import {
  countPendingRefs,
  daysSinceBackup,
  daysUntilDefense,
  isStageComplete,
  nextStep,
} from '../core/rules.js';
import { deleteRecord, putRecord } from '../store.js';
import { STRINGS } from '../strings.js';
import { renderAiRefineCard } from './ai_panel.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function findMeta(snapshot, id) {
  const list = Array.isArray(snapshot && snapshot.meta) ? snapshot.meta : [];
  return list.find((m) => m && m.id === id) || null;
}

function sortByOrderAndId(a, b) {
  const oa = typeof a.order === 'number' ? a.order : 9999;
  const ob = typeof b.order === 'number' ? b.order : 9999;
  if (oa !== ob) return oa - ob;
  return String(a.id || '').localeCompare(String(b.id || ''), 'zh-CN', { numeric: true });
}

function renderReminderStrip({ snapshot, metaState, todayStr }) {
  const strip = el('div', 'reminder-strip');

  const backupDays = daysSinceBackup(metaState, todayStr);
  const backupChip = el(
    'span',
    shouldRemindBackup(metaState, Date.parse(`${todayStr}T12:00:00Z`))
      ? 'info-chip info-chip-warn'
      : 'info-chip',
    backupDays === null
      ? STRINGS.today.chips.neverBackedUp
      : `${STRINGS.today.chips.backupDaysPrefix}${backupDays}${STRINGS.today.chips.backupDaysSuffix}`
  );
  strip.appendChild(backupChip);

  const pendingRefs = countPendingRefs(snapshot.ref);
  strip.appendChild(
    el(
      'span',
      pendingRefs > 0 ? 'info-chip info-chip-warn' : 'info-chip',
      `${STRINGS.today.chips.pendingRefsPrefix}${pendingRefs}${STRINGS.today.chips.pendingRefsSuffix}`
    )
  );

  const datesMeta = findMeta(snapshot, 'dates') || {};
  const defenseDays = daysUntilDefense(datesMeta.defenseDate, todayStr);
  if (defenseDays !== null) {
    let label;
    if (defenseDays > 0) {
      label = `${STRINGS.today.chips.defensePrefix}${defenseDays}${STRINGS.today.chips.defenseSuffix}`;
    } else if (defenseDays === 0) {
      label = STRINGS.today.chips.defenseToday;
    } else {
      label = STRINGS.today.chips.defensePassed;
    }
    if (datesMeta.defenseDateStatus === '待确认') {
      label += STRINGS.today.chips.defenseUnconfirmed;
    }
    strip.appendChild(el('span', 'info-chip info-chip-primary', label));
  }

  const projectInfo = findMeta(snapshot, 'project_info');
  if (projectInfo && projectInfo.proposalStatus) {
    strip.appendChild(
      el(
        'span',
        'info-chip info-chip-ok',
        `${STRINGS.today.chips.proposalLabel}${projectInfo.proposalStatus}`
      )
    );
  }

  return strip;
}

function renderNextSubpage({ snapshot, todayStr, switchSubTab }) {
  const result = nextStep(snapshot, todayStr);
  const wrap = el('div', 'page-stack');

  if (!result.mainTask) {
    const doneCard = el('section', 'card card-hero');
    doneCard.appendChild(el('h2', 'card-title', STRINGS.today.next.allDoneTitle));
    doneCard.appendChild(el('p', 'card-text', STRINGS.today.next.allDoneDesc));
    wrap.appendChild(doneCard);
    return wrap;
  }

  // 五栏卡片：主任务｜具体步骤｜完成标准｜最大风险｜要问导师的问题
  const mainCard = el('section', 'card card-main-task');
  const header = el('div', 'card-kicker-row');
  header.appendChild(el('span', 'kicker', STRINGS.today.next.mainTask));
  if (result.stageTitle) {
    header.appendChild(el('span', 'pill-soft', result.stageTitle));
  }
  if (result.isPriorityOverride) {
    header.appendChild(el('span', 'pill-warn', STRINGS.today.next.priorityTag));
  }
  mainCard.appendChild(header);

  mainCard.appendChild(
    el('h2', 'card-title', `${result.mainTask.id} ${result.mainTask.title || ''}`)
  );
  if (result.mainTask.dueDate) {
    const dueLabel = `${STRINGS.today.checklist.duePrefix}${result.mainTask.dueDate}${
      result.mainTask.dateStatus === '待确认' ? `（${STRINGS.today.checklist.datePendingTag}）` : ''
    }`;
    mainCard.appendChild(el('p', 'card-meta', dueLabel));
  }

  const goBtn = el('button', 'btn btn-primary btn-compact', STRINGS.today.next.goChecklistBtn);
  goBtn.type = 'button';
  goBtn.addEventListener('click', () => switchSubTab('checklist'));
  mainCard.appendChild(goBtn);
  wrap.appendChild(mainCard);

  // 最大风险
  const riskCard = el(
    'section',
    result.riskSource === 'checkpoint' || result.riskSource === 'overdue'
      ? 'card card-error'
      : 'card card-warn'
  );
  riskCard.appendChild(el('h3', 'section-label-tight', STRINGS.today.next.topRisk));
  riskCard.appendChild(
    el('p', 'card-text-tight', result.topRisk || STRINGS.today.next.noRisk)
  );
  wrap.appendChild(riskCard);

  // 具体步骤
  const stepsCard = el('section', 'card');
  stepsCard.appendChild(el('h3', 'section-label-tight', STRINGS.today.next.steps));
  if (result.steps.length === 0) {
    stepsCard.appendChild(el('p', 'card-text-tight', STRINGS.today.next.noSteps));
  } else {
    const ol = el('ol', 'step-list');
    for (const s of result.steps) {
      ol.appendChild(el('li', '', s));
    }
    stepsCard.appendChild(ol);
  }
  wrap.appendChild(stepsCard);

  // 完成标准
  const criteriaCard = el('section', 'card');
  criteriaCard.appendChild(el('h3', 'section-label-tight', STRINGS.today.next.doneCriteria));
  criteriaCard.appendChild(
    el('p', 'card-text-tight', result.doneCriteria || '—')
  );
  wrap.appendChild(criteriaCard);

  // 要问导师的问题
  const qCard = el('section', 'card');
  qCard.appendChild(el('h3', 'section-label-tight', STRINGS.today.next.advisorQuestions));
  if (result.advisorQuestions.length === 0) {
    qCard.appendChild(el('p', 'card-text-tight', STRINGS.today.next.noQuestions));
  } else {
    const ul = el('ul', 'bullet-list');
    for (const q of result.advisorQuestions) {
      ul.appendChild(el('li', '', q.text));
    }
    qCard.appendChild(ul);
  }
  wrap.appendChild(qCard);

  // S8: AI 细化与追问（无钥匙时只给一句引导）
  wrap.appendChild(renderAiRefineCard({ snapshot, ruleResult: result, todayStr }));

  return wrap;
}

function renderChecklistSubpage({ snapshot, onDataChanged }) {
  const wrap = el('div', 'page-stack');
  const projectInfo = findMeta(snapshot, 'project_info');

  // 开题单独显示为“已完成”
  const proposalCard = el('section', 'card card-proposal');
  proposalCard.appendChild(
    el('span', 'proposal-label', STRINGS.today.checklist.proposalRowLabel)
  );
  proposalCard.appendChild(
    el(
      'span',
      'status-pill status-ok',
      (projectInfo && projectInfo.proposalStatus) || STRINGS.today.checklist.proposalRowStatus
    )
  );
  wrap.appendChild(proposalCard);

  const stages = Array.isArray(snapshot.stage) ? [...snapshot.stage].sort(sortByOrderAndId) : [];
  const items = Array.isArray(snapshot.item) ? [...snapshot.item].sort(sortByOrderAndId) : [];

  for (const stage of stages) {
    const stageItems = items.filter((it) => it && it.stageId === stage.id);
    const complete = isStageComplete(stage.id, items);

    const card = el('section', 'card');
    const head = el('div', 'stage-head');
    head.appendChild(el('h2', 'card-title-sm', stage.name || stage.id));
    head.appendChild(
      el(
        'span',
        complete ? 'status-pill status-ok' : 'status-pill status-pending',
        complete ? STRINGS.today.checklist.stageDone : STRINGS.today.checklist.stagePending
      )
    );
    card.appendChild(head);

    const list = el('div', 'check-list');
    for (const item of stageItems) {
      const row = el('div', item.done ? 'check-item is-done' : 'check-item');
      const top = el('div', 'check-top');
      const info = el('div', 'check-info');
      info.appendChild(el('div', 'check-title', `${item.id} ${item.title || ''}`));
      if (item.dueDate) {
        info.appendChild(
          el(
            'div',
            'check-meta',
            `${STRINGS.today.checklist.duePrefix}${item.dueDate}${
              item.dateStatus === '待确认' ? `（${STRINGS.today.checklist.datePendingTag}）` : ''
            }`
          )
        );
      }
      if (item.done && item.evidence) {
        info.appendChild(
          el('div', 'check-evidence', `${STRINGS.today.checklist.evidencePrefix}${item.evidence}`)
        );
      }
      top.appendChild(info);

      const actionBtn = el(
        'button',
        item.done ? 'btn btn-secondary btn-xs' : 'btn btn-primary btn-xs',
        item.done ? STRINGS.today.checklist.cancelCheckBtn : STRINGS.today.checklist.checkBtn
      );
      actionBtn.type = 'button';
      top.appendChild(actionBtn);
      row.appendChild(top);

      // 证据输入表单（打勾必填）
      const evidenceBox = el('div', 'evidence-form');
      evidenceBox.hidden = true;
      evidenceBox.appendChild(el('label', 'field-label', STRINGS.today.checklist.evidenceLabel));
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'text-input';
      input.placeholder = STRINGS.today.checklist.evidencePlaceholder;
      input.value = item.evidence || '';
      evidenceBox.appendChild(input);

      const errMsg = el('p', 'inline-error');
      errMsg.hidden = true;
      evidenceBox.appendChild(errMsg);

      const formBtns = el('div', 'btn-row');
      const confirmBtn = el('button', 'btn btn-primary btn-xs', STRINGS.today.checklist.confirmCheckBtn);
      confirmBtn.type = 'button';
      const closeBtn = el('button', 'btn btn-secondary btn-xs', STRINGS.today.checklist.closeFormBtn);
      closeBtn.type = 'button';
      formBtns.appendChild(confirmBtn);
      formBtns.appendChild(closeBtn);
      evidenceBox.appendChild(formBtns);

      actionBtn.addEventListener('click', async () => {
        if (item.done) {
          actionBtn.disabled = true;
          try {
            await putRecord('item', {
              ...item,
              done: false,
              doneAt: null,
            });
            await onDataChanged();
          } finally {
            actionBtn.disabled = false;
          }
        } else {
          evidenceBox.hidden = !evidenceBox.hidden;
          if (!evidenceBox.hidden) input.focus();
        }
      });

      closeBtn.addEventListener('click', () => {
        evidenceBox.hidden = true;
        errMsg.hidden = true;
      });

      confirmBtn.addEventListener('click', async () => {
        const evidence = input.value.trim();
        if (!evidence) {
          errMsg.textContent = STRINGS.today.checklist.evidenceRequired;
          errMsg.hidden = false;
          return;
        }
        errMsg.hidden = true;
        confirmBtn.disabled = true;
        try {
          await putRecord('item', {
            ...item,
            done: true,
            evidence,
            doneDate: todayStr,
            doneAt: new Date().toISOString(),
          });
          await putRecord('note', {
            id: `act-${Date.now()}`,
            kind: 'activity',
            date: todayStr,
            text: `完成清单 ${item.id} ${item.title || ''}`,
          });
          await onDataChanged();
        } finally {
          confirmBtn.disabled = false;
        }
      });

      row.appendChild(evidenceBox);
      list.appendChild(row);
    }

    card.appendChild(list);
    wrap.appendChild(card);
  }

  return wrap;
}

function renderBlockersSubpage({ snapshot, todayStr, onDataChanged }) {
  const wrap = el('div', 'page-stack');

  const formCard = el('section', 'card');
  formCard.appendChild(el('h2', 'card-title-sm', STRINGS.today.blockers.addTitle));

  const dateLabel = el('label', 'field-label', STRINGS.today.blockers.dateLabel);
  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.className = 'text-input';
  dateInput.value = todayStr;

  const contentLabel = el('label', 'field-label', STRINGS.today.blockers.contentLabel);
  const contentInput = document.createElement('input');
  contentInput.type = 'text';
  contentInput.className = 'text-input';
  contentInput.placeholder = STRINGS.today.blockers.contentPlaceholder;

  const blockWrap = el('label', 'check-inline');
  const blockCb = document.createElement('input');
  blockCb.type = 'checkbox';
  blockCb.checked = true;
  blockWrap.appendChild(blockCb);
  blockWrap.appendChild(el('span', '', STRINGS.today.blockers.blocksMainLabel));

  const errMsg = el('p', 'inline-error');
  errMsg.hidden = true;

  const addBtn = el('button', 'btn btn-primary btn-compact', STRINGS.today.blockers.addBtn);
  addBtn.type = 'button';
  addBtn.addEventListener('click', async () => {
    const text = contentInput.value.trim();
    if (!text) {
      errMsg.textContent = STRINGS.today.blockers.contentRequired;
      errMsg.hidden = false;
      return;
    }
    errMsg.hidden = true;
    addBtn.disabled = true;
    try {
      await putRecord('blocker', {
        id: `blocker-${Date.now()}`,
        date: dateInput.value || todayStr,
        text,
        blocksMain: blockCb.checked,
        resolved: false,
      });
      await onDataChanged();
    } finally {
      addBtn.disabled = false;
    }
  });

  formCard.appendChild(dateLabel);
  formCard.appendChild(dateInput);
  formCard.appendChild(contentLabel);
  formCard.appendChild(contentInput);
  formCard.appendChild(blockWrap);
  formCard.appendChild(errMsg);
  formCard.appendChild(addBtn);
  wrap.appendChild(formCard);

  const listCard = el('section', 'card');
  listCard.appendChild(el('h2', 'card-title-sm', STRINGS.today.blockers.title));

  const blockers = Array.isArray(snapshot.blocker) ? [...snapshot.blocker] : [];
  blockers.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  if (blockers.length === 0) {
    listCard.appendChild(el('p', 'card-text-tight', STRINGS.today.blockers.empty));
  } else {
    const list = el('div', 'check-list');
    for (const b of blockers) {
      const row = el('div', b.resolved ? 'check-item is-done' : 'check-item');
      const badges = el('div', 'badge-row');
      if (b.date) badges.appendChild(el('span', 'pill-soft', b.date));
      badges.appendChild(
        el(
          'span',
          b.resolved ? 'status-pill status-ok' : 'status-pill status-fail',
          b.resolved ? STRINGS.today.blockers.tagResolved : STRINGS.today.blockers.tagOpen
        )
      );
      if (b.blocksMain && !b.resolved) {
        badges.appendChild(el('span', 'pill-warn', STRINGS.today.blockers.tagBlocking));
      }
      row.appendChild(badges);
      row.appendChild(el('div', 'check-title', b.text || ''));

      const btns = el('div', 'btn-row');
      const resolveBtn = el(
        'button',
        'btn btn-secondary btn-xs',
        b.resolved ? STRINGS.today.blockers.markOpen : STRINGS.today.blockers.markResolved
      );
      resolveBtn.type = 'button';
      resolveBtn.addEventListener('click', async () => {
        await putRecord('blocker', { ...b, resolved: !b.resolved });
        await onDataChanged();
      });

      const blockBtn = el(
        'button',
        'btn btn-secondary btn-xs',
        b.blocksMain ? STRINGS.today.blockers.toggleBlockingOff : STRINGS.today.blockers.toggleBlockingOn
      );
      blockBtn.type = 'button';
      blockBtn.addEventListener('click', async () => {
        await putRecord('blocker', { ...b, blocksMain: !b.blocksMain });
        await onDataChanged();
      });

      const delBtn = el('button', 'btn btn-secondary btn-xs', STRINGS.today.blockers.deleteBtn);
      delBtn.type = 'button';
      delBtn.addEventListener('click', async () => {
        await deleteRecord('blocker', b.id);
        await onDataChanged();
      });

      btns.appendChild(resolveBtn);
      btns.appendChild(blockBtn);
      btns.appendChild(delBtn);
      row.appendChild(btns);
      list.appendChild(row);
    }
    listCard.appendChild(list);
  }
  wrap.appendChild(listCard);

  return wrap;
}

function renderRecruitSubpage({ snapshot, onDataChanged }) {
  const wrap = el('div', 'page-stack');
  const recruitList = Array.isArray(snapshot.recruit) ? snapshot.recruit : [];
  const stats = recruitList.find((r) => r && r.id === 'recruit_stats') || {
    id: 'recruit_stats',
    signedUp: 0,
    firstAttended: 0,
    completedTwice: 0,
  };
  const plan = recruitList.find((r) => r && r.id === 'recruit_plan') || {};
  const channels = recruitList.filter((r) => r && r.type === 'channel');

  // 1. 人数记录（只记数字）
  const statsCard = el('section', 'card');
  statsCard.appendChild(el('h2', 'card-title-sm', STRINGS.today.recruit.countsTitle));

  const grid = el('div', 'num-grid');
  function makeNumField(labelText, initialValue) {
    const box = el('div', 'num-field');
    box.appendChild(el('label', 'field-label', labelText));
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.step = '1';
    input.inputMode = 'numeric';
    input.className = 'text-input num-input';
    input.value = String(Number.isFinite(Number(initialValue)) ? Number(initialValue) : 0);
    box.appendChild(input);
    return { box, input };
  }

  const fSigned = makeNumField(STRINGS.today.recruit.signedUpLabel, stats.signedUp);
  const fFirst = makeNumField(STRINGS.today.recruit.firstAttendedLabel, stats.firstAttended);
  const fTwice = makeNumField(STRINGS.today.recruit.completedTwiceLabel, stats.completedTwice);
  grid.appendChild(fSigned.box);
  grid.appendChild(fFirst.box);
  grid.appendChild(fTwice.box);
  statsCard.appendChild(grid);

  const savedHint = el('p', 'inline-ok');
  savedHint.hidden = true;
  const saveBtn = el('button', 'btn btn-primary btn-compact', STRINGS.today.recruit.saveCountsBtn);
  saveBtn.type = 'button';
  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    const toSafeInt = (val) => Math.max(0, Math.floor(Number(val) || 0));
    try {
      await putRecord('recruit', {
        ...stats,
        id: 'recruit_stats',
        signedUp: toSafeInt(fSigned.input.value),
        firstAttended: toSafeInt(fFirst.input.value),
        completedTwice: toSafeInt(fTwice.input.value),
      });
      savedHint.textContent = STRINGS.today.recruit.savedHint;
      savedHint.hidden = false;
      await onDataChanged();
    } finally {
      saveBtn.disabled = false;
    }
  });
  statsCard.appendChild(saveBtn);
  statsCard.appendChild(savedHint);
  wrap.appendChild(statsCard);

  // 2. 招募渠道勾选
  const chCard = el('section', 'card');
  chCard.appendChild(el('h2', 'card-title-sm', STRINGS.today.recruit.channelsTitle));
  if (channels.length === 0) {
    chCard.appendChild(el('p', 'card-text-tight', STRINGS.today.recruit.channelsEmpty));
  } else {
    const chList = el('div', 'check-list');
    for (const ch of channels) {
      const row = el('div', ch.checked ? 'check-item is-done' : 'check-item');
      const label = el('label', 'check-inline-full');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(ch.checked);
      cb.addEventListener('change', async () => {
        await putRecord('recruit', { ...ch, checked: cb.checked });
        await onDataChanged();
      });
      label.appendChild(cb);
      label.appendChild(el('span', 'check-title', ch.name || ch.id));
      row.appendChild(label);

      const noteInput = document.createElement('input');
      noteInput.type = 'text';
      noteInput.className = 'text-input text-input-sm';
      noteInput.placeholder = STRINGS.today.recruit.contactPlaceholder;
      noteInput.value = ch.contactNote || '';
      noteInput.addEventListener('change', async () => {
        await putRecord('recruit', { ...ch, contactNote: noteInput.value.trim() });
      });
      row.appendChild(noteInput);
      chList.appendChild(row);
    }
    chCard.appendChild(chList);
  }
  wrap.appendChild(chCard);

  // 3. 招募话术（可复制）
  if (plan.script) {
    const scriptCard = el('section', 'card');
    scriptCard.appendChild(el('h2', 'card-title-sm', STRINGS.today.recruit.scriptTitle));
    scriptCard.appendChild(el('p', 'script-box', plan.script));

    const copyBtn = el('button', 'btn btn-secondary btn-compact', STRINGS.today.recruit.copyBtn);
    copyBtn.type = 'button';
    const copyHint = el('p', 'inline-ok');
    copyHint.hidden = true;
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(plan.script);
        copyHint.textContent = STRINGS.today.recruit.copiedHint;
        copyHint.className = 'inline-ok';
      } catch {
        copyHint.textContent = STRINGS.today.recruit.copyFailedHint;
        copyHint.className = 'inline-error';
      }
      copyHint.hidden = false;
    });
    scriptCard.appendChild(copyBtn);
    scriptCard.appendChild(copyHint);

    if (Array.isArray(plan.tips) && plan.tips.length > 0) {
      scriptCard.appendChild(el('h3', 'section-label', STRINGS.today.recruit.tipsTitle));
      const ul = el('ul', 'bullet-list');
      for (const t of plan.tips) {
        ul.appendChild(el('li', '', t));
      }
      scriptCard.appendChild(ul);
    }
    wrap.appendChild(scriptCard);
  }

  // 4. 样本量表
  if (Array.isArray(plan.sampleTable) && plan.sampleTable.length > 0) {
    const tableCard = el('section', 'card');
    tableCard.appendChild(el('h2', 'card-title-sm', STRINGS.today.recruit.sampleTableTitle));

    const table = document.createElement('table');
    table.className = 'data-table';
    const thead = document.createElement('thead');
    const hrow = document.createElement('tr');
    hrow.appendChild(el('th', '', STRINGS.today.recruit.colGroupN));
    hrow.appendChild(el('th', '', STRINGS.today.recruit.colEffectD));
    hrow.appendChild(el('th', '', STRINGS.today.recruit.colNeedFirst));
    thead.appendChild(hrow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const r of plan.sampleTable) {
      const tr = document.createElement('tr');
      tr.appendChild(el('td', '', String(r.groupN)));
      tr.appendChild(el('td', '', String(r.effectD)));
      tr.appendChild(el('td', '', String(r.needFirstTotal)));
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    tableCard.appendChild(table);

    if (plan.sampleNote) {
      tableCard.appendChild(el('p', 'card-hint', plan.sampleNote));
    }
    if (plan.tiersText) {
      tableCard.appendChild(el('h3', 'section-label', STRINGS.today.recruit.tierTitle));
      tableCard.appendChild(el('p', 'card-text-tight', plan.tiersText));
    }
    wrap.appendChild(tableCard);
  }

  return wrap;
}

export function renderTodayPage({
  counts,
  metaState,
  snapshot,
  todayStr,
  subTab,
  setSubTab,
  navigate,
  onDataChanged,
}) {
  const wrap = el('div', 'page-stack');

  // 超过 7 天没备份且有改动时提醒
  const nowMs = Date.parse(`${todayStr}T12:00:00Z`);
  if (shouldRemindBackup(metaState, Number.isNaN(nowMs) ? Date.now() : nowMs)) {
    const remind = el('section', 'card card-warn');
    remind.appendChild(el('h2', 'card-title', STRINGS.today.backupRemindTitle));
    remind.appendChild(el('p', 'card-text', STRINGS.today.backupRemindDesc));
    const btn = el('button', 'btn btn-warn', STRINGS.today.backupNowBtn);
    btn.type = 'button';
    btn.addEventListener('click', () => navigate('settings'));
    remind.appendChild(btn);
    wrap.appendChild(remind);
  }

  // 无数据时仍显示“请先导入资料包”
  if (isDatasetEmpty(counts)) {
    const empty = el('section', 'card card-hero');
    empty.appendChild(el('h2', 'card-title', STRINGS.today.emptyTitle));
    empty.appendChild(el('p', 'card-text', STRINGS.today.emptyDesc));
    const btn = el('button', 'btn btn-primary', STRINGS.today.goSettingsBtn);
    btn.type = 'button';
    btn.addEventListener('click', () => navigate('settings'));
    empty.appendChild(btn);
    wrap.appendChild(empty);
    return wrap;
  }

  // 顶部提醒条：多久没备份、几条文献待核实、距答辩天数、开题状态
  wrap.appendChild(renderReminderStrip({ snapshot, metaState, todayStr }));

  // 子页切换栏
  const tabRow = el('div', 'subtab-bar');
  const tabs = [
    { id: 'next', label: STRINGS.today.subTabs.next },
    { id: 'checklist', label: STRINGS.today.subTabs.checklist },
    { id: 'blockers', label: STRINGS.today.subTabs.blockers },
    { id: 'recruit', label: STRINGS.today.subTabs.recruit },
  ];
  for (const t of tabs) {
    const b = el('button', t.id === subTab ? 'subtab-btn is-active' : 'subtab-btn', t.label);
    b.type = 'button';
    b.addEventListener('click', () => setSubTab(t.id));
    tabRow.appendChild(b);
  }
  wrap.appendChild(tabRow);

  if (subTab === 'checklist') {
    wrap.appendChild(renderChecklistSubpage({ snapshot, onDataChanged }));
  } else if (subTab === 'blockers') {
    wrap.appendChild(renderBlockersSubpage({ snapshot, todayStr, onDataChanged }));
  } else if (subTab === 'recruit') {
    wrap.appendChild(renderRecruitSubpage({ snapshot, onDataChanged }));
  } else {
    wrap.appendChild(
      renderNextSubpage({ snapshot, todayStr, switchSubTab: setSubTab })
    );
  }

  return wrap;
}
