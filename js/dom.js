// Builds DOM nodes directly. Nothing in the app uses innerHTML, so notes can never inject code.
import { blocks } from './logic.js';

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value' || k === 'checked' || k === 'selected') el[k] = v;
    else if (k === 'data') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((k) => k != null && k !== false && k !== ''));
  return el;
}

const PATHS = {
  today: 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8',
  inbox: 'M4 13l2.5-8h11L20 13v6H4zM4 13h5l1 2h4l1-2h5',
  tasks: 'M4 6l1.5 1.5L8 5M4 13l1.5 1.5L8 12M4 20l1.5 1.5L8 19M12 6h8M12 13h8M12 20h8',
  library: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  habits: 'M20 12a8 8 0 1 1-2.5-5.8M20 4v4h-4M9 12l2.2 2.2L15 10.5',
  calendar: 'M4 6h16v14H4zM4 10.500h16M8 3.500v4M16 3.500v4',
  move: 'M12 3v18M3 12h18M9.5 5.5L12 3l2.5 2.5M9.5 18.5L12 21l2.5-2.5M5.5 9.5L3 12l2.500 2.500M18.500 9.500L21 12l-2.500 2.500',
  draw: 'M3.500 17c2-9 5.500-11 5.500-6s1.500 7 4.500 2 3.500-7 7-6', sticky: 'M5 5h14v9l-5 5H5zM14 19v-5h5',
  erase: 'M8.500 19L4 14.500 14 4.500l6 6-8.500 8.500zM9 9.500l6 6M8.500 19H20', undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10H9', redo: 'M16 5l4 4-4 4M20 9H10a5 5 0 0 0 0 10h5',
  flag: 'M6 21V4M6 5h11l-2.500 3.500L17 12H6', minus: 'M5 12h14', fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  camera: 'M4 8h3.500l1.500-3h6l1.500 3H20v11H4zM12 10a3.500 3.500 0 1 0 0 7a3.500 3.500 0 0 0 0-7',
  star: 'M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1.100 5.900L12 16.800l-5.300 2.900 1.100-5.900L3.500 9.700l5.900-.8z', repeat: 'M17 3l3 3-3 3M20 6H8a4 4 0 0 0-4 4v1M7 21l-3-3 3-3M4 18h12a4 4 0 0 0 4-4v-1', steps: 'M4 6h3v3H4zM4 15h3v3H4zM11 7.500h9M11 16.500h9', journal: 'M6 3h13v18H6zM6 7H4M6 12H4M6 17H4M10 8h5M10 12h5',
  book: 'M12 6.500C10 5 7 4.500 3.500 4.500v13.500c3.500 0 6.500.500 8.500 2 2-1.500 5-2 8.500-2V4.500C17 4.500 14 5 12 6.500zM12 6.500V20',
  review: 'M5 4h14v17H5zM9 2.5h6v3H9zM8.5 13l2.2 2.2L15.5 11',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 0 0 0-13M15.5 15.5L21 21',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.800a2.200 2.200 0 1 0 0 4.400a2.200 2.200 0 0 0 0-4.400M9 14.800a2.200 2.200 0 1 0 0 4.400a2.200 2.200 0 0 0 0-4.400',
  plus: 'M12 5v14M5 12h14', back: 'M15 5l-7 7l7 7', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12.500l4.500 4.500L19 7.500',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', link: 'M10 14l4-4M8.500 11L6 13.500a3.200 3.200 0 0 0 4.500 4.500L13 15.500M11 8.500L13.500 6a3.200 3.200 0 0 1 4.500 4.500L15.500 13',
  file: 'M7 3h7l4 4v14H7zM14 3v4h4', clip: 'M19 11l-7.500 7.500a4.200 4.200 0 0 1-6-6L13 5a2.800 2.800 0 0 1 4 4l-7.500 7.500a1.400 1.400 0 0 1-2-2L14 8',
  note: 'M5 4h14v16H5zM8.500 9h7M8.500 13h7M8.500 17h4', pin: 'M9 4h6l-1 6l3 3H7l3-3zM12 13v7',
  archive: 'M4 5h16v4H4zM5.500 9v11h13V9M10 13h4', edit: 'M5 19l1-4L16 5l3 3L9 18z',
};
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', PATHS[name]);
  svg.append(p);
  return svg;
}

// `to` says what links, tags and photos turn into.
const spans = (kids, to) => kids.map((k) => {
  if (k.t === 'text') return k.v;
  if (k.t === 'a') return h('a', { href: k.href, target: '_blank', rel: 'noopener noreferrer' }, spans(k.kids, to));
  if (k.t === 'wiki' || k.t === 'tag' || k.t === 'img') return to[k.t](k);
  return h(k.t, null, spans(k.kids, to));
});
export function markdown(src, onCheck, to) {
  const root = h('div', { class: 'prose' });
  for (const b of blocks(src)) {
    if (b.t === 'gap') root.append(h('div', { class: 'gap' }));
    else if (b.t === 'pre') root.append(h('pre', null, b.v));
    else if (b.t === 'h') root.append(h(`h${b.level + 1}`, null, spans(b.kids, to)));
    else if (b.t === 'check') root.append(h('label', { class: 'li' }, h('input', { type: 'checkbox', checked: b.on, onchange: () => onCheck(b.line) }), h('span', null, spans(b.kids, to))));
    else if (b.t === 'li' || b.t === 'ol') root.append(h('div', { class: 'li' }, h('span', { class: 'bullet' }, b.t === 'ol' ? `${b.n}.` : '•'), h('span', null, spans(b.kids, to))));
    else if (b.t === 'quote') root.append(h('blockquote', null, spans(b.kids, to)));
    else root.append(h('p', null, spans(b.kids, to)));
  }
  return root;
}

export function toast(text, action) {
  const box = document.getElementById('toasts');
  const el = h('div', { class: 'toast' }, h('span', null, text),
    action && h('button', { type: 'button', onclick: () => { el.remove(); action.run(); } }, action.label));
  box.replaceChildren(el);
  // Popover puts the message above open dialogs where supported.
  try { box.hidePopover(); box.showPopover(); } catch { /* older browsers: plain fixed box */ }
  if (!action?.stay) setTimeout(() => el.remove(), action ? 8000 : 4000);
}

// Opens a modal. `build(close)` returns its content.
export function sheet(title, build, { onclose } = {}) {
  const dlg = h('dialog', { class: 'sheet', 'aria-label': title });
  const close = () => dlg.close();
  dlg.append(h('header', null, h('h2', null, title), h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Close', onclick: close }, icon('close'))), build(close));
  dlg.addEventListener('close', () => { dlg.remove(); onclose?.(); });
  let downOnBackdrop = false;
  dlg.addEventListener('pointerdown', (e) => { downOnBackdrop = e.target === dlg; });
  dlg.addEventListener('click', (e) => { if (e.target === dlg && downOnBackdrop) close(); });
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('[data-first]')?.focus();
  return dlg;
}
