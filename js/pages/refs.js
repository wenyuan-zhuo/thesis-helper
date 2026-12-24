import { verifySingleReference } from '../core/verify_client.js';
import { CNKI_HOME_URL } from '../core/cnki.js';
import { VERDICT_LABELS } from '../core/match.js';
import { normalizeDoi, normalizeTitle } from '../core/merge.js';
import { parseBatchInput } from '../core/batch_parse.js';
import { reconcileCitations } from '../core/reconcile.js';
import { exportReferences } from '../core/export_refs.js';
import {
  filterReferences,
  findDuplicateGroups,
  mergeDuplicateRefs,
} from '../core/ref_filter.js';
import { deleteRecord, getSecret, putRecord } from '../store.js';
import { STRINGS } from '../strings.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function verdictPillClass(verdict) {
  switch (verdict) {
    case 'verified':
    case 'confirm_ok':
      return 'status-pill status-ok';
    case 'retracted':
    case 'mismatch':
    case 'not_found':
      return 'status-pill status-fail';
    default:
      return 'status-pill status-pending';
  }
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function renderPlaceholderPage(titleText) {
  const card = document.createElement('section');
  card.className = 'card card-placeholder';
  card.appendChild(el('span', 'pill', titleText));
  card.appendChild(el('h2', 'card-title', STRINGS.underConstruction.title));
  card.appendChild(el('p', 'card-text', STRINGS.underConstruction.desc));
  return card;
}

// 页面内轻状态（切子页不丢）
let activeSubTab = 'single';
let lastVerifyResult = null;
let lastQueryText = '';
let batchState = { raw: '', items: [], running: false, paused: false, doneCount: 0 };
let libFilters = { status: 'all', purpose: 'all', lang: 'all', source: 'all' };
let reconcileState = { body: '', source: 'all', pastedRefs: '', result: null };
let exportState = { format: 'gbt2025', includeUnverified: false, confirmedUnverified: false, output: '' };

function buildEntryText(entry) {
  if (entry.doi && entry.title) {
    return [entry.authors, entry.year ? `(${entry.year}).` : '', entry.title, entry.journal, entry.doi]
      .filter(Boolean)
      .join(' ');
  }
  return entry.title || entry.doi || entry.raw || '';
}

