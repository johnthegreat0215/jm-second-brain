import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import assert from 'node:assert/strict';
const ROOT = process.argv[2], DIR = (process.env.OUT || (await import('node:os')).tmpdir()).replace(/\/?$/, '/');
const mime = { html:'text/html', js:'text/javascript', css:'text/css', png:'image/png', webmanifest:'application/manifest+json' };
const srv = createServer(async (q, r) => { const p = q.url.split('?')[0]; const f = p === '/' ? 'index.html' : p.slice(1);
  try { const b = await readFile(`${ROOT}/${f}`); r.writeHead(200, { 'content-type': mime[f.split('.').pop()] }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise(r => srv.listen(8798, '127.0.0.1', r));
const chrome = spawn(process.argv[3], ['--headless=new', '--remote-debugging-port=9334', `--user-data-dir=${await mkdtemp(DIR + 'prof-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
let v; for (let i = 0; i < 50 && !v; i++) { await new Promise(r => setTimeout(r, 200)); v = await fetch('http://127.0.0.1:9334/json/version').then(r => r.json()).catch(() => 0); }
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
  const goto = async (p = '') => { await s('Page.navigate', { url: 'about:blank' }); await s('Page.navigate', { url: 'http://127.0.0.1:8798/' + p }); await sleep(900); for (let i = 0; i < 80 && p !== undefined; i++) { if (await ev(`return !location.href.startsWith('http://127') || !!document.querySelector('main')?.children.length`).catch(() => false)) break; await sleep(100); } };
  const shot = async (n) => { const { writeFile } = await import('node:fs/promises'); await writeFile(DIR + n, Buffer.from((await s('Page.captureScreenshot')).data, 'base64')); };
  await goto();
  return { s, ev, goto, shot };
}
const S = `const S=await import('/js/store.js'),D=await import('/js/drive.js');`;
const signIn = (d) => d.ev(S + `await S.setSetting('token',{value:'x',expires:Date.now()+3e6});await S.setSetting('driveOn',true);await D.sync();return D.status().text`);
try {
  const A = await device(); await A.s('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  await A.ev(`await navigator.serviceWorker.ready`); await A.goto('#/calendar'); await sleep(300);
  const ids = `const rect=(q)=>{const r=document.querySelector(q).getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]};`;
  const pos = (d, q) => d.ev(ids + `return rect(${JSON.stringify(q)})`), all = (d, k) => d.ev(S + `return S.all('${k}').map(({updatedAt,createdAt,...x})=>x)`);
  const click = (d, q) => d.ev(`const e=document.querySelector(${JSON.stringify(q)});if(!e)throw Error('missing '+${JSON.stringify(q)});e.click()`);
  const tool = (d, t) => click(d, `[data-tool=${t}]`), cell = (x) => `.cell[data-day="${x}"]`, btn = (d, t) => d.ev(`const b=[...document.querySelectorAll('dialog button')].find(b=>b.textContent.trim()==='${t}');b.click()`);
  const M = (d, type, x, y) => d.s('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
  const drag = async (d, a, b, n = 8) => { await M(d, 'mousePressed', ...a); for (let i = 1; i <= n; i++) { await M(d, 'mouseMoved', a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n); await sleep(12); } await M(d, 'mouseReleased', ...b); await sleep(150); };
  const T = (d, type, pts) => d.s('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const undo = (d, i) => d.ev(`[...document.querySelectorAll('.ptools button')].at(${i}).click();await new Promise(r=>setTimeout(r,120))`);
  // plan by dragging over New month edge, then name it
  await tool(A, 'plan'); await drag(A, await pos(A, cell('2027-03-29')), await pos(A, cell('2027-04-02')));
  assert.deepEqual(await A.ev(`return [...document.querySelectorAll('dialog input[type=date]')].map(i=>i.value)`), ['2027-03-29', '2027-04-02']);
  await A.ev(`document.querySelector('dialog input').value='Trip'`); await btn(A, 'Save'); await sleep(100);
  assert.equal(await A.ev(`return document.querySelectorAll('.bar').length`), 2); console.log('ok plan by drag, across months');
  // move it
  await tool(A, 'move'); const bar = await pos(A, '.bar'); const c1 = await pos(A, cell('2027-03-29')), c2 = await pos(A, cell('2027-03-26')); await drag(A, bar, [bar[0] + c2[0] - c1[0], bar[1]]);
  let e = (await all(A, 'event'))[0]; assert.deepEqual([e.start, e.end], ['2027-03-26', '2027-03-30']); await undo(A, -2); e = (await all(A, 'event'))[0]; assert.equal(e.start, '2027-03-29'); await undo(A, -1); assert.equal((await all(A, 'event'))[0].start, '2027-03-26'); console.log('ok move event, undo, redo');
  // draw, erase, undo
  await tool(A, 'draw'); await A.ev(`document.querySelector('.pens .k-red').click()`); const p0 = await pos(A, cell('2027-07-05')), p1 = await pos(A, cell('2027-08-12')); await drag(A, p0, p1, 12);
  let ink = await all(A, 'ink'); assert.equal(ink.length, 1); assert.equal(ink[0].color, 'red'); assert.equal(await A.ev(`return document.querySelectorAll('.inks path').length`), 1);
  await tool(A, 'erase'); await drag(A, [p0[0], p1[1]], [p1[0], p0[1]]); assert.equal((await all(A, 'ink')).length, 0); await undo(A, -2); assert.equal((await all(A, 'ink')).length, 1); assert.equal((await all(A, 'event')).length, 1); console.log('ok draw, erase, undo erase');
  // sticky note: place, move, resize
  await tool(A, 'note'); const q = await pos(A, cell('2027-10-10')); await M(A, 'mousePressed', ...q); await M(A, 'mouseReleased', ...q); await sleep(150);
  await A.ev(`document.querySelector('dialog textarea').value='<b>hi</b>'`); await btn(A, 'Save'); await sleep(100);
  const note = async () => (await all(A, 'ink')).find(k => k.ink === 'note'); const n0 = await note(); let s0 = await pos(A, '.sticky'); await drag(A, s0, [s0[0] + 100, s0[1] - 60]); const n1 = await note(); assert.ok(n1.x > n0.x + 200 && n1.y < n0.y - 100);
  const g = await pos(A, '.grip'); await drag(A, g, [g[0] + 40, g[1] + 30]); const n2 = await note(); assert.ok(n2.size.w > 250, JSON.stringify(n2)); assert.equal(n2.x, n1.x); assert.equal(await A.ev(`return document.querySelectorAll('.sticky b').length`), 0); console.log('ok sticky note place, move, resize');
  // goals, to-dos, month notes
  await click(A, '[aria-label="Write in the yearly goals"]'); await A.ev(`const i=document.querySelector('dialog input[type=text]');i.focus();i.value='Goal one';i.dispatchEvent(new Event('input'));document.querySelector('dialog .iconbtn').click()`); await sleep(100);
  await click(A, '[aria-label="Write in the to-do list"]'); await A.ev(`const i=document.querySelectorAll('dialog input[type=text]')[2];i.focus();i.value='Third line';i.dispatchEvent(new Event('input'));await new Promise(r=>setTimeout(r,600));document.querySelector('dialog .iconbtn').click()`); await sleep(100);
  await click(A, '[aria-label="Notes for May"]'); await A.ev(`const i=document.querySelector('dialog textarea');i.value='May note';i.dispatchEvent(new Event('input'));document.querySelector('dialog .iconbtn').click()`); await sleep(100);
  assert.deepEqual((await all(A, 'line')).map(l => [l.id, l.text]).sort(), [['goal-2027-1', 'Goal one'], ['note-2027-05', 'May note']]); const todo = (await all(A, 'task'))[0]; assert.deepEqual([todo.title, todo.line, todo.year], ['Third line', 2, 2027]);
  await click(A, '.ylines [role=checkbox][aria-label="Third line"]'); assert.equal((await all(A, 'task'))[0].done, true); assert.equal(await A.ev(`return document.querySelectorAll('.ylines .struck').length`), 1); console.log('ok goals, to-dos strike through, month notes');
  // day sheet adds a task and lists it
  await click(A, cell('2027-09-09')); await A.ev(`const f=document.querySelector('dialog form.add');f.querySelector('input').value='Pay tax';f.requestSubmit();await new Promise(r=>setTimeout(r,100))`); assert.match(await A.ev(`return document.querySelector('dialog').innerText`), /Pay tax/); await A.ev(`document.querySelector('dialog').close()`); assert.equal(await A.ev(`return document.querySelectorAll('${cell('2027-09-09')} .pin').length`), 1); console.log('ok day sheet');
  await A.shot('planner.png');
  // month view shows it too; leaving and returning is clean
  await A.ev(`document.querySelector('[data-key=modemonth]').click();await new Promise(r=>setTimeout(r,100))`); assert.equal(await A.ev(`return document.body.classList.contains('full')||!!document.querySelector('.planner')`), false);
  for (let i = 0; i < 2; i++) await A.ev(`[...document.querySelectorAll('.head .iconbtn')][1].click()`); assert.ok(await A.ev(`return [...document.querySelectorAll('.cal .ev.event')].some(e=>e.textContent==='Trip')`)); await A.ev(`document.querySelector('[data-key=modeyear]').click()`); await sleep(200); assert.ok(await A.ev(`return !!document.querySelector('.planner')`)); console.log('ok month view shows events');
  // sync to a phone, then touch gestures there
  await signIn(A); const P = await device(); await P.s('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await P.s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await signIn(P); await P.goto('#/calendar'); await sleep(300);
  assert.deepEqual(await P.ev(`return ['.bar','.sticky','.inks path','.pin','.ylines .struck'].map(q=>document.querySelectorAll(q).length)`), [1, 1, 1, 1, 1]); console.log('ok planner syncs to second device'); await P.shot('phone.png');
  assert.equal(await P.ev(`return document.documentElement.scrollWidth`), 390);
  const zoom = () => P.ev(`return new DOMMatrix(getComputedStyle(document.querySelector('.yearboard')).transform).a`), z0 = await zoom();
  await T(P, 'touchStart', [[180, 480], [210, 480]]); for (let i = 1; i <= 8; i++) { await T(P, 'touchMove', [[180 - i * 10, 480], [210 + i * 10, 480]]); await sleep(12); } await T(P, 'touchEnd', []); await sleep(250); const z1 = await zoom(); assert.ok(z1 > z0 * 3, `${z0} ${z1}`); console.log('ok pinch zoom', z0.toFixed(2), '->', z1.toFixed(2));
  await tool(P, 'draw'); const swipe = async (a, b) => { await T(P, 'touchStart', [a]); for (let i = 1; i <= 8; i++) { await T(P, 'touchMove', [[a[0] + (b[0] - a[0]) * i / 8, a[1] + (b[1] - a[1]) * i / 8]]); await sleep(12); } await T(P, 'touchEnd', []); await sleep(150); };
  const pens = async () => (await all(P, 'ink')).filter(k => k.ink === 'pen').length; await swipe([80, 420], [300, 560]); assert.equal(await pens(), 2); await sleep(600);
  const taps = async (n) => { const pts = [[150, 450], [220, 450], [185, 520]].slice(0, n); await T(P, 'touchStart', pts); await sleep(40); await T(P, 'touchEnd', []); await sleep(250); }; await taps(2); assert.equal(await pens(), 1, 'two-finger undo'); await taps(3); assert.equal(await pens(), 2, 'three-finger redo'); console.log('ok finger drawing, two-finger undo, three-finger redo');
  await tool(P, 'draw'); await P.ev(`document.querySelector('[aria-label="Fit year"]').click()`); await sleep(500); await P.ev(`document.querySelector('[aria-label="Zoom to Mar"]')?.click();document.querySelector('[aria-label="Zoom to March"]').click()`); await sleep(500);
  const view = () => P.ev(`const m=new DOMMatrix(getComputedStyle(document.querySelector('.yearboard')).transform);return [m.e,m.f]`), v0 = await view(); await swipe([200, 600], [120, 560]); await sleep(300); const v1 = await view(); assert.ok(Math.abs(v1[0] - v0[0]) > 40); console.log('ok swipe moves board');
  // hold an event to pick it up
  await P.ev(`document.querySelector('[aria-label="Fit year"]').click()`); await sleep(450); await P.ev(`document.querySelector('[aria-label="Zoom in"]').click()`); await sleep(400); for (let i = 0; i < 3; i++) { await P.ev(`document.querySelector('[aria-label="Zoom in"]').click()`); await sleep(400); }
  await P.ev(`document.querySelector('${cell('2027-03-26')}').focus();document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))`); await sleep(500); const br = await P.ev(`const r=document.querySelector('.bar').getBoundingClientRect(),c=document.querySelector('${cell('2027-03-27')}').getBoundingClientRect();return [c.left+c.width/2,r.top+r.height/2,c.width]`);
  const before = (await all(P, 'event'))[0].start; const dir = br[0] > 195 ? -1 : 1; await T(P, 'touchStart', [[br[0], br[1]]]); await sleep(450); for (let i = 1; i <= 6; i++) { await T(P, 'touchMove', [[br[0] + dir * br[2] * i / 6, br[1]]]); await sleep(15); } await T(P, 'touchEnd', []); await sleep(200); const after = (await all(P, 'event'))[0].start; assert.notEqual(before, after); console.log('ok press and hold moves event', before, '->', after);
  await P.ev(S + `await D.sync()`); await A.ev(S + `await D.sync()`); assert.equal((await all(A, 'event'))[0].start, after); assert.equal((await all(A, 'ink')).length, 3); console.log('ok changes come back');
  // offline reload of the planner
  srv.closeAllConnections(); await new Promise(r => srv.close(r)); await A.goto('#/calendar'); assert.ok(await A.ev(`return document.querySelectorAll('.cell').length`) === 365); console.log('ok planner opens offline');
  for (const r of ['today','habits','habits/year','search','calendar','tasks']) { await A.ev(`location.hash='#/${r}'`); await sleep(80); }
  console.log('errors:', errors);
} catch (e) { console.error('FAIL', e, errors, requests.slice(-8)); } finally { chrome.kill(); srv.close(); srv.closeAllConnections(); setTimeout(() => process.exit(), 300); }
