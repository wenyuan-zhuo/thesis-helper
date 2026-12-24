import { isWeChatBrowser } from './core/env.js';
import { BACKUP_STORES } from './core/schema.js';
import { resolveToday } from './core/rules.js';
import { countRecordsByStore } from './core/backup.js';
import { exportSnapshot, getMeta, importPackMerge, openDatabase } from './store.js';
import { parseImportText } from './core/backup.js';
import { STRINGS } from './strings.js';
import { renderTodayPage } from './pages/today.js';
import { renderRefsPage } from './pages/refs.js';
import { renderScalesPage } from './pages/scales.js';
import { renderPilotPage } from './pages/pilot.js';
import { renderNotesPage } from './pages/notes.js';
import { renderSettingsPage } from './pages/settings.js';

const PAGES = ['today', 'refs', 'scales', 'pilot', 'notes', 'settings'];

let currentRoute = 'today';
let currentTodaySubTab = 'next';
let dbErrorMessage = '';
let todayInfo = resolveToday(window.location.search);

function makeEmptySnapshot() {
  return Object.fromEntries(BACKUP_STORES.map((s) => [s, []]));
}

let state = {
  snapshot: makeEmptySnapshot(),
  counts: Object.fromEntries(BACKUP_STORES.map((s) => [s, 0])),
  metaState: null,
};

function getRouteFromHash() {
  const raw = (window.location.hash || '').replace(/^#\/?/, '').trim();
  return PAGES.includes(raw) ? raw : 'today';
}

function navigate(route) {
  if (!PAGES.includes(route)) return;
  if (window.location.hash !== `#${route}`) {
    window.location.hash = `#${route}`;
  } else {
    currentRoute = route;
    render();
  }
}

async function refreshState() {
  try {
    await openDatabase();
    const [snapshot, metaState] = await Promise.all([
      exportSnapshot(),
      getMeta('app_state'),
    ]);
    state = {
      snapshot,
      counts: countRecordsByStore(snapshot),
      metaState,
    };
    dbErrorMessage = '';
  } catch (err) {
    dbErrorMessage = (err && err.message) || STRINGS.errors.dbOpenFailed;
  }
}

function renderDbError(message) {
  const card = document.createElement('section');
  card.className = 'card card-error';
  const title = document.createElement('h2');
  title.className = 'card-title';
  title.textContent = STRINGS.appName;
  const text = document.createElement('p');
  text.className = 'card-text';
  text.textContent = message;
  card.appendChild(title);
  card.appendChild(text);
  return card;
}

function render() {
  const main = document.getElementById('app-main');
  const titleEl = document.getElementById('header-title');
  const settingsBtn = document.getElementById('settings-btn');
  const navButtons = document.querySelectorAll('.tab-btn');

  titleEl.textContent =
    currentRoute === 'settings' ? STRINGS.settings.title : STRINGS.appName;

  if (settingsBtn) {
    const inSettings = currentRoute === 'settings';
    settingsBtn.classList.toggle('is-active', inSettings);
    settingsBtn.setAttribute(
      'aria-label',
      inSettings ? STRINGS.nav.backToToday : STRINGS.nav.settingsAria
    );
  }

  navButtons.forEach((btn) => {
    const target = btn.dataset.route;
    const isActive = target === currentRoute;
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-current', isActive ? 'page' : 'false');
  });

  main.replaceChildren();

  if (dbErrorMessage) {
    main.appendChild(renderDbError(dbErrorMessage));
    return;
  }

  let view;
  const onDataChanged = async () => {
    await refreshState();
    render();
  };

  switch (currentRoute) {
    case 'refs':
      view = renderRefsPage({ snapshot: state.snapshot, onDataChanged });
      break;
    case 'scales':
      view = renderScalesPage({ snapshot: state.snapshot, onDataChanged });
      break;
    case 'pilot':
      view = renderPilotPage({ snapshot: state.snapshot, onDataChanged });
      break;
    case 'notes':
      view = renderNotesPage({ snapshot: state.snapshot, todayStr: todayInfo.todayStr, onDataChanged });
      break;
    case 'settings':
      view = renderSettingsPage({
        counts: state.counts,
        metaState: state.metaState,
        snapshot: state.snapshot,
        onDataChanged,
      });
      break;
    case 'today':
    default:
      view = renderTodayPage({
        counts: state.counts,
        metaState: state.metaState,
        snapshot: state.snapshot,
        todayStr: todayInfo.todayStr,
        subTab: currentTodaySubTab,
        setSubTab: (nextTab) => {
          currentTodaySubTab = nextTab;
          render();
        },
        navigate,
        onDataChanged,
      });
      break;
  }

  main.appendChild(view);
}

function setupWeChatBanner() {
  const banner = document.getElementById('wechat-banner');
  if (!banner) return;
  if (isWeChatBrowser(navigator.userAgent)) {
    banner.textContent = STRINGS.wechatBanner;
    banner.hidden = false;
  } else {
    banner.hidden = true;
  }
}

function setupTestDateBanner() {
  const banner = document.getElementById('test-date-banner');
  if (!banner) return;
  if (todayInfo.isOverride) {
    banner.textContent = `${STRINGS.testDatePrefix}${todayInfo.todayStr}`;
    banner.hidden = false;
  } else {
    banner.hidden = true;
  }
}

function requestPersistentStorage() {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      navigator.storage.persist().catch(() => {});
    }
  } catch {
    // 忽略不支持的情况
  }
}

function setupOfflineWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (window.location.protocol === 'file:') return;

  const updateBanner = document.getElementById('update-banner');
  const updateText = document.getElementById('update-text');
  const updateBtn = document.getElementById('update-btn');

  let waitingWorker = null;

  function showUpdatePrompt(worker) {
    waitingWorker = worker;
    if (!updateBanner || !updateText || !updateBtn) return;
    updateText.textContent = STRINGS.updateBanner;
    updateBtn.textContent = STRINGS.updateAction;
    updateBanner.hidden = false;
  }

  if (updateBtn) {
    updateBtn.addEventListener('click', () => {
      if (waitingWorker) {
        waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      } else {
        window.location.reload();
      }
    });
  }

  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  navigator.serviceWorker
    .register('./sw.js', { scope: './', updateViaCache: 'none' })
    .then((reg) => {
      if (reg.waiting) {
        showUpdatePrompt(reg.waiting);
      }
      reg.addEventListener('updatefound', () => {
        const nextWorker = reg.installing;
        if (!nextWorker) return;
        nextWorker.addEventListener('statechange', () => {
          if (nextWorker.state === 'installed' && navigator.serviceWorker.controller) {
            showUpdatePrompt(nextWorker);
          }
        });
      });
    })
    .catch(() => {
      // 忽略注册失败
    });
}

function bindNavigation() {
  const navButtons = document.querySelectorAll('.tab-btn');
  navButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const route = btn.dataset.route;
      if (route) navigate(route);
    });
  });

  const settingsBtn = document.getElementById('settings-btn');
  if (settingsBtn) {
    settingsBtn.addEventListener('click', () => {
      navigate(currentRoute === 'settings' ? 'today' : 'settings');
    });
  }

  window.addEventListener('hashchange', () => {
    currentRoute = getRouteFromHash();
    render();
  });
}

function hydrateStaticLabels() {
  document.title = STRINGS.appName;
  const labelMap = {
    today: STRINGS.nav.today,
    refs: STRINGS.nav.refs,
    scales: STRINGS.nav.scales,
    pilot: STRINGS.nav.pilot,
    notes: STRINGS.nav.notes,
  };
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const label = btn.querySelector('.tab-label');
    if (label && labelMap[btn.dataset.route]) {
      label.textContent = labelMap[btn.dataset.route];
    }
  });
}

async function init() {
  todayInfo = resolveToday(window.location.search);
  hydrateStaticLabels();
  setupWeChatBanner();
  setupTestDateBanner();
  bindNavigation();
  requestPersistentStorage();
  setupOfflineWorker();

  currentRoute = getRouteFromHash();
  await refreshState();
  render();
  await importPackFromLink();
}

// 专属导入链接：?pack=<资料包地址>，打开即导入（手机上选文件/复制都不方便时的通道）。
// 只接受 github.io 上的地址，导入后立刻把参数从地址栏去掉，避免转发时带出去。
async function importPackFromLink() {
  const params = new URLSearchParams(window.location.search);
  const packUrl = params.get('pack');
  if (!packUrl) return;
  params.delete('pack');
  const clean = window.location.pathname + (params.toString() ? `?${params}` : '') + window.location.hash;
  window.history.replaceState(null, '', clean);
  let host = '';
  try { host = new URL(packUrl).hostname; } catch { return; }
  if (!host.endsWith('.github.io')) return;
  try {
    const res = await fetch(packUrl);
    if (!res.ok) throw new Error('fetch failed');
    const parsed = parseImportText(await res.text());
    if (!parsed.ok || parsed.kind !== 'thesis_helper_pack') throw new Error('bad pack');
    const result = await importPackMerge(parsed.data);
    await refreshState();
    render();
    window.alert(result.totalAdded === 0 ? '资料包已导入过，没有新增内容。' : `资料包导入成功，新增 ${result.totalAdded} 条。`);
  } catch {
    window.alert('资料包导入失败，请检查网络后重新打开导入链接。');
  }
}

init();
