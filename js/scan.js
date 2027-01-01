// The scan screen: photos in, straightened pages, one PDF out. Everything happens on this device.
import { h, icon, sheet, toast } from './dom.js';
import { dayKey } from './logic.js';
import { WHOLE, clean, findPage, flatten, makePdf, paper, usable } from './scan-page.js';

const SOURCE = 2600; // longest side kept from a photo, enough for about 200 dots an inch
const LOOKS = [['clean', 'Clean'], ['bw', 'Black and white'], ['photo', 'Photo']];
const NAMES = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
const btn = (label, onclick, cls = '', ic) => h('button', { type: 'button', class: `btn ${cls}`, onclick }, ic && icon(ic), label);
const iconBtn = (label, ic, onclick, cls = '', disabled = false) => h('button', { type: 'button', class: `iconbtn ${cls}`, 'aria-label': label, title: label, disabled, onclick }, icon(ic));
const breathe = () => new Promise((ok) => setTimeout(ok)); // lets the screen update between heavy steps

function canvasOf(img, longest) {
  const scale = Math.min(1, longest / Math.max(img.width, img.height)), c = h('canvas');
  c.width = Math.max(1, Math.round(img.width * scale)); c.height = Math.max(1, Math.round(img.height * scale));
  c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, c.width, c.height);
  return c;
}
const pixels = (c) => ({ data: c.getContext('2d').getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height });
const jpeg = (c, q) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be saved'))), 'image/jpeg', q));
const release = (c) => { c.width = c.height = 0; }; // iPhones keep canvas memory until it is shrunk

async function readPhoto(file) {
  const img = await createImageBitmap(file);
  const c = canvasOf(img, SOURCE), small = canvasOf(img, 320);
  img.close();
  const corners = findPage(pixels(small)), page = { source: await jpeg(c, 0.92), corners: corners || WHOLE, found: !!corners, turn: 0 };
  release(c); release(small);
  return page;
}
async function develop(page, look) {
  const img = await createImageBitmap(page.source), c = canvasOf(img, SOURCE);
  img.close();
  const q = page.corners.map((_, i) => page.corners[(i - page.turn + 4) % 4]), size = paper(q, c.width, c.height), src = pixels(c);
  release(c);
  const flat = clean(flatten(src, q, size.w, size.h), look);
  c.width = size.w; c.height = size.h;
  c.getContext('2d').putImageData(new ImageData(flat.data, size.w, size.h), 0, 0);
  const blob = await jpeg(c, 0.82);
  release(c);
  return { ...size, blob, look };
}

