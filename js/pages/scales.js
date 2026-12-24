import {
  SCALE_FIELD_KEYS,
  SCALE_FIELD_LABELS,
  addScaleItem,
  createCustomScaleFromSearch,
  mergePresetScales,
  removeScaleItem,
  summarizeScaleVerification,
} from '../core/scales.js';
import { PRESET_SCALES } from '../data/preset_scales.js';
import { buildCnkiTitleUrl } from '../core/cnki.js';
import { verifySingleReference } from '../core/verify_client.js';
import { deleteRecord, getSecret, putRecord } from '../store.js';
import { STRINGS } from '../strings.js';

let currentSubTab = 'library';
let expandedId = '';
let editingField = null; // { cardId, key }
let searchResultState = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makeBadge(status) {
  const isOk = status === '已核实';
  const span = el('span', `badge ${isOk ? 'badge-ok' : 'badge-warn'}`, status);
  return span;
}

function renderSubTabBar(onSwitch) {
  const bar = el('div', 'subtab-bar');
  const tabs = [
    { key: 'library', label: STRINGS.scales.tabLibrary },
    { key: 'search', label: STRINGS.scales.tabSearch },
  ];
  for (const t of tabs) {
    const btn = el('button', `subtab-btn ${currentSubTab === t.key ? 'is-active' : ''}`, t.label);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      currentSubTab = t.key;
      onSwitch();
    });
    bar.appendChild(btn);
  }
  return bar;
}

function renderFieldRow(card, key, onDataChanged, reRender) {
  const S = STRINGS.scales;
  const field = (card.fields && card.fields[key]) || { value: '待核实', status: '待核实', sourceUrl: '' };
  const row = el('div', 'scale-field-row');
  row.style.borderTop = '1px solid #eceef2';
  row.style.padding = '10px 0';

  const top = el('div', 'row-between');
  const label = el('strong', '', SCALE_FIELD_LABELS[key] || key);
  label.style.fontSize = '13px';
  const badge = makeBadge(field.status);
  top.appendChild(label);
  top.appendChild(badge);
  row.appendChild(top);

  const isEditing = editingField && editingField.cardId === card.id && editingField.key === key;
  if (isEditing) {
    const valueInput = el('textarea', 'input');
    valueInput.rows = 2;
    valueInput.value = field.value || '';
    valueInput.style.marginTop = '6px';

    const statusSelect = el('select', 'input');
    statusSelect.style.marginTop = '6px';
    const optPending = el('option', '', S.statusPending);
    optPending.value = '待核实';
    const optVerified = el('option', '', S.statusVerified);
    optVerified.value = '已核实';
    statusSelect.appendChild(optPending);
    statusSelect.appendChild(optVerified);
    statusSelect.value = field.status || '待核实';

    const urlInput = el('input', 'input');
    urlInput.type = 'url';
    urlInput.placeholder = S.sourceUrlPlaceholder;
    urlInput.value = field.sourceUrl || '';
    urlInput.style.marginTop = '6px';

    const msgEl = el('p', 'field-hint', '');
    msgEl.style.color = '#c0392b';

    const btnRow = el('div', 'btn-row');
    btnRow.style.marginTop = '8px';
    const saveBtn = el('button', 'btn btn-primary btn-sm', S.saveBtn);
    saveBtn.type = 'button';
    const cancelBtn = el('button', 'btn btn-secondary btn-sm', S.cancelBtn);
    cancelBtn.type = 'button';

    saveBtn.addEventListener('click', async () => {
      const nextStatus = statusSelect.value;
      const nextUrl = urlInput.value.trim();
      const nextVal = valueInput.value.trim() || '待核实';
      if (nextStatus === '已核实' && !nextUrl) {
        msgEl.textContent = S.needSourceUrlMsg;
        return;
      }
      const nextCard = {
        ...card,
        fields: {
          ...card.fields,
          [key]: {
            value: nextVal,
            status: nextStatus,
            sourceUrl: nextUrl,
          },
        },
      };
      await putRecord('scale', nextCard);
      editingField = null;
      await onDataChanged();
    });

    cancelBtn.addEventListener('click', () => {
      editingField = null;
      reRender();
    });

    btnRow.appendChild(saveBtn);
    btnRow.appendChild(cancelBtn);
    row.appendChild(valueInput);
    row.appendChild(statusSelect);
    row.appendChild(urlInput);
    row.appendChild(msgEl);
    row.appendChild(btnRow);
  } else {
    const valP = el('p', 'card-text', field.value || '待核实');
    valP.style.marginTop = '4px';
    valP.style.marginBottom = '4px';
    row.appendChild(valP);

    if (field.sourceUrl) {
      const link = el('a', 'link-inline', field.sourceUrl);
      link.href = field.sourceUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.style.display = 'inline-block';
      link.style.fontSize = '12px';
      link.style.wordBreak = 'break-all';
      row.appendChild(link);
    }

    const editBtn = el('button', 'btn btn-link btn-sm', S.editFieldBtn);
    editBtn.type = 'button';
    editBtn.style.marginTop = '4px';
    editBtn.style.paddingLeft = '0';
    editBtn.addEventListener('click', () => {
      editingField = { cardId: card.id, key };
      reRender();
    });
    row.appendChild(editBtn);
  }

  return row;
}

