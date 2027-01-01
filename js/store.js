// Everything lives in IndexedDB on this device first; the network is optional.
import { cleanRecord, merge } from './logic.js';

const items = new Map();
const local = new Map(); // device-only settings, never synced
const blobKeys = new Set();
const listeners = new Set();
let db;
const channel = 'BroadcastChannel' in self ? new BroadcastChannel('second-brain') : null;

const wrap = (req) => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
const emit = (type, ids = []) => listeners.forEach((fn) => fn(type, ids));
export const on = (fn) => listeners.add(fn);

export async function init() {
  const open = indexedDB.open('second-brain', 1);
  open.onupgradeneeded = () => {
    open.result.createObjectStore('items', { keyPath: 'id' });
    open.result.createObjectStore('local');
    open.result.createObjectStore('blobs');
  };
  db = await wrap(open);
  db.onversionchange = () => db.close();
  const tx = db.transaction(['items', 'local', 'blobs']);
  const [recs, lk, lv, bk] = await Promise.all([
    wrap(tx.objectStore('items').getAll()),
    wrap(tx.objectStore('local').getAllKeys()), wrap(tx.objectStore('local').getAll()),
    wrap(tx.objectStore('blobs').getAllKeys()),
  ]);
  recs.forEach((r) => items.set(r.id, r));
  lk.forEach((k, i) => local.set(k, lv[i]));
  bk.forEach((k) => blobKeys.add(k));
  if (channel) channel.onmessage = async ({ data: ids }) => {
    const store = db.transaction('items').objectStore('items');
    const fresh = await Promise.all(ids.map((id) => wrap(store.get(id))));
    const hit = fresh.filter((r) => r && r.updatedAt > (items.get(r.id)?.updatedAt ?? -1));
    hit.forEach((r) => items.set(r.id, r));
    if (hit.length) emit('remote', hit.map((r) => r.id));
  };
}

function write(storeName, fn) {
  return new Promise((ok, no) => {
    const tx = db.transaction(storeName, 'readwrite');
    fn(tx.objectStore(storeName));
    tx.oncomplete = ok;
    tx.onerror = tx.onabort = () => no(tx.error);
  }).catch((e) => { emit('error', [e?.name === 'QuotaExceededError' ? 'This device is out of storage. Your last change was not saved.' : 'Could not save on this device.']); throw e; });
}
function save(recs) {
  recs.forEach((r) => items.set(r.id, r));
  write('items', (s) => recs.forEach((r) => s.put(r))).then(() => channel?.postMessage(recs.map((r) => r.id)), () => {});
}

const live = (r) => r && !r.deleted;
export const all = (kind) => [...items.values()].filter((r) => r.kind === kind && !r.deleted);
export const get = (id) => { const r = items.get(id); return live(r) ? r : null; };
export const snapshot = () => [...items.values()];

export function add(kind, fields, { quiet = false } = {}) {
  const now = Date.now();
  const r = { id: crypto.randomUUID(), kind, createdAt: now, updatedAt: now, ...fields };
  save([r]);
  emit(quiet ? 'quiet' : 'local', [r.id]);
  return r;
}
export function patch(id, changes, { quiet = false, background = false } = {}) {
  const old = items.get(id);
  if (!old) return;
  save([{ ...old, ...changes, updatedAt: Math.max(Date.now(), old.updatedAt + 1) }]);
  emit(background ? 'remote' : quiet ? 'quiet' : 'local', [id]); // 'remote' waits while someone is typing
}
// Saves several whole records at once, under ids the caller chose. No `now` means delete.
export function writeAll(changes) {
  save(changes.map(({ id, kind, now }) => {
    const updatedAt = Math.max(Date.now(), (items.get(id)?.updatedAt ?? 0) + 1);
    return now ? { ...now, id, kind, updatedAt } : { id, kind, deleted: true, updatedAt };
  }));
  emit('local', changes.map((c) => c.id));
}
// Deletes leave a marker so the deletion reaches other devices. Returns an undo function.
export function remove(id) {
  const old = items.get(id);
  save([{ id, kind: old.kind, deleted: true, updatedAt: Math.max(Date.now(), old.updatedAt + 1) }]);
  emit('local', [id]);
  return () => {
    save([{ ...old, updatedAt: Math.max(Date.now(), items.get(id).updatedAt + 1) }]);
    emit('local', [id]);
  };
}
export function setCheck(habitId, date, on) {
  const id = `check:${habitId}:${date}`;
  save([{ id, kind: 'check', habitId, date, on, updatedAt: Math.max(Date.now(), (items.get(id)?.updatedAt ?? 0) + 1) }]);
  emit('local', [id]);
}
export function absorb(remote, base) {
  const res = merge(snapshot(), remote, base);
  if (res.changed.length) { save(res.changed); emit('remote', res.changed.map((r) => r.id)); }
  return res;
}
export function importBackup(json) {
  const data = JSON.parse(json);
  const recs = Array.isArray(data?.records) ? data.records.map(cleanRecord).filter(Boolean) : [];
  if (!recs.length) throw new Error('empty');
  return absorb(recs, {}).changed.length;
}

export const setting = (k) => local.get(k);
export function setSetting(k, v) { local.set(k, v); return write('local', (s) => s.put(v, k)).catch(() => {}); }

export const hasBlob = (id) => blobKeys.has(id);
export async function putBlob(id, blob) { await write('blobs', (s) => s.put(blob, id)); blobKeys.add(id); }
export const getBlob = (id) => wrap(db.transaction('blobs').objectStore('blobs').get(id));