// onsave(pdf, name) stores the finished file; if it throws, the scan stays open.
export function openScanner(onsave, state = { pages: [], look: 'clean', name: `Scan ${dayKey()}` }) {
  const { pages } = state;
  const body = h('div', { class: 'scan' });
  let saved = false, working = 0, run = 0, closed = false;
  const camera = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'sr', tabindex: -1, 'aria-hidden': 'true' });
  const library = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'sr', tabindex: -1, 'aria-hidden': 'true' });
  for (const input of [camera, library]) input.addEventListener('change', () => { const files = [...input.files]; input.value = ''; add(files); });
  const show = (page, out) => { if (page.url) URL.revokeObjectURL(page.url); page.out = out; page.url = out && URL.createObjectURL(out.blob); };

  async function add(files) {
    if (!files.length) return;
    working++; list();
    const fresh = [];
    let bad = 0;
    for (const f of files) {
      await breathe();
      try { const p = await readPhoto(f); pages.push(p); fresh.push(p); } catch (e) { console.warn('Photo not read', e); bad++; }
    }
    working--;
    if (bad) toast(bad === 1 ? 'A picture could not be read. Try a JPG or PNG.' : `${bad} pictures could not be read. Try JPG or PNG.`);
    if (closed) return;
    if (fresh.length === 1) adjust(fresh[0], true); else process();
  }
  // Makes the finished picture of every page that needs one.
  async function process() {
    const mine = ++run;
    list();
    for (const p of [...pages]) {
      if (p.out?.look === state.look) continue;
      await breathe();
      if (mine !== run || closed) return;
      try {
        const out = await develop(p, state.look);
        if (mine !== run || closed) return;
        show(p, out);
      } catch (e) {
        console.error('Page failed', e);
        pages.splice(pages.indexOf(p), 1);
        toast('This device could not process one of the pages. Try that photo again.');
      }
      list();
    }
  }
  const sources = () => h('div', { class: 'chips' },
    matchMedia('(any-pointer: coarse)').matches && btn(pages.length ? 'Take next page' : 'Take photo', () => camera.click(), pages.length ? '' : 'primary', 'camera'),
    btn(pages.length ? 'Add photos' : 'Choose photos', () => library.click(), '', 'plus'));

  function list() {
    const key = document.activeElement?.dataset?.scan;
    const ready = pages.length > 0 && !working && pages.every((p) => p.out?.look === state.look);
    const change = (p, i, fn) => () => { fn(p, i); process(); };
    const swap = (a, b) => { [pages[a], pages[b]] = [pages[b], pages[a]]; };
    const name = h('input', { type: 'text', value: state.name, maxlength: 120, data: { scan: 'name' }, oninput: (e) => { state.name = e.target.value; } });
    body.replaceChildren(...[
      !pages.length && !working && h('p', { class: 'hint' }, 'Lay the page on a darker surface and take the photo from above. The app finds the edges, straightens the page and removes shadows.'),
      pages.length > 0 && h('ol', { class: 'pages' }, pages.map((p, i) => h('li', null,
        h('button', { type: 'button', class: 'thumb', 'aria-label': `Adjust the edges of page ${i + 1}`, onclick: () => adjust(p) }, p.out ? h('img', { src: p.url, alt: '' }) : h('span', { class: 'meta' }, 'Working…')),
        h('span', { class: 'meta' }, p.found ? `Page ${i + 1}` : `Page ${i + 1}, check edges`),
        h('div', { class: 'tools' },
          iconBtn(`Move page ${i + 1} earlier`, 'back', change(p, i, () => swap(i, i - 1)), '', i === 0),
          iconBtn(`Rotate page ${i + 1}`, 'redo', change(p, i, () => { p.turn = (p.turn + 1) % 4; show(p, null); })),
          iconBtn(`Remove page ${i + 1}`, 'trash', change(p, i, () => { show(p, null); pages.splice(i, 1); })),
          iconBtn(`Move page ${i + 1} later`, 'back', change(p, i, () => swap(i, i + 1)), 'flip', i === pages.length - 1))))),
      working > 0 && h('p', { class: 'hint', role: 'status' }, 'Finding the page…'),
      sources(),
      pages.length > 0 && h('fieldset', { class: 'seg' }, h('legend', { class: 'sr' }, 'Look'), LOOKS.map(([v, label]) => h('label', null, h('input', { type: 'radio', name: 'look', checked: state.look === v, data: { scan: `look${v}` }, onchange: () => { state.look = v; process(); } }), h('span', null, label)))),
      pages.length > 0 && h('label', { class: 'field' }, h('span', null, 'File name'), name),
      pages.length > 0 && h('button', { type: 'button', class: 'btn primary wide', disabled: !ready, onclick: save }, icon('file'), ready ? `Save PDF (${pages.length} ${pages.length === 1 ? 'page' : 'pages'})` : 'Preparing pages…'),
      camera, library].filter(Boolean));
    if (key) body.querySelector(`[data-scan="${key}"]`)?.focus({ preventScroll: true });
  }

  async function adjust(page, isNew = false) {
    run++; // any page still being made is picked up again afterwards
    const img = await createImageBitmap(page.source), photo = canvasOf(img, 1400);
    img.close();
    if (closed) return;
    photo.setAttribute('role', 'img'); photo.setAttribute('aria-label', 'Your photo');
    let q = page.corners.map((p) => [...p]);
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), shape = document.createElementNS(NS, 'polygon');
    svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true'); svg.append(shape);
    const loupe = h('canvas', { class: 'loupe', hidden: true, 'aria-hidden': 'true' });
    loupe.width = loupe.height = 220;
    const use = btn('Use page', () => { page.corners = q; page.found = true; show(page, null); process(); }, 'primary', 'check');
    const look = (i) => { // a magnifier, because a finger covers the corner it drags
      const g = loupe.getContext('2d'), x = q[i][0] * photo.width, y = q[i][1] * photo.height, r = Math.max(photo.width, photo.height) * 0.05;
      g.fillStyle = '#000'; g.fillRect(0, 0, 220, 220);
      g.drawImage(photo, x - r, y - r, r * 2, r * 2, 0, 0, 220, 220);
      g.strokeStyle = '#ffe047'; g.lineWidth = 3; g.beginPath(); g.moveTo(110, 80); g.lineTo(110, 140); g.moveTo(80, 110); g.lineTo(140, 110); g.stroke();
      loupe.hidden = false;
      loupe.classList.toggle('right', q[i][0] < 0.5);
    };
    const draw = () => {
      shape.setAttribute('points', q.map(([x, y]) => `${x * 100},${y * 100}`).join(' '));
      handles.forEach((k, i) => { k.style.left = `${q[i][0] * 100}%`; k.style.top = `${q[i][1] * 100}%`; });
      const ok = usable(q);
      use.disabled = !ok; svg.classList.toggle('bad', !ok);
    };
    const set = (i, x, y) => { q[i] = [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))]; draw(); look(i); };
    const handles = NAMES.map((name, i) => {
      let grab = null;
      const end = () => { grab = null; loupe.hidden = true; };
      const k = h('button', { type: 'button', class: 'corner', 'aria-label': `${name} corner. Drag, or use the arrow keys.`,
        onpointerdown: (e) => { const r = photo.getBoundingClientRect(); k.setPointerCapture(e.pointerId); grab = [q[i][0] - (e.clientX - r.left) / r.width, q[i][1] - (e.clientY - r.top) / r.height]; look(i); },
        onpointermove: (e) => { if (!grab) return; const r = photo.getBoundingClientRect(); set(i, (e.clientX - r.left) / r.width + grab[0], (e.clientY - r.top) / r.height + grab[1]); },
        onpointerup: end, onpointercancel: end, onblur: end,
        onkeydown: (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (d) { e.preventDefault(); const s = e.shiftKey ? 0.03 : 0.005; set(i, q[i][0] + d[0] * s, q[i][1] + d[1] * s); } } });
      return k;
    });
    body.replaceChildren(
      h('p', { class: 'hint' }, page.found ? 'Check that the corners sit on the corners of the page. Drag any that are off.' : 'The page edges were not clear. Drag the four corners onto the corners of the page.'),
      h('div', { class: 'crop' }, h('div', { class: 'cropbox' }, photo, svg, handles, loupe)),
      h('div', { class: 'foot' }, h('div', { class: 'chips' }, btn('Use whole photo', () => { q = WHOLE.map((p) => [...p]); draw(); }, 'small'),
        btn(isNew ? 'Discard' : 'Cancel', () => { if (isNew) pages.splice(pages.indexOf(page), 1); process(); }, 'small quiet')), use));
    draw();
    body.closest('dialog').scrollTop = 0;
  }

  async function save(e) {
    e.currentTarget.disabled = true;
    const name = state.name.replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim() || `Scan ${dayKey()}`;
    try {
      const made = await Promise.all(pages.map(async ({ out }) => ({ ...out, jpeg: new Uint8Array(await out.blob.arrayBuffer()) })));
      await onsave(new Blob([makePdf(made, name)], { type: 'application/pdf' }), name);
      saved = true;
    } catch (err) { console.error('Scan not saved', err); list(); return; }
    dlg.close();
  }

  const dlg = sheet('Scan a document', () => body, { onclose: () => {
    closed = true;
    pages.forEach((p) => show(p, null));
    if (!saved && pages.length) toast('Scan not saved', { label: 'Reopen', run: () => openScanner(onsave, state) });
  } });
  dlg.classList.add('scansheet');
  if (pages.length) process(); else list();
}
