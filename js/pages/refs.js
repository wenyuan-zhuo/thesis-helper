import { verifySingleReference } from '../core/verify_client.js';
import { CNKI_HOME_URL } from '../core/cnki.js';
import { VERDICT_LABELS } from '../core/match.js';
import { normalizeDoi, normalizeTitle } from '../core/merge.js';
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
    case 'preprint':
    case 'doi_confirm':
    case 'manual_zh':
    case 'insufficient':
    case 'service_error':
    default:
      return 'status-pill status-pending';
  }
}

function todayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function renderPlaceholderPage(titleText) {
  const card = document.createElement('section');
  card.className = 'card card-placeholder';
  card.appendChild(el('span', 'pill', titleText));
  card.appendChild(el('h2', 'card-title', STRINGS.underConstruction.title));
  card.appendChild(el('p', 'card-text', STRINGS.underConstruction.desc));
  return card;
}

let lastVerifyResult = null;
let lastQueryText = '';

export function renderRefsPage({ snapshot, onDataChanged }) {
  const wrap = el('div', 'page-stack');
  const refsList = Array.isArray(snapshot && snapshot.ref) ? snapshot.ref : [];

  // 1. 查一条卡片
  const checkCard = el('section', 'card');
  checkCard.appendChild(el('h2', 'card-title', STRINGS.refs.checkTitle));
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

  function renderResultCard(res) {
    resultHost.replaceChildren();
    if (!res) return;

    const comp = res.comparison;
    const found = res.found;
    const box = el('div', 'verify-result');

    const head = el('div', 'badge-row');
    head.appendChild(el('span', verdictPillClass(comp.verdict), comp.verdictLabel));
    if (Array.isArray(comp.tags)) {
      for (const tag of comp.tags) {
        head.appendChild(el('span', 'pill-warn', tag));
      }
    }
    if (found && found.source) {
      head.appendChild(el('span', 'pill-soft', found.source));
    }
    box.appendChild(head);

    if (res.quotaWarning) {
      box.appendChild(el('p', 'inline-error', res.quotaWarning));
    }

    if (comp.retractionNote) {
      box.appendChild(
        el('p', 'card-meta', `${STRINGS.refs.retractionLabel}${comp.retractionNote}`)
      );
    }

    if (comp.note) {
      box.appendChild(el('p', 'card-text-tight', comp.note));
    }

    // 逐字段对照表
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

    // 没查到时列常见原因
    if (comp.verdict === 'not_found') {
      box.appendChild(el('h3', 'section-label', STRINGS.refs.notFoundReasonsTitle));
      const ul = el('ul', 'bullet-list');
      for (const reason of STRINGS.refs.notFoundReasons) {
        ul.appendChild(el('li', '', reason));
      }
      box.appendChild(ul);
    }

    const opFeedback = el('p', 'inline-ok');
    opFeedback.hidden = true;

    // 按钮区：记录链接、确认就是这篇、加入文献库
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

    // 中文题名：知网链接、复制题名、三个人工章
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

      // 人工章
      box.appendChild(el('h3', 'section-label', STRINGS.refs.manualStampTitle));
      const stampRow = el('div', 'btn-row');
      const stamps = [
        { key: 'ok', label: STRINGS.refs.stampOk, verified: true, cls: 'btn btn-primary btn-xs' },
        { key: 'mismatch', label: STRINGS.refs.stampMismatch, verified: false, cls: 'btn btn-warn btn-xs' },
        { key: 'not_found', label: STRINGS.refs.stampNotFound, verified: false, cls: 'btn btn-secondary btn-xs' },
      ];
      for (const st of stamps) {
        const sBtn = el('button', st.cls, st.label);
        sBtn.type = 'button';
        sBtn.addEventListener('click', async () => {
          const dStr = todayIso();
          res.manualStamp = {
            label: st.label,
            date: dStr,
            link: res.cnkiLinks.titleUrl,
            verified: st.verified,
          };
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

    // 非中文可加入文献库（不含信息太少/服务没连上）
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

    if (dup && !override.manualLabel) {
      return false;
    }

    const recordId = dup ? dup.id : `ref-${Date.now()}`;
    const verdict = override.manualLabel ? override.manualLabel : res.comparison.verdictLabel;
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
      url: override.manualLink || (found && found.url) || '',
      verdict,
      verified,
      checkedDate: override.manualDate || todayIso(),
    });
    await onDataChanged();
    return true;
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

  if (lastVerifyResult) {
    renderResultCard(lastVerifyResult);
  }

  // 2. 我的文献库
  const libCard = el('section', 'card');
  libCard.appendChild(el('h2', 'card-title-sm', `${STRINGS.refs.libTitle}（${refsList.length}）`));
  if (refsList.length === 0) {
    libCard.appendChild(el('p', 'card-text-tight', STRINGS.refs.libEmpty));
  } else {
    const list = el('div', 'check-list');
    for (const r of refsList) {
      const row = el('div', r.verified ? 'check-item is-done' : 'check-item');
      const top = el('div', 'check-top');
      const info = el('div', 'check-info');
      info.appendChild(el('div', 'check-title', r.title || r.doi || r.id));
      const metaParts = [r.authors, r.year, r.journal, r.doi].filter(Boolean);
      if (metaParts.length > 0) {
        info.appendChild(el('div', 'check-meta', metaParts.join(' · ')));
      }
      const badges = el('div', 'badge-row');
      badges.appendChild(
        el(
          'span',
          r.verified ? 'status-pill status-ok' : 'status-pill status-pending',
          r.verdict || (r.verified ? STRINGS.refs.verifiedTag : STRINGS.refs.pendingTag)
        )
      );
      if (r.checkedDate) {
        badges.appendChild(
          el('span', 'pill-soft', `${STRINGS.refs.stampDatePrefix}${r.checkedDate}`)
        );
      }
      info.appendChild(badges);
      top.appendChild(info);

      const delBtn = el('button', 'btn btn-secondary btn-xs', STRINGS.refs.deleteRefBtn);
      delBtn.type = 'button';
      delBtn.addEventListener('click', async () => {
        await deleteRecord('ref', r.id);
        await onDataChanged();
      });
      top.appendChild(delBtn);
      row.appendChild(top);

      if (r.url) {
        const link = el('a', 'btn-link-small', STRINGS.refs.openRecordBtn);
        link.href = r.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        row.appendChild(link);
      }

      list.appendChild(row);
    }
    libCard.appendChild(list);
  }
  wrap.appendChild(libCard);

  return wrap;
}
