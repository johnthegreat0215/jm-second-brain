// How notes connect: [[links]], #tags, photos, and the numbers behind the monthly and yearly reviews.
import * as store from './store.js';
import * as drive from './drive.js';
import { h, toast } from './dom.js';
import { addDays, dayKey, linkKey, parseDay, refs } from './logic.js';

/* ---------- links and tags ---------- */
const parsed = new WeakMap(); // records are replaced on every change, so each text is read once
const refsOf = (r) => {
  if (!parsed.has(r)) parsed.set(r, refs(`${r.title || ''}\n${r.summary || ''}\n${r.body || ''}${r.notes || ''}\n${Array.isArray(r.steps) ? r.steps.map((s) => s.text).join('\n') : ''}`));
  return parsed.get(r);
};
let index = null;
store.on(() => { index = null; });
function connections() {
  if (index) return index;
  const notes = store.all('note'), places = store.all('container'), byTitle = new Map(), from = new Map(), tags = new Map();
  const targets = [...places, ...notes].sort((a, b) => a.createdAt - b.createdAt);
  // A current title beats a former one; with two of the same name the newest wins.
  targets.forEach((t) => (Array.isArray(t.aliases) ? t.aliases : []).forEach((a) => byTitle.set(linkKey(String(a)), t)));
  targets.forEach((t) => t.title && byTitle.set(linkKey(t.title), t));
  notes.forEach((n) => refsOf(n).links.forEach((l) => {
    const t = byTitle.get(l);
    if (t && t.id !== n.id) from.set(t.id, [...(from.get(t.id) || []), n]);
  }));
  [...notes, ...store.all('task')].forEach((r) => refsOf(r).tags.forEach((t) => tags.set(t, [...(tags.get(t) || []), r])));
  return (index = { byTitle, from, tags });
}
export const resolve = (title) => connections().byTitle.get(linkKey(title)) || null;
export const linkedFrom = (id) => connections().from.get(id) || [];
export const tagged = (tag) => connections().tags.get(tag.toLowerCase()) || [];
export const allTags = () => [...connections().tags].map(([tag, list]) => ({ tag, n: list.length })).sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag));
export const tagsOf = (r) => refsOf(r).tags;
export function relatedByTag(note) {
  const own = tagsOf(note), skip = new Set([note.id, ...linkedFrom(note.id).map((n) => n.id)]), score = new Map();
  own.forEach((t) => tagged(t).forEach((r) => { if (r.kind === 'note' && !skip.has(r.id)) score.set(r, (score.get(r) || 0) + 1); }));
  return [...score].sort((a, b) => b[1] - a[1] || b[0].updatedAt - a[0].updatedAt).slice(0, 5).map(([n]) => n);
}
// When something that is linked to gets a new name, the old name keeps working.
export function aliasesAfterRename(r, oldTitle) {
  const aliases = Array.isArray(r.aliases) ? r.aliases : [];
  return oldTitle && linkedFrom(r.id).length && !aliases.includes(oldTitle) ? [...aliases, oldTitle] : aliases;
}

