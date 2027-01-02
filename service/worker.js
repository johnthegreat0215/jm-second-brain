// Keeps Google Drive signed in, and wakes the phone when a reminder is due.
// It stores: one Google key (encrypted), which devices are signed in, when to ring, and each device's push address.
// It never receives notes, tasks or their names: a ring is empty, and the phone looks up what it was for.
import { DurableObject } from 'cloudflare:workers';
import { MAX_DEVICES, b64, cleanTimes, dueNow, pushAddress, unb64 } from './rules.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const utf8 = (s) => new TextEncoder().encode(s);
const hash = async (s) => b64(await crypto.subtle.digest('SHA-256', utf8(s)));
class Refused extends Error { constructor(status, code) { super(code); this.status = status; } }

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (origin !== env.APP_ORIGIN) return new Response('This service only answers the Second Brain app.', { status: 403 });
    const headers = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Cache-Control': 'no-store' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Max-Age': '86400' } });
    const path = new URL(request.url).pathname.slice(1);
    if (request.method !== 'POST' || !['signin', 'token', 'reminders', 'push', 'test', 'signout'].includes(path)) return Response.json({ error: 'unknown' }, { status: 404, headers });
    const text = await request.text();
    if (text.length > 100_000) return Response.json({ error: 'too big' }, { status: 413, headers });
    let body;
    try { body = JSON.parse(text || '{}'); } catch { body = null; }
    if (!body || typeof body !== 'object') return Response.json({ error: 'unreadable' }, { status: 400, headers });
    const key = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
    const { status, data } = await env.BRAIN.get(env.BRAIN.idFromName('owner')).answer(path, key, body);
    return Response.json(data, { status, headers });
  },
};

