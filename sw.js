// 离线工作脚本：保存本站全部静态文件，断网可打开，有新版本时提醒刷新。
const SW_VERSION = 'thesis-helper-s9-v4';

const APP_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon.svg',
  './js/app.js',
  './js/store.js',
  './js/strings.js',
  './js/core/schema.js',
  './js/core/backup.js',
  './js/core/merge.js',
  './js/core/env.js',
  './js/core/rules.js',
  './js/core/cnki.js',
  './js/core/parse_citation.js',
  './js/core/match.js',
  './js/core/verify_client.js',
  './js/core/batch_parse.js',
  './js/core/reconcile.js',
  './js/core/export_refs.js',
  './js/core/ref_filter.js',
  './js/core/scales.js',
  './js/data/preset_scales.js',
  './js/core/pilotcheck.js',
  './js/core/weekly.js',
  './js/core/guard.js',
  './js/core/ai_client.js',
  './js/pages/ai_panel.js',
  './js/pages/today.js',
  './js/pages/refs.js',
  './js/pages/scales.js',
  './js/pages/pilot.js',
  './js/pages/notes.js',
  './js/pages/settings.js',
];

self.addEventListener('install', (event) => {
  // 立刻接管，不等旧页面关闭，否则修复更新推不到用户手机上
  self.skipWaiting();
  event.waitUntil(
    caches.open(SW_VERSION).then((cache) => cache.addAll(APP_ASSETS))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== SW_VERSION)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(SW_VERSION).then((cache) => cache.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (!res || res.status !== 200 || res.type !== 'basic') return res;
        const copy = res.clone();
        caches.open(SW_VERSION).then((cache) => cache.put(req, copy));
        return res;
      });
    })
  );
});
