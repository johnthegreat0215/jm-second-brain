// Raise VERSION whenever any app file changes, so installed copies pick up the update.
const VERSION = 'v11';
const CACHE = `second-brain-${VERSION}`;
const SHELL = ['./', 'css/app.css', 'css/planner.css', 'js/app.js', 'js/config.js', 'js/dom.js', 'js/drive.js', 'js/logic.js', 'js/store.js', 'js/brain.js', 'js/scan.js', 'js/scan-page.js', 'js/when.js', 'js/resurface.js', 'js/clip.js', 'js/reading.js', 'js/templates.js', 'js/planner.js',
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
// Something shared from another Android app. It is parked on this device until the app opens and asks where to put it.
async function takeShare(request) {
  const form = await request.formData(), box = await caches.open('shared-inbox'), files = form.getAll('files').filter((f) => f instanceof File && f.size);
  for (const k of await box.keys()) await box.delete(k); // only the latest share waits
  await Promise.all(files.map((f, i) => box.put(`./shared/${i}`, new Response(f))));
  const words = Object.fromEntries(['title', 'text', 'url'].map((k) => [k, String(form.get(k) || '')]));
  await box.put('./shared/about', Response.json({ ...words, files: files.map((f) => ({ name: f.name, type: f.type })) }));
}
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.href === new URL('./share', self.registration.scope).href) {
    const home = new URL('./', self.registration.scope).href;
    e.respondWith(takeShare(e.request).then(() => Response.redirect(`${home}?shared=1`, 303), (err) => { console.error(err); return Response.redirect(`${home}?shared=0`, 303); }));
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(key)) || fetch(e.request)));
});
