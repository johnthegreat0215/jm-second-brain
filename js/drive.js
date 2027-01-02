// Google Drive: sign-in by redirect, a visible "JM Second Brain" folder, file uploads and data sync.
// Scope drive.file = this app can only see files it created itself.
import * as store from './store.js';
import * as service from './service.js';
import { GOOGLE_CLIENT_ID } from './config.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';

export const clientId = () => (store.setting('clientId') || GOOGLE_CLIENT_ID).trim();
export const redirectUri = () => new URL('./', location.origin + location.pathname).href;

const token = () => { const t = store.setting('token'); return t && t.expires > Date.now() + 60_000 ? t.value : null; };
const hasKey = () => !!token() || service.signedIn(); // a service sign-in can always fetch a new hour's key
export const staysOn = () => connected() && service.signedIn();
export const connected = () => !!store.setting('driveOn');

let state = { busy: false, error: '' };
const watchers = new Set();
export const onStatus = (fn) => watchers.add(fn);
const setState = (s) => { state = { ...state, ...s }; watchers.forEach((fn) => fn()); };
export function status() {
  if (!connected()) return { code: 'off', text: 'Saved here only' };
  if (!navigator.onLine) return { code: 'offline', text: 'Offline, saved here' };
  if (!hasKey()) return { code: 'expired', text: 'Tap to sync' };
  if (state.busy) return { code: 'busy', text: 'Syncing…' };
  if (state.error) return { code: 'error', text: state.error };
  return { code: 'ok', text: 'Synced with Drive' };
}

/* ---------- sign-in ---------- */
// With the service, Google hands back a one-time code that only the service can use. `hour` is the older way, which needs no service.
const url64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export async function connect({ hour = !service.available() } = {}) {
  const nonce = crypto.randomUUID(), verifier = url64(crypto.getRandomValues(new Uint8Array(32)));
  const more = hour ? { response_type: 'token' } : { response_type: 'code', access_type: 'offline', prompt: 'consent', code_challenge_method: 'S256', code_challenge: url64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))) };
  localStorage.setItem('oauth', JSON.stringify({ nonce, back: location.hash, ...(!hour && { verifier }) }));
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search = new URLSearchParams({ client_id: clientId(), redirect_uri: redirectUri(), scope: SCOPE, state: nonce, ...more });
  location.assign(u);
}
export const returning = () => { const q = new URLSearchParams(location.search); return q.has('state') && (q.has('code') || q.has('error')); };
// Runs before the router. Returns a message to show, or ''.
export async function finishSignIn() {
  const byCode = returning(), p = new URLSearchParams(byCode ? location.search : location.hash.slice(1));
  if (!byCode && !p.has('access_token') && !p.has('error')) return '';
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('oauth')) || {}; } catch { /* treated as a mismatch below */ }
  localStorage.removeItem('oauth');
  history.replaceState(null, '', location.pathname + (saved.back || '#/today'));
  if (p.has('error')) return p.get('error') === 'access_denied' ? 'Google Drive was not connected.' : `Google sign-in failed (${p.get('error')}).`;
  if (!saved.nonce || p.get('state') !== saved.nonce) return 'Google sign-in could not be verified. Try connecting again.';
  if (!(p.get('scope') || '').split(' ').includes(SCOPE)) return 'Drive access was not ticked on the Google page. Connect again and tick the Drive box.';
  if (byCode) {
    let got;
    try { got = await service.ask('signin', { code: p.get('code'), verifier: saved.verifier, redirect: redirectUri(), old: store.setting('service')?.key || store.setting('oldKey') }); } catch (e) {
      console.error('Sign-in not finished', e);
      return e.code === 'other account' ? 'This app is already connected to a different Google account. Sign in with that one.' : 'Google said yes, but the sign-in could not be finished. Try again in a minute.';
    }
    await store.setSetting('service', { key: got.key, pushKey: got.pushKey });
    await store.setSetting('oldKey', null);
    await store.setSetting('token', { value: got.token, expires: got.expires });
    await store.setSetting('driveOn', true);
    return 'Google Drive connected. You will stay signed in.';
  }
  await store.setSetting('token', { value: p.get('access_token'), expires: Date.now() + Number(p.get('expires_in') || 3600) * 1000 });
  await store.setSetting('driveOn', true);
  return 'Google Drive connected.';
}
export async function disconnect() {
  if (service.signedIn()) await service.ask('signout').catch((e) => console.warn('The service was not told', e));
  await store.setSetting('service', null);
  await store.setSetting('token', null);
  await store.setSetting('driveOn', false);
  await store.setSetting('base', {});
  setState({ error: '' });
}