function renderItemsSection(card, onDataChanged) {
  const S = STRINGS.scales;
  const box = el('div', 'scale-items-box');
  box.style.marginTop = '12px';
  box.style.padding = '10px';
  box.style.background = '#f7f8fa';
  box.style.borderRadius = '8px';

  const title = el('strong', '', S.itemsSectionTitle);
  title.style.fontSize = '14px';
  const hint = el('p', 'field-hint', S.itemsEmptyHint);
  hint.style.marginTop = '4px';
  box.appendChild(title);
  box.appendChild(hint);

  const items = Array.isArray(card.items) ? card.items : [];
  if (items.length === 0) {
    box.appendChild(el('p', 'field-hint', S.itemsEmptyCount));
  } else {
    const list = el('ol', '');
    list.style.paddingLeft = '20px';
    list.style.margin = '8px 0';
    for (const item of items) {
      const li = el('li', '');
      li.style.marginBottom = '6px';
      const txt = el('span', '', item.text);
      const delBtn = el('button', 'btn btn-link btn-sm', S.deleteItemBtn);
      delBtn.type = 'button';
      delBtn.style.marginLeft = '8px';
      delBtn.style.color = '#c0392b';
      delBtn.addEventListener('click', async () => {
        const updated = removeScaleItem(card, item.id);
        await putRecord('scale', updated);
        await onDataChanged();
      });
      li.appendChild(txt);
      li.appendChild(delBtn);
      list.appendChild(li);
    }
    box.appendChild(list);
  }

  const input = el('textarea', 'input');
  input.rows = 2;
  input.placeholder = S.itemInputPlaceholder;
  input.style.marginTop = '8px';

  const addBtn = el('button', 'btn btn-secondary btn-sm', S.addItemBtn);
  addBtn.type = 'button';
  addBtn.style.marginTop = '6px';
  addBtn.addEventListener('click', async () => {
    const text = input.value.trim();
    if (!text) return;
    const updated = addScaleItem(card, text);
    await putRecord('scale', updated);
    await onDataChanged();
  });

  box.appendChild(input);
  box.appendChild(addBtn);
  return box;
}

function renderScaleCard(card, onDataChanged, reRender) {
  const S = STRINGS.scales;
  const stats = summarizeScaleVerification(card);
  const isOpen = expandedId === card.id;

  const sec = el('section', 'card');
  const header = el('div', 'row-between');
  header.style.cursor = 'pointer';
  const left = el('div', '');
  const title = el('h3', 'card-title', card.name);
  title.style.marginBottom = '4px';
  const meta = el(
    'p',
    'field-hint',
    `${card.category || S.customCategory} · ${S.fieldSummaryPrefix}${stats.verifiedCount}/${stats.total}`
  );
  left.appendChild(title);
  left.appendChild(meta);

  const toggleBtn = el('button', 'btn btn-secondary btn-sm', isOpen ? S.collapseBtn : S.expandBtn);
  toggleBtn.type = 'button';
  toggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    expandedId = isOpen ? '' : card.id;
    editingField = null;
    reRender();
  });

  header.addEventListener('click', () => {
    expandedId = isOpen ? '' : card.id;
    editingField = null;
    reRender();
  });

  header.appendChild(left);
  header.appendChild(toggleBtn);
  sec.appendChild(header);

  if (isOpen) {
    const fieldsWrap = el('div', '');
    fieldsWrap.style.marginTop = '8px';
    for (const key of SCALE_FIELD_KEYS) {
      fieldsWrap.appendChild(renderFieldRow(card, key, onDataChanged, reRender));
    }
    sec.appendChild(fieldsWrap);
    sec.appendChild(renderItemsSection(card, onDataChanged));

    if (!card.isPreset) {
      const delWrap = el('div', '');
      delWrap.style.marginTop = '12px';
      const delCardBtn = el('button', 'btn btn-secondary btn-sm', S.deleteCardBtn);
      delCardBtn.type = 'button';
      delCardBtn.style.color = '#c0392b';
      delCardBtn.addEventListener('click', async () => {
        await deleteRecord('scale', card.id);
        expandedId = '';
        await onDataChanged();
      });
      delWrap.appendChild(delCardBtn);
      sec.appendChild(delWrap);
    }
  }

  return sec;
}