function renderSingleTab({ refsList, onDataChanged }) {
  const wrap = el('div', 'page-stack');
  const checkCard = el('section', 'card');
  checkCard.appendChild(el('h2', 'card-title-sm', STRINGS.refs.checkTitle));
  checkCard.appendChild(el('label', 'field-label', STRINGS.refs.inputLabel));

  const textarea = document.createElement('textarea');
  textarea.className = 'text-area';
  textarea.rows = 3;
  textarea.placeholder = STRINGS.refs.inputPlaceholder;
  textarea.value = lastQueryText;
  checkCard.appendChild(textarea);

  const actionRow = el('div', 'btn-row');
  const checkBtn = el('button', 'btn btn-primary btn-compact', STRINGS.refs.checkBtn);
  checkBtn.type = 'button';
  const clearBtn = el('button', 'btn btn-secondary btn-compact', STRINGS.refs.clearBtn);
  clearBtn.type = 'button';
  actionRow.appendChild(checkBtn);
  actionRow.appendChild(clearBtn);
  checkCard.appendChild(actionRow);

  const resultHost = el('div', 'result-host');
  checkCard.appendChild(resultHost);
  wrap.appendChild(checkCard);

  async function saveResultToLibrary(res, override = {}) {
    const found = res.found;
    const parsed = res.parsed;
    const title = (found && found.title) || parsed.title || parsed.raw;
    const doi = (found && found.doi) || parsed.doi || '';
    const normD = normalizeDoi(doi);
    const normT = normalizeTitle(title);

    const dup = refsList.find((r) => {
      if (normD && normalizeDoi(r.doi) === normD) return true;
      if (normT && normalizeTitle(r.title) === normT) return true;
      return false;
    });
    if (dup && !override.manualLabel) return false;

    const recordId = dup ? dup.id : `ref-${Date.now()}`;
    const verdict = override.manualLabel || res.comparison.verdictLabel;
    const verified =
      typeof override.verified === 'boolean'
        ? override.verified
        : res.comparison.verdict === 'verified';

    await putRecord('ref', {
      ...(dup || {}),
      id: recordId,
      title,
      doi,
      authors: (found && found.authorsDisplay) || parsed.authors || '',
      year: (found && found.issuedYear) || parsed.year || '',
      journal: (found && found.journal) || parsed.journal || '',
      volume: (found && found.volume) || parsed.volume || '',
      issue: (found && found.issue) || parsed.issue || '',
      pages: (found && found.pages) || parsed.pages || '',
      url: override.manualLink || (found && found.url) || '',
      sourceTag: (dup && dup.sourceTag) || '手动',
      verdict,
      verified,
      checkedDate: override.manualDate || todayIso(),
    });
    await onDataChanged();
    return true;
  }

  function renderResultCard(res) {
    resultHost.replaceChildren();
    if (!res) return;
    const comp = res.comparison;
    const found = res.found;
    const box = el('div', 'verify-result');

    const head = el('div', 'badge-row');
    head.appendChild(el('span', verdictPillClass(comp.verdict), comp.verdictLabel));
    if (Array.isArray(comp.tags)) {
      for (const tag of comp.tags) head.appendChild(el('span', 'pill-warn', tag));
    }
    if (found && found.source) head.appendChild(el('span', 'pill-soft', found.source));
    box.appendChild(head);

    if (res.quotaWarning) box.appendChild(el('p', 'inline-error', res.quotaWarning));
    if (comp.retractionNote) {
      box.appendChild(el('p', 'card-meta', `${STRINGS.refs.retractionLabel}${comp.retractionNote}`));
    }
    if (comp.note) box.appendChild(el('p', 'card-text-tight', comp.note));

    if (Array.isArray(comp.fieldRows) && comp.fieldRows.length > 0) {
      const table = el('table', 'data-table');
      const thead = el('thead');
      const htr = el('tr');
      htr.appendChild(el('th', '', STRINGS.refs.colField));
      htr.appendChild(el('th', '', STRINGS.refs.colGiven));
      htr.appendChild(el('th', '', STRINGS.refs.colFound));
      thead.appendChild(htr);
      table.appendChild(thead);
      const tbody = el('tbody');
      for (const row of comp.fieldRows) {
        const tr = el('tr', row.status === 'mismatch' ? 'row-mismatch' : '');
        tr.appendChild(el('td', '', row.label));
        tr.appendChild(el('td', '', row.given || '—'));
        tr.appendChild(el('td', '', row.found || '—'));
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      box.appendChild(table);
    }

    if (comp.verdict === 'not_found') {
      box.appendChild(el('h3', 'section-label', STRINGS.refs.notFoundReasonsTitle));
      const ul = el('ul', 'bullet-list');
      for (const reason of STRINGS.refs.notFoundReasons) ul.appendChild(el('li', '', reason));
      box.appendChild(ul);
    }

    const opFeedback = el('p', 'inline-ok');
    opFeedback.hidden = true;
    const btns = el('div', 'btn-row');
    if (found && found.url) {
      const link = el('a', 'btn-link-small', STRINGS.refs.openRecordBtn);
      link.href = found.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      btns.appendChild(link);
    }

    if (comp.verdict === 'doi_confirm' && found) {
      const confirmBtn = el('button', 'btn btn-primary btn-xs', STRINGS.refs.confirmDoiBtn);
      confirmBtn.type = 'button';
      confirmBtn.addEventListener('click', () => {
        res.comparison = {
          ...comp,
          verdict: found.isRetracted ? 'retracted' : found.isPreprint ? 'preprint' : 'verified',
          verdictLabel: found.isRetracted
            ? VERDICT_LABELS.retracted
            : found.isPreprint
            ? VERDICT_LABELS.preprint
            : VERDICT_LABELS.verified,
          note: '你已手动确认就是这篇。',
        };
        renderResultCard(res);
      });
      btns.appendChild(confirmBtn);
    }

    if (comp.verdict === 'manual_zh' && res.cnkiLinks) {
      const tLink = el('a', 'btn-link-small', STRINGS.refs.cnkiTitleBtn);
      tLink.href = res.cnkiLinks.titleUrl;
      tLink.target = '_blank';
      tLink.rel = 'noopener noreferrer';
      btns.appendChild(tLink);
      if (res.cnkiLinks.authorUrl) {
        const aLink = el('a', 'btn-link-small', STRINGS.refs.cnkiAuthorBtn);
        aLink.href = res.cnkiLinks.authorUrl;
        aLink.target = '_blank';
        aLink.rel = 'noopener noreferrer';
        btns.appendChild(aLink);
      }
      const hLink = el('a', 'btn-link-small', STRINGS.refs.cnkiHomeBtn);
      hLink.href = CNKI_HOME_URL;
      hLink.target = '_blank';
      hLink.rel = 'noopener noreferrer';
      btns.appendChild(hLink);

      const copyBtn = el('button', 'btn btn-secondary btn-xs', STRINGS.refs.copyTitleBtn);
      copyBtn.type = 'button';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(res.parsed.title || res.parsed.raw);
          opFeedback.textContent = STRINGS.refs.copiedHint;
          opFeedback.className = 'inline-ok';
        } catch {
          opFeedback.textContent = STRINGS.refs.copyFailedHint;
          opFeedback.className = 'inline-error';
        }
        opFeedback.hidden = false;
      });
      btns.appendChild(copyBtn);
      box.appendChild(btns);

      box.appendChild(el('h3', 'section-label', STRINGS.refs.manualStampTitle));
      const stampRow = el('div', 'btn-row');
      for (const st of [
        { label: STRINGS.refs.stampOk, verified: true, cls: 'btn btn-primary btn-xs' },
        { label: STRINGS.refs.stampMismatch, verified: false, cls: 'btn btn-warn btn-xs' },
        { label: STRINGS.refs.stampNotFound, verified: false, cls: 'btn btn-secondary btn-xs' },
      ]) {
        const sBtn = el('button', st.cls, st.label);
        sBtn.type = 'button';
        sBtn.addEventListener('click', async () => {
          const dStr = todayIso();
          await saveResultToLibrary(res, {
            manualLabel: st.label,
            manualDate: dStr,
            manualLink: res.cnkiLinks.titleUrl,
            verified: st.verified,
          });
          opFeedback.textContent = `${STRINGS.refs.stampSavedPrefix}${st.label}（${dStr}）`;
          opFeedback.className = 'inline-ok';
          opFeedback.hidden = false;
        });
        stampRow.appendChild(sBtn);
      }
      box.appendChild(stampRow);
      box.appendChild(opFeedback);
      resultHost.appendChild(box);
      return;
    }

    if (comp.verdict !== 'insufficient' && comp.verdict !== 'service_error') {
      const addBtn = el('button', 'btn btn-primary btn-xs', STRINGS.refs.addToLibBtn);
      addBtn.type = 'button';
      addBtn.addEventListener('click', async () => {
        const added = await saveResultToLibrary(res, {});
        opFeedback.textContent = added ? STRINGS.refs.addedToLib : STRINGS.refs.alreadyInLib;
        opFeedback.className = 'inline-ok';
        opFeedback.hidden = false;
      });
      btns.appendChild(addBtn);
    }

    box.appendChild(btns);
    box.appendChild(opFeedback);
    resultHost.appendChild(box);
  }

  checkBtn.addEventListener('click', async () => {
    const raw = textarea.value.trim();
    lastQueryText = raw;
    checkBtn.disabled = true;
    checkBtn.textContent = STRINGS.refs.checking;
    try {
      let openAlexKey = '';
      try {
        openAlexKey = await getSecret('openalex_key');
      } catch {
        openAlexKey = '';
      }
      const res = await verifySingleReference(raw, { openAlexKey });
      lastVerifyResult = res;
      renderResultCard(res);
    } finally {
      checkBtn.disabled = false;
      checkBtn.textContent = STRINGS.refs.checkBtn;
    }
  });

  clearBtn.addEventListener('click', () => {
    textarea.value = '';
    lastQueryText = '';
    lastVerifyResult = null;
    resultHost.replaceChildren();
  });

  if (lastVerifyResult) renderResultCard(lastVerifyResult);
  return wrap;
}