// One owner, one object. The first Google account to sign in becomes the owner; any other is turned away.
export class Brain extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.db = ctx.storage; }

  async answer(path, key, body) {
    try {
      if (path === 'signin') return { status: 200, data: await this.signIn(body) };
      const id = key && await hash(key), devices = await this.db.get('devices') || {};
      if (!id || !Object.hasOwn(devices, id)) throw new Refused(401, 'signed out');
      if (Date.now() - devices[id].seen > 864e5) { devices[id].seen = Date.now(); await this.db.put('devices', devices); }
      return { status: 200, data: await this[path](body, id, devices) };
    } catch (e) {
      if (e instanceof Refused) return { status: e.status, data: { error: e.message } };
      console.error(path, e?.message);
      return { status: 502, data: { error: 'failed' } };
    }
  }

  /* ---------- Google ---------- */
  async google(params) {
    const res = await fetch(this.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: this.env.GOOGLE_CLIENT_ID, client_secret: this.env.GOOGLE_CLIENT_SECRET, ...params }) });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    console.error('Google said', res.status, data.error); // the error's name only, never a key
    throw data.error === 'invalid_grant' ? new Refused(401, 'sign in again') : new Error('google');
  }
  // The Google key is locked with a key made from the client secret, so the stored copy is useless alone.
  async lock() {
    const base = await crypto.subtle.importKey('raw', utf8(this.env.GOOGLE_CLIENT_SECRET), 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: utf8('second-brain refresh token') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async signIn({ code, verifier, redirect, old }) {
    if (typeof code !== 'string' || typeof verifier !== 'string' || redirect !== this.env.APP_URL) throw new Refused(400, 'unreadable');
    const got = await this.google({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect });
    if (!String(got.scope).split(' ').includes(SCOPE)) throw new Refused(403, 'no drive');
    if (!got.refresh_token) throw new Error('no refresh token');
    const who = await fetch(`${this.env.GOOGLE_DRIVE_URL || 'https://www.googleapis.com/drive/v3'}/about?fields=user(permissionId)`, { headers: { Authorization: `Bearer ${got.access_token}` } });
    const person = (await who.json().catch(() => ({})))?.user?.permissionId;
    if (!who.ok || !person) throw new Error('no account');
    const owner = await this.db.get('owner'), me = await hash(person);
    if (owner && owner !== me) throw new Refused(403, 'other account');
    const iv = crypto.getRandomValues(new Uint8Array(12)), refresh = { iv: b64(iv), data: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await this.lock(), utf8(got.refresh_token))) };
    const key = b64(crypto.getRandomValues(new Uint8Array(32))), devices = await this.db.get('devices') || {};
    if (typeof old === 'string') delete devices[await hash(old)]; // the same device signing in again
    devices[await hash(key)] = { seen: Date.now() };
    const keep = Object.entries(devices).filter(([, d]) => Date.now() - d.seen < 180 * 864e5).sort((a, b) => b[1].seen - a[1].seen).slice(0, MAX_DEVICES);
    const access = { token: got.access_token, expires: Date.now() + got.expires_in * 1000 };
    await this.db.put({ owner: me, refresh, devices: Object.fromEntries(keep), access });
    return { key, ...access, pushKey: (await this.vapid()).publicKey };
  }
  async token({ bad } = {}) {
    const have = await this.db.get('access');
    if (have && have.token !== bad && have.expires > Date.now() + 10 * 60_000) return have;
    const saved = await this.db.get('refresh');
    if (!saved) throw new Refused(401, 'sign in again');
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(saved.iv) }, await this.lock(), unb64(saved.data)).catch(() => { throw new Refused(401, 'sign in again'); });
    const got = await this.google({ grant_type: 'refresh_token', refresh_token: new TextDecoder().decode(plain) });
    const access = { token: got.access_token, expires: Date.now() + got.expires_in * 1000 };
    await this.db.put('access', access);
    return access;
  }
  // Leaving on the last device removes everything that was stored.
  async signout(body, id, devices) {
    delete devices[id];
    if (Object.keys(devices).length) await this.db.put('devices', devices);
    else { await this.db.deleteAlarm(); await this.db.deleteAll(); }
    return { ok: true };
  }

  /* ---------- reminders ---------- */
  async reminders({ times }) {
    const list = cleanTimes(times, Date.now());
    if (!list) throw new Refused(400, 'unreadable');
    await this.db.put('times', list);
    if (list.length) await this.db.setAlarm(list[0]); else await this.db.deleteAlarm();
    return { ok: true, count: list.length };
  }
  async push({ endpoint }, id, devices) {
    const address = endpoint ? pushAddress(endpoint, this.env.TEST_PUSH_ORIGIN) : null;
    if (endpoint && !address) throw new Refused(400, 'unknown push service');
    for (const d of Object.values(devices)) if (d.push === address) delete d.push; // one phone never rings twice
    if (address) devices[id].push = address; else delete devices[id].push;
    await this.db.put('devices', devices);
    return { ok: true };
  }
  async test(body, id, devices) {
    if (!devices[id].push) throw new Refused(400, 'reminders are off');
    await this.ring([id]);
    return { ok: !!(await this.db.get('devices'))[id]?.push };
  }
  async alarm() {
    const { ring, rest } = dueNow(await this.db.get('times') || [], Date.now() + 1000);
    await this.db.put('times', rest);
    if (rest.length) await this.db.setAlarm(rest[0]); // set before ringing, so one bad push can't stop the next
    if (ring) await this.ring().catch((e) => console.error('ring', e?.message));
  }
  async vapid() {
    let v = await this.db.get('vapid');
    if (!v) {
      const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      v = { publicKey: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), privateKey: await crypto.subtle.exportKey('jwk', pair.privateKey) };
      await this.db.put('vapid', v);
    }
    return v;
  }
  async ring(only) {
    const { publicKey, privateKey } = await this.vapid(), devices = await this.db.get('devices') || {};
    const signer = await crypto.subtle.importKey('jwk', privateKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const gone = [];
    await Promise.all(Object.entries(devices).filter(([id, d]) => d.push && (!only || only.includes(id))).map(async ([id, d]) => {
      const claims = [{ typ: 'JWT', alg: 'ES256' }, { aud: new URL(d.push).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: this.env.APP_URL }].map((x) => b64(utf8(JSON.stringify(x)))).join('.');
      const jwt = `${claims}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signer, utf8(claims)))}`;
      for (let go = 0; go < 3; go++) {
        const res = await fetch(d.push, { method: 'POST', headers: { Authorization: `vapid t=${jwt}, k=${publicKey}`, TTL: '7200', Urgency: 'high' } }).catch(() => null);
        if (res?.status === 404 || res?.status === 410) { gone.push([id, d.push]); return; }
        if (res && res.status < 500 && res.status !== 429) { if (!res.ok) console.error('push refused', res.status); return; }
        await new Promise((ok) => setTimeout(ok, 1000 * 2 ** go));
      }
    }));
    if (!gone.length) return;
    const fresh = await this.db.get('devices') || {}; // it may have changed while ringing
    for (const [id, address] of gone) if (fresh[id]?.push === address) delete fresh[id].push;
    await this.db.put('devices', fresh);
  }
}
