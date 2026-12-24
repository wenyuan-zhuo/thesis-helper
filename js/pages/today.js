import { BACKUP_STORES } from '../core/schema.js';
import { isDatasetEmpty, shouldRemindBackup } from '../core/merge.js';
import { STRINGS } from '../strings.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function renderTodayPage({ counts, metaState, navigate }) {
  const wrap = el('div', 'page-stack');

  // 超过 7 天没备份且有改动时提醒
  if (shouldRemindBackup(metaState)) {
    const remind = el('section', 'card card-warn');
    remind.appendChild(el('h2', 'card-title', STRINGS.today.backupRemindTitle));
    remind.appendChild(el('p', 'card-text', STRINGS.today.backupRemindDesc));
    const btn = el('button', 'btn btn-warn', STRINGS.today.backupNowBtn);
    btn.type = 'button';
    btn.addEventListener('click', () => navigate('settings'));
    remind.appendChild(btn);
    wrap.appendChild(remind);
  }

  // 无数据时显示“请先导入资料包”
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

  const ready = el('section', 'card');
  ready.appendChild(el('h2', 'card-title', STRINGS.today.readyTitle));
  ready.appendChild(el('p', 'card-text', STRINGS.today.readyDesc));

  const subTitle = el('h3', 'section-label', STRINGS.today.summaryHeading);
  ready.appendChild(subTitle);

  const grid = el('div', 'stat-grid');
  for (const storeName of BACKUP_STORES) {
    if (storeName === 'meta') continue;
    const count = counts[storeName] || 0;
    if (count === 0) continue;
    const tile = el('div', 'stat-tile');
    tile.appendChild(el('span', 'stat-num', String(count)));
    tile.appendChild(el('span', 'stat-label', STRINGS.stores[storeName] || storeName));
    grid.appendChild(tile);
  }
  ready.appendChild(grid);
  wrap.appendChild(ready);

  return wrap;
}