function renderBatchTab({ onDataChanged, rerender }) {
  const wrap = el('div', 'page-stack');
  const card = el('section', 'card');
  card.appendChild(el('h2', 'card-title-sm', STRINGS.refs.batchTitle));
  card.appendChild(el('label', 'field-label', STRINGS.refs.batchLabel));

  const ta = document.createElement('textarea');
  ta.className = 'text-area';
  ta.rows = 6;
  ta.placeholder = STRINGS.refs.batchPlaceholder;
  ta.value = batchState.raw;
  ta.addEventListener('input', () => {
    batchState.raw = ta.value;
  });
  card.appendChild(ta);

  const row = el('div', 'btn-row');
  const parseBtn = el('button', 'btn btn-secondary btn-compact', STRINGS.refs.batchParseBtn);
  parseBtn.type = 'button';
  parseBtn.addEventListener('click', () => {
    const items = parseBatchInput(ta.value).map((it, idx) => ({
      ...it,
      _idx: idx,
      _status: '',
      _verdict: '',
      _done: false,
    }));
    batchState = { raw: ta.value, items, running: false, paused: false, doneCount: 0 };
    rerender();
  });
  row.appendChild(parseBtn);
  card.appendChild(row);
  wrap.appendChild(card);

  if (batchState.items.length > 0) {
    const previewCard = el('section', 'card');
    previewCard.appendChild(
      el(
        'p',
        'card-meta',
        `${STRINGS.refs.batchParsedPrefix}${batchState.items.length}${STRINGS.refs.batchParsedSuffix}`
      )
    );

    const progressText = el(
      'p',
      'card-text-tight',
      `${STRINGS.refs.batchProgressPrefix}${batchState.doneCount} / ${batchState.items.length}`
    );
    previewCard.appendChild(progressText);

    const ctrlRow = el('div', 'btn-row');
    const startBtn = el(
      'button',
      'btn btn-primary btn-compact',
      batchState.paused ? STRINGS.refs.batchResumeBtn : STRINGS.refs.batchStartBtn
    );
    startBtn.type = 'button';
    startBtn.disabled = batchState.running;

    const pauseBtn = el('button', 'btn btn-secondary btn-compact', STRINGS.refs.batchPauseBtn);
    pauseBtn.type = 'button';
    pauseBtn.disabled = !batchState.running;

    pauseBtn.addEventListener('click', () => {
      batchState.paused = true;
      batchState.running = false;
      rerender();
    });

    startBtn.addEventListener('click', async () => {
      batchState.running = true;
      batchState.paused = false;
      startBtn.disabled = true;
      pauseBtn.disabled = false;

      let openAlexKey = '';
      try {
        openAlexKey = await getSecret('openalex_key');
      } catch {
        openAlexKey = '';
      }

      for (const item of batchState.items) {
        if (batchState.paused) break;
        if (item._done) continue;
        const q = buildEntryText(item);
        const res = await verifySingleReference(q, { openAlexKey });
        item._done = true;
        item._verdict = res.comparison.verdictLabel;
        item._status = res.comparison.verdict;
        batchState.doneCount += 1;

        if (res.comparison.verdict !== 'insufficient' && res.comparison.verdict !== 'service_error') {
          const found = res.found;
          await putRecord('ref', {
            id: `ref-batch-${Date.now()}-${item._idx}`,
            title: (found && found.title) || item.title || item.raw,
            authors: (found && found.authorsDisplay) || item.authors || '',
            year: (found && found.issuedYear) || item.year || '',
            journal: (found && found.journal) || item.journal || '',
            volume: (found && found.volume) || item.volume || '',
            issue: (found && found.issue) || item.issue || '',
            pages: (found && found.pages) || item.pages || '',
            doi: (found && found.doi) || item.doi || '',
            url: (found && found.url) || '',
            sourceTag: '批量',
            verdict: res.comparison.verdictLabel,
            verified: res.comparison.verdict === 'verified',
            checkedDate: todayIso(),
          });
        }

        progressText.textContent = `${STRINGS.refs.batchProgressPrefix}${batchState.doneCount} / ${batchState.items.length}`;
      }

      batchState.running = false;
      await onDataChanged();
      rerender();
    });

    ctrlRow.appendChild(startBtn);
    ctrlRow.appendChild(pauseBtn);
    previewCard.appendChild(ctrlRow);

    const list = el('div', 'check-list');
    for (const item of batchState.items) {
      const box = el('div', item._done ? 'check-item is-done' : 'check-item');
      const badges = el('div', 'badge-row');
      badges.appendChild(el('span', 'pill-soft', `#${item._idx + 1}`));
      if (item.needsManual) badges.appendChild(el('span', 'pill-warn', STRINGS.refs.batchNeedManual));
      if (item._verdict) badges.appendChild(el('span', verdictPillClass(item._status), item._verdict));
      box.appendChild(badges);

      const tIn = document.createElement('input');
      tIn.type = 'text';
      tIn.className = 'text-input text-input-sm';
      tIn.placeholder = '题名';
      tIn.value = item.title || '';
      tIn.addEventListener('input', () => {
        item.title = tIn.value;
      });
      const dIn = document.createElement('input');
      dIn.type = 'text';
      dIn.className = 'text-input text-input-sm';
      dIn.placeholder = 'DOI（可选）';
      dIn.value = item.doi || '';
      dIn.addEventListener('input', () => {
        item.doi = dIn.value;
      });
      box.appendChild(tIn);
      box.appendChild(dIn);
      list.appendChild(box);
    }
    previewCard.appendChild(list);
    wrap.appendChild(previewCard);
  }

  return wrap;
}

