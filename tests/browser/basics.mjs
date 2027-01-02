import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import assert from 'node:assert/strict';
const ROOT = process.argv[2], DIR = (process.env.OUT || (await import('node:os')).tmpdir()).replace(/\/?$/, '/');
const mime = { html:'text/html', js:'text/javascript', css:'text/css', png:'image/png', webmanifest:'application/manifest+json' };
const srv = createServer(async (q, r) => { const p = q.url.split('?')[0]; const f = p === '/' ? 'index.html' : p.slice(1);
  try { const b = await readFile(`${ROOT}/${f}`); r.writeHead(200, { 'content-type': mime[f.split('.').pop()] }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise(r => srv.listen(8799, '127.0.0.1', r));
const chrome = spawn(process.argv[3], ['--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${await mkdtemp(DIR + 'prof-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
let v; for (let i = 0; i < 50 && !v; i++) { await new Promise(r => setTimeout(r, 200)); v = await fetch('http://127.0.0.1:9333/json/version').then(r => r.json()).catch(() => 0); }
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
  const goto = async (p = '') => { await s('Page.navigate', { url: 'about:blank' }); await s('Page.navigate', { url: 'http://127.0.0.1:8799/' + p }); await sleep(900); for (let i = 0; i < 80 && p !== undefined; i++) { if (await ev(`return !location.href.startsWith('http://127') || !!document.querySelector('main')?.children.length`).catch(() => false)) break; await sleep(100); } };
  const shot = async (n) => { const { writeFile } = await import('node:fs/promises'); await writeFile(DIR + n, Buffer.from((await s('Page.captureScreenshot')).data, 'base64')); };
  await goto();
  return { s, ev, goto, shot };
}
const S = `const S=await import('/js/store.js'),D=await import('/js/drive.js');`;
const signIn = (d) => d.ev(S + `await S.setSetting('token',{value:'x',expires:Date.now()+3e6});await S.setSetting('driveOn',true);await D.sync();return D.status().text`);
try {
  const A = await device();
  assert.equal(await A.ev(`const r=await navigator.serviceWorker.ready;return !!r.active`), true);
  await A.goto();
  assert.equal(await A.ev(`return !!navigator.serviceWorker.controller`), true); console.log('ok worker controls page');
  // OFFLINE: really stop the server
  srv.closeAllConnections(); await new Promise(r => srv.close(r));
  await A.goto('#/today');
  await A.ev(`const t=document.querySelector('.dump textarea');t.value='Offline idea\\nmore';document.querySelector('.dump .btn').click()`);
  await sleep(200); await A.goto('#/inbox');
  assert.match(await A.ev(`return document.querySelector('main').innerText`), /Offline idea/); console.log('ok offline reload + data survives');
  await A.goto('?title=Shared&url=https://x.com/a');
  assert.deepEqual(await A.ev(`return [...document.querySelectorAll('dialog .field input')].map(i=>i.value)`), ['https://x.com/a', 'Shared']); console.log('ok share target');
  await new Promise(r => srv.listen(8799, '127.0.0.1', r));
  // capture dialog, split into tasks
  await A.goto('?capture=1');
  await A.ev(`const d=document.querySelector('dialog'),t=d.querySelector('textarea');t.value='- one\\n- two';t.dispatchEvent(new Event('input'));d.querySelector('[value=task]').click();d.querySelector('.check input').click();d.querySelector('.primary').click()`);
  assert.equal(await A.ev(S + `return S.all('task').length`), 2); console.log('ok split capture');
  // editor
  const nid = await A.ev(S + `const c=S.add('container',{type:'projects',title:'P',outcome:'',due:null});const n=S.add('note',{title:'N',body:'- alpha beta\\n- gamma <img src=x onerror=alert(1)>',parentId:c.id});location.hash='#/note/'+n.id;return n.id`);
  await sleep(200);
  const out = await A.ev(S + `const q=s=>document.querySelector('main '+s);[...document.querySelectorAll('.notebar .btn')].at(-1).click();const t=q('.body');t.setSelectionRange(0,t.value.length);q('.btn.hl').click();
    const multi=t.value;t.setSelectionRange(4,9);q('.btn.b').click();const b=t.value;q('.btn.b').click();const back=t.value===multi;q('.notebar .primary').click();return [multi,b,back,document.querySelectorAll('.prose mark').length,document.querySelectorAll('.prose img').length,S.get('${nid}').body===multi]`);
  console.log(JSON.stringify(out)); assert.deepEqual(out.slice(2), [true, 2, 0, true]); console.log('ok editor, markup is inert');
  await A.shot('note.png');
  // OAuth return: wrong state rejected, right state accepted
  await A.ev(`localStorage.setItem('oauth',JSON.stringify({nonce:'n',back:'#/tasks'}))`);
  await A.goto('#access_token=evil&state=bad&scope=https://www.googleapis.com/auth/drive.file');
  assert.equal(await A.ev(S + `return D.connected()`), false);
  await A.ev(`localStorage.setItem('oauth',JSON.stringify({nonce:'n',back:'#/tasks'}))`);
  await A.goto('#access_token=tok&state=n&expires_in=3600&scope=https://www.googleapis.com/auth/drive.file');
  assert.deepEqual(await A.ev(S + `return [D.connected(),location.hash]`), [true, '#/tasks']); console.log('ok sign-in return');
  // file queued, then sync to second device
  await A.ev(S + `const id=crypto.randomUUID();await S.putBlob(id,new Blob(['hi'],{type:'text/plain'}));S.add('file',{id,ownerId:'${nid}',name:'hi.txt',mime:'text/plain',size:2,pending:true});await new Promise(r=>setTimeout(r,800));await D.sync();await new Promise(r=>setTimeout(r,800))`);
  assert.equal(await A.ev(S + `return S.all('file')[0].url`), 'https://drive.google.com/file/d/' + files.find(f => f.name === 'hi.txt').id + '/view');
  assert.equal(files.find(f => f.name === 'hi.txt').content, 'hi'); console.log('ok upload to Drive');
  const B = await device(); console.log('B:', await signIn(B));
  assert.equal(await B.ev(S + `return S.get('${nid}').title`), 'N'); console.log('ok second device gets data');
  const n0 = uploads; await B.ev(S + `await D.sync()`); assert.equal(uploads, n0); console.log('ok idle sync uploads nothing');
  // both edit same note
  await A.ev(S + `S.patch('${nid}',{body:'from A'})`); await sleep(20); await B.ev(S + `S.patch('${nid}',{body:'from B'});await D.sync()`);
  await A.ev(S + `await D.sync()`); await B.ev(S + `await D.sync()`);
  const bodies = `return S.all('note').filter(n=>n.id.startsWith('${nid}')).map(n=>n.body).sort()`;
  assert.deepEqual(await A.ev(S + bodies), ['from A', 'from B']); assert.deepEqual(await B.ev(S + bodies), ['from A', 'from B']); console.log('ok conflict keeps both');
  // unreadable remote is never overwritten
  const data = files.find(f => f.role === 'data'), good = data.content; data.content = '{broken'; await A.ev(S + `S.patch('${nid}',{title:'Z'});await D.sync()`); assert.equal(data.content, '{broken');
  console.log('status:', await A.ev(S + `return D.status().text`)); data.content = good;
  for (const r of ['today','inbox','tasks','calendar','calendar','habits','library/archive','library/areas','search','review','settings','c/nope','note/nope']) { await A.ev(`location.hash='#/${r}'`); await sleep(60); }
  console.log('errors:', errors);
} catch (e) { console.error('FAIL', e, errors, requests.slice(-8)); } finally { chrome.kill(); srv.close(); srv.closeAllConnections(); setTimeout(() => process.exit(), 300); }
