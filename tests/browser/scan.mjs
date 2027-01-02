import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import assert from 'node:assert/strict';
const ROOT = process.argv[2], DIR = (process.env.OUT || (await import('node:os')).tmpdir()).replace(/\/?$/, '/');
const mime = { html:'text/html', js:'text/javascript', css:'text/css', png:'image/png', webmanifest:'application/manifest+json' };
const srv = createServer(async (q, r) => { const p = q.url.split('?')[0]; const f = p === '/' ? 'index.html' : p.slice(1);
  try { const b = await readFile(`${ROOT}/${f}`); r.writeHead(200, { 'content-type': mime[f.split('.').pop()] }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise(r => srv.listen(8796, '127.0.0.1', r));
const chrome = spawn(process.argv[3], ['--headless=new', '--remote-debugging-port=9336', `--user-data-dir=${await mkdtemp(DIR + 'prof-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
let v; for (let i = 0; i < 50 && !v; i++) { await new Promise(r => setTimeout(r, 200)); v = await fetch('http://127.0.0.1:9336/json/version').then(r => r.json()).catch(() => 0); }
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
  const goto = async (p = '') => { await s('Page.navigate', { url: 'about:blank' }); await s('Page.navigate', { url: 'http://127.0.0.1:8796/' + p }); await sleep(900); for (let i = 0; i < 80 && p !== undefined; i++) { if (await ev(`return !location.href.startsWith('http://127') || !!document.querySelector('main')?.children.length`).catch(() => false)) break; await sleep(100); } };
  const shot = async (n) => { const { writeFile } = await import('node:fs/promises'); await writeFile(DIR + n, Buffer.from((await s('Page.captureScreenshot')).data, 'base64')); };
  await goto();
  return { s, ev, goto, shot };
}
const S = `const S=await import('/js/store.js'),D=await import('/js/drive.js');`;
const signIn = (d) => d.ev(S + `await S.setSetting('token',{value:'x',expires:Date.now()+3e6});await S.setSetting('driveOn',true);await D.sync();return D.status().text`);
try {
  const { writeFile } = await import('node:fs/promises');
  const A = await device(); await A.s('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true }); await A.s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await A.ev(`await navigator.serviceWorker.ready`); await A.goto('#/inbox');
  const btnc = (d, t) => d.ev(`const b=[...document.querySelectorAll('dialog button, main button')].filter(b=>b.textContent.trim()==='${t}').at(-1);if(!b)throw Error('no ${t}');if(b.disabled)throw Error('disabled ${t}');b.click();await new Promise(r=>setTimeout(r,150))`);
  const until = async (d, e, ms = 15000) => { for (let t = 0; t < ms; t += 100) { if (await d.ev(`return !!(${e})`)) return t; await sleep(100); } throw Error('timeout ' + e); };
  // A 12-megapixel "photo": dark wood, tilted page in perspective, shadow, print
  const MAKE = `const P=await import('/js/scan-page.js');const mk=async(label,q,W=3000,H=4000)=>{const p=document.createElement('canvas');p.width=1240;p.height=1754;const g=p.getContext('2d');g.fillStyle='#f6f1e4';g.fillRect(0,0,1240,1754);g.fillStyle='#223';g.font='bold 90px sans-serif';g.fillText(label,110,190);g.font='34px serif';for(let i=0;i<30;i++)g.fillText('The quick brown fox jumps over the lazy dog, line '+(i+1)+'.',110,300+i*44);g.fillStyle='#c22';g.fillRect(110,1620,300,60);g.fillStyle='#26c';g.fillRect(830,1620,300,60);const s=g.getImageData(0,0,1240,1754).data;const c=document.createElement('canvas');c.width=W;c.height=H;const o=c.getContext('2d'),im=o.createImageData(W,H);const Q=q.map(([x,y])=>[x*W,y*H]);const m=P.mapping(Q);const A=m.a,B=m.b,C=m.c,DD=m.d,E=m.e,F=m.f,G=m.g,K=m.k;const a=E-F*K,b=C*K-B,cc=B*F-C*E,d=F*G-DD,e=A-C*G,f=C*DD-A*F,gg=DD*K-E*G,h=B*G-A*K,i=A*E-B*DD;for(let y=0,k=0;y<H;y++)for(let x=0;x<W;x++,k+=4){const z=gg*x+h*y+i,u=(a*x+b*y+cc)/z,v=(d*x+e*y+f)/z,sh=1-.45*x/W;if(u>=0&&u<1&&v>=0&&v<1){const t=((v*1754|0)*1240+(u*1240|0))*4;im.data[k]=s[t]*sh;im.data[k+1]=s[t+1]*sh;im.data[k+2]=s[t+2]*sh*.93}else{const n=70+14*Math.sin(y/23+Math.sin(x/190)*3);im.data[k]=n;im.data[k+1]=n*.7;im.data[k+2]=n*.5}im.data[k+3]=255}o.putImageData(im,0,0);return new File([await new Promise(r=>c.toBlob(r,'image/jpeg',.9))],label+'.jpg',{type:'image/jpeg'})};const give=(i,fs)=>{const t=new DataTransfer();fs.forEach(f=>t.items.add(f));i.files=t.files;i.dispatchEvent(new Event('change'))};`;
  const Q1 = '[[0.2314, 0.2715], [0.7176, 0.2508], [0.8527, 0.8], [0.206, 0.8367]]', Q2 = '[[0.2386, 0.1532], [0.8628, 0.2153], [0.7025, 0.7686], [0.2071, 0.7299]]';
  await A.ev(`document.querySelector('.fab').click()`); await btnc(A, 'Scan a document'); assert.equal(await A.ev(`return document.querySelectorAll('dialog').length`), 1); await A.shot('scan0.png');
  assert.equal(await A.ev(`return document.querySelector('dialog input[capture]').getAttribute('capture')`), 'environment');
  await A.ev(MAKE + `give(document.querySelector('dialog input[capture]'),[await mk('Page one',${Q1})])`); let t0 = Date.now(); await until(A, `document.querySelector('.corner')`); console.log('ok photo read and edges found, ms', Date.now() - t0);
  const pts = await A.ev(`return [...document.querySelectorAll('.corner')].map(k=>[parseFloat(k.style.left)/100,parseFloat(k.style.top)/100])`); eval(Q1).forEach((p, i) => assert.ok(Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]) < 0.02, `${p} ${pts[i]}`)); await A.shot('scan1.png');
  // drag a corner by touch, then arrow keys
  const [x, y] = await A.ev(`const r=document.querySelector('.corner').getBoundingClientRect();return [r.left+24,r.top+24]`);
  const T = (type, p) => A.s('Input.dispatchTouchEvent', { type, touchPoints: p }); await T('touchStart', [{ x, y }]); for (let i = 1; i <= 6; i++) { await T('touchMove', [{ x: x + i * 5, y: y + i * 4 }]); await sleep(15); } assert.equal(await A.ev(`return document.querySelector('.loupe').hidden`), false); await A.shot('scan2.png'); await T('touchEnd', []); await sleep(50);
  const moved = await A.ev(`const r=document.querySelector('.corner').getBoundingClientRect();return [r.left+24,r.top+24,document.querySelector('.loupe').hidden]`); assert.ok(Math.abs(moved[0] - x - 30) < 2 && Math.abs(moved[1] - y - 24) < 2 && moved[2], String(moved)); console.log('ok corner drags by touch with magnifier');
  await A.ev(`const k=document.querySelector('.corner');for(let i=0;i<3;i++)k.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));k.blur()`); const nudged = await A.ev(`return parseFloat(document.querySelector('.corner').style.left)`);
  await btnc(A, 'Discard'); assert.equal(await A.ev(`return document.querySelectorAll('.pages li').length`), 0); assert.ok(nudged > 0);
  // real run: three photos at once (one with no page), plus one junk file
  t0 = Date.now(); await A.ev(MAKE + `const c=document.createElement('canvas');c.width=900;c.height=600;const g=c.getContext('2d');g.fillStyle='#9ab';g.fillRect(0,0,900,600);const plain=new File([await new Promise(r=>c.toBlob(r,'image/png'))],'p.png',{type:'image/png'});give(document.querySelector('dialog input[multiple]'),[await mk('Page one',${Q1}),await mk('Page two',${Q2}),plain,new File(['x'],'bad.heic',{type:'image/heic'})])`);
  const READY = `[...document.querySelectorAll('dialog .btn.primary.wide')].some(b=>/^Save PDF/.test(b.textContent)&&!b.disabled)`; await until(A, READY, 30000); console.log('ok 3 photos made ready, ms', Date.now() - t0);
  assert.deepEqual(await A.ev(`return [...document.querySelectorAll('.pages li > .meta')].map(m=>m.textContent)`), ['Page 1', 'Page 2', 'Page 3, check edges']); assert.equal(await A.ev(`return document.querySelector('dialog').scrollWidth<=375`), true); await sleep(200); await A.shot('scan3.png');
  const label = (l) => A.ev(`document.querySelector('[aria-label="${l}"]').click();await new Promise(r=>setTimeout(r,100))`);
  await label('Move page 2 earlier'); await until(A, READY); await label('Rotate page 3'); await until(A, READY);
  // close by accident, reopen
  await A.ev(`document.querySelector('dialog').close()`); await until(A, `document.querySelector('.toast button')`); await A.ev(`[...document.querySelectorAll('.toast button')][0].click()`); await until(A, READY); assert.equal(await A.ev(`return document.querySelectorAll('.pages li').length`), 3); console.log('ok reorder, rotate, reopen after closing');
  await A.ev(`const i=document.querySelector('dialog .field input');i.value='Lease: 2027/A';i.dispatchEvent(new Event('input'))`); await A.ev(`document.querySelector('[data-scan=lookbw]').click()`); await until(A, READY); await A.ev(`document.querySelector('[data-scan=lookclean]').click()`); await until(A, READY); assert.equal(await A.ev(`return document.querySelector('dialog .field input').value`), 'Lease: 2027/A');
  await A.ev(`[...document.querySelectorAll('dialog .btn.primary.wide')][0].click()`); await until(A, `!document.querySelector('dialog')`); assert.match(await A.ev(`return document.querySelector('.toast').innerText`), /on this device[\s\S]*Open/);
  const rec = await A.ev(S + `const f=S.all('file')[0],b=await S.getBlob(f.id),n=S.get(f.ownerId);const u=new Uint8Array(await b.arrayBuffer());let s='';for(let i=0;i<u.length;i+=30000)s+=String.fromCharCode(...u.subarray(i,i+30000));return [f.name,f.mime,f.pending,n.title,n.parentId,btoa(s)]`); assert.deepEqual(rec.slice(0, 5), ['Lease 2027 A.pdf', 'application/pdf', true, 'Lease 2027 A', null]);
  await writeFile(DIR + 'scan.pdf', Buffer.from(rec[5], 'base64')); console.log('ok saved as PDF in a new Inbox note, KB', Math.round(rec[5].length * 0.75 / 1000));
  // scan from inside a project, black and white, while OFFLINE; then it uploads on sync
  await A.ev(S + `S.add('container',{id:'c1',type:'projects',title:'House',outcome:'',due:null})`); srv.closeAllConnections(); await new Promise(r => srv.close(r)); await A.goto('#/c/c1');
  await btnc(A, 'Scan to PDF'); await A.ev(MAKE + `give(document.querySelector('dialog input[capture]'),[await mk('Page one',${Q1})])`); await until(A, `document.querySelector('.corner')`); await btnc(A, 'Use page'); await until(A, READY); await A.ev(`document.querySelector('[data-scan=lookbw]').click()`); await until(A, READY); await A.ev(`[...document.querySelectorAll('dialog .btn.primary.wide')][0].click()`); await until(A, `!document.querySelector('dialog')`);
  assert.match(await A.ev(`return document.querySelector('main').innerText`), /Scan 20\d\d-\d\d-\d\d\.pdf/); const bw = await A.ev(S + `const f=S.all('file').find(f=>f.ownerId==='c1');const u=new Uint8Array(await (await S.getBlob(f.id)).arrayBuffer());let s='';for(let i=0;i<u.length;i+=30000)s+=String.fromCharCode(...u.subarray(i,i+30000));return btoa(s)`); await writeFile(DIR + 'scanbw.pdf', Buffer.from(bw, 'base64')); console.log('ok scan from a project, offline');
  assert.equal(await signIn(A), 'Synced with Drive'); const dir = files.find(f => f.name === 'Attachments'); assert.equal(files.filter(f => /\.pdf$/.test(f.name) && f.parents?.[0] === dir.id).length, 2); assert.equal(await A.ev(S + `return S.all('file').every(f=>!f.pending&&f.url.includes('drive.google.com'))`), true); console.log('ok both PDFs uploaded to the Drive folder');
  console.log('errors:', errors);
} catch (e) { console.error('FAIL', e, errors, requests.slice(-8)); } finally { chrome.kill(); srv.close(); srv.closeAllConnections(); setTimeout(() => process.exit(), 300); }