function renderLibraryTab({ refsList, onDataChanged, rerender }) {
  const wrap = el('div', 'page-stack');

  // 重复提示合并
  const dupGroups = findDuplicateGroups(refsList);
  for (const grp of dupGroups) {
    const warn = el('section', 'card card-warn');
    warn.appendChild(
      el('p', 'card-text-tight', `${STRINGS.refs.dupWarningPrefix}${grp[0].title || grp[0].doi}`)
    );
    const mergeBtn = el('button', 'btn btn-warn btn-xs', STRINGS.refs.mergeBtn);
    mergeBtn.type = 'button';
    mergeBtn.addEventListener('click', async () => {
      const merged = mergeDuplicateRefs(grp[0], grp[1]);
      await putRecord('ref', merged);
      await deleteRecord('ref', grp[1].id);
      await onDataChanged();
    });
    warn.appendChild(mergeBtn);
    wrap.appendChild(warn);
  }

  // 筛选条
  const filterCard = el('section', 'card');
  const allPurposes = new Set();
  const allSources = new Set();
  for (const r of refsList) {
    if (r.sourceTag) allSources.add(r.sourceTag);
    if (Array.isArray(r.bindings)) {
      for (const b of r.bindings) if (b && b.purpose) allPurposes.add(b.purpose);
    }
  }

  const fGrid = el('div', 'filter-grid');
  function makeSelect(labelText, value, options, onChange) {
    const box = el('div', '');
    box.appendChild(el('label', 'field-label', labelText));
    const sel = document.createElement('select');
    sel.className = 'text-input text-input-sm';
    for (const [val, txt] of options) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = txt;
      if (val === value) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', () => onChange(sel.value));
    box.appendChild(sel);
    return box;
  }

  fGrid.appendChild(
    makeSelect(
      STRINGS.refs.filterStatus,
      libFilters.status,
      [
        ['all', STRINGS.refs.filterAll],
        ['verified', STRINGS.refs.verifiedTag],
        ['pending', STRINGS.refs.pendingTag],
      ],
      (v) => { libFilters.status = v; rerender(); }
    )
  );
  fGrid.appendChild(
    makeSelect(
      STRINGS.refs.filterLang,
      libFilters.lang,
      [
        ['all', STRINGS.refs.filterAll],
        ['zh', STRINGS.refs.langZh],
        ['en', STRINGS.refs.langEn],
      ],
      (v) => { libFilters.lang = v; rerender(); }
    )
  );
  fGrid.appendChild(
    makeSelect(
      STRINGS.refs.filterSource,
      libFilters.source,
      [['all', STRINGS.refs.filterAll], ...[...allSources].map((s) => [s, s])],
      (v) => { libFilters.source = v; rerender(); }
    )
  );
  fGrid.appendChild(
    makeSelect(
      STRINGS.refs.filterPurpose,
      libFilters.purpose,
      [['all', STRINGS.refs.filterAll], ...[...allPurposes].map((p) => [p, p])],
      (v) => { libFilters.purpose = v; rerender(); }
    )
  );
  filterCard.appendChild(fGrid);
  wrap.appendChild(filterCard);

  // 列表
  const filtered = filterReferences(refsList, libFilters);
  const libCard = el('section', 'card');
  libCard.appendChild(el('h2', 'card-title-sm', `${STRINGS.refs.libTitle}（${filtered.length}/${refsList.length}）`));

  if (filtered.length === 0) {
    libCard.appendChild(el('p', 'card-text-tight', STRINGS.refs.libEmpty));
  } else {
    const list = el('div', 'check-list');
    for (const r of filtered) {
      const row = el('div', r.verified ? 'check-item is-done' : 'check-item');
      row.appendChild(el('div', 'check-title', r.title || r.doi || r.id));
      const meta = [r.authors, r.year, r.journal, r.doi].filter(Boolean).join(' · ');
      if (meta) row.appendChild(el('div', 'check-meta', meta));

      const badges = el('div', 'badge-row');
      badges.appendChild(
        el(
          'span',
          r.verified ? 'status-pill status-ok' : 'status-pill status-pending',
          r.verdict || (r.verified ? STRINGS.refs.verifiedTag : STRINGS.refs.pendingTag)
        )
      );
      if (r.sourceTag) badges.appendChild(el('span', 'pill-soft', r.sourceTag));
      if (Array.isArray(r.bindings)) {
        for (const b of r.bindings) {
          if (b && b.purpose) badges.appendChild(el('span', 'pill-soft', b.purpose));
        }
      }
      row.appendChild(badges);

      // 操作按钮（编辑、绑定用途、删除二次确认）
      const btns = el('div', 'btn-row');
      const editBtn = el('button', 'btn btn-secondary btn-xs', STRINGS.refs.editBtn);
      editBtn.type = 'button';
      const bindBtn = el('button', 'btn btn-secondary btn-xs', STRINGS.refs.bindBtn);
      bindBtn.type = 'button';
      const delBtn = el('button', 'btn btn-secondary btn-xs', STRINGS.refs.deleteRefBtn);
      delBtn.type = 'button';
      btns.append(editBtn, bindBtn, delBtn);
      row.appendChild(btns);

      const editBox = el('div', 'evidence-form');
      editBox.hidden = true;
      const eTitle = document.createElement('input'); eTitle.className = 'text-input text-input-sm'; eTitle.value = r.title || ''; eTitle.placeholder = '题名';
      const eAuth = document.createElement('input'); eAuth.className = 'text-input text-input-sm'; eAuth.value = r.authors || ''; eAuth.placeholder = '作者';
      const eYear = document.createElement('input'); eYear.className = 'text-input text-input-sm'; eYear.value = r.year || ''; eYear.placeholder = '年份';
      const eDoi = document.createElement('input'); eDoi.className = 'text-input text-input-sm'; eDoi.value = r.doi || ''; eDoi.placeholder = 'DOI';
      const eSave = el('button', 'btn btn-primary btn-xs', STRINGS.refs.saveBtn); eSave.type = 'button';
      eSave.addEventListener('click', async () => {
        await putRecord('ref', { ...r, title: eTitle.value.trim(), authors: eAuth.value.trim(), year: eYear.value.trim(), doi: eDoi.value.trim() });
        await onDataChanged();
      });
      editBox.append(eTitle, eAuth, eYear, eDoi, eSave);
      row.appendChild(editBox);

      const bindBox = el('div', 'evidence-form');
      bindBox.hidden = true;
      const bPurp = document.createElement('input'); bPurp.className = 'text-input text-input-sm'; bPurp.placeholder = STRINGS.refs.purposePlaceholder;
      const bQuote = document.createElement('input'); bQuote.className = 'text-input text-input-sm'; bQuote.placeholder = STRINGS.refs.quoteLabel;
      const bPage = document.createElement('input'); bPage.className = 'text-input text-input-sm'; bPage.placeholder = STRINGS.refs.pageLabel;
      const bSave = el('button', 'btn btn-primary btn-xs', STRINGS.refs.saveBtn); bSave.type = 'button';
      bSave.addEventListener('click', async () => {
        if (!bPurp.value.trim()) return;
        const prev = Array.isArray(r.bindings) ? r.bindings : [];
        await putRecord('ref', {
          ...r,
          bindings: [...prev, { purpose: bPurp.value.trim(), quote: bQuote.value.trim(), page: bPage.value.trim() }],
        });
        await onDataChanged();
      });
      bindBox.append(bPurp, bQuote, bPage, bSave);
      row.appendChild(bindBox);

      const delConfirm = el('div', 'evidence-form');
      delConfirm.hidden = true;
      const yesDel = el('button', 'btn btn-warn btn-xs', STRINGS.refs.confirmDeleteBtn); yesDel.type = 'button';
      const noDel = el('button', 'btn btn-secondary btn-xs', STRINGS.refs.cancelBtn); noDel.type = 'button';
      yesDel.addEventListener('click', async () => {
        await deleteRecord('ref', r.id);
        await onDataChanged();
      });
      noDel.addEventListener('click', () => { delConfirm.hidden = true; });
      const dRow = el('div', 'btn-row');
      dRow.append(yesDel, noDel);
      delConfirm.appendChild(dRow);
      row.appendChild(delConfirm);

      editBtn.addEventListener('click', () => { editBox.hidden = !editBox.hidden; bindBox.hidden = true; delConfirm.hidden = true; });
      bindBtn.addEventListener('click', () => { bindBox.hidden = !bindBox.hidden; editBox.hidden = true; delConfirm.hidden = true; });
      delBtn.addEventListener('click', () => { delConfirm.hidden = !delConfirm.hidden; editBox.hidden = true; bindBox.hidden = true; });

      list.appendChild(row);
    }
    libCard.appendChild(list);
  }
  wrap.appendChild(libCard);
  return wrap;
}

