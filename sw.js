// Raise VERSION whenever any app file changes, so installed copies pick up the update.
const VERSION = 'v9';
const CACHE = `second-brain-${VERSION}`;
const SHELL = ['./', 'css/app.css', 'css/planner.css', 'js/app.js', 'js/config.js', 'js/dom.js', 'js/drive.js', 'js/logic.js', 'js/store.js', 'js/brain.js', 'js/scan.js', 'js/scan-page.js', 'js/when.js', 'js/resurface.js', 'js/templates.js', 'js/planner.js',
  ...['board', 'days', 'grid', 'history', 'holidays', 'ink', 'plans'].map((n) => `js/planner/${n}.js`),
  'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('second-brain-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(key)) || fetch(e.request)));
});
