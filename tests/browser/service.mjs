import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import assert from 'node:assert/strict';
const ROOT = process.argv[2], DIR = (process.env.OUT || (await import('node:os')).tmpdir()).replace(/\/?$/, '/');
const mime = { html:'text/html', js:'text/javascript', css:'text/css', png:'image/png', webmanifest:'application/manifest+json' };
// stand-in for Google's sign-in and for the phones' push service
import { createPublicKey, verify, createHash } from 'node:crypto';
const G = { account: 'me', refresh: 'good', n: 0, live: new Set(), calls: [] }, rings = []; let pushStatus = 201;
const ok = (r, o, c = 200) => { r.writeHead(c, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
const fake = createServer(async (q, r) => { let b = ''; for await (const c of q) b += c;
  if (q.url === '/token') { const p = new URLSearchParams(b); G.calls.push(Object.fromEntries(p)); if (p.get('client_secret') !== 'test-secret') return ok(r, { error: 'invalid_client' }, 401);
    if (p.get('grant_type') === 'authorization_code' ? (p.get('code') !== 'code1' || createHash('sha256').update(p.get('code_verifier')).digest('base64url') !== G.challenge) : p.get('refresh_token') !== G.refresh) return ok(r, { error: 'invalid_grant' }, 400);
    const t = 'at' + ++G.n; G.live.add(t); return ok(r, { access_token: t, expires_in: 3599, scope: 'https://www.googleapis.com/auth/drive.file', ...(p.get('code') && { refresh_token: 'good' }) }); }
  if (q.url.startsWith('/about')) return ok(r, { user: { permissionId: G.account } });
  if (q.url.startsWith('/push')) { const [, t, k] = q.headers.authorization.match(/^vapid t=(.+), k=(.+)$/), [h, c, s] = t.split('.'), raw = Buffer.from(k, 'base64url');
    const pub = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' });
    rings.push({ at: Date.now(), url: q.url, size: b.length, signed: verify('sha256', Buffer.from(h + '.' + c), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')), claims: JSON.parse(Buffer.from(c, 'base64url')), ttl: q.headers.ttl }); r.writeHead(pushStatus); return r.end(); }
  r.writeHead(404); r.end(); });
await new Promise(r => fake.listen(8780, '127.0.0.1', r));
const SVC = 'http://127.0.0.1:8781/', cf = spawn(process.execPath, [process.env.WRANGLER, 'dev', '--config', ROOT + '/service/wrangler.jsonc', '--port', '8781', '--inspector-port', '0', '--persist-to', await mkdtemp(DIR + 'cfstate-'), ...Object.entries({ APP_ORIGIN: 'http://127.0.0.1:8791', APP_URL: 'http://127.0.0.1:8791/', GOOGLE_CLIENT_SECRET: 'test-secret', GOOGLE_TOKEN_URL: 'http://127.0.0.1:8780/token', GOOGLE_DRIVE_URL: 'http://127.0.0.1:8780', TEST_PUSH_ORIGIN: 'http://127.0.0.1:8780' }).flatMap(([k, v]) => ['--var', `${k}:${v}`])], { cwd: DIR, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let cflog = ''; cf.stdout.on('data', d => cflog += d); cf.stderr.on('data', d => cflog += d); process.on('exit', () => cf.kill());
for (let i = 0; i < 100; i++) { if (await fetch(SVC).then(r => r.status === 403, () => false)) break; await new Promise(r => setTimeout(r, 200)); if (i === 99) { console.log('service did not start', cflog.slice(-1500)); process.exit(1); } }
const srv = createServer(async (q, r) => { const p = q.url.split('?')[0]; const f = p === '/' ? 'index.html' : p.slice(1);
  try { let b = await readFile(`${ROOT}/${f}`); if (f === 'js/config.js') b = b.toString().replace(/SERVICE_URL = '[^']*'/, `SERVICE_URL = '${SVC}'`); if (f === 'index.html') b = b.toString().replace('connect-src', 'connect-src ' + SVC); r.writeHead(200, { 'content-type': mime[f.split('.').pop()] }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise(r => srv.listen(8791, '127.0.0.1', r));
const chrome = spawn(process.argv[3], ['--headless=new', '--remote-debugging-port=9341', `--user-data-dir=${await mkdtemp(DIR + 'prof-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
let v; for (let i = 0; i < 50 && !v; i++) { await new Promise(r => setTimeout(r, 200)); v = await fetch('http://127.0.0.1:9341/json/version').then(r => r.json()).catch(() => 0); }
const ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const wait = new Map(), errors = [], handlers = [];
ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { const [ok, no] = wait.get(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); }
  else { if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description); if (m.method==='Log.entryAdded'&&m.params.entry.level==='error') errors.push(m.params.entry.text+' '+m.params.entry.url); handlers.forEach(h => h(m)); } };
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { wait.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params, sessionId })); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
// ---- fake Drive, shared by all "devices"
const files = []; let uploads = 0, requests = [];
handlers.push(async (m) => { if (m.method !== 'Fetch.requestPaused') return;
  const { requestId, request } = m.params, u = new URL(request.url), S = m.sessionId;
  const cors = [{ name:'Access-Control-Allow-Origin', value:'*' }, { name:'Access-Control-Allow-Headers', value:'*, authorization, content-type, x-upload-content-type' }, { name:'Access-Control-Allow-Methods', value:'*, PUT, PATCH' }, { name:'Access-Control-Expose-Headers', value:'Location' }];
  const reply = (o, extra = []) => send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [...cors, ...extra], body: Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64') }, S);
  if (request.method === 'OPTIONS') return reply({});
  requests.push(request.method + ' ' + u.pathname);
  { const t = (request.headers.Authorization || request.headers.authorization || '').slice(7); if (!G.live.has(t)) return send('Fetch.fulfillRequest', { requestId, responseCode: 401, responseHeaders: cors, body: '' }, S); }
  const post = async () => (await send('Fetch.getRequestPostData', { requestId }, S).catch(() => null))?.postData ?? request.postData ?? (request.postDataEntries||[]).map(e => Buffer.from(e.bytes||'', 'base64')).join('');
  if (u.searchParams.has('q')) { const role = u.searchParams.get('q').match(/value='(\w+)'/)[1]; return reply({ files: files.filter(f => f.role === role) }); }
  if (u.searchParams.get('alt') === 'media') return reply(files.find(f => u.pathname.endsWith(f.id)).content);
  if (u.pathname.startsWith('/put/')) { const f = files.find(f => f.id === u.pathname.slice(5)); f.content = request.postData ?? await post(); uploads++; return reply({ id: f.id, webViewLink: 'https://drive.google.com/file/d/' + f.id + '/view' }); }
  const meta = JSON.parse(request.postData || '{}'); let f = files.find(f => u.pathname.endsWith('/' + f.id));
  if (!f) { f = { id: 'f' + files.length, role: meta.appProperties?.sbRole, name: meta.name, parents: meta.parents, content: '' }; files.push(f); }
  if (u.pathname.startsWith('/upload')) return reply({}, [{ name: 'Location', value: 'https://www.googleapis.com/put/' + f.id }]);
  return reply({ id: f.id });
});
async function device() {
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, p) => send(m, p, sessionId);
  await s('Runtime.enable'); await s('Log.enable'); await s('Page.enable'); await s('Network.enable');
  await s('Fetch.enable', { patterns: [{ urlPattern: 'https://www.googleapis.com/*' }] });
  const ev = async (e) => { const r = await s('Runtime.evaluate', { expression: `(async()=>{${e}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception.description); return r.result.value; };
  const goto = async (p = '') => { await s('Page.navigate', { url: 'about:blank' }); await s('Page.navigate', { url: 'http://127.0.0.1:8791/' + p }); await sleep(900); for (let i = 0; i < 80 && p !== undefined; i++) { if (await ev(`return !location.href.startsWith('http://127') || !!document.querySelector('main')?.children.length`).catch(() => false)) break; await sleep(100); } };
  const shot = async (n) => { const { writeFile } = await import('node:fs/promises'); await writeFile(DIR + n, Buffer.from((await s('Page.captureScreenshot')).data, 'base64')); };
  await goto();
  return { s, ev, goto, shot };
}
const S = `const S=await import('/js/store.js'),D=await import('/js/drive.js');`;
const signIn = (d) => d.ev(S + `await S.setSetting('token',{value:'x',expires:Date.now()+3e6});await S.setSetting('driveOn',true);await D.sync();return D.status().text`);
try {
  const all = (d, k) => d.ev(S + `return S.all('${k}')`), text = (d) => d.ev(`return document.querySelector('main').innerText`), set = (d, k) => d.ev(S + `return S.setting('${k}')`);
  const press = (d, t) => d.ev(`const b=[...document.querySelectorAll('dialog button, main button')].filter(b=>b.textContent.trim()==='${t}').at(-1);if(!b)throw Error('no ${t}');b.click();await new Promise(r=>setTimeout(r,500))`);
  const open = async (d, h) => { await d.ev(`location.hash='${h}'`); await sleep(250); };
  const raw = (path, body, h = {}) => fetch(SVC + path, { method: 'POST', headers: { Origin: 'http://127.0.0.1:8791', ...h }, body: JSON.stringify(body) });
  // goes to Google and back the way the real page does
  const google = async (d, label, code = 'code1') => { await d.s('Fetch.enable', { patterns: [{ urlPattern: 'https://www.googleapis.com/*' }, { urlPattern: 'https://accounts.google.com/*' }] }); let asked; const catcher = async (m) => { if (m.method === 'Fetch.requestPaused' && m.params.request.url.startsWith('https://accounts.google.com')) asked = new URL(m.params.request.url); }; handlers.push(catcher);
    await press(d, label).catch(() => {}); for (let i = 0; i < 30 && !asked; i++) await sleep(100); const q = asked.searchParams; G.challenge = q.get('code_challenge'); assert.deepEqual([q.get('response_type'), q.get('access_type'), q.get('prompt'), q.get('code_challenge_method')], ['code', 'offline', 'consent', 'S256']);
    await d.s('Page.navigate', { url: `http://127.0.0.1:8791/?state=${q.get('state')}&code=${code}&scope=https://www.googleapis.com/auth/drive.file` }); await sleep(900); for (let i = 0; i < 80; i++) { if (await d.ev(`const t=document.querySelector('.sync')?.innerText;return !!t&&!/Syncing/.test(t)&&!location.search`).catch(() => false)) break; await sleep(100); } await sleep(300); };
  handlers[0] = ((was) => async (m) => (m.params?.request?.url.startsWith('https://accounts') ? undefined : was(m)))(handlers[0]);
  const sent = []; handlers.push(m => { if (m.method === 'Network.requestWillBeSent' && m.params.request.url.startsWith(SVC)) sent.push(m.params.request.url + ' ' + (m.params.request.postData || '')); });
  const A = await device(); await A.s('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true }); await A.ev(`await navigator.serviceWorker.ready`); await A.goto('#/settings'); assert.match(await text(A), /Reminders need Google Drive connected/);
  await google(A, 'Connect Google Drive', 'wrong'); assert.match(await A.ev(`return document.body.innerText`), /could not be finished/); assert.ok(!await set(A, 'service'));
  await A.goto('#/settings'); await google(A, 'Connect Google Drive'); assert.equal(await A.ev(`return location.search+location.hash`), '#/settings'); assert.match(await text(A), /Synced with Drive/); console.log('ok signs in through the service');
  // an hour later: no tap needed
  const gone = async (d) => d.ev(S + `await S.setSetting('token',null);await D.sync();return D.status().text`);
  G.live.clear(); assert.equal(await gone(A), 'Synced with Drive'); assert.ok(G.calls.at(-1).grant_type === 'refresh_token'); const calls = G.calls.length; assert.equal(await gone(A), 'Synced with Drive'); assert.equal(G.calls.length, calls); await A.ev(S + `await S.setSetting('token',{value:'stale',expires:Date.now()+3e6});await D.sync()`); assert.ok((await set(A, 'token')).value !== 'stale'); console.log('ok stays signed in');
  // strangers
  assert.equal((await raw('token', {})).status, 401); assert.equal((await raw('reminders', { times: [] }, { Authorization: 'Bearer nope' })).status, 401); assert.equal((await fetch(SVC + 'token', { method: 'POST', headers: { Origin: 'https://evil.example' } })).status, 403); assert.equal((await raw('constructor', {})).status, 404); const key = (await set(A, 'service')).key, mine = { Authorization: 'Bearer ' + key };
  assert.equal((await raw('push', { endpoint: 'https://evil.example/x' }, mine)).status, 400); assert.equal((await raw('reminders', { times: 'x' }, mine)).status, 400);
  const B = await device(); await B.goto('#/settings'); G.account = 'stranger'; await google(B, 'Connect Google Drive'); assert.match(await B.ev(`return document.body.innerText`), /different Google account/); G.account = 'me'; console.log('ok strangers are refused');
  // reminders
  const hook = `if(location.protocol!=='about:'){Object.defineProperty(Notification,'permission',{get:()=>'granted',configurable:true});Notification.requestPermission=async()=>'granted';if(self.PushManager){const P=PushManager.prototype;let sub=JSON.parse(localStorage.getItem('fakeSub')||'null');const wrap=(k)=>({endpoint:'http://127.0.0.1:8780/push/'+localStorage.getItem('who'),options:{applicationServerKey:Uint8Array.from(k).buffer},unsubscribe:async()=>{localStorage.removeItem('fakeSub');sub=null;return true}});P.getSubscription=async()=>sub&&wrap(sub);P.subscribe=async(o)=>{sub=[...o.applicationServerKey];localStorage.setItem('fakeSub',JSON.stringify(sub));return wrap(sub)}}}`;
  for (const [d, who] of [[A, 'phone'], [B, 'laptop']]) { await d.s('Page.addScriptToEvaluateOnNewDocument', { source: hook }); await d.goto('#/settings'); await d.ev(`localStorage.setItem('who','${who}')`); }
  await press(A, 'Turn on reminders'); await sleep(700); assert.match(await text(A), /On for this device/); assert.equal(await A.ev(`return document.querySelector('[data-key=morning]').value`), '07:30'); await A.ev(`document.querySelector('.toast')?.remove();[...document.querySelectorAll('h2')].find(h=>h.textContent==='Reminders').scrollIntoView()`); await A.shot('on-settings.png');
  await press(A, 'Send a test'); await sleep(500); assert.equal(rings.length, 1); assert.deepEqual([rings[0].url, rings[0].size, rings[0].signed, rings[0].claims.aud, rings[0].ttl], ['/push/phone', 0, true, 'http://127.0.0.1:8780', '7200']); assert.ok(!/@|mailto/.test(rings[0].claims.sub)); console.log('ok a signed, empty ring reaches the push service');
  // a task for the next minute, typed in words, rings on time
  const due = new Date(Math.ceil((Date.now() + 12_000) / 60_000) * 60_000), hhmm = `${String(due.getHours()).padStart(2, '0')}:${String(due.getMinutes()).padStart(2, '0')}`;
  await open(A, '#/tasks'); await A.ev(`const i=document.querySelector('[data-key=addtask]');i.value='Secret dentist at ${hhmm}';i.dispatchEvent(new Event('input'))`); await A.shot('on-type.png'); await A.ev(`document.querySelector('[data-key=addtask]').closest('form').requestSubmit();await new Promise(r=>setTimeout(r,600))`); assert.equal((await all(A, 'task'))[0].remind, hhmm); await A.ev(S + `await D.sync()`); const list = await set(A, 'reminders'); assert.equal(list[0].title, 'Secret dentist'); assert.equal(list[0].at, +due);
  await A.ev(`document.querySelector('.rowmain').click()`); await sleep(300); await A.shot('on-task.png'); await A.ev(`document.querySelector('dialog').close()`);
  // the other device signs in, gets the morning time, and turns on too
  await google(B, 'Connect Google Drive'); await B.goto('#/settings'); await press(B, 'Turn on reminders'); await sleep(600); assert.equal(await B.ev(`return document.querySelector('[data-key=morning]').value`), '07:30');
  for (let i = 0; i < 750 && rings.length < 3; i++) await sleep(100); assert.deepEqual(rings.slice(1).map(r => r.url).sort(), ['/push/laptop', '/push/phone']); assert.ok(Math.abs(rings[1].at - due) < 4000, 'late by ' + (rings[1].at - due)); console.log(`ok rings both devices on time (${rings[1].at - due} ms)`);
  // a habit time; nothing private was ever sent; withdrawn phones are forgotten
  await open(A, '#/habits'); await press(A, 'New habit'); await A.ev(`const d=document.querySelector('dialog');d.querySelector('input[type=text]').value='Read';d.querySelector('input[type=time]').value='21:15'`); await A.shot('on-habit.png'); await press(A, 'Save'); await sleep(600); assert.ok((await set(A, 'reminders')).some(r => r.title === 'Read' && r.body === 'Habit'));
  pushStatus = 410; await open(A, '#/settings'); await press(A, 'Send a test'); await sleep(400); assert.match(await A.ev(`return document.body.innerText`), /did not go out/); pushStatus = 201; assert.ok(sent.length > 8 && !/dentist|Read|habit|task/i.test(sent.join(' ')), 'private words sent'); console.log('ok habits, and a withdrawn phone is forgotten');
  // access withdrawn at Google: asks once, keeps working after
  G.refresh = 'changed'; G.live.clear(); await A.ev(S + `await S.setSetting('token',null);await D.sync()`); assert.equal(await A.ev(S + `return D.status().text`), 'Synced with Drive' === '' ? '' : 'Tap to sync'); G.refresh = 'good'; await A.goto('#/settings'); await google(A, 'Stay signed in'); assert.match(await text(A), /Synced with Drive/); assert.equal((await raw('token', {}, mine)).status, 401, 'old key replaced'); mine.Authorization = 'Bearer ' + (await set(A, 'service')).key; assert.equal((await raw('token', {}, mine)).status, 200); console.log('ok access withdrawn, then signed in again');
  // leaving
  await press(A, 'Disconnect'); await sleep(500); assert.match(await text(A), /Connect Google Drive/); assert.equal((await raw('token', {}, mine)).status, 401); await B.goto('#/settings'); await press(B, 'Disconnect'); await sleep(500); G.account = 'stranger'; await B.goto('#/settings'); await google(B, 'Connect Google Drive'); assert.match(await text(B), /Synced with Drive/); console.log('ok leaving on the last device clears the service');
  // service and network down: the app itself carries on
  cf.kill(); await sleep(300); await B.ev(S + `await S.setSetting('token',null);await D.sync()`); assert.equal(await B.ev(S + `return D.status().text`), 'Could not reach Drive'); srv.closeAllConnections(); await new Promise(r => srv.close(r)); await B.goto('#/tasks'); assert.match(await text(B), /Tasks/); await A.goto('#/settings'); assert.equal(await A.ev(`return document.documentElement.scrollWidth`), 375); console.log('ok works with the service down and offline');
  console.log('errors:', errors.filter(e => !/401|403|502|favicon|ERR_CONNECTION_REFUSED/.test(e)));
} catch (e) { console.error(cflog.slice(-600)); console.error('FAIL', e, errors, requests.slice(-8)); } finally { chrome.kill(); srv.close(); srv.closeAllConnections(); setTimeout(() => process.exit(), 300); }
