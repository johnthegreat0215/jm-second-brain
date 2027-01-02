import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import assert from 'node:assert/strict';
const ROOT = process.argv[2], DIR = (process.env.OUT || (await import('node:os')).tmpdir()).replace(/\/?$/, '/');
const mime = { html:'text/html', js:'text/javascript', css:'text/css', png:'image/png', webmanifest:'application/manifest+json' };
const srv = createServer(async (q, r) => { const p = q.url.split('?')[0]; const f = p === '/' ? 'index.html' : p.slice(1);
  try { const b = await readFile(`${ROOT}/${f}`); r.writeHead(200, { 'content-type': mime[f.split('.').pop()] }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise(r => srv.listen(8790, '127.0.0.1', r));
const chrome = spawn(process.argv[3], ['--headless=new', '--remote-debugging-port=9342', `--user-data-dir=${await mkdtemp(DIR + 'prof-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
let v; for (let i = 0; i < 50 && !v; i++) { await new Promise(r => setTimeout(r, 200)); v = await fetch('http://127.0.0.1:9342/json/version').then(r => r.json()).catch(() => 0); }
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
  const goto = async (p = '') => { await s('Page.navigate', { url: 'about:blank' }); await s('Page.navigate', { url: 'http://127.0.0.1:8790/' + p }); await sleep(900); for (let i = 0; i < 80 && p !== undefined; i++) { if (await ev(`return !location.href.startsWith('http://127') || !!document.querySelector('main')?.children.length`).catch(() => false)) break; await sleep(100); } };
  const shot = async (n) => { const { writeFile } = await import('node:fs/promises'); await writeFile(DIR + n, Buffer.from((await s('Page.captureScreenshot')).data, 'base64')); };
  await goto();
  return { s, ev, goto, shot, browserContextId };
}
const S = `const S=await import('/js/store.js'),D=await import('/js/drive.js');`;
const signIn = (d) => d.ev(S + `await S.setSetting('token',{value:'x',expires:Date.now()+3e6});await S.setSetting('driveOn',true);await D.sync();return D.status().text`);
try {
  const O = 'http://127.0.0.1:8790', A = await device(); await send('Browser.grantPermissions', { permissions: ['notifications'], origin: O, browserContextId: A.browserContextId }); await A.ev(`await navigator.serviceWorker.ready`); await A.goto('#/inbox'); assert.equal(await A.ev(`return Notification.permission`), 'granted');
  let reg; handlers.push(m => { if (m.method === 'ServiceWorker.workerRegistrationUpdated') for (const r of m.params.registrations) if (!r.isDeleted) reg = r.registrationId; }); await A.s('ServiceWorker.enable'); await sleep(400); assert.ok(reg !== undefined, 'registration');
  const notes = () => A.ev(`const r=await navigator.serviceWorker.ready;return (await r.getNotifications()).map(n=>n.title+'|'+n.body+'|'+n.data.url)`), clear = () => A.ev(`const r=await navigator.serviceWorker.ready;(await r.getNotifications()).forEach(n=>n.close());await new Promise(r=>setTimeout(r,100))`);
  let W; const worker = async () => { const t = (await send('Target.getTargets')).targetInfos.find(t => t.type === 'service_worker'); return W ||= (await send('Target.attachToTarget', { targetId: t.targetId, flatten: true })).sessionId; };
  const tell = (async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }, await worker()); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception.description); return r.result.value; });
  const ring = async () => { await tell(`try { self.dispatchEvent(new PushEvent('push')) } catch {} 0`); await sleep(500); };
  const list = (l) => A.ev(S + `await new Promise(r=>setTimeout(r,500));await S.setSetting('reminders',(${JSON.stringify(l)}).map(([m,title])=>({at:Date.now()+m*60000,title,body:'Task',url:'#/tasks',tag:title})))`);
  await list([[-400, 'stale'], [-1, 'Dentist'], [0, 'Milk'], [60, 'later']]); await ring(); assert.deepEqual((await notes()).sort(), ['Dentist|Task|#/tasks', 'Milk|Task|#/tasks']); console.log('ok names what is due, and only that');
  await clear(); await ring(); assert.deepEqual(await notes(), ['Second Brain|Open to see what is next.|#/today']); await clear(); await A.ev(S + `await S.setSetting('testRing',Date.now())`); await ring(); assert.deepEqual(await notes(), ['Reminders are working|This is what one looks like.|#/today']); await clear(); console.log('ok never shown twice; test ring');
  await A.ev(S + `await S.setSetting('rungUpTo',0)`); await list([-3, -2, -1, -1, 0].map((m, i) => [m, 'T' + i])); await ring(); assert.deepEqual(await notes(), ['T0|And 4 more now|#/today']); console.log('ok many at once become one');
  await list([[0, 'Tap me']]); await A.ev(S + `await S.setSetting('rungUpTo',0)`); await ring(); await tell(`(async()=>{const [n]=await self.registration.getNotifications({tag:'Tap me'});try{self.dispatchEvent(new NotificationEvent('notificationclick',{notification:n}))}catch{}})()`); await sleep(500); assert.equal(await A.ev(`return location.hash`), '#/tasks'); console.log('ok a tap opens the right page');
  console.log('errors:', errors);
} catch (e) { console.error('FAIL', e, errors, requests.slice(-8)); } finally { chrome.kill(); srv.close(); srv.closeAllConnections(); setTimeout(() => process.exit(), 300); }