/* ---------- suggestions while typing [[ or # ---------- */
function caretBottom(ta) {
  const css = getComputedStyle(ta), mirror = h('div', { 'aria-hidden': 'true' }), mark = h('span', null, '.');
  for (const p of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingLeft', 'paddingRight', 'width', 'boxSizing']) mirror.style[p] = css[p];
  Object.assign(mirror.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', top: '0' });
  mirror.append(ta.value.slice(0, ta.selectionStart), mark);
  ta.parentElement.append(mirror);
  const y = mark.offsetTop + mark.offsetHeight;
  mirror.remove();
  return ta.offsetTop + y;
}
export function suggest(ta) {
  const box = h('div', { class: 'suggest', role: 'listbox', 'aria-label': 'Suggestions', hidden: true });
  let options = [], at = 0, from = 0;
  const close = () => { box.hidden = true; options = []; };
  const pick = (o) => {
    const end = ta.selectionStart, after = ta.value.slice(end);
    ta.setRangeText(o.insert, from, end + (o.insert.endsWith(']]') && after.startsWith(']]') ? 2 : 0), 'end');
    close();
    ta.dispatchEvent(new Event('input'));
    ta.focus();
  };
  const show = () => box.replaceChildren(...options.map((o, i) => h('button', { type: 'button', role: 'option', 'aria-selected': String(i === at), onpointerdown: (e) => e.preventDefault(), onclick: () => pick(o) }, o.label, o.hint && h('small', null, o.hint))));
  const look = () => {
    const before = ta.value.slice(0, ta.selectionStart);
    let m;
    options = [];
    if ((m = before.match(/\[\[([^[\]\n]*)$/))) {
      from = ta.selectionStart - m[0].length;
      const q = linkKey(m[1]), all = [...store.all('container'), ...store.all('note')].filter((r) => r.title && !r.archived && r.id !== ta.dataset.note);
      const hits = all.filter((r) => linkKey(r.title).includes(q)).sort((a, b) => !linkKey(a.title).startsWith(q) - !linkKey(b.title).startsWith(q) || b.updatedAt - a.updatedAt).slice(0, 6);
      options = hits.map((r) => ({ label: r.title, hint: r.kind === 'note' ? '' : { projects: 'Project', areas: 'Area', resources: 'Resource' }[r.type], insert: `[[${r.title.replace(/\[/g, '(').replace(/\]/g, ')')}]]` }));
      if (q && !hits.some((r) => linkKey(r.title) === q)) options.push({ label: m[1].trim(), hint: 'New note', insert: `[[${m[1].trim()}]]` });
    } else if ((m = before.match(/(?:^|[\s(])#([\p{L}\p{N}_-]*)$/u))) {
      from = ta.selectionStart - m[1].length - 1;
      const q = m[1].toLowerCase();
      options = allTags().filter((t) => t.tag.startsWith(q) && t.tag !== q).slice(0, 6).map((t) => ({ label: `#${t.tag}`, hint: String(t.n), insert: `#${t.tag} ` }));
    }
    at = 0;
    box.hidden = !options.length;
    if (!options.length) return;
    show();
    box.style.top = `${caretBottom(ta) + 4}px`;
    // Keep the list above the phone's keyboard and the bottom bar.
    const view = window.visualViewport, nav = document.querySelector('#tabs')?.getBoundingClientRect().top || Infinity;
    const floor = Math.min(view ? view.offsetTop + view.height : innerHeight, nav), under = box.getBoundingClientRect().bottom + 8 - floor;
    if (under > 0) scrollBy(0, under);
  };
  ta.addEventListener('input', look);
  ta.addEventListener('click', look);
  ta.addEventListener('blur', close);
  ta.addEventListener('keydown', (e) => {
    if (box.hidden) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) { e.preventDefault(); at = (at + step + options.length) % options.length; show(); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(options[at]); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  return box;
}

/* ---------- photos ---------- */
const urls = new Map(), loading = new Map();
const KEEP = /^image\/(png|jpeg|webp|gif)$/, LONGEST = 1800;
// Phone photos are several megabytes, so big ones are made smaller before they are saved.
async function shrink(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, LONGEST / Math.max(img.width, img.height));
  if (KEEP.test(file.type) && (file.type === 'image/gif' || (scale === 1 && file.size < 1.5e6))) { img.close(); return file; }
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('encode'))), 'image/jpeg', 0.85));
}
// Saves the pictures and returns the text that shows them in the note.
export async function savePhotos(files, ownerId) {
  const out = [];
  for (const f of files) {
    let blob;
    try { blob = await shrink(f); } catch { toast(`${f.name || 'That picture'} could not be read. Try a JPG or PNG.`); continue; }
    const id = `p${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => (b % 36).toString(36)).join('')}`;
    try { await store.putBlob(id, blob); } catch { toast('There was no room to save that photo on this device.'); break; }
    const name = (f.name || 'photo').replace(/\.\w+$/, '').replace(/[[\]()\n]/g, ' ').trim().slice(0, 60) || 'photo';
    store.add('file', { id, ownerId, name: `${name}.${{ 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[blob.type] || 'jpg'}`, mime: blob.type, size: blob.size, pending: true }, { quiet: true });
    out.push(`![${name}](photo:${id})`);
  }
  return out;
}
async function photoUrl(id) {
  if (urls.has(id)) return urls.get(id);
  if (!store.hasBlob(id)) {
    const f = store.get(id);
    if (!f?.driveId) return null;
    const got = await drive.fetchFile(f.driveId);
    if (!got) return null;
    await store.putBlob(id, new Blob([got], { type: KEEP.test(f.mime) ? f.mime : 'image/jpeg' })).catch(() => {}); // kept, so it also shows offline
    urls.set(id, URL.createObjectURL(got));
    return urls.get(id);
  }
  urls.set(id, URL.createObjectURL(await store.getBlob(id)));
  return urls.get(id);
}
export function photo(id, alt, onopen) {
  const box = h('button', { type: 'button', class: 'photo', 'aria-label': `Open photo: ${alt || 'photo'}`, onclick: () => { const f = store.get(id); if (f && store.hasBlob(id)) onopen(f); else load(); } });
  const img = (url) => box.replaceChildren(h('img', { src: url, alt: alt || '', loading: 'lazy' }));
  const load = async () => {
    if (!loading.has(id)) loading.set(id, photoUrl(id).catch(() => null).finally(() => loading.delete(id)));
    const url = await loading.get(id);
    if (url) img(url);
    else box.replaceChildren(h('span', { class: 'missing' }, !store.get(id) ? 'This photo was removed.' : store.get(id).pending ? 'Waiting for the device that added this photo to sync.' : 'Photo is in Drive. Sync, then tap to load it.'));
  };
  if (urls.has(id)) img(urls.get(id)); else load();
  return box;
}

/* ---------- reviews ---------- */
// What happened between two days, both included.
export function period(from, to) {
  const inside = (ms) => { if (!ms) return false; const d = dayKey(new Date(ms)); return d >= from && d <= to; };
  const last = to < dayKey() ? to : dayKey();
  const checks = new Set(store.all('check').filter((c) => c.on && c.date >= from && c.date <= to).map((c) => `${c.habitId}:${c.date}`));
  const habits = store.all('habit').map((x) => {
    let due = 0, done = 0;
    const began = dayKey(new Date(x.createdAt));
    for (let d = from; d <= last; d = addDays(d, 1)) {
      const on = checks.has(`${x.id}:${d}`);
      if (on) done++;
      if (on || (d >= began && x.days.includes(parseDay(d).getDay()))) due++;
    }
    return { title: x.title, due, done };
  }).filter((x) => x.due);
  const sum = (k) => habits.reduce((n, x) => n + x[k], 0);
  return {
    tasks: store.all('task').filter((t) => t.done && inside(t.doneAt)).sort((a, b) => a.doneAt - b.doneAt),
    notes: store.all('note').filter((n) => !n.review && !n.journal && inside(n.createdAt)),
    projects: store.all('container').filter((c) => c.type === 'projects' && c.archived && inside(c.archivedAt)),
    habits, rate: sum('due') ? Math.round((sum('done') / sum('due')) * 100) : null,
  };
}