function renderReconcileTab({ refsList, rerender }) {
  const wrap = el('div', 'page-stack');
  const card = el('section', 'card');
  card.appendChild(el('h2', 'card-title-sm', STRINGS.refs.reconcileTitle));
  card.appendChild(el('label', 'field-label', STRINGS.refs.reconcileBodyLabel));

  const bodyTa = document.createElement('textarea');
  bodyTa.className = 'text-area';
  bodyTa.rows = 5;
  bodyTa.placeholder = STRINGS.refs.reconcileBodyPlaceholder;
  bodyTa.value = reconcileState.body;
  bodyTa.addEventListener('input', () => { reconcileState.body = bodyTa.value; });
  card.appendChild(bodyTa);

  card.appendChild(el('label', 'field-label', STRINGS.refs.reconcileSourceLabel));
  const purposes = new Set();
  for (const r of refsList) {
    if (Array.isArray(r.bindings)) for (const b of r.bindings) if (b && b.purpose) purposes.add(b.purpose);
  }
  const srcSel = document.createElement('select');
  srcSel.className = 'text-input text-input-sm';
  for (const [val, txt] of [
    ['all', STRINGS.refs.reconcileSrcAll],
    ['paste', STRINGS.refs.reconcileSrcPaste],
    ...[...purposes].map((p) => [`purpose:${p}`, `用途：${p}`]),
  ]) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = txt;
    if (val === reconcileState.source) opt.selected = true;
    srcSel.appendChild(opt);
  }
  srcSel.addEventListener('change', () => { reconcileState.source = srcSel.value; rerender(); });
  card.appendChild(srcSel);

  if (reconcileState.source === 'paste') {
    card.appendChild(el('label', 'field-label', STRINGS.refs.reconcileRefsLabel));
    const refsTa = document.createElement('textarea');
    refsTa.className = 'text-area';
    refsTa.rows = 4;
    refsTa.value = reconcileState.pastedRefs;
    refsTa.addEventListener('input', () => { reconcileState.pastedRefs = refsTa.value; });
    card.appendChild(refsTa);
  }

  const runBtn = el('button', 'btn btn-primary btn-compact', STRINGS.refs.reconcileRunBtn);
  runBtn.type = 'button';
  runBtn.addEventListener('click', () => {
    let targetRefs = refsList;
    if (reconcileState.source === 'paste') {
      targetRefs = parseBatchInput(reconcileState.pastedRefs);
    } else if (reconcileState.source.startsWith('purpose:')) {
      const p = reconcileState.source.slice('purpose:'.length);
      targetRefs = filterReferences(refsList, { purpose: p });
    }
    reconcileState.result = reconcileCitations(reconcileState.body, targetRefs);
    rerender();
  });
  card.appendChild(runBtn);
  wrap.appendChild(card);

  if (reconcileState.result) {
    const res = reconcileState.result;
    function renderGroup(title, items, fmt) {
      const c = el('section', 'card');
      c.appendChild(el('h3', 'section-label-tight', `${title}（${items.length}）`));
      if (items.length === 0) {
        c.appendChild(el('p', 'card-text-tight', STRINGS.refs.reconcileNone));
      } else {
        const ul = el('ul', 'bullet-list');
        for (const it of items) ul.appendChild(el('li', '', fmt(it)));
        c.appendChild(ul);
      }
      return c;
    }
    wrap.appendChild(renderGroup(STRINGS.refs.reconcileCitedNotListed, res.citedNotListed, (x) => `${x.label} — ${x.reason}`));
    wrap.appendChild(renderGroup(STRINGS.refs.reconcileListedNotCited, res.listedNotCited, (x) => `[${x.index}] ${x.label}`));
    wrap.appendChild(renderGroup(STRINGS.refs.reconcileSuspected, res.suspectedMismatch, (x) => `${x.cited} ↔ ${x.listed}（${x.reason}）`));
  }

  return wrap;
}

