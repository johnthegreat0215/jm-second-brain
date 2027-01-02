import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import assert from 'node:assert/strict';
const ROOT = process.argv[2], DIR = (process.env.OUT || (await import('node:os')).tmpdir()).replace(/\/?$/, '/');
const mime = { html:'text/html', js:'text/javascript', css:'text/css', png:'image/png', webmanifest:'application/manifest+json' };
const srv = createServer(async (q, r) => { const p = q.url.split('?')[0]; const f = p === '/' ? 'index.html' : p.slice(1);
  try { const b = await readFile(`${ROOT}/${f}`); r.writeHead(200, { 'content-type': mime[f.split('.').pop()] }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise(r => srv.listen(8794, '127.0.0.1', r));
const chrome = spawn(process.argv[3], ['--headless=new', '--remote-debugging-port=9338', `--user-data-dir=${await mkdtemp(DIR + 'prof-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
let v; for (let i = 0; i < 50 && !v; i++) { await new Promise(r => setTimeout(r, 200)); v = await fetch('http://127.0.0.1:9338/json/version').then(r => r.json()).catch(() => 0); }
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
  const goto = async (p = '') => { await s('Page.navigate', { url: 'about:blank' }); await s('Page.navigate', { url: 'http://127.0.0.1:8794/' + p }); await sleep(900); for (let i = 0; i < 80 && p !== undefined; i++) { if (await ev(`return !location.href.startsWith('http://127') || !!document.querySelector('main')?.children.length`).catch(() => false)) break; await sleep(100); } };
  const shot = async (n) => { const { writeFile } = await import('node:fs/promises'); await writeFile(DIR + n, Buffer.from((await s('Page.captureScreenshot')).data, 'base64')); };
  await goto();
  return { s, ev, goto, shot };
}
const S = `const S=await import('/js/store.js'),D=await import('/js/drive.js');`;
const signIn = (d) => d.ev(S + `await S.setSetting('token',{value:'x',expires:Date.now()+3e6});await S.setSetting('driveOn',true);await D.sync();return D.status().text`);
try {
  const A = await device(); await A.s('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true }); await A.ev(`await navigator.serviceWorker.ready`); await A.goto('#/today');
  const text = (d) => d.ev(`return document.querySelector('main').innerText`), click = (d, q) => d.ev(`const e=document.querySelector('${q}');if(!e)throw Error('no ${q}');e.click();await new Promise(r=>setTimeout(r,150))`), open = async (d, h) => { await d.ev(`location.hash='${h}'`); await sleep(150); };
  assert.match(await text(A), /Highlight the best lines/); await open(A, '#/resurface'); assert.match(await text(A), /Nothing to reread yet/);
  await A.ev(S + `const ago=(n)=>Date.now()-n*864e5;const c=S.add('container',{type:'resources',title:'Reading',outcome:'',due:null});for(let i=0;i<4;i++)S.add('note',{id:'n'+i,title:'Book '+i,body:'text ==Idea A'+i+' that is worth keeping for a long time==\\n==Idea B'+i+'== and ==Idea C'+i+'==',parentId:c.id,createdAt:ago(40+i)});S.add('note',{id:'arch',title:'Old',body:'==Archived idea==',parentId:null,archived:true,createdAt:ago(50)});const d=new Date();const y=new Date(d.getFullYear()-1,d.getMonth(),d.getDate(),12);S.add('note',{id:'yr',title:'Last year note',body:'hello',parentId:null,createdAt:y.getTime()})`);
  await open(A, '#/today'); assert.match(await text(A), /Reread 5 highlights[\s\S]*1 note from this day/); await A.ev(`document.querySelector('.gem').scrollIntoView()`); await A.shot('r-today.png'); await click(A, '.gem'); assert.match(await text(A), /1 of 5[\s\S]*Show sooner\s+3 days\s+Got it\s+7 days[\s\S]*A year ago[\s\S]*Last year note/); await A.shot('r-card.png');
  const card = () => A.ev(`return document.querySelector('.recall mark')?.textContent||''`), first = await card(); await click(A, '[data-key=later]'); assert.notEqual(await card(), first); assert.equal(await A.ev(`return document.activeElement.dataset.key`), 'later'); assert.match(await text(A), /2 of 5/); await click(A, '.toast button'); assert.equal(await card(), first); assert.match(await text(A), /1 of 5/); console.log('ok answer and undo');
  const shown = []; for (const k of ['[data-key=later]', '[data-key=soon]', '.recall .textbtn', '[data-key=later]']) { shown.push(await card()); await click(A, k); } assert.match(await text(A), /5 of 5/); assert.equal(new Set(shown).size, 4); assert.ok(!shown.some(s => /Archived/.test(s)));
  const last = await card(); assert.equal(await signIn(A), 'Synced with Drive'); const B = await device(); await signIn(B); await B.goto('#/resurface'); assert.equal(await B.ev(`return document.querySelector('.recall mark').textContent`), last); assert.match(await text(B), /5 of 5/); await click(B, '[data-key=later]'); assert.match(await text(B), /Done for today/); await B.ev(S + `await D.sync()`); await A.ev(S + `await D.sync()`); await sleep(150); assert.match(await text(A), /Done for today/); await open(A, '#/today'); assert.match(await text(A), /Done for today\. More tomorrow/); console.log('ok five a day, same set on both devices');
  // two days on, a fresh set; three days on, the "sooner" one is first
  await A.s('Page.addScriptToEvaluateOnNewDocument', { source: `{const R=Date,o=3*864e5;Date=class extends R{constructor(...a){a.length?super(...a):super(R.now()+o)}static now(){return R.now()+o}}}` }); srv.closeAllConnections(); await new Promise(r => srv.close(r)); await A.goto('#/resurface'); assert.equal(await card(), shown[1]); console.log('ok comes back after 3 days, offline');
  await open(A, '#/note/n0'); await open(A, '#/resurface'); assert.equal(await A.ev(`return document.documentElement.scrollWidth`), 375);
  console.log('errors:', errors);
} catch (e) { console.error('FAIL', e, errors, requests.slice(-8)); } finally { chrome.kill(); srv.close(); srv.closeAllConnections(); setTimeout(() => process.exit(), 300); }