function renderSearchTab(onDataChanged, reRender) {
  const S = STRINGS.scales;
  const wrap = el('div', '');
  const card = el('section', 'card');
  card.appendChild(el('h2', 'card-title', S.searchTitle));
  card.appendChild(el('p', 'field-hint', S.searchDesc));

  const input = el('input', 'input');
  input.type = 'text';
  input.placeholder = S.searchPlaceholder;
  input.style.marginTop = '8px';
  if (searchResultState && searchResultState.query) {
    input.value = searchResultState.query;
  }

  const btnRow = el('div', 'btn-row');
  btnRow.style.marginTop = '10px';
  const searchBtn = el('button', 'btn btn-primary', S.searchBtn);
  searchBtn.type = 'button';
  const cnkiLink = el('a', 'btn btn-secondary', S.openCnkiBtn);
  cnkiLink.target = '_blank';
  cnkiLink.rel = 'noopener noreferrer';
  cnkiLink.href = buildCnkiTitleUrl(input.value.trim() || '量表');
  btnRow.appendChild(searchBtn);
  btnRow.appendChild(cnkiLink);

  input.addEventListener('input', () => {
    cnkiLink.href = buildCnkiTitleUrl(input.value.trim() || '量表');
  });

  const statusP = el('p', 'field-hint', '');
  statusP.style.marginTop = '8px';

  searchBtn.addEventListener('click', async () => {
    const q = input.value.trim();
    if (!q) {
      statusP.textContent = S.searchEmptyMsg;
      return;
    }
    searchBtn.disabled = true;
    statusP.textContent = S.searchingMsg;
    try {
      const keyRec = await getSecret('openalex_key').catch(() => null);
      const openAlexKey = keyRec && keyRec.value ? keyRec.value : '';
      const res = await verifySingleReference(q, { openAlexKey });
      searchResultState = { query: q, res };
    } catch (err) {
      searchResultState = { query: q, error: (err && err.message) || S.searchFailMsg };
    } finally {
      searchBtn.disabled = false;
      reRender();
    }
  });

  card.appendChild(input);
  card.appendChild(btnRow);
  card.appendChild(statusP);
  wrap.appendChild(card);

  if (searchResultState) {
    const resCard = el('section', 'card');
    if (searchResultState.error) {
      resCard.appendChild(el('p', 'card-text', searchResultState.error));
    } else {
      const r = searchResultState.res || {};
      const rec = r.matchedRecord || null;
      if (rec) {
        resCard.appendChild(el('h3', 'card-title', rec.title || searchResultState.query));
        const metaText = [rec.authors, rec.year, rec.journal, rec.doi ? `DOI: ${rec.doi}` : '']
          .filter(Boolean)
          .join(' · ');
        if (metaText) resCard.appendChild(el('p', 'card-text', metaText));
        if (rec.url) {
          const a = el('a', 'link-inline', S.viewRecordLink);
          a.href = rec.url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          resCard.appendChild(a);
        }
      } else {
        resCard.appendChild(el('h3', 'card-title', searchResultState.query));
        resCard.appendChild(el('p', 'card-text', r.summary || S.noExactMatchMsg));
      }

      const addBtn = el('button', 'btn btn-primary btn-sm', S.addNewScaleBtn);
      addBtn.type = 'button';
      addBtn.style.marginTop = '10px';
      addBtn.addEventListener('click', async () => {
        const newCard = createCustomScaleFromSearch(searchResultState.query, rec);
        await putRecord('scale', newCard);
        expandedId = newCard.id;
        currentSubTab = 'library';
        searchResultState = null;
        await onDataChanged();
      });
      resCard.appendChild(addBtn);
    }
    wrap.appendChild(resCard);
  }

  return wrap;
}

export function renderScalesPage({ snapshot, onDataChanged }) {
  const S = STRINGS.scales;
  const container = el('div', 'page-stack');

  const rerenderLocal = () => {
    const fresh = renderScalesPage({ snapshot, onDataChanged });
    container.replaceWith(fresh);
  };

  container.appendChild(renderSubTabBar(rerenderLocal));

  if (currentSubTab === 'search') {
    container.appendChild(renderSearchTab(onDataChanged, rerenderLocal));
    return container;
  }

  const intro = el('section', 'card');
  intro.appendChild(el('h2', 'card-title', S.title));
  intro.appendChild(el('p', 'field-hint', S.intro));
  container.appendChild(intro);

  const savedScales = (snapshot && Array.isArray(snapshot.scale) && snapshot.scale) || [];
  const allScales = mergePresetScales(savedScales, PRESET_SCALES);

  for (const card of allScales) {
    container.appendChild(renderScaleCard(card, onDataChanged, rerenderLocal));
  }

  return container;
}
