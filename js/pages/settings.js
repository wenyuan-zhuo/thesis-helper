import { BACKUP_STORES, FILE_KIND_BACKUP } from '../core/schema.js';
import {
  formatBackupFilename,
  parseImportText,
  serializeBackup,
} from '../core/backup.js';
import { isReachableStatus } from '../core/env.js';
import {
  exportSnapshot,
  importPackMerge,
  markBackupDone,
  deleteSecret,
  getSecret,
  putRecord,
  putSecret,
  replaceWithBackup,
} from '../store.js';
import { STRINGS } from '../strings.js';
import { DEFAULT_DEEPSEEK_MODEL, fetchDeepSeekBalance, fetchDeepSeekModels } from '../core/ai_client.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function formatShortDate(iso) {
  if (!iso) return STRINGS.meta.lastBackupNever;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return STRINGS.meta.lastBackupNever;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${STRINGS.meta.lastBackupPrefix}${y}-${m}-${day}`;
}

async function checkEndpoint(url, { allowAuthError = false, timeoutMs = 10000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      signal: controller.signal,
    });
    return isReachableStatus(res.status, allowAuthError);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function renderSettingsPage({ counts, metaState, snapshot, onDataChanged }) {
  const wrap = el('div', 'page-stack');

  // 1. 备份与导入
  const backupCard = el('section', 'card');
  backupCard.appendChild(el('h2', 'card-title', STRINGS.settings.backupSectionTitle));
  backupCard.appendChild(
    el('p', 'card-meta', formatShortDate(metaState && metaState.lastBackupAt))
  );

  const btnRow = el('div', 'btn-row');
  const exportBtn = el('button', 'btn btn-primary', STRINGS.settings.exportBtn);
  exportBtn.type = 'button';

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.txt,text/plain';
  fileInput.className = 'file-input-overlay';

  // 用 label 包住文件框：微信等内置浏览器对脚本触发的隐藏文件框经常没反应，
  // 直接点 label 是原生行为，各浏览器都能打开文件选择。
  const importBtn = el('label', 'btn btn-secondary btn-file', STRINGS.settings.importBtn);
  importBtn.appendChild(fileInput);

  btnRow.appendChild(exportBtn);
  btnRow.appendChild(importBtn);
  backupCard.appendChild(btnRow);

  backupCard.appendChild(el('p', 'card-hint', STRINGS.settings.exportHint));
  backupCard.appendChild(el('p', 'card-hint', STRINGS.settings.importHint));

  const feedbackBox = el('div', 'feedback-box');
  feedbackBox.hidden = true;
  backupCard.appendChild(feedbackBox);

  const previewBox = el('div', 'preview-box');
  previewBox.hidden = true;
  backupCard.appendChild(previewBox);

  function showFeedback(text, kind = 'info') {
    feedbackBox.hidden = false;
    feedbackBox.className = `feedback-box feedback-${kind}`;
    feedbackBox.textContent = text;
  }

  function clearPreview() {
    previewBox.hidden = true;
    previewBox.replaceChildren();
  }

  exportBtn.addEventListener('click', async () => {
    clearPreview();
    exportBtn.disabled = true;
    try {
      const snap = await exportSnapshot();
      const now = new Date();
      const filename = formatBackupFilename(now);
      const text = serializeBackup(snap, now);
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const file = new File([blob], filename, { type: 'text/plain;charset=utf-8' });

      let shared = false;
      if (
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        try {
          await navigator.share({ files: [file], title: filename });
          shared = true;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }

      if (shared) {
        await markBackupDone(now);
        showFeedback(STRINGS.settings.exportShared, 'success');
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        await markBackupDone(now);
        showFeedback(STRINGS.settings.exportDownloaded, 'success');
      }

      await onDataChanged();
    } catch {
      showFeedback(STRINGS.settings.exportFailed, 'error');
    } finally {
      exportBtn.disabled = false;
    }
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    showFeedback(STRINGS.settings.importReading, 'info');
    let text;
    try {
      text = await file.text();
    } catch {
      showFeedback(STRINGS.errors.readFileFailed, 'error');
      return;
    }
    await handleImportText(text);
  });

  async function handleImportText(text) {
    clearPreview();

    const parsed = parseImportText(text);
    if (!parsed.ok) {
      if (parsed.errorCode === 'unsupported_version') {
        showFeedback(STRINGS.errors.versionUnsupported, 'error');
      } else {
        showFeedback(STRINGS.errors.fileTooInvalid, 'error');
      }
      return;
    }

    if (parsed.kind === FILE_KIND_BACKUP) {
      feedbackBox.hidden = true;
      previewBox.hidden = false;
      previewBox.appendChild(
        el('h3', 'preview-title', STRINGS.settings.importBackupPreviewTitle)
      );
      previewBox.appendChild(
        el('p', 'preview-warn', STRINGS.settings.importBackupPreviewWarn)
      );

      const list = el('ul', 'count-list');
      for (const storeName of BACKUP_STORES) {
        const row = el('li', 'count-row');
        row.appendChild(el('span', 'count-name', STRINGS.stores[storeName] || storeName));
        row.appendChild(el('span', 'count-val', String(parsed.counts[storeName] || 0)));
        list.appendChild(row);
      }
      previewBox.appendChild(list);

      const actions = el('div', 'btn-row');
      const confirmBtn = el('button', 'btn btn-warn', STRINGS.settings.importConfirmOverwrite);
      confirmBtn.type = 'button';
      const cancelBtn = el('button', 'btn btn-secondary', STRINGS.settings.importCancel);
      cancelBtn.type = 'button';

      cancelBtn.addEventListener('click', () => clearPreview());
      confirmBtn.addEventListener('click', async () => {
        confirmBtn.disabled = true;
        cancelBtn.disabled = true;
        try {
          await replaceWithBackup(parsed.data);
          clearPreview();
          showFeedback(STRINGS.settings.importBackupSuccess, 'success');
          await onDataChanged();
        } catch (err) {
          showFeedback((err && err.message) || STRINGS.errors.saveFailed, 'error');
          confirmBtn.disabled = false;
          cancelBtn.disabled = false;
        }
      });

      actions.appendChild(confirmBtn);
      actions.appendChild(cancelBtn);
      previewBox.appendChild(actions);
      return;
    }

    try {
      const result = await importPackMerge(parsed.data);
      const summary =
        result.totalAdded === 0
          ? STRINGS.settings.importZeroAdded
          : `${STRINGS.settings.importPackSuccess} ${STRINGS.settings.importPackSummaryPrefix}${result.totalAdded} 条，${STRINGS.settings.importPackSkipPrefix}${result.totalSkipped} 条`;
      showFeedback(summary, 'success');
      await onDataChanged();
    } catch (err) {
      showFeedback((err && err.message) || STRINGS.errors.saveFailed, 'error');
    }
  }

  // 兜底：选文件没反应时，可把资料包内容粘贴进来导入
  const pasteToggle = el('button', 'btn btn-secondary', '选文件没反应？点这里粘贴导入');
  pasteToggle.type = 'button';
  const pasteBox = el('div', 'paste-box');
  pasteBox.hidden = true;
  const pasteArea = document.createElement('textarea');
  pasteArea.className = 'paste-area';
  pasteArea.rows = 4;
  pasteArea.placeholder = '打开资料包.txt，全选复制，粘贴到这里';
  const pasteBtn = el('button', 'btn btn-primary', '粘贴好了，导入');
  pasteBtn.type = 'button';
  pasteToggle.addEventListener('click', () => { pasteBox.hidden = !pasteBox.hidden; });
  pasteBtn.addEventListener('click', async () => {
    const text = pasteArea.value.trim();
    if (!text) { showFeedback('还没粘贴内容', 'error'); return; }
    await handleImportText(text);
  });
  pasteBox.appendChild(pasteArea);
  pasteBox.appendChild(pasteBtn);
  backupCard.appendChild(pasteToggle);
  backupCard.appendChild(pasteBox);

  wrap.appendChild(backupCard);

  // 2. 日期设置（待确认日期可改）
  const datesCard = el('section', 'card');
  datesCard.appendChild(el('h2', 'card-title', STRINGS.settings.datesSectionTitle));
  datesCard.appendChild(el('p', 'card-hint', STRINGS.settings.datesSectionDesc));

  const metaList = Array.isArray(snapshot && snapshot.meta) ? snapshot.meta : [];
  const datesMeta = metaList.find((m) => m && m.id === 'dates') || {
    id: 'dates',
    defenseDate: '',
    defenseDateStatus: '待确认',
  };
  const items = Array.isArray(snapshot && snapshot.item) ? [...snapshot.item] : [];
  items.sort((a, b) => String(a.id || '').localeCompare(String(b.id || ''), 'zh-CN', { numeric: true }));

  if (!datesMeta.defenseDate && items.length === 0) {
    datesCard.appendChild(el('p', 'card-text-tight', STRINGS.settings.noDatesYet));
  } else {
    const defRow = el('div', 'date-edit-row');
    const defLabelWrap = el('div', 'date-edit-label');
    defLabelWrap.appendChild(el('span', '', STRINGS.settings.defenseDateLabel));
    defLabelWrap.appendChild(
      el(
        'span',
        datesMeta.defenseDateStatus === '已确认' ? 'pill-ok-sm' : 'pill-warn',
        datesMeta.defenseDateStatus === '已确认'
          ? STRINGS.settings.dateStatusConfirmed
          : STRINGS.settings.dateStatusPending
      )
    );
    const defInput = document.createElement('input');
    defInput.type = 'date';
    defInput.className = 'text-input date-input-sm';
    defInput.value = datesMeta.defenseDate || '';
    defRow.appendChild(defLabelWrap);
    defRow.appendChild(defInput);
    datesCard.appendChild(defRow);

    const defSaveHint = el('p', 'inline-ok');
    defSaveHint.hidden = true;
    const defSaveBtn = el('button', 'btn btn-secondary btn-compact', STRINGS.settings.saveDatesBtn);
    defSaveBtn.type = 'button';
    defSaveBtn.addEventListener('click', async () => {
      await putRecord('meta', {
        ...datesMeta,
        id: 'dates',
        defenseDate: defInput.value,
        defenseDateStatus: defInput.value ? '已确认' : '待确认',
      });
      defSaveHint.textContent = STRINGS.settings.datesSaved;
      defSaveHint.hidden = false;
      await onDataChanged();
    });
    datesCard.appendChild(defSaveBtn);
    datesCard.appendChild(defSaveHint);

    if (items.length > 0) {
      const details = document.createElement('details');
      details.className = 'dates-details';
      const summary = el('summary', 'dates-summary', STRINGS.settings.itemDueDatesTitle);
      details.appendChild(summary);

      const list = el('div', 'date-items-list');
      for (const it of items) {
        const row = el('div', 'date-edit-row');
        const labelWrap = el('div', 'date-edit-label');
        labelWrap.appendChild(el('span', 'date-item-name', `${it.id} ${it.title || ''}`));
        labelWrap.appendChild(
          el(
            'span',
            it.dateStatus === '已确认' ? 'pill-ok-sm' : 'pill-warn',
            it.dateStatus === '已确认'
              ? STRINGS.settings.dateStatusConfirmed
              : STRINGS.settings.dateStatusPending
          )
        );
        const inp = document.createElement('input');
        inp.type = 'date';
        inp.className = 'text-input date-input-sm';
        inp.value = it.dueDate || '';
        inp.addEventListener('change', async () => {
          await putRecord('item', {
            ...it,
            dueDate: inp.value,
            dateStatus: inp.value ? '已确认' : '待确认',
          });
          await onDataChanged();
        });
        row.appendChild(labelWrap);
        row.appendChild(inp);
        list.appendChild(row);
      }
      details.appendChild(list);
      datesCard.appendChild(details);
    }
  }
  wrap.appendChild(datesCard);


  // 2.5 可选钥匙（不进备份）
  const keyCard = el('section', 'card');
  keyCard.appendChild(el('h2', 'card-title', STRINGS.settings.keysSectionTitle));
  keyCard.appendChild(el('label', 'field-label', STRINGS.settings.openAlexKeyLabel));
  const oaKeyInput = document.createElement('input');
  oaKeyInput.type = 'password';
  oaKeyInput.className = 'text-input';
  oaKeyInput.autocomplete = 'off';
  oaKeyInput.placeholder = STRINGS.settings.openAlexKeyPlaceholder;
  keyCard.appendChild(oaKeyInput);
  keyCard.appendChild(el('p', 'card-hint', STRINGS.settings.openAlexKeyHint));

  const keyHint = el('p', 'inline-ok');
  keyHint.hidden = true;
  const keyRow = el('div', 'btn-row');
  const saveKeyBtn = el('button', 'btn btn-secondary btn-compact', STRINGS.settings.saveKeyBtn);
  saveKeyBtn.type = 'button';
  const clearKeyBtn = el('button', 'btn btn-secondary btn-compact', STRINGS.settings.clearKeyBtn);
  clearKeyBtn.type = 'button';
  keyRow.appendChild(saveKeyBtn);
  keyRow.appendChild(clearKeyBtn);
  keyCard.appendChild(keyRow);
  keyCard.appendChild(keyHint);

  getSecret('openalex_key').then((val) => {
    if (val) oaKeyInput.value = val;
  }).catch(() => {});

  saveKeyBtn.addEventListener('click', async () => {
    await putSecret('openalex_key', oaKeyInput.value.trim());
    keyHint.textContent = STRINGS.settings.keySaved;
    keyHint.hidden = false;
  });

  clearKeyBtn.addEventListener('click', async () => {
    await deleteSecret('openalex_key');
    oaKeyInput.value = '';
    keyHint.textContent = STRINGS.settings.keyCleared;
    keyHint.hidden = false;
  });

  wrap.appendChild(keyCard);

  // 2.6 DeepSeek 钥匙（不进备份）
  const dsCard = el('section', 'card');
  dsCard.appendChild(el('h2', 'card-title', STRINGS.settings.dsKeySectionTitle));
  dsCard.appendChild(el('p', 'card-hint', STRINGS.settings.dsKeyGuide));
  dsCard.appendChild(el('p', 'card-hint', STRINGS.settings.dsKeyPrivacy));

  const dsRowIn = el('div', '');
  dsRowIn.style.display = 'flex';
  dsRowIn.style.gap = '6px';
  const dsInput = document.createElement('input');
  dsInput.type = 'password';
  dsInput.className = 'text-input';
  dsInput.autocomplete = 'off';
  dsInput.placeholder = STRINGS.settings.dsKeyPlaceholder;
  const dsToggleBtn = el('button', 'btn btn-secondary btn-compact', STRINGS.settings.dsToggleShow);
  dsToggleBtn.type = 'button';
  dsToggleBtn.addEventListener('click', () => {
    const show = dsInput.type === 'password';
    dsInput.type = show ? 'text' : 'password';
    dsToggleBtn.textContent = show ? STRINGS.settings.dsToggleHide : STRINGS.settings.dsToggleShow;
  });
  dsRowIn.appendChild(dsInput);
  dsRowIn.appendChild(dsToggleBtn);
  dsCard.appendChild(dsRowIn);

  const dsModelLabel = el('label', 'field-label', STRINGS.settings.dsModelLabel);
  dsModelLabel.style.marginTop = '8px';
  dsCard.appendChild(dsModelLabel);
  const dsModelSelect = document.createElement('select');
  dsModelSelect.className = 'text-input';
  const populateModels = (models, selectedVal) => {
    const list = models && models.length ? models : [DEFAULT_DEEPSEEK_MODEL, 'deepseek-v4-pro'];
    dsModelSelect.replaceChildren();
    for (const id of list) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = id;
      dsModelSelect.appendChild(opt);
    }
    dsModelSelect.value = list.includes(selectedVal) ? selectedVal : list[0];
  };
  populateModels([DEFAULT_DEEPSEEK_MODEL, 'deepseek-v4-pro'], DEFAULT_DEEPSEEK_MODEL);
  dsCard.appendChild(dsModelSelect);

  const dsBtns = el('div', 'btn-row');
  dsBtns.style.marginTop = '8px';
  const dsSaveBtn = el('button', 'btn btn-primary btn-compact', STRINGS.settings.dsSaveKeyBtn);
  dsSaveBtn.type = 'button';
  const dsDelBtn = el('button', 'btn btn-secondary btn-compact', STRINGS.settings.dsClearKeyBtn);
  dsDelBtn.type = 'button';
  const dsTestBtn = el('button', 'btn btn-secondary btn-compact', STRINGS.settings.dsTestBtn);
  dsTestBtn.type = 'button';
  const dsBalBtn = el('button', 'btn btn-secondary btn-compact', STRINGS.settings.dsBalanceBtn);
  dsBalBtn.type = 'button';
  dsBtns.appendChild(dsSaveBtn);
  dsBtns.appendChild(dsDelBtn);
  dsBtns.appendChild(dsTestBtn);
  dsBtns.appendChild(dsBalBtn);
  dsCard.appendChild(dsBtns);

  const dsMsg = el('p', 'card-hint', '');
  dsCard.appendChild(dsMsg);

  getSecret('deepseek_key').then((val) => {
    if (val) dsInput.value = val;
  }).catch(() => {});

  dsModelSelect.addEventListener('change', async () => {
    await putRecord('meta', { id: 'deepseek_model', value: dsModelSelect.value });
  });

  dsSaveBtn.addEventListener('click', async () => {
    await putSecret('deepseek_key', dsInput.value.trim());
    await putRecord('meta', { id: 'deepseek_model', value: dsModelSelect.value });
    dsMsg.textContent = STRINGS.settings.keySaved;
  });

  dsDelBtn.addEventListener('click', async () => {
    await deleteSecret('deepseek_key');
    dsInput.value = '';
    dsMsg.textContent = STRINGS.settings.keyCleared;
  });

  dsTestBtn.addEventListener('click', async () => {
    const k = dsInput.value.trim();
    if (!k) {
      dsMsg.textContent = STRINGS.settings.dsEmptyKeyMsg;
      return;
    }
    dsMsg.textContent = STRINGS.settings.dsTestingMsg;
    const res = await fetchDeepSeekModels(k);
    if (!res.ok) {
      dsMsg.textContent = res.error;
      return;
    }
    populateModels(res.models, dsModelSelect.value);
    dsMsg.textContent = `${STRINGS.settings.dsTestOkPrefix}${res.models.join('、') || DEFAULT_DEEPSEEK_MODEL}`;
  });

  dsBalBtn.addEventListener('click', async () => {
    const k = dsInput.value.trim();
    if (!k) {
      dsMsg.textContent = STRINGS.settings.dsEmptyKeyMsg;
      return;
    }
    dsMsg.textContent = STRINGS.settings.dsTestingMsg;
    const res = await fetchDeepSeekBalance(k);
    if (!res.ok) {
      dsMsg.textContent = res.error;
      return;
    }
    dsMsg.textContent = `${STRINGS.settings.dsBalancePrefix}${res.summary}`;
  });

  wrap.appendChild(dsCard);


  // 3. 数据概况
  const overviewCard = el('section', 'card');
  overviewCard.appendChild(el('h2', 'card-title', STRINGS.settings.dataOverviewTitle));
  overviewCard.appendChild(el('p', 'card-hint', STRINGS.settings.dataOverviewDesc));

  const overviewList = el('ul', 'count-list');
  for (const storeName of BACKUP_STORES) {
    const row = el('li', 'count-row');
    row.appendChild(el('span', 'count-name', STRINGS.stores[storeName] || storeName));
    row.appendChild(el('span', 'count-val', String((counts && counts[storeName]) || 0)));
    overviewList.appendChild(row);
  }
  overviewCard.appendChild(overviewList);
  wrap.appendChild(overviewCard);

  // 4. 网络自检
  const netCard = el('section', 'card');
  netCard.appendChild(el('h2', 'card-title', STRINGS.settings.networkTitle));
  netCard.appendChild(el('p', 'card-hint', STRINGS.settings.networkDesc));

  const netList = el('ul', 'count-list');
  const netTargets = [
    {
      key: 'crossref',
      label: STRINGS.settings.networkItems.crossref,
      url: 'https://api.crossref.org/works?rows=0',
      allowAuthError: false,
    },
    {
      key: 'openalex',
      label: STRINGS.settings.networkItems.openalex,
      url: 'https://api.openalex.org/works?per-page=1',
      allowAuthError: false,
    },
    {
      key: 'deepseek',
      label: STRINGS.settings.networkItems.deepseek,
      url: 'https://api.deepseek.com/models',
      allowAuthError: true,
    },
  ];

  const statusNodes = {};
  for (const item of netTargets) {
    const row = el('li', 'count-row');
    row.appendChild(el('span', 'count-name', item.label));
    const badge = el('span', 'status-pill status-pending', STRINGS.settings.networkPending);
    statusNodes[item.key] = badge;
    row.appendChild(badge);
    netList.appendChild(row);
  }

  const cnkiRow = el('li', 'count-row');
  cnkiRow.appendChild(el('span', 'count-name', STRINGS.settings.cnkiLabel));
  const cnkiLink = el('a', 'btn-link-small', STRINGS.settings.cnkiOpenBtn);
  cnkiLink.href = 'https://www.cnki.net/';
  cnkiLink.target = '_blank';
  cnkiLink.rel = 'noopener noreferrer';
  cnkiRow.appendChild(cnkiLink);
  netList.appendChild(cnkiRow);

  netCard.appendChild(netList);

  const checkBtn = el('button', 'btn btn-secondary', STRINGS.settings.networkCheckBtn);
  checkBtn.type = 'button';
  checkBtn.addEventListener('click', async () => {
    checkBtn.disabled = true;
    for (const item of netTargets) {
      const node = statusNodes[item.key];
      node.className = 'status-pill status-pending';
      node.textContent = STRINGS.settings.networkChecking;
    }

    await Promise.all(
      netTargets.map(async (item) => {
        const ok = await checkEndpoint(item.url, {
          allowAuthError: item.allowAuthError,
          timeoutMs: 10000,
        });
        const node = statusNodes[item.key];
        node.className = ok ? 'status-pill status-ok' : 'status-pill status-fail';
        node.textContent = ok
          ? STRINGS.settings.networkReachable
          : STRINGS.settings.networkUnreachable;
      })
    );

    checkBtn.disabled = false;
  });
  netCard.appendChild(checkBtn);
  wrap.appendChild(netCard);

  // 5. 加到主屏幕引导
  const installCard = el('section', 'card');
  installCard.appendChild(el('h2', 'card-title', STRINGS.settings.installTitle));
  installCard.appendChild(el('p', 'callout-important', STRINGS.settings.installImportant));

  const iosTitle = el('h3', 'section-label', STRINGS.settings.installIosTitle);
  installCard.appendChild(iosTitle);
  const iosList = el('ol', 'step-list');
  for (const step of STRINGS.settings.installIosSteps) {
    iosList.appendChild(el('li', '', step));
  }
  installCard.appendChild(iosList);

  const androidTitle = el('h3', 'section-label', STRINGS.settings.installAndroidTitle);
  installCard.appendChild(androidTitle);
  const androidList = el('ol', 'step-list');
  for (const step of STRINGS.settings.installAndroidSteps) {
    androidList.appendChild(el('li', '', step));
  }
  installCard.appendChild(androidList);

  wrap.appendChild(installCard);

  return wrap;
}
