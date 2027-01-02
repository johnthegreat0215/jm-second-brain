import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import assert from 'node:assert/strict';
const ROOT = process.argv[2], DIR = (process.env.OUT || (await import('node:os')).tmpdir()).replace(/\/?$/, '/');
const mime = { html:'text/html', js:'text/javascript', css:'text/css', png:'image/png', webmanifest:'application/manifest+json' };
const PAGE = `<!doctype html><title>On Tea | Blog</title><body><nav><p>${'Menu words '.repeat(5)}</p></nav><article><h1>On Tea</h1>${Array.from({length:14},(_,i)=>`<p>Paragraph ${i+1} says that <b>tea number ${i+1}</b> is worth a slow afternoon. ${'It goes on for a while about leaves. '.repeat(6)}</p>`).join('')}<h2>Brewing</h2><ul><li><p>Warm the pot</p></li><li>Wait</li></ul><blockquote><p>Slow down.</p></blockquote><aside><p>Subscribe now</p></aside><script>var x=1</script></article><footer><p>Copyright</p></footer>`;
const srv = createServer(async (q, r) => { if (q.url.startsWith('/post')) { r.writeHead(200, { 'content-type': 'text/html' }); return r.end(PAGE); } const p = q.url.split('?')[0]; const f = p === '/' ? 'index.html' : p.slice(1);
  try { const b = await readFile(`${ROOT}/${f}`); r.writeHead(200, { 'content-type': mime[f.split('.').pop()] }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise(r => srv.listen(8792, '127.0.0.1', r));
const chrome = spawn(process.argv[3], ['--headless=new', '--remote-debugging-port=9340', `--user-data-dir=${await mkdtemp(DIR + 'prof-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
let v; for (let i = 0; i < 50 && !v; i++) { await new Promise(r => setTimeout(r, 200)); v = await fetch('http://127.0.0.1:9340/json/version').then(r => r.json()).catch(() => 0); }
const ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const wait = new Map(), errors = [], handlers = [];
ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { const [ok, no] = wait.get(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); }
  else { if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description); if (m.method==='Log.entryAdded'&&m.params.entry.level==='error') errors.push(m.params.entry.text+' '+m.params.entry.url); handlers.forEach(h => h(m)); } };
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { wait.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params, sessionId })); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
// ---- fake Drive, shared by all "devices"
let ARTICLE = ''; const files = []; let uploads = 0, requests = [];
handlers.push(async (m) => { if (m.method !== 'Fetch.requestPaused') return;
  const { requestId, request } = m.params, u = new URL(request.url), S = m.sessionId;
  const cors = [{ name:'Access-Control-Allow-Origin', value:'*' }, { name:'Access-Control-Allow-Headers', value:'*, authorization, content-type, x-upload-content-type' }, { name:'Access-Control-Allow-Methods', value:'*, PUT, PATCH' }, { name:'Access-Control-Expose-Headers', value:'Location' }];
  const reply = (o, extra = []) => send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [...cors, ...extra], body: Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64') }, S);
  if (request.method === 'OPTIONS') return reply({});
  requests.push(request.method + ' ' + u.pathname);
  const post = async () => (await send('Fetch.getRequestPostData', { requestId }, S).catch(() => null))?.postData ?? request.postData ?? (request.postDataEntries||[]).map(e => Buffer.from(e.bytes||'', 'base64')).join('');
  if (u.searchParams.has('q')) { const role = u.searchParams.get('q').match(/value='(\w+)'/)[1]; return reply({ files: files.filter(f => f.role === role) }); }
  if (u.searchParams.get('alt') === 'media') { const f = files.find(f => u.pathname.endsWith(f.id)); return reply(/\.txt$/.test(f.name || '') ? ARTICLE : f.content); }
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
  const goto = async (p = '') => { await s('Page.navigate', { url: 'about:blank' }); await s('Page.navigate', { url: 'http://127.0.0.1:8792/' + p }); await sleep(900); for (let i = 0; i < 80 && p !== undefined; i++) { if (await ev(`return !location.href.startsWith('http://127') || !!document.querySelector('main')?.children.length`).catch(() => false)) break; await sleep(100); } };
  const shot = async (n) => { const { writeFile } = await import('node:fs/promises'); await writeFile(DIR + n, Buffer.from((await s('Page.captureScreenshot')).data, 'base64')); };
  await goto();
  return { s, ev, goto, shot };
}
const S = `const S=await import('/js/store.js'),D=await import('/js/drive.js');`;
const signIn = (d) => d.ev(S + `await S.setSetting('token',{value:'x',expires:Date.now()+3e6});await S.setSetting('driveOn',true);await D.sync();return D.status().text`);
try {
  const all = (d, k) => d.ev(S + `return S.all('${k}')`), text = (d) => d.ev(`return document.querySelector('main').innerText`), press = (d, t, q = 'dialog button, main button') => d.ev(`const b=[...document.querySelectorAll('${q}')].filter(b=>b.textContent.trim()==='${t}').at(-1);if(!b)throw Error('no ${t}');b.click();await new Promise(r=>setTimeout(r,250))`), open = async (d, h) => { await d.ev(`location.hash='${h}'`); await sleep(200); };
  const B = await device(); await B.s('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false }); await B.ev(`await navigator.serviceWorker.ready`); await B.goto('#/settings'); const mark = await B.ev(`return document.querySelector('.bookmark').href`);
  await B.s('Page.navigate', { url: 'http://localhost:8792/post?utm_source=q' }); await sleep(500);
  const before = new Set((await send('Target.getTargets')).targetInfos.map(t => t.targetId)); await B.s('Runtime.evaluate', { expression: decodeURIComponent(mark.slice(11)), userGesture: true }); await sleep(1500);
  const pop = (await send('Target.getTargets')).targetInfos.find(t => t.type === 'page' && !before.has(t.targetId)), { sessionId } = await send('Target.attachToTarget', { targetId: pop.targetId, flatten: true }), P = { ev: async (e) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${e}})()`, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception.description); return r.result.value; } };
  assert.match(await P.ev(`return document.querySelector('dialog').innerText`), /Put on the reading list with its text, about 4 min/); await press(P, 'Save'); assert.match(await P.ev(`return document.querySelector('dialog').innerText`), /your reading list/); await sleep(1500);
  await B.goto('#/reading'); assert.match(await text(B), /On Tea \| Blog\s+localhost\s+4 min/); let n = (await all(B, 'note'))[0]; assert.equal(n.body, ''); await open(B, '#/inbox'); assert.ok(!/On Tea/.test(await text(B))); await open(B, `#/read/${n.id}`); await sleep(300);
  let t = await text(B); assert.match(t, /On Tea[\s\S]*Paragraph 14[\s\S]*Brewing[\s\S]*Warm the pot[\s\S]*Slow down/); assert.ok(!/Menu words|Subscribe|Copyright|var x/.test(t)); assert.equal(await B.ev(`return document.querySelectorAll('.reader .bulleted').length`), 2); console.log('ok article text saved by the browser button');
  // highlight by selecting across two paragraphs
  const select = (d, a, b) => d.ev(`const p=document.querySelectorAll('.reader p');const r=document.createRange();r.setStart(p[${a}].firstChild,0);r.setEnd(p[${b}].firstChild,35);const s=getSelection();s.removeAllRanges();s.addRange(r);await new Promise(r=>setTimeout(r,120));return !document.querySelector('.pickbar').hidden`);
  assert.equal(await select(B, 2, 3), true); await B.shot('rd-desk.png'); await press(B, 'Highlight'); n = (await all(B, 'note'))[0]; assert.equal(n.body.split('\n\n').length, 2); assert.match(n.body, /^==Paragraph 3 says[\s\S]*leaves\.==\n\n==Paragraph 4 says[^=]*==$/); assert.equal(await B.ev(`return document.querySelectorAll('.reader .mine').length`), 2); await B.ev(`document.querySelectorAll('.reader .mine')[1].click()`); await sleep(100); assert.equal(await B.ev(`return document.querySelectorAll('.reader .mine').length`), 1); console.log('ok highlight and remove');
  // place is remembered
  await B.ev(`scrollTo(0,1500)`); await sleep(500); const y = await B.ev(`return scrollY`); await open(B, '#/today'); assert.match(await text(B), /To read\s+Reading list\s+On Tea|To read[\s\S]*On Tea/); await B.goto(`#/read/${n.id}`); await sleep(400); assert.ok(Math.abs(await B.ev(`return scrollY`) - y) < 60, 'place'); console.log('ok remembers the place');
  // sync to a phone: text comes from Drive, then works offline
  ARTICLE = await B.ev(S + `return (await S.getBlob(S.all('file')[0].id)).text()`); assert.equal(await signIn(B), 'Synced with Drive'); const A = await device(); await A.s('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true }); await A.ev(`await navigator.serviceWorker.ready`); await signIn(A); await A.goto(`#/read/${n.id}`); await sleep(600); assert.match(await text(A), /Paragraph 14/); assert.equal(await A.ev(`return document.querySelectorAll('.reader .mine').length`), 1);
  await A.ev(S + `await S.setSetting('token',null)`); srv.closeAllConnections(); await new Promise(r => srv.close(r)); await A.goto(`#/read/${n.id}`); await sleep(300); assert.match(await text(A), /Paragraph 14/); await A.ev(`scrollTo(0,0)`); await select(A, 0, 0); await A.shot('rd-phone.png'); assert.equal(await A.ev(`return document.documentElement.scrollWidth`), 375); console.log('ok on a phone, then offline');
  // finish: goes to the Inbox; undo; link-only item with pasted text and typed highlight
  await A.ev(`getSelection().removeAllRanges();await new Promise(r=>setTimeout(r,500))`); await press(A, 'Finished'); assert.equal(await A.ev(`return location.hash`), '#/reading'); assert.match(await text(A), /Nothing waiting[\s\S]*Finished \(1\)/); await open(A, '#/inbox'); assert.match(await text(A), /On Tea/); await A.ev(`document.querySelector('.toast button').click()`); await sleep(100); assert.equal((await all(A, 'note'))[0].reading, 'later');
  await open(A, '#/reading'); await press(A, 'Add'); await A.ev(`const i=document.querySelectorAll('dialog .field input');i[0].value='https://site.com/a-long-walk';i[0].dispatchEvent(new Event('input'))`); await press(A, 'Save'); n = (await all(A, 'note')).find(n => n.title === 'A long walk'); assert.equal(n.reading, 'later'); await A.shot('rd-list.png'); await open(A, `#/read/${n.id}`); assert.match(await text(A), /Only the link was saved/); await A.ev(`const i=document.querySelector('[data-key="hl${n.id}"]');i.value='Walk more #health';i.closest('form').requestSubmit()`); await sleep(100); await press(A, 'Add the article text'); await A.ev(`document.querySelector('dialog textarea').value='One line. Walk more #health\\nAnother line'`); await press(A, 'Save'); await sleep(300); assert.equal(await A.ev(`return document.querySelectorAll('.reader p').length+'|'+document.querySelector('.reader .mine').textContent`), '2|Walk more #health'); console.log('ok finish, undo, link-only pages');
  for (const r of ['reading', 'library', 'today']) { await open(A, '#/' + r); assert.equal(await A.ev(`return document.documentElement.scrollWidth`), 375, r); }
  console.log('errors:', errors.filter(e => !/favicon/.test(e)));
} catch (e) { console.error('FAIL', e, errors, requests.slice(-8)); } finally { chrome.kill(); srv.close(); srv.closeAllConnections(); setTimeout(() => process.exit(), 300); }