function renderExportTab({ refsList, rerender }) {
  const wrap = el('div', 'page-stack');
  const card = el('section', 'card');
  card.appendChild(el('h2', 'card-title-sm', STRINGS.refs.exportTitle));
  card.appendChild(el('label', 'field-label', STRINGS.refs.exportFormatLabel));

  const fmtSel = document.createElement('select');
  fmtSel.className = 'text-input text-input-sm';
  for (const [val, txt] of [
    ['gbt2025', 'GB/T 7714—2025（默认）'],
    ['gbt2015', 'GB/T 7714—2015'],
    ['bibtex', 'BibTeX'],
  ]) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = txt;
    if (val === exportState.format) opt.selected = true;
    fmtSel.appendChild(opt);
  }
  fmtSel.addEventListener('change', () => { exportState.format = fmtSel.value; });
  card.appendChild(fmtSel);

  const cbLabel = el('label', 'check-inline');
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = exportState.includeUnverified;
  cbLabel.appendChild(cb);
  cbLabel.appendChild(el('span', '', STRINGS.refs.exportIncludeUnverified));
  card.appendChild(cbLabel);

  const confirmBox = el('div', 'preview-box');
  confirmBox.hidden = true;
  confirmBox.appendChild(el('p', 'preview-title', STRINGS.refs.exportConfirmUnverifiedTitle));
  confirmBox.appendChild(el('p', 'preview-warn', STRINGS.refs.exportConfirmUnverifiedDesc));
  const cRow = el('div', 'btn-row');
  const cYes = el('button', 'btn btn-warn btn-xs', STRINGS.refs.exportConfirmBtn); cYes.type = 'button';
  const cNo = el('button', 'btn btn-secondary btn-xs', STRINGS.refs.cancelBtn); cNo.type = 'button';
  cYes.addEventListener('click', () => {
    exportState.includeUnverified = true;
    exportState.confirmedUnverified = true;
    confirmBox.hidden = true;
  });
  cNo.addEventListener('click', () => {
    exportState.includeUnverified = false;
    exportState.confirmedUnverified = false;
    cb.checked = false;
    confirmBox.hidden = true;
  });
  cRow.append(cYes, cNo);
  confirmBox.appendChild(cRow);
  card.appendChild(confirmBox);

  cb.addEventListener('change', () => {
    if (cb.checked) {
      exportState.includeUnverified = false;
      exportState.confirmedUnverified = false;
      confirmBox.hidden = false;
    } else {
      exportState.includeUnverified = false;
      exportState.confirmedUnverified = false;
      confirmBox.hidden = true;
    }
  });

  const runBtn = el('button', 'btn btn-primary btn-compact', STRINGS.refs.exportRunBtn);
  runBtn.type = 'button';
  runBtn.addEventListener('click', () => {
    const out = exportReferences(refsList, exportState.format, {
      includeUnverified: exportState.includeUnverified && exportState.confirmedUnverified,
    });
    exportState.output = out.text;
    rerender();
  });
  card.appendChild(runBtn);

  if (exportState.output) {
    const outTa = document.createElement('textarea');
    outTa.className = 'text-area';
    outTa.rows = 8;
    outTa.readOnly = true;
    outTa.value = exportState.output;
    card.appendChild(outTa);

    const copyBtn = el('button', 'btn btn-secondary btn-compact', STRINGS.refs.exportCopyBtn);
    copyBtn.type = 'button';
    const hint = el('p', 'inline-ok');
    hint.hidden = true;
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(exportState.output);
        hint.textContent = STRINGS.refs.copiedHint;
        hint.className = 'inline-ok';
      } catch {
        hint.textContent = STRINGS.refs.copyFailedHint;
        hint.className = 'inline-error';
      }
      hint.hidden = false;
    });
    card.appendChild(copyBtn);
    card.appendChild(hint);
  } else if (refsList.length > 0 && exportState.output === '') {
    card.appendChild(el('p', 'card-hint', STRINGS.refs.exportEmpty));
  }

  wrap.appendChild(card);
  return wrap;
}