/* ---------- requests ---------- */
class Expired extends Error {}
// This hour's key, or a new one from the service. `bad` is a key Google has just refused.
let asking;
async function freshToken(bad) {
  if (token()) return token();
  if (!service.signedIn()) throw new Expired();
  asking ||= service.ask('token', { bad }).finally(() => { asking = null; });
  try {
    const got = await asking;
    await store.setSetting('token', { value: got.token, expires: got.expires });
    return got.token;
  } catch (e) { throw e instanceof service.SignedOut ? new Expired() : e; }
}
async function call(url, opts = {}, bad) {
  const t = await freshToken(bad);
  const res = await fetch(url, { ...opts, headers: { ...opts.headers, Authorization: `Bearer ${t}` } });
  if (res.status === 401) { await store.setSetting('token', null); if (!bad && service.signedIn()) return call(url, opts, t); throw new Expired(); }
  if (!res.ok) {
    const info = await res.json().catch(() => null);
    throw Object.assign(new Error(info?.error?.message || `Drive error ${res.status}`), { status: res.status });
  }
  return res;
}
async function find(role) {
  const q = `appProperties has { key='sbRole' and value='${role}' } and trashed=false`;
  const params = new URLSearchParams({ q, orderBy: 'createdTime', fields: 'files(id)', pageSize: '20' });
  return (await (await call(`${API}/files?${params}`)).json()).files;
}
async function folder(role, name, parent) {
  const hit = (await find(role))[0];
  if (hit) return hit.id;
  const body = { name, mimeType: FOLDER, appProperties: { sbRole: role }, ...(parent && { parents: [parent] }) };
  const res = await call(`${API}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return (await res.json()).id;
}
async function upload(blob, meta, id) {
  const start = await call(`${UPLOAD}/files${id ? `/${id}` : ''}?uploadType=resumable&fields=id,webViewLink`, {
    method: id ? 'PATCH' : 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': blob.type || 'application/octet-stream' },
    body: JSON.stringify(meta),
  });
  return (await call(start.headers.get('Location'), { method: 'PUT', body: blob })).json();
}

/* ---------- sync ---------- */
async function uploadPending(root) {
  const waiting = store.all('file').filter((f) => f.pending && store.hasBlob(f.id));
  if (!waiting.length) return 0;
  const dir = await folder('files', 'Attachments', root);
  let failed = 0;
  for (const f of waiting) {
    try {
      const done = await upload(await store.getBlob(f.id), { name: f.name, parents: [dir] });
      store.patch(f.id, { pending: false, driveId: done.id, url: done.webViewLink }, { background: true });
    } catch (e) {
      if (e instanceof Expired || e instanceof TypeError) throw e;
      console.error('Upload failed', e);
      failed++;
    }
  }
  return failed;
}

// A file's contents, or null when it can't be had right now.
export async function fetchFile(id) {
  if (!navigator.onLine || !hasKey()) return null;
  try { return await (await call(`${API}/files/${encodeURIComponent(id)}?alt=media`)).blob(); } catch (e) { console.warn('Photo not loaded', e); return null; }
}

let again = false, aftersync = async () => {};
export const onSynced = (fn) => { aftersync = fn; };
export async function sync() {
  if (!connected() || !navigator.onLine || !hasKey()) return setState({});
  if (state.busy) { again = true; return; }
  setState({ busy: true });
  let error = '';
  try {
    const root = await folder('root', 'JM Second Brain');
    const failed = await uploadPending(root);
    if (failed) error = `${failed} ${failed === 1 ? 'file' : 'files'} did not upload`;

    const files = await find('data');
    const remotes = [];
    for (const f of files) {
      // An unreadable file stops the sync here, so it is never overwritten.
      const data = await (await call(`${API}/files/${f.id}?alt=media`)).json();
      if (!Array.isArray(data?.records)) throw new Error('The data file in Drive is unreadable');
      remotes.push(data.records);
    }
    const base = store.setting('base') || {};
    let stale = !files.length;
    remotes.forEach((records, i) => { const r = store.absorb(records, base); if (i === 0) stale = r.remoteStale; });
    const snap = store.snapshot();
    if (remotes.length > 1) stale = true;
    if (stale) {
      const blob = new Blob([JSON.stringify({ app: 'jm-second-brain', version: 1, records: snap })], { type: 'application/json' });
      const meta = files[0] ? {} : { name: 'second-brain-data.json', parents: [root], appProperties: { sbRole: 'data' } };
      await upload(blob, meta, files[0]?.id);
    }
    await store.setSetting('base', Object.fromEntries(snap.map((r) => [r.id, r.updatedAt])));
    await store.setSetting('lastSync', Date.now());
    await aftersync().catch((e) => console.warn('After sync', e));
  } catch (e) {
    if (!(e instanceof Expired)) {
      console.error('Sync failed', e);
      error = e instanceof TypeError || e.name === 'TimeoutError' ? 'Could not reach Drive' : e instanceof SyntaxError ? 'The data file in Drive is unreadable' : `Sync failed: ${e.message}`;
    }
  }
  setState({ busy: false, error });
  if (again) { again = false; if (!error) sync(); }
}

let timer;
export const syncSoon = (ms = 5000) => { clearTimeout(timer); timer = setTimeout(() => { timer = null; sync(); }, ms); };
// Called when the app is put away, so a change made just before isn't left behind.
export const flush = () => { if (timer) { clearTimeout(timer); timer = null; sync(); } };
