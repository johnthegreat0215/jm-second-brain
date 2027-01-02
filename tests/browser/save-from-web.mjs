import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import assert from 'node:assert/strict';
const ROOT = process.argv[2], DIR = (process.env.OUT || (await import('node:os')).tmpdir()).replace(/\/?$/, '/');
const mime = { html:'text/html', js:'text/javascript', css:'text/css', png:'image/png', webmanifest:'application/manifest+json' };
const srv = createServer(async (q, r) => { const p = q.url.split('?')[0]; const f = p === '/' ? 'index.html' : p.slice(1);
  try { const b = await readFile(`${ROOT}/${f}`); r.writeHead(200, { 'content-type': mime[f.split('.').pop()] }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise(r => srv.listen(8793, '127.0.0.1', r));
const chrome = spawn(process.argv[3], ['--headless=new', '--remote-debugging-port=9339', `--user-data-dir=${await mkdtemp(DIR + 'prof-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
let v; for (let i = 0; i < 50 && !v; i++) { await new Promise(r => setTimeout(r, 200)); v = await fetch('http://127.0.0.1:9339/json/version').then(r => r.json()).catch(() => 0); }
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
  const goto = async (p = '') => { await s('Page.navigate', { url: 'about:blank' }); await s('Page.navigate', { url: 'http://127.0.0.1:8793/' + p }); await sleep(900); for (let i = 0; i < 80 && p !== undefined; i++) { if (await ev(`return !location.href.startsWith('http://127') || !!document.querySelector('main')?.children.length`).catch(() => false)) break; await sleep(100); } };
  const shot = async (n) => { const { writeFile } = await import('node:fs/promises'); await writeFile(DIR + n, Buffer.from((await s('Page.captureScreenshot')).data, 'base64')); };
  await goto();
  return { s, ev, goto, shot };
}
const S = `const S=await import('/js/store.js'),D=await import('/js/drive.js');`;
const signIn = (d) => d.ev(S + `await S.setSetting('token',{value:'x',expires:Date.now()+3e6});await S.setSetting('driveOn',true);await D.sync();return D.status().text`);
try {
  const A = await device(); await A.s('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true }); await A.ev(`await navigator.serviceWorker.ready`); await A.goto('#/inbox');
  const all = (d, k) => d.ev(S + `return S.all('${k}')`), text = (d) => d.ev(`return document.querySelector('main').innerText`), until = async (d, e) => { for (let i = 0; i < 60; i++) { if (await d.ev(`return !!(${e})`).catch(() => false)) return; await sleep(100); } throw Error('timeout ' + e); };
  const fields = (d) => d.ev(`return [...document.querySelectorAll('dialog .field input, dialog .field textarea')].map(i=>i.value)`), press = (d, t) => d.ev(`const b=[...document.querySelectorAll('dialog button')].find(b=>b.textContent.trim()==='${t}');if(!b)throw Error('no ${t}');b.click();await new Promise(r=>setTimeout(r,250))`);
  // paste route, as on an iPhone
  await A.ev(`document.querySelector('.fab').click()`); await press(A, 'Save a web page'); await A.ev(`Object.defineProperty(navigator,'clipboard',{configurable:true,value:{readText:async()=>'https://site.com/how-to-rest-well?utm_source=x'}})`); await press(A, 'Paste'); assert.deepEqual(await fields(A), ['https://site.com/how-to-rest-well', 'How to rest well', '']); await A.shot('c-form.png'); await press(A, 'Save');
  let n = (await all(A, 'note'))[0], l = (await all(A, 'link'))[0]; assert.deepEqual([n.title, n.parentId, l.url, l.ownerId], ['How to rest well', null, 'https://site.com/how-to-rest-well', n.id]); assert.match(await A.ev(`return document.querySelector('.toast').innerText`), /Saved to Inbox\s+Open/); console.log('ok paste a link');
  await A.ev(`document.querySelector('.fab').click()`); await press(A, 'Save a web page'); await press(A, 'Save'); assert.match(await A.ev(`return document.querySelector('dialog .late').innerText`), /Add a link or some text/); await A.ev(`const i=document.querySelector('dialog .field input');i.value='javascript:alert(1)'`); await press(A, 'Save'); assert.match(await A.ev(`return document.querySelector('dialog .late').innerText`), /does not look right/); await A.ev(`document.querySelector('dialog').close()`); assert.equal((await all(A, 'note')).length, 1); console.log('ok empty and unsafe links refused');
  // Android share: a real form post through the offline worker, server switched off for it
  const share = async (t, files) => { await A.ev(`const f=document.createElement('form');f.method='post';f.enctype='multipart/form-data';f.action='./share';for(const [k,v] of ${JSON.stringify(Object.entries(t))}){const i=document.createElement('textarea');i.name=k;i.value=v;f.append(i)}if(${files}){const c=document.createElement('canvas');c.width=40;c.height=30;const b=await new Promise(r=>c.toBlob(r,'image/png'));const d=new DataTransfer();d.items.add(new File([b],'pic.png',{type:'image/png'}));d.items.add(new File(['%PDF-1.4 x'],'doc.pdf',{type:'application/pdf'}));const i=document.createElement('input');i.type='file';i.name='files';i.multiple=true;i.files=d.files;f.append(i)}document.body.append(f);setTimeout(()=>f.submit(),20)`); await sleep(900); };
  await A.ev(S + `S.add('container',{id:'c1',type:'resources',title:'Reading',outcome:'',due:null})`); srv.closeAllConnections(); await new Promise(r => srv.close(r));
  await share({ title: '', text: '“A line I liked”\nhttps://site.com/post-about-tea#:~:text=A', url: '' }, false); await until(A, `document.querySelector('dialog')`); assert.deepEqual(await fields(A), ['https://site.com/post-about-tea', 'A line I liked', '']); assert.equal(await A.ev(`return location.search+location.pathname`), '/'); await A.ev(`const p=document.querySelector('dialog .pick');p.value='c1';p.dispatchEvent(new Event('change'))`); await press(A, 'Save'); n = (await all(A, 'note')).find(n => n.title === 'A line I liked'); assert.equal(n.parentId, 'c1');
  await share({ title: 'Trip', text: 'Two files', url: '' }, true); await until(A, `document.querySelector('dialog')`); assert.match(await A.ev(`return document.querySelector('dialog').innerText`), /With 2 files: pic\.png, doc\.pdf/); await press(A, 'Save'); await sleep(300); n = (await all(A, 'note')).find(n => n.title === 'Trip'); assert.match(n.body, /^Two files\n\n!\[pic\]\(photo:\w+\)$/); assert.deepEqual((await all(A, 'file')).map(f => [f.ownerId === n.id, f.mime]).sort(), [[true, 'application/pdf'], [true, 'image/png']]); assert.equal(await A.ev(`return (await caches.keys()).includes('shared-inbox')`), false); console.log('ok Android share, with files, offline');
  // the same page again joins its note
  await share({ title: 'Tea', text: 'Second part', url: 'https://site.com/post-about-tea?fbclid=9' }, false); await until(A, `document.querySelector('dialog')`); assert.match(await A.ev(`return document.querySelector('dialog .check').innerText`), /Already saved\. Add to “A line I liked”/); await press(A, 'Save'); n = (await all(A, 'note')).find(n => n.title === 'A line I liked'); assert.equal(n.body, 'Second part'); assert.equal((await all(A, 'link')).length, 2); console.log('ok a page saved before is recognised');
  await new Promise(r => srv.listen(8793, r));
  // browser button from another site, in a desktop window
  const B = await device(); await B.s('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false }); await B.goto('#/settings'); const mark = await B.ev(`return document.querySelector('.bookmark').href`); assert.ok(mark.startsWith('javascript:')); await B.ev(`document.querySelector('.bookmark').scrollIntoView({block:'center'})`); await B.shot('c-settings.png');
  await B.s('Page.navigate', { url: 'http://localhost:8793/css/app.css?utm_campaign=z' }); await sleep(400); await B.ev(`document.title='A page & more';document.body.textContent='Keep this part. Not this.';const r=document.createRange();r.setStart(document.body.firstChild,0);r.setEnd(document.body.firstChild,15);getSelection().addRange(r)`);
  const before = new Set((await send('Target.getTargets')).targetInfos.map(t => t.targetId)); await B.s('Runtime.evaluate', { expression: decodeURIComponent(mark.slice(11)), userGesture: true }); await sleep(1500);
  const pop = (await send('Target.getTargets')).targetInfos.find(t => t.type === 'page' && !before.has(t.targetId)); assert.ok(pop && !/clip=/.test(pop.url), pop?.url); const { sessionId } = await send('Target.attachToTarget', { targetId: pop.targetId, flatten: true }); const P = { s: (m, p) => send(m, p, sessionId), ev: async (e) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${e}})()`, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception.description); return r.result.value; } };
  assert.deepEqual(await fields(P), ['http://localhost:8793/css/app.css', 'A page & more', 'Keep this part.']); const { writeFile } = await import('node:fs/promises'); await writeFile(DIR + 'c-popup.png', Buffer.from((await P.s('Page.captureScreenshot')).data, 'base64')); await press(P, 'Save'); assert.match(await P.ev(`return document.querySelector('dialog').innerText`), /Saved to Inbox/); await sleep(1600); assert.ok(!(await send('Target.getTargets')).targetInfos.some(t => t.targetId === pop.targetId), 'popup closes'); await B.goto('#/inbox'); assert.match(await text(B), /A page & more[\s\S]*Keep this part\./); console.log('ok browser button from another site');
  assert.equal(await A.ev(`location.hash='#/settings';await new Promise(r=>setTimeout(r,200));return document.documentElement.scrollWidth`), 375); assert.ok(await signIn(B)); await signIn(A); assert.ok((await all(A, 'note')).some(n => n.title === 'A page & more')); console.log('ok syncs');
  console.log('errors:', errors.filter(e => !/css\/app\.css|favicon/.test(e)));
} catch (e) { console.error('FAIL', e, errors, requests.slice(-8)); } finally { chrome.kill(); srv.close(); srv.closeAllConnections(); setTimeout(() => process.exit(), 300); }
