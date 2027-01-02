// Raise VERSION whenever any app file changes, so installed copies pick up the update.
const VERSION = 'v12';
const CACHE = `second-brain-${VERSION}`;
const SHELL = ['./', 'css/app.css', 'css/planner.css', 'js/app.js', 'js/config.js', 'js/dom.js', 'js/drive.js', 'js/logic.js', 'js/store.js', 'js/brain.js', 'js/scan.js', 'js/scan-page.js', 'js/when.js', 'js/resurface.js', 'js/clip.js', 'js/reading.js', 'js/remind.js', 'js/reminders.js', 'js/service.js', 'js/templates.js', 'js/planner.js',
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
/* ---------- reminders ---------- */
// A ring arrives empty. What it is for is looked up in the list the app keeps on this device.
const done = (req) => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
async function openLocal() {
  const open = indexedDB.open('second-brain');
  open.onupgradeneeded = () => open.transaction.abort(); // the app makes the database, not this
  const db = await done(open);
  db.onversionchange = () => db.close();
  return db;
}
async function ring() {
  const show = (r) => self.registration.showNotification(r.title, { body: r.body, tag: r.tag, icon: 'icons/icon-192.png', data: { url: r.url } });
  const now = Date.now();
  let list = [], test = false;
  try {
    const db = await openLocal(), box = db.transaction('local', 'readwrite').objectStore('local');
    const [all, upTo, asked] = await Promise.all(['reminders', 'rungUpTo', 'testRing'].map((k) => done(box.get(k))));
    list = (all || []).filter((r) => r.at <= now + 90_000 && r.at > Math.max(upTo || 0, now - 3 * 3600_000));
    test = asked > now - 120_000;
    if (list.length) box.put(Math.max(...list.map((r) => r.at)), 'rungUpTo');
    if (test) box.delete('testRing');
    db.close();
  } catch (e) { console.error(e); }
  // Phones expect something to show for every ring.
  if (test) await show({ title: 'Reminders are working', body: 'This is what one looks like.', url: '#/today', tag: 'test' });
  else if (!list.length) await show({ title: 'Second Brain', body: 'Open to see what is next.', url: '#/today', tag: 'nudge' });
  if (list.length > 4) { await show({ ...list[0], body: `And ${list.length - 1} more now`, url: '#/today' }); return; }
  for (const r of list) await show(r);
}
self.addEventListener('push', (e) => e.waitUntil(ring()));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data?.url || '#/today';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (open) => {
    const here = open.find((c) => c.url.startsWith(self.registration.scope));
    if (!here) return self.clients.openWindow(self.registration.scope + url);
    here.postMessage({ go: url });
    return here.focus();
  }));
});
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