export function renderRefsPage({ snapshot, onDataChanged }) {
  const wrap = el('div', 'page-stack');
  const refsList = Array.isArray(snapshot && snapshot.ref) ? snapshot.ref : [];

  const tabBar = el('div', 'subtab-bar-5');
  const tabs = [
    ['single', STRINGS.refs.subTabs.single],
    ['batch', STRINGS.refs.subTabs.batch],
    ['library', STRINGS.refs.subTabs.library],
    ['reconcile', STRINGS.refs.subTabs.reconcile],
    ['export', STRINGS.refs.subTabs.export],
  ];

  const host = el('div', 'page-stack');
  const rerender = () => {
    host.replaceChildren();
    if (activeSubTab === 'batch') {
      host.appendChild(renderBatchTab({ onDataChanged, rerender }));
    } else if (activeSubTab === 'library') {
      host.appendChild(renderLibraryTab({ refsList, onDataChanged, rerender }));
    } else if (activeSubTab === 'reconcile') {
      host.appendChild(renderReconcileTab({ refsList, rerender }));
    } else if (activeSubTab === 'export') {
      host.appendChild(renderExportTab({ refsList, rerender }));
    } else {
      host.appendChild(renderSingleTab({ refsList, onDataChanged }));
    }
    tabBar.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.sub === activeSubTab);
    });
  };

  for (const [id, label] of tabs) {
    const b = el('button', id === activeSubTab ? 'subtab-btn is-active' : 'subtab-btn', label);
    b.type = 'button';
    b.dataset.sub = id;
    b.addEventListener('click', () => {
      activeSubTab = id;
      rerender();
    });
    tabBar.appendChild(b);
  }

  wrap.appendChild(tabBar);
  wrap.appendChild(host);
  rerender();
  return wrap;
}
