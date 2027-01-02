import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import assert from 'node:assert/strict';
const ROOT = process.argv[2], DIR = (process.env.OUT || (await import('node:os')).tmpdir()).replace(/\/?$/, '/');
const mime = { html:'text/html', js:'text/javascript', css:'text/css', png:'image/png', webmanifest:'application/manifest+json' };
const srv = createServer(async (q, r) => { const p = q.url.split('?')[0]; const f = p === '/' ? 'index.html' : p.slice(1);
  try { const b = await readFile(`${ROOT}/${f}`); r.writeHead(200, { 'content-type': mime[f.split('.').pop()] }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise(r => srv.listen(8795, '127.0.0.1', r));
const chrome = spawn(process.argv[3], ['--headless=new', '--remote-debugging-port=9337', `--user-data-dir=${await mkdtemp(DIR + 'prof-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
let v; for (let i = 0; i < 50 && !v; i++) { await new Promise(r => setTimeout(r, 200)); v = await fetch('http://127.0.0.1:9337/json/version').then(r => r.json()).catch(() => 0); }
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
  const goto = async (p = '') => { await s('Page.navigate', { url: 'about:blank' }); await s('Page.navigate', { url: 'http://127.0.0.1:8795/' + p }); await sleep(900); for (let i = 0; i < 80 && p !== undefined; i++) { if (await ev(`return !location.href.startsWith('http://127') || !!document.querySelector('main')?.children.length`).catch(() => false)) break; await sleep(100); } };
  const shot = async (n) => { const { writeFile } = await import('node:fs/promises'); await writeFile(DIR + n, Buffer.from((await s('Page.captureScreenshot')).data, 'base64')); };
  await goto();
  return { s, ev, goto, shot };
}
const S = `const S=await import('/js/store.js'),D=await import('/js/drive.js');`;
const signIn = (d) => d.ev(S + `await S.setSetting('token',{value:'x',expires:Date.now()+3e6});await S.setSetting('driveOn',true);await D.sync();return D.status().text`);
try {
  const A = await device(); await A.s('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true }); await A.ev(`await navigator.serviceWorker.ready`); await A.goto('#/tasks');
  const W = `const {addDays,dayKey}=await import('/js/logic.js');const w=await import('/js/when.js');const T=dayKey();`, all = (d, k) => d.ev(S + `return S.all('${k}')`), open = async (d, h) => { await d.ev(`location.hash='${h}'`); await sleep(150); };
  const type = (d, key, v, go = true) => d.ev(`const i=document.querySelector('[data-key="${key}"]');i.focus();i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('input'));await new Promise(r=>setTimeout(r,60));const w=i.closest('form').querySelector('.when').innerText;${go ? "i.closest('form').requestSubmit();await new Promise(r=>setTimeout(r,120));" : ''}return w`);
  const text = (d) => d.ev(`return document.querySelector('main').innerText`), press = (d, t) => d.ev(`const b=[...document.querySelectorAll('dialog button, main button')].filter(b=>b.textContent.trim()==='${t}').at(-1);if(!b)throw Error('no ${t}');b.click();await new Promise(r=>setTimeout(r,150))`);
  const row = (t) => `[...document.querySelectorAll('.row.task')].find(r=>r.querySelector('.rowtitle').textContent===${JSON.stringify(t)})`;
  const day = (n) => A.ev(W + `return addDays(T,${n})`), today = await day(0), tomorrow = await day(1);
  // typed dates
  assert.match(await type(A, 'addtask', 'pay rent tomorrow'), /Tomorrow/); let t = (await all(A, 'task')).find(t => t.title === 'pay rent'); assert.equal(t.due, tomorrow);
  await type(A, 'addtask', 'watch show friday', false); await A.ev(`document.querySelector('.when:not([hidden]) .textbtn').click()`); await A.ev(`document.querySelector('[data-key=addtask]').closest('form').requestSubmit()`); await sleep(100); t = (await all(A, 'task')).find(t => t.title === 'watch show friday'); assert.equal(t.due, null); console.log('ok typed dates, with a way to keep the words');
  // repeats
  assert.match(await type(A, 'addtask', 'water plants every 3 days'), /Today, Every 3 days/); await A.ev(`${row('water plants')}.querySelector('input').click()`); await sleep(150);
  let w = (await all(A, 'task')).filter(t => t.title === 'water plants'); assert.equal(w.length, 2); assert.equal(w.find(t => !t.done).due, await day(3)); assert.match(await A.ev(`return document.querySelector('.toast').innerText`), /Next one/);
  await A.ev(`document.querySelector('details').open=true;[...document.querySelectorAll('.row.task.done')].find(r=>/water/.test(r.innerText)).querySelector('input').click()`); await sleep(150); w = (await all(A, 'task')).filter(t => t.title === 'water plants'); assert.equal(w.length, 1); assert.equal(w[0].done, false);
  await A.ev(`${row('water plants')}.querySelector('input').click()`); await sleep(100); assert.equal((await all(A, 'task')).filter(t => t.title === 'water plants').length, 2); console.log('ok repeating: tick, untick, tick again');
  // editor: steps + weekly repeat
  await A.ev(`${row('pay rent')}.querySelector('.rowmain').click()`); await sleep(100); await press(A, 'Add step'); await A.s('Input.insertText', { text: 'Get cash' }); await A.ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))`); await A.s('Input.insertText', { text: 'Ask receipt' }); await press(A, 'Add step');
  await A.ev(`const s=[...document.querySelectorAll('dialog select')].find(s=>s.options[0].text==='Never');s.value='month';s.dispatchEvent(new Event('change'))`); assert.equal(await A.ev(`return document.querySelector('dialog').scrollWidth<=375`), true); await A.shot('s1-edit.png'); await press(A, 'Save');
  t = (await all(A, 'task')).find(t => t.title === 'pay rent'); assert.deepEqual([t.steps.map(s => s.text), t.repeat.unit, t.repeat.day], [['Get cash', 'Ask receipt'], 'month', Number(tomorrow.slice(8))]);
  await A.ev(`${row('pay rent')}.querySelector('.steplist input').click()`); await sleep(120); assert.match(await A.ev(`return ${row('pay rent')}.querySelector('.stepcount').innerText`), /1\/2/); await open(A, '#/search'); await A.ev(`const i=document.querySelector('main input');i.value='receipt';i.dispatchEvent(new Event('input'));await new Promise(r=>setTimeout(r,300))`); assert.match(await text(A), /pay rent/); console.log('ok steps, and search finds them');
  // top three
  await open(A, '#/tasks'); for (const n of ['one !', 'two', 'three', 'four']) await type(A, 'addtask', n); for (const n of ['two', 'three', 'four']) { await A.ev(`${row(n)}.querySelector('.star').click()`); await sleep(80); }
  assert.deepEqual((await all(A, 'task')).filter(t => t.top).map(t => t.title).sort(), ['one', 'three', 'two']); assert.match(await A.ev(`return document.querySelector('.toast').innerText`), /already have three/); await A.shot('s1-tasks.png'); await open(A, '#/today'); await A.ev(`${row('two')}.querySelector('input').click()`); await sleep(100); assert.match(await text(A), /Top three\s+one\s+three\s+two/); console.log('ok top three'); await sleep(4200); await A.shot('s1-today.png');
  // capture
  await A.ev(`document.querySelector('.fab').click()`); await sleep(100); await A.ev(`const a=document.querySelector('dialog textarea');a.value='call Ana in 2 days';a.dispatchEvent(new Event('input'))`); await sleep(60); await A.shot('s1-capture.png'); const label = await A.ev(`const b=[...document.querySelectorAll('dialog button')].find(b=>/^Make it a task for/.test(b.textContent));const t=b.textContent;b.click();return t+'|'+document.querySelector('dialog .when').innerText+'|'+b.hidden`); assert.match(label, /true$/); await press(A, 'Save'); t = (await all(A, 'task')).find(t => t.title === 'call Ana'); assert.equal(t.due, await day(2));
  await A.ev(`document.querySelector('.fab').click()`); await sleep(100); await A.ev(`const a=document.querySelector('dialog textarea');a.value='an idea for friday';a.dispatchEvent(new Event('input'))`); await press(A, 'Save'); assert.equal((await all(A, 'note'))[0].title, 'an idea for friday'); console.log('ok capture suggests a task, ideas stay ideas');
  // templates and journal
  await open(A, '#/inbox'); await press(A, 'New note'); await sleep(100); await A.shot('s1-note.png'); await press(A, 'Meeting'); let n = (await all(A, 'note')).find(n => /^Meeting: /.test(n.title)); assert.match(n.body, /## Decisions/); assert.ok(!/\{\{/.test(n.title)); assert.equal(await A.ev(`return document.querySelector('.starts')`), null);
  await A.ev(S + `S.patch('${n.id}',{title:'1:1 {{date}}',body:'Agenda {{date}}'})`); await A.ev(`document.querySelector('[aria-label="Save as template"]').click()`); await A.ev(`document.querySelector('dialog input').value='One to one';document.querySelector('dialog form').requestSubmit()`); await sleep(100); await open(A, '#/inbox'); await press(A, 'New note'); await press(A, 'One to one'); n = (await all(A, 'note')).sort((a, b) => b.createdAt - a.createdAt)[0]; assert.match(n.body, /^Agenda .*20\d\d/); console.log('ok templates, built in and own');
  await open(A, '#/today'); await press(A, 'Journal'); assert.equal(await A.ev(`return location.hash`), `#/note/journal-${today}`); assert.match(await A.ev(`return document.querySelector('.body').value`), /Three good things/); await open(A, '#/inbox'); assert.ok(!/Three good things/.test(await text(A))); await open(A, '#/journal'); assert.match(await text(A), /Open today/); assert.equal(await A.ev(`return document.querySelectorAll('.list .row').length`), 1); await open(A, '#/today'); await press(A, 'Journal'); assert.equal((await all(A, 'note')).filter(n => n.journal).length, 1); console.log('ok journal, one a day');
  // two devices tick the same turn
  assert.equal(await signIn(A), 'Synced with Drive'); const B = await device(); await signIn(B); const id = (await all(A, 'task')).find(t => t.title === 'pay rent').id;
  for (const d of [A, B]) { await d.goto('#/tasks'); await d.ev(`${row('pay rent')}.querySelector('input').click()`); } await sleep(100); for (const d of [A, B, A]) await d.ev(S + `await D.sync()`);
  const copies = (await all(A, 'task')).filter(t => t.title === 'pay rent'); assert.equal(copies.length, 2); const nx = copies.find(t => !t.done); assert.ok(nx.id.startsWith(id + '~') && nx.steps.every(s => !s.done)); assert.deepEqual((await all(B, 'task')).map(t => t.id).sort(), (await all(A, 'task')).map(t => t.id).sort()); console.log('ok two devices ticking one task make one next turn');
  for (const r of ['today', 'tasks', 'journal', 'inbox', 'review', 'review/month', 'calendar']) { await open(A, '#/' + r); assert.equal(await A.ev(`return document.documentElement.scrollWidth`), 375, r); }
  // planner day sheet reads dates too, and ticking in a planner list moves on with undo
  await A.ev(`document.querySelector('.cell[data-day="${today}"]').click()`); await sleep(100); await type(A, `plday${today}`, 'stretch every day'); t = (await all(A, 'task')).find(t => t.title === 'stretch'); assert.equal(t.repeat.unit, 'day'); await A.ev(`document.querySelector('dialog').close()`);
  srv.closeAllConnections(); await new Promise(r => srv.close(r)); await A.goto('#/tasks'); await type(A, 'addtask', 'offline thing tomorrow'); assert.equal((await all(A, 'task')).find(t => t.title === 'offline thing').due, tomorrow); console.log('ok works offline');
  console.log('errors:', errors);
} catch (e) { console.error('FAIL', e, errors, requests.slice(-8)); } finally { chrome.kill(); srv.close(); srv.closeAllConnections(); setTimeout(() => process.exit(), 300); }
