// Talks to the small online service (service/worker.js). Without SERVICE_URL none of this is used.
import * as store from './store.js';
import { SERVICE_URL } from './config.js';

export const available = () => !!SERVICE_URL;
export const signedIn = () => available() && !!store.setting('service')?.key;
export const pushKey = () => store.setting('service')?.pushKey;

export class SignedOut extends Error {}
export async function ask(path, body = {}) {
  const res = await fetch(new URL(path, SERVICE_URL), { method: 'POST', headers: { 'Content-Type': 'application/json', ...(path !== 'signin' && { Authorization: `Bearer ${store.setting('service')?.key}` }) }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  if (res.status === 401 && path !== 'signin') { await store.setSetting('oldKey', store.setting('service')?.key); await store.setSetting('service', null); throw new SignedOut(data.error); }
  throw Object.assign(new Error('the sign-in service did not answer'), { code: data.error });
}
