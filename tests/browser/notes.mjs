import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import assert from 'node:assert/strict';
const ROOT = process.argv[2], DIR = (process.env.OUT || (await import('node:os')).tmpdir()).replace(/\/?$/, '/');
const mime = { html:'text/html', js:'text/javascript', css:'text/css', png:'image/png', webmanifest:'application/manifest+json' };
const srv = createServer(async (q, r) => { const p = q.url.split('?')[0]; const f = p === '/' ? 'index.html' : p.slice(1);
  try { const b = await readFile(`${ROOT}/${f}`); r.writeHead(200, { 'content-type': mime[f.split('.').pop()] }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise(r => srv.listen(8797, '127.0.0.1', r));
const chrome = spawn(process.argv[3], ['--headless=new', '--remote-debugging-port=9335', `--user-data-dir=${await mkdtemp(DIR + 'prof-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
let v; for (let i = 0; i < 50 && !v; i++) { await new Promise(r => setTimeout(r, 200)); v = await fetch('http://127.0.0.1:9335/json/version').then(r => r.json()).catch(() => 0); }
const ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const wait = new Map(), errors = [], handlers = [];
ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { const [ok, no] = wait.get(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); }
  else { if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description); if (m.method==='Log.entryAdded'&&m.params.entry.level==='error') errors.push(m.params.entry.text+' '+m.params.entry.url); handlers.forEach(h => h(m)); } };
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { wait.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params, sessionId })); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
// ---- fake Drive, shared by all "devices"
let media = 0; const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const files = []; let uploads = 0, requests = [];
handlers.push(async (m) => { if (m.method !== 'Fetch.requestPaused') return;
  const { requestId, request } = m.params, u = new URL(request.url), S = m.sessionId;
  const cors = [{ name:'Access-Control-Allow-Origin', value:'*' }, { name:'Access-Control-Allow-Headers', value:'*, authorization, content-type, x-upload-content-type' }, { name:'Access-Control-Allow-Methods', value:'*, PUT, PATCH' }, { name:'Access-Control-Expose-Headers', value:'Location' }];
  const reply = (o, extra = []) => send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [...cors, ...extra], body: Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64') }, S);
  if (request.method === 'OPTIONS') return reply({});
  requests.push(request.method + ' ' + u.pathname);
  const post = async () => (await send('Fetch.getRequestPostData', { requestId }, S).catch(() => null))?.postData ?? request.postData ?? (request.postDataEntries||[]).map(e => Buffer.from(e.bytes||'', 'base64')).join('');
  if (u.searchParams.has('q')) { const role = u.searchParams.get('q').match(/value='(\w+)'/)[1]; return reply({ files: files.filter(f => f.role === role) }); }
  if (u.searchParams.get('alt') === 'media') { const f = files.find(f => u.pathname.endsWith(f.id)); if (/\.(png|jpg)$/.test(f.name || '')) { media++; return send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [...cors, { name: 'content-type', value: 'image/png' }], body: PNG }, S); } return reply(f.content); }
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
  const goto = async (p = '') => { await s('Page.navigate', { url: 'about:blank' }); await s('Page.navigate', { url: 'http://127.0.0.1:8797/' + p }); await sleep(900); for (let i = 0; i < 80 && p !== undefined; i++) { if (await ev(`return !location.href.startsWith('http://127') || !!document.querySelector('main')?.children.length`).catch(() => false)) break; await sleep(100); } };
  const shot = async (n) => { const { writeFile } = await import('node:fs/promises'); await writeFile(DIR + n, Buffer.from((await s('Page.captureScreenshot')).data, 'base64')); };
  await goto();
  return { s, ev, goto, shot };
}
const S = `const S=await import('/js/store.js'),D=await import('/js/drive.js');`;
const signIn = (d) => d.ev(S + `await S.setSetting('token',{value:'x',expires:Date.now()+3e6});await S.setSetting('driveOn',true);await D.sync();return D.status().text`);
try {
  const A = await device(); await A.ev(`await navigator.serviceWorker.ready`); await A.goto();
  const text = (d) => d.ev(`return document.querySelector('main').innerText`), press = (d, t) => d.ev(`const b=[...document.querySelectorAll('main button')].find(b=>b.textContent.trim()==='${t}');if(!b)throw Error('no ${t}');b.click();await new Promise(r=>setTimeout(r,120))`);
  const open = async (d, h) => { await d.ev(`location.hash='${h}'`); await sleep(150); };
  await A.ev(S + `S.add('container',{type:'projects',title:'Japan trip',outcome:'',due:null});S.add('note',{id:'n1',title:'Packing list',body:'bring #travel adapters',parentId:null});S.add('note',{id:'n2',title:'Main',body:'',parentId:null});S.add('task',{title:'Buy bag #Travel',due:null,parentId:null,done:false})`);
  await open(A, '#/note/n2'); assert.ok(await A.ev(`return !!document.querySelector('textarea.body')`), 'empty note opens for writing');
  const type = async (s) => { for (const c of s) { await A.s('Input.insertText', { text: c }); } await sleep(60); };
  const key = (k, c) => A.s('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: c }).then(() => A.s('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: c }));
  await A.ev(`document.querySelector('.body').focus()`); await type('See [[pack'); assert.deepEqual(await A.ev(`return [...document.querySelectorAll('.suggest button')].map(b=>b.textContent)`), ['Packing list', 'packNew note']); assert.ok(await A.ev(`const b=document.querySelector('.suggest').getBoundingClientRect(),t=document.querySelector('#tabs').getBoundingClientRect();return b.top>=0&&b.bottom<=t.top`), 'list visible'); await A.shot('suggest.png'); await key('Enter', 13); await type(' and [[jap'); await key('Tab', 9); await type(' and [[Hotel ideas]] #tra'); await key('Enter', 13);
  assert.equal(await A.ev(S + `return S.get('n2').body`), 'See [[Packing list]] and [[Japan trip]] and [[Hotel ideas]] #travel '); console.log('ok suggestions by keyboard');
  // photo: 4000px canvas through the real picker input
  await A.ev(`const c=document.createElement('canvas');c.width=4000;c.height=3000;const g=c.getContext('2d');g.fillStyle='#2a7';g.fillRect(0,0,4000,3000);g.fillStyle='#fd4';g.fillRect(900,700,1500,1200);const b=await new Promise(r=>c.toBlob(r,'image/png'));const t=new DataTransfer();t.items.add(new File([b],'IMG [1].png',{type:'image/png'}));t.items.add(new File(['junk'],'bad.heic',{type:'image/heic'}));const i=document.querySelector('.notebar input[type=file]');i.files=t.files;i.dispatchEvent(new Event('change'));await new Promise(r=>setTimeout(r,1500))`);
  const f = await A.ev(S + `const f=S.all('file')[0],b=await S.getBlob(f.id),i=await createImageBitmap(b);return [S.all('file').length,f.name,f.mime,i.width,f.ownerId]`); assert.deepEqual(f.slice(0, 1).concat(f.slice(2)), [1, 'image/jpeg', 1800, 'n2']);
  assert.ok(await A.ev(`return !!document.querySelector('.body')&&document.activeElement===document.querySelector('.body')||document.querySelector('.body').value.includes('photo:')`));
  await press(A, 'Done'); await sleep(300); assert.deepEqual(await A.ev(`return [document.querySelectorAll('.prose a.wiki').length,document.querySelectorAll('.prose button.wiki').length,document.querySelector('.prose .tag').textContent,document.querySelector('.photo img').naturalWidth>0]`), [2, 1, '#travel', true]); assert.ok(!(await text(A)).includes('IMG')); await A.shot('linked.png'); console.log('ok photo shrunk and shown; unreadable picture refused');
  // backlinks, rename, shared tag
  await open(A, '#/note/n1'); assert.match(await text(A), /Linked from\s+Main/); await A.ev(`const t=document.querySelector('.title');t.value='Luggage';t.dispatchEvent(new Event('input'))`); await open(A, '#/note/n2'); assert.equal(await A.ev(`return document.querySelector('.prose a.wiki').textContent`), 'Luggage'); await A.ev(`document.querySelector('.prose a.wiki').click()`); await sleep(100); assert.equal(await A.ev(`return location.hash`), '#/note/n1'); console.log('ok backlinks, and links survive a rename');
  await open(A, '#/note/n2'); await A.ev(`document.querySelector('.prose button.wiki').click()`); await sleep(150); assert.equal(await A.ev(`return document.querySelector('.title').value`), 'Hotel ideas'); assert.match(await text(A), /Linked from/); console.log('ok new note from a link');
  await open(A, '#/search'); assert.equal(await A.ev(`return document.querySelector('.chips .tag').textContent`), '#travel3'); await open(A, '#/tag/travel'); const tv = await text(A); assert.ok(/Luggage/.test(tv) && /Main/.test(tv) && /Buy bag/.test(tv)); await open(A, '#/tag/%E0%A4%A'); assert.match(await text(A), /Nothing has this tag/); console.log('ok tags');
  // reviews
  await A.ev(S + `const d=new Date();const p=new Date(d.getFullYear(),d.getMonth()-1,10,12).getTime();S.add('task',{title:'Old win',done:true,doneAt:p,due:null,parentId:null});S.add('habit',{title:'Run',days:[0,1,2,3,4,5,6],createdAt:new Date(d.getFullYear(),d.getMonth()-1,1,12).getTime()});const h=S.all('habit')[0];const L=await import('/js/logic.js');for(let i=1;i<=10;i++)S.setCheck(h.id,L.dayKey(new Date(d.getFullYear(),d.getMonth()-1,i,12)),true)`);
  await open(A, '#/review/month'); let rv = await text(A); assert.match(rv, /December 2026/); assert.match(rv, /1\s+task done/); assert.match(rv, /32%/); await A.shot('review.png'); await press(A, 'Write my monthly review'); assert.match(await A.ev(`return document.querySelector('.body').value`), /1 task done[\s\S]*32% of habits[\s\S]*## What went well\?/); assert.equal(await A.ev(S + `return S.get('review-2026-12').title`), 'Monthly review: December 2026');
  await open(A, '#/inbox'); assert.ok(!(await text(A)).includes('Monthly review')); await open(A, '#/review/year'); assert.match(await text(A), /Monthly review: December 2026/); await open(A, '#/review'); assert.match(await text(A), /Clear the inbox/); console.log('ok weekly, monthly, yearly reviews');
  // sync, photo fetched from Drive on the second device and kept offline
  console.log(await signIn(A)); const B = await device(); await B.ev(`await navigator.serviceWorker.ready`); await B.goto(); await signIn(B); await B.goto('#/note/n2'); await sleep(700);
  assert.deepEqual(await B.ev(`return [document.querySelector('.photo img')?.naturalWidth,document.querySelector('.prose a.wiki').textContent]`), [1, 'Luggage']); assert.equal(media, 1);
  // background upload must not disturb typing
  await B.ev(S + `const ta=(document.querySelectorAll('.notebar .btn'));[...ta].at(-1).click();const t=document.querySelector('.body');t.focus();t.setSelectionRange(3,3);window.__t=t;S.patch(S.all('file')[0].id,{x:1},{background:true})`); await sleep(100); assert.ok(await B.ev(`return window.__t.isConnected&&window.__t.selectionStart===3`)); console.log('ok typing is left alone by uploads');
  srv.closeAllConnections(); await new Promise(r => srv.close(r)); await B.ev(S + `await S.setSetting('token',null)`); await B.goto('#/note/n2'); await sleep(300); assert.equal(await B.ev(`return document.querySelector('.photo img')?.naturalWidth`), 1); console.log('ok photo on second device, also offline');
  await B.s('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true }); for (const r of ['note/n2', 'review/month', 'review/year', 'search', 'tag/travel', 'review']) { await open(B, '#/' + r); assert.equal(await B.ev(`return document.documentElement.scrollWidth`), 375, r); } await open(B, '#/review/month'); await B.shot('review-phone.png'); await open(B, '#/note/n2'); await B.ev(`[...document.querySelectorAll('.notebar .btn')].at(-1).click()`); assert.ok(await B.ev(`return document.querySelector('.notebar').offsetHeight<60&&document.documentElement.scrollWidth===375`), 'one toolbar row'); await sleep(200); await B.shot('edit-phone.png');
  console.log('errors:', errors);
} catch (e) { console.error('FAIL', e, errors, requests.slice(-8)); } finally { chrome.kill(); srv.close(); srv.closeAllConnections(); setTimeout(() => process.exit(), 300); }
