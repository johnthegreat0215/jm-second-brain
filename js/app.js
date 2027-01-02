import * as store from './store.js';
import * as drive from './drive.js';
import * as service from './service.js';
import * as reminders from './reminders.js';
import { clock, isTime, timeLabel } from './remind.js';
import { h, icon, markdown, toast, sheet } from './dom.js';
import { mountPlanner, newEvent, eventFinder, eventRow, holidayOn, searchEvents, goalsOf, openGoals, tickLine } from './planner.js';
import { resolve, linkedFrom, tagged, allTags, relatedByTag, aliasesAfterRename, suggest, savePhotos, photo, period } from './brain.js';
import { openScanner } from './scan.js';
import { UNITS, cleanRepeat, firstDue, readTask, repeatLabel, tickEdits } from './when.js';
import { bookmarklet, cleanUrl, fromHash, readClip, titleFromUrl } from './clip.js';
import { addHighlights, articleBlocks, dropHighlight, highlightLines, markParts, minutes } from './reading.js';
import { answer, daily, onThisDay, waitLabel, waits } from './resurface.js';
import { JOURNAL, TEMPLATES, fill } from './templates.js';
import { dayKey, parseDay, addDays, streak, safeUrl, driveType, splitIdea, splitLines, distill, plainText, refs } from './logic.js';

const TYPES = {
  projects: { one: 'Project', many: 'Projects', hint: 'Has a goal and an end. This is what you are actively working on.', empty: 'A project is something you can finish: “Plan the trip”, “Launch the site”.' },
  areas: { one: 'Area', many: 'Areas', hint: 'A responsibility you keep up over time, with no end date.', empty: 'An area is ongoing. Tap one to start, or name your own.' },
  resources: { one: 'Resource', many: 'Resources', hint: 'A topic you are interested in or may need later.', empty: 'A resource is a topic worth collecting on: recipes, design ideas, research.' },
};
const STARTER_AREAS = ['Health', 'Finances', 'Work', 'Home', 'Family', 'Learning'];
const WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const main = document.getElementById('main');
const today = () => dayKey();
const go = (hash) => { location.hash = hash; };
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ---------- reading the data ---------- */
const byNew = (a, b) => b.updatedAt - a.updatedAt;
const byTitle = (a, b) => a.title.localeCompare(b.title);
const containers = (type) => store.all('container').filter((c) => !c.archived && (!type || c.type === type)).sort(byTitle);
const home = (r) => (r.parentId && store.get(r.parentId)) || null; // a deleted home sends things back to the inbox
const inbox = () => store.all('note').filter((n) => !n.archived && !n.review && !n.journal && n.reading !== 'later' && !home(n)).sort((a, b) => b.createdAt - a.createdAt);
const notesIn = (id) => store.all('note').filter((n) => n.parentId === id && !n.archived).sort((a, b) => !!b.pinned - !!a.pinned || byNew(a, b));
const activeTasks = () => store.all('task').filter((t) => !home(t)?.archived);
const openTasks = () => activeTasks().filter((t) => !t.done).sort((a, b) => (a.due || '9') < (b.due || '9') ? -1 : (a.due || '9') > (b.due || '9') ? 1 : a.createdAt - b.createdAt);
const oldTurn = (t) => t.done && t.repeat && dayKey(new Date(t.doneAt || 0)) !== today(); // finished turns of a repeat stay out of project lists
const tasksIn = (id) => store.all('task').filter((t) => t.parentId === id && !oldTurn(t)).sort((a, b) => !!a.done - !!b.done || (a.due || '9').localeCompare(b.due || '9') || a.createdAt - b.createdAt);
const attachments = (id) => [...store.all('link'), ...store.all('file')].filter((a) => a.ownerId === id).sort((a, b) => a.createdAt - b.createdAt);
const doneDates = (habitId) => new Set(store.all('check').filter((c) => c.habitId === habitId && c.on).map((c) => c.date));
const noteName = (n) => n.title || plainText(n.body).slice(0, 80) || 'Untitled note';

function dueLabel(key) {
  const diff = Math.round((parseDay(key) - parseDay(today())) / 864e5);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  const d = parseDay(key);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(diff > 1 && diff < 7 ? { weekday: 'short' } : {}), ...(d.getFullYear() !== new Date().getFullYear() && Math.abs(diff) > 180 ? { year: 'numeric' } : {}) });
}

/* ---------- shared pieces ---------- */
const head = (title, ...actions) => h('header', { class: 'head' }, h('h1', null, title), h('div', { class: 'actions' }, actions));
const section = (title, body, aside) => h('section', null, h('div', { class: 'sechead' }, h('h2', null, title), aside), body);
const empty = (text, ...more) => h('div', { class: 'empty' }, h('p', null, text), more);
const btn = (label, onclick, cls = '', ic) => h('button', { type: 'button', class: `btn ${cls}`, onclick }, ic && icon(ic), label);
const iconBtn = (label, ic, onclick, cls = '') => h('button', { type: 'button', class: `iconbtn ${cls}`, 'aria-label': label, title: label, onclick }, icon(ic));
const swatch = (type) => h('span', { class: `swatch ${type}`, 'aria-hidden': 'true' });

function homePicker(rec, { inboxLabel = 'Inbox', onpick, label = 'File in' } = {}) {
  const current = home(rec);
  const groups = Object.entries(TYPES).map(([type, t]) => {
    const list = containers(type);
    if (current?.archived && current.type === type) list.push(current);
    return list.length && h('optgroup', { label: t.many }, list.map((c) => h('option', { value: c.id, selected: c.id === current?.id }, c.title)));
  });
  return h('select', { 'aria-label': label, class: 'pick', onchange: (e) => onpick(e.target.value) },
    h('option', { value: '', selected: !current }, inboxLabel), groups,
    h('optgroup', { label: 'New' }, Object.entries(TYPES).map(([type, t]) => h('option', { value: `new:${type}` }, `New ${t.one.toLowerCase()}…`))));
}
// Handles the "New project…" choices, then hands back an id (or null for none).
function resolveHome(value, done) {
  if (value.startsWith('new:')) editContainer(null, value.slice(4), (c) => done(c.id), () => render());
  else done(value || null);
}

// What was understood from the words, with a way to say "no, keep my words".
function whenHint(input, read = true) {
  let plain = false;
  const box = h('div', { class: 'when', role: 'status', hidden: true });
  const look = () => {
    if (!input.value.trim()) plain = false;
    const t = read && !plain ? readTask(input.value, today(), clock()) : null, on = !!t && (t.due || t.repeat || t.top);
    box.hidden = !on;
    box.replaceChildren(...(on ? [h('span', null, [t.due && dueLabel(t.due), t.at && timeLabel(t.at), t.repeat && repeatLabel(t.repeat), t.top && 'Top 3'].filter(Boolean).join(', ')),
      h('button', { type: 'button', class: 'textbtn', onclick: () => { plain = true; look(); input.focus(); } }, 'Keep as text')] : []));
  };
  input.addEventListener('input', look);
  return { box, look, read: () => (plain ? { title: input.value.trim(), plain: true } : {}), reset: () => { plain = false; look(); } };
}
// Adds one task from typed words. `base` holds what the words don't say, such as the project.
function addTyped(text, base = {}, plain = false) {
  const t = plain ? { title: text } : readTask(text, today(), clock());
  const top = t.top && canStar() ? today() : null;
  return store.add('task', { parentId: null, done: false, notes: '', ...base, title: t.title, due: t.due || base.due || null, ...(t.at && { remind: t.at }), ...(t.repeat && { repeat: t.repeat }), ...(top && { top }) });
}
const addTask = (key, placeholder, base) => addForm(key, placeholder, (v, plain) => addTyped(v, base(), plain), true);

function addForm(key, placeholder, onadd, read = false) {
  const input = h('input', { type: 'text', placeholder, 'aria-label': placeholder, maxlength: 500, autocomplete: 'off', enterkeyhint: 'done', data: { key, draft: '1' } });
  const hint = whenHint(input, read);
  return h('form', { class: 'add', onsubmit: (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) return;
    const { plain } = hint.read();
    input.value = '';
    hint.reset();
    onadd(v, plain);
  } }, h('div', { class: 'addline' }, input, h('button', { class: 'iconbtn', 'aria-label': 'Add' }, icon('plus'))), hint.box);
}

/* ---------- ticking, steps and the top three ---------- */
function tick(t, done) {
  const edits = tickEdits(store.get(t.id) || t, done, today(), store.get), next = done && edits[1]?.now;
  store.writeAll(edits);
  if (next) toast(`Done. Next one: ${dueLabel(next.due)}`);
}
// Starred tasks stay in the top three until they are done.
const starred = () => openTasks().filter((t) => t.top);
function canStar() {
  if (starred().length < 3) return true;
  toast('You already have three. Finish or unstar one first.');
  return false;
}
const openSteps = new Set();
const stepsOf = (t) => (Array.isArray(t.steps) ? t.steps : []);
const tickStep = (t, id, done) => store.patch(t.id, { steps: stepsOf(store.get(t.id)).map((s) => (s.id === id ? { ...s, done } : s)) });

function taskRow(t, { showHome = true } = {}) {
  const c = home(t);
  const late = !t.done && t.due && t.due < today(), steps = stepsOf(t), open = openSteps.has(t.id) && !t.done, repeats = !t.done && repeatLabel(t.repeat);
  return h('li', { class: `row task${t.done ? ' done' : ''}${open ? ' open' : ''}` },
    h('input', { type: 'checkbox', checked: !!t.done, 'aria-label': `Done: ${t.title}`, data: { key: `t${t.id}` }, onchange: (e) => tick(t, e.target.checked) }),
    h('button', { type: 'button', class: 'rowmain', onclick: () => editTask(t) },
      h('span', { class: 'rowtitle' }, t.title),
      (t.due || repeats || (showHome && c)) && h('span', { class: 'meta' },
        t.due && h('span', { class: late ? 'late' : '' }, dueLabel(t.due), !t.done && isTime(t.remind) && `, ${timeLabel(t.remind)}`),
        repeats && h('span', { class: 'rep' }, icon('repeat'), repeats),
        showHome && c && h('span', null, swatch(c.type), c.title))),
    steps.length > 0 && !t.done && h('button', { type: 'button', class: 'stepcount', 'aria-expanded': String(open), 'aria-label': `Steps of ${t.title}: ${steps.filter((s) => s.done).length} of ${steps.length} done`, data: { key: `s${t.id}` }, onclick: () => { if (open) openSteps.delete(t.id); else openSteps.add(t.id); render(); } }, icon('steps'), `${steps.filter((s) => s.done).length}/${steps.length}`),
    !t.done && h('button', { type: 'button', class: `iconbtn star${t.top ? ' on' : ''}`, 'aria-pressed': String(!!t.top), 'aria-label': `Top three: ${t.title}`, title: t.top ? 'Take out of the top three' : 'Put in the top three', data: { key: `p${t.id}` }, onclick: () => { if (t.top || canStar()) store.patch(t.id, { top: t.top ? null : today() }); } }, icon('star')),
    open && h('ul', { class: 'steplist' }, steps.map((s) => h('li', null, h('label', { class: s.done ? 'struck' : '' }, h('input', { type: 'checkbox', checked: !!s.done, data: { key: `s${t.id}${s.id}` }, onchange: (e) => tickStep(t, s.id, e.target.checked) }), h('span', null, s.text))))));
}
const taskList = (list, opts) => h('ul', { class: 'list' }, list.map((t) => taskRow(t, opts)));

function noteRow(n, { showHome = false } = {}) {
  const c = home(n);
  const text = n.summary || distill(n.body, 'highlight')[0] || (n.title ? plainText(n.body) : '') || '';
  return h('li', { class: 'row' }, h('a', { class: 'rowmain', href: `#/note/${n.id}` },
    h('span', { class: 'rowtitle' }, n.pinned && icon('pin'), noteName(n)),
    (text || (showHome && c)) && h('span', { class: 'meta' }, showHome && c && h('span', null, swatch(c.type), c.title), text && h('span', { class: 'clip' }, text.slice(0, 160)))));
}
const noteList = (list, opts) => h('ul', { class: 'list' }, list.map((n) => noteRow(n, opts)));

/* ---------- dialogs ---------- */
function capture({ text = '', mode = 'idea' } = {}) {
  sheet('Quick capture', (close) => {
    let due = null;
    const area = h('textarea', { rows: 6, value: text, 'data-first': true, placeholder: 'What’s on your mind?', 'aria-label': 'Capture', oninput: () => sync() });
    const split = h('input', { type: 'checkbox' });
    const splitRow = h('label', { class: 'check' }, split, h('span'));
    const radio = (v, label) => h('label', null, h('input', { type: 'radio', name: 'mode', value: v, checked: mode === v, onchange: () => { mode = v; sync(); } }), h('span', null, label));
    const day = (v, label) => h('label', null, h('input', { type: 'radio', name: 'due', checked: due === v, onchange: () => { due = v; } }), h('span', null, label));
    const days = h('fieldset', { class: 'seg' }, h('legend', { class: 'sr' }, 'When'), day(null, 'No date'), day(today(), 'Today'), day(addDays(today(), 1), 'Tomorrow'));
    const sync = () => {
      const words = area.value.trim(), t = words.includes('\n') ? null : readTask(words, today(), clock());
      asTask.hidden = mode === 'task' || !(t?.due || t?.repeat);
      if (!asTask.hidden) asTask.lastChild.textContent = `Make it a task for ${dueLabel(t.due)}`;
      hint.box.classList.toggle('off', mode !== 'task' || words.includes('\n'));
      const n = splitLines(area.value).length;
      splitRow.hidden = n < 2;
      splitRow.lastChild.textContent = `Save as ${n} separate ${mode === 'task' ? 'tasks' : 'ideas'}`;
      days.hidden = mode !== 'task';
    };
    const hint = whenHint(area), asTask = btn('', () => { mode = 'task'; area.closest('dialog').querySelector('[name=mode][value=task]').checked = true; sync(); }, 'small', 'tasks');
    const save = () => {
      const raw = area.value.trim();
      if (!raw) { area.focus(); return; }
      const parts = split.checked && !splitRow.hidden ? splitLines(raw) : [raw];
      parts.forEach((p) => (mode === 'task' ? addTaskText(p, due, null, hint.read().plain) : addIdea(p)));
      close();
      toast(mode === 'task' ? `${count(parts.length, 'task')} added` : `Saved to Inbox`);
    };
    asTask.append('');
    sync();
    area.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); });
    const scanBtn = btn('Scan a document', () => { if (!area.value.trim()) close(); scan(); }, 'small', 'camera');
    return h('div', { class: 'stack' }, area, hint.box, asTask,
      h('fieldset', { class: 'seg' }, h('legend', { class: 'sr' }, 'Save as'), radio('idea', 'Idea'), radio('task', 'Task')),
      days, splitRow, btn('Save', save, 'primary wide'), h('div', { class: 'chips' }, scanBtn, btn('Save a web page', () => { const words = area.value.trim(); close(); savePage(readClip({ text: words })); }, 'small', 'link')));
  });
}
// A scan joins the note or project it was started from; otherwise it gets its own note in the Inbox.
function scan(ownerId = null) {
  openScanner(async (pdf, name) => {
    const id = crypto.randomUUID();
    await store.putBlob(id, pdf);
    const owner = store.get(ownerId)?.id || store.add('note', { title: name, body: '', parentId: null }).id;
    store.add('file', { id, ownerId: owner, name: `${name}.pdf`, mime: 'application/pdf', size: pdf.size, pending: true });
    const live = ['ok', 'busy', 'error'].includes(drive.status().code);
    toast(live ? 'PDF saved. Uploading to Drive.' : drive.connected() ? 'PDF saved here. It goes to Drive at the next sync.' : 'PDF saved on this device. Connect Drive in Settings to upload it.',
      owner !== ownerId ? { label: 'Open', run: () => go(`#/note/${owner}`) } : null);
    if (drive.connected()) drive.syncSoon(300);
  });
}
async function keepFile(f, ownerId, more = {}) {
  const id = crypto.randomUUID();
  await store.putBlob(id, f);
  store.add('file', { id, ownerId, name: f.name, mime: f.type, size: f.size, pending: true, ...more });
}
// Everything saved from outside passes through here, and nothing is kept until Save is pressed.
function savePage(clip, { files = [], popup = false, later = !!clip.url && !clip.text && !files.length } = {}) {
  sheet('Save to Second Brain', (close) => {
    const link = h('input', { type: 'text', inputmode: 'url', value: clip.url, placeholder: 'https://…', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', oninput: () => look() });
    const title = h('input', { type: 'text', value: clip.title, maxlength: 300 });
    const text = h('textarea', { rows: 4, value: clip.text, placeholder: 'The part worth keeping' });
    const warn = h('p', { class: 'hint late', role: 'alert', hidden: true }), join = h('input', { type: 'checkbox', checked: true }), joinName = h('span');
    const joinRow = h('label', { class: 'check wide' }, join, joinName), toRead = h('input', { type: 'checkbox', checked: later }), pageMinutes = minutes(clip.page);
    const readRow = h('label', { class: 'check wide' }, toRead, h('span', null, 'Put on the reading list', pageMinutes > 0 && h('small', { class: 'hint' }, ` with its text, about ${pageMinutes} min`)));
    let parent = null, known = null;
    const pick = homePicker({ parentId: null }, { label: 'File in', onpick: (v) => resolveHome(v, (id) => {
      parent = id;
      if (v.startsWith('new:')) { const c = store.get(id); pick.append(h('option', { value: id }, c.title)); pick.value = id; }
    }) });
    const look = () => { // the same page saved before?
      const url = cleanUrl(link.value), old = url && store.all('link').find((l) => cleanUrl(l.url) === url && store.get(l.ownerId)?.kind === 'note');
      known = old ? store.get(old.ownerId) : null;
      joinRow.hidden = !known;
      if (known) joinName.textContent = `Already saved. Add to “${noteName(known)}”`;
      warn.hidden = true;
    };
    look();
    const paste = btn('Paste', async () => {
      try {
        const got = readClip({ text: await navigator.clipboard.readText() });
        if (got.url) link.value = got.url;
        if (got.title && !title.value) title.value = got.title;
        if (got.text) text.value = [text.value.trim(), got.text].filter(Boolean).join('\n\n');
        if (!got.url && !got.text) toast('There is nothing to paste yet. Copy a link or some text first.');
        look();
      } catch { toast('Press and hold in a box to paste.'); link.focus(); }
    }, 'small', 'clip');
    const form = h('form', { class: 'stack', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      const url = cleanUrl(link.value), words = text.value.trim(), name = title.value.trim();
      const fail = (m, el) => { warn.textContent = m; warn.hidden = false; el.focus(); };
      if (link.value.trim() && !url) return fail('That link does not look right. It should start with https://', link);
      if (!url && !words && !name && !files.length) return fail('Add a link or some text first.', link);
      const button = e.submitter || form.querySelector('.primary');
      button.disabled = true;
      const adding = known && join.checked, n = adding ? store.get(known.id) : store.add('note', { title: name || titleFromUrl(url) || splitIdea(words || files[0].name).title, body: words, parentId: parent });
      const extra = adding && words && !n.body.includes(words) ? [words] : [];
      if (url && !adding) store.add('link', { ownerId: n.id, url, title: '' });
      const pictures = files.filter((f) => f.type.startsWith('image/'));
      extra.push(...await savePhotos(pictures, n.id));
      try { for (const f of files.filter((f) => !pictures.includes(f))) await keepFile(f, n.id); } catch { /* storage problems are already on screen */ }
      if (toRead.checked) { store.patch(n.id, { reading: 'later', readAdded: Date.now() }); if (clip.page && !articleFile(n.id)) await keepArticle(n.id, clip.page).catch(() => {}); }
      if (extra.length) store.patch(n.id, { body: [store.get(n.id).body.trim(), ...extra].filter(Boolean).join('\n\n') });
      const where = adding ? `Added to “${noteName(n)}”` : `Saved to ${toRead.checked ? 'your reading list' : parent ? store.get(parent)?.title : 'Inbox'}`;
      if (!popup) { close(); toast(where, { label: 'Open', run: () => go(toRead.checked ? `#/read/${n.id}` : `#/note/${n.id}`) }); if (drive.connected()) drive.syncSoon(300); return; }
      form.replaceChildren(h('p', { class: 'savedmsg', role: 'status' }, icon('check'), where));
      await Promise.all([new Promise((ok) => setTimeout(ok, 900)), Promise.race([drive.sync(), new Promise((ok) => setTimeout(ok, 5000))])]); // time to read it, and to reach Drive
      window.close();
      form.append(h('p', { class: 'hint' }, 'You can close this window.'));
    } },
    !popup && navigator.clipboard?.readText && paste,
    files.length > 0 && h('p', { class: 'hint' }, `With ${count(files.length, 'file')}: ${files.map((f) => f.name).join(', ').slice(0, 200)}`),
    h('label', { class: 'field' }, 'Link', link), joinRow, readRow, h('label', { class: 'field' }, 'Title', title), h('label', { class: 'field' }, 'Text', text), h('label', { class: 'field' }, 'File in', pick), warn,
    h('button', { class: 'btn primary wide', 'data-first': true }, 'Save'));
    return form;
  });
}
/* ---------- reading list ---------- */
const toReadList = () => store.all('note').filter((n) => n.reading === 'later' && !n.archived).sort((a, b) => (b.readAdded || 0) - (a.readAdded || 0));
const sourceOf = (id) => safeUrl(store.all('link').find((l) => l.ownerId === id)?.url);
const siteOf = (id) => { const u = sourceOf(id); return u ? new URL(u).hostname.replace(/^www\./, '') : ''; };
const articleFile = (id) => store.all('file').find((f) => f.ownerId === id && f.article);
const articles = new Map(); // file id -> text, or null when it could not be fetched
async function keepArticle(id, text) {
  const n = store.get(id), name = (noteName(n).replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 80) || 'Article');
  await keepFile(new File([text], `${name}.txt`, { type: 'text/plain' }), id, { article: true });
  store.patch(id, { minutes: minutes(text) });
}
async function loadArticle(f) {
  let blob = store.hasBlob(f.id) ? await store.getBlob(f.id) : null;
  if (!blob && f.driveId) { blob = await drive.fetchFile(f.driveId); if (blob) await store.putBlob(f.id, blob).catch(() => {}); } // kept, so it also opens offline
  articles.set(f.id, blob ? await blob.text() : null);
}
function finishReading(n, done) {
  store.patch(n.id, done ? { reading: 'done', readDone: Date.now() } : { reading: 'later', readDone: null });
  if (done) toast(home(n) ? 'Finished' : 'Finished. It’s in your Inbox to file.', { label: 'Undo', run: () => store.patch(n.id, { reading: 'later', readDone: null }) });
}
function readRow(n) {
  const c = home(n), marks = distill(n.body, 'highlight').length, done = n.reading === 'done';
  return h('li', { class: `row task${done ? ' done' : ''}` },
    h('input', { type: 'checkbox', checked: done, 'aria-label': `Finished: ${noteName(n)}`, data: { key: `r${n.id}` }, onchange: (e) => finishReading(n, e.target.checked) }),
    h('a', { class: 'rowmain', href: `#/read/${n.id}` }, h('span', { class: 'rowtitle' }, noteName(n)),
      h('span', { class: 'meta' }, siteOf(n.id) && h('span', null, siteOf(n.id)), n.minutes > 0 && h('span', null, `${n.minutes} min`), marks > 0 && h('span', null, count(marks, 'highlight')), c && h('span', null, swatch(c.type), c.title))));
}
function readingView() {
  const list = toReadList(), done = store.all('note').filter((n) => n.reading === 'done' && !n.archived).sort((a, b) => (b.readDone || 0) - (a.readDone || 0));
  return [head('Reading list', btn('Add', () => savePage(readClip(), { later: true }), 'primary', 'plus')),
    list.length ? h('ul', { class: 'list' }, list.map(readRow)) : empty('Nothing waiting. Save a page from the web and tick “Put on the reading list”.'),
    done.length > 0 && h('details', { data: { key: 'readdone' } }, h('summary', null, `Finished (${done.length})`), h('ul', { class: 'list' }, done.slice(0, 50).map(readRow)))];
}
let picked = '';
function readView(id) {
  const n = store.get(id);
  if (!n) return missing();
  const url = sourceOf(id), f = articleFile(id), text = f && articles.get(f.id), marks = distill(n.body, 'highlight'), done = n.reading === 'done';
  if (f && text === undefined) loadArticle(f).catch(() => articles.set(f.id, null)).then(() => { if (route().name === 'read' && route().arg === id) { render(); restorePlace(id); } });
  const highlight = (words) => {
    const was = store.get(id).body, body = addHighlights(was, words);
    if (body.trim() === was.trim()) { toast(highlightLines(words).length ? 'Already highlighted' : 'Select a few more words'); return; }
    store.patch(id, { body });
    toast('Highlighted', { label: 'Undo', run: () => store.patch(id, { body: was }) });
  };
  const unmark = (q) => { const was = store.get(id).body; store.patch(id, { body: dropHighlight(was, q) }); toast('Highlight removed', { label: 'Undo', run: () => store.patch(id, { body: was }) }); };
  const words = (v) => markParts(v, marks).map((p) => (p.mark ? h('mark', { class: 'mine', title: 'Tap to remove the highlight', onclick: () => { if (getSelection().isCollapsed) unmark(p.mark); } }, p.v) : p.v));
  const addText = () => sheet('Add the article text', (close) => {
    const area = h('textarea', { rows: 10, 'data-first': true, placeholder: 'Copy the article, then paste it here', 'aria-label': 'Article text' });
    return h('div', { class: 'stack' }, area, btn('Save', async () => { if (!area.value.trim()) { area.focus(); return; } const t = area.value.replace(/\r\n?/g, '\n'); try { await keepArticle(id, /\n\s*\n/.test(t) ? t : t.replace(/\n/g, '\n\n')); close(); } catch { /* the reason is already on screen */ } }, 'primary wide'));
  });
  const tags = { h: 'h3', li: 'div', quote: 'blockquote', p: 'p' };
  return [h('div', { class: 'crumb' }, h('a', { href: '#/reading' }, icon('back'), 'Reading list'), h('div', { class: 'actions' }, h('a', { class: 'iconbtn', href: `#/note/${id}`, 'aria-label': 'Open the note', title: 'Open the note' }, icon('edit')))),
    h('header', { class: 'readhead' }, h('h1', null, noteName(n)), h('p', { class: 'meta' }, siteOf(id) && h('span', null, siteOf(id)), n.minutes > 0 && h('span', null, `${n.minutes} min`), marks.length > 0 && h('span', null, count(marks.length, 'highlight'))),
      h('div', { class: 'chips' }, url && h('a', { class: 'btn small', href: url, target: '_blank', rel: 'noopener noreferrer' }, icon('link'), 'Open the page'))),
    text ? [h('p', { class: 'hint' }, 'Select words to highlight them.'), h('article', { class: 'reader', data: { reader: id } }, articleBlocks(text).map((b) => h(tags[b.t], { class: b.t === 'li' ? 'bulleted' : null }, words(b.v))))]
      : f ? empty(text === undefined ? 'Opening…' : f.pending ? 'Waiting for the device that saved this to sync.' : 'The text is in your Drive. Sync, then try again.', text === null && btn('Try again', () => { articles.delete(f.id); render(); }, 'small'))
        : empty('Only the link was saved. Read it on its page, then bring back the best lines below. Or paste the text to read it here, also offline.', btn('Add the article text', addText, 'small', 'plus')),
    section('Highlights', [marks.length > 0 && !text && h('ul', { class: 'points highlight' }, marks.map((m) => h('li', null, h('mark', null, m)))), addForm(`hl${id}`, 'Paste or type a line to keep', highlight)]),
    h('div', { class: 'chips readend' }, btn(done ? 'Put back on the list' : 'Finished', () => { finishReading(n, !done); if (!done) go('#/reading'); }, done ? '' : 'primary', done ? 'undo' : 'check')),
    text && h('div', { class: 'pickbar', hidden: !picked }, btn('Highlight', () => { const w = picked; picked = ''; getSelection().removeAllRanges(); highlight(w); }, 'primary', 'draw'))];
}
// The place in each article is remembered on this device.
const placeKey = 'readPlaces';
function restorePlace(id) {
  const at = store.setting(placeKey)?.[id], el = main.querySelector('.reader');
  if (at > 0 && el) scrollTo(0, el.offsetTop + at * el.offsetHeight);
}
let placeTimer;
addEventListener('scroll', () => {
  const el = main.querySelector('.reader');
  if (!el) return;
  clearTimeout(placeTimer);
  placeTimer = setTimeout(() => {
    if (!el.isConnected) return;
    const at = (scrollY - el.offsetTop) / el.offsetHeight, { [el.dataset.reader]: _, ...rest } = store.setting(placeKey) || {};
    store.setSetting(placeKey, Object.fromEntries([...Object.entries(rest).slice(-99), ...(at > 0.01 && at < 0.97 ? [[el.dataset.reader, at]] : [])]));
  }, 300);
}, { passive: true });
let unpick;
document.addEventListener('selectionchange', () => {
  const bar = main.querySelector('.pickbar'), sel = getSelection(), el = main.querySelector('.reader');
  if (!bar) return;
  clearTimeout(unpick);
  if (!sel.isCollapsed && el?.contains(sel.anchorNode) && el.contains(sel.focusNode) && sel.toString().trim()) { picked = sel.toString(); bar.hidden = false; }
  else unpick = setTimeout(() => { picked = ''; const b = main.querySelector('.pickbar'); if (b) b.hidden = true; }, 400); // phones drop the selection just before the tap arrives
});
// A page sent by the browser button, in the part of the address after #.
function takeClip() {
  if (!location.hash.startsWith('#clip=')) return null;
  const clip = fromHash(location.hash);
  history.replaceState(null, '', `${location.pathname}#/inbox`);
  return clip;
}
// Something the offline worker parked after an Android share.
async function takeShared() {
  const box = await caches.open('shared-inbox'), about = await (await box.match('./shared/about'))?.json();
  if (!about) return null;
  const files = await Promise.all((about.files || []).map(async (f, i) => new File([await (await box.match(`./shared/${i}`)).blob()], f.name || `file ${i + 1}`, { type: f.type })));
  await caches.delete('shared-inbox');
  return { clip: readClip(about), files };
}
function addIdea(text, parentId = null) {
  const url = cleanUrl(text);
  if (url) { // a bare link becomes a note with the link attached
    const n = store.add('note', { title: titleFromUrl(url), body: '', parentId });
    store.add('link', { ownerId: n.id, url, title: '' });
    return n;
  }
  return store.add('note', { ...splitIdea(text), parentId });
}
function addTaskText(text, due = null, parentId = null, plain = false) {
  const { title, body } = splitIdea(text);
  return addTyped(title, { notes: body, due, parentId }, plain);
}

function editTask(t) {
  sheet('Task', (close) => {
    const title = h('input', { type: 'text', value: t.title, maxlength: 500, required: true });
    const due = h('input', { type: 'date', value: t.due || '' });
    const remind = h('input', { type: 'time', value: isTime(t.remind) ? t.remind : '' });
    const notes = h('textarea', { rows: 4, value: t.notes || '' });
    let parent = home(t)?.id || null;
    const pick = homePicker(t, { inboxLabel: 'Nowhere yet', label: 'Belongs to', onpick: (v) => resolveHome(v, (id) => {
      parent = id;
      if (v.startsWith('new:')) { const c = store.get(id); pick.append(h('option', { value: id }, c.title)); pick.value = id; }
    }) });
    const setDue = (v) => () => { due.value = v; };
    const was = cleanRepeat(t.repeat), days = new Set(was?.days || []);
    const every = h('input', { type: 'number', min: 1, max: 99, value: was?.every || 1, inputmode: 'numeric', 'aria-label': 'How often' }), unitName = h('span');
    const unit = h('select', { onchange: () => showRepeat() }, [['', 'Never'], ['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly'], ['year', 'Yearly']].map(([v, l]) => h('option', { value: v, selected: v === (was?.unit || '') }, l)));
    const often = h('div', { class: 'often' }, 'Every', every, unitName);
    const onDays = h('fieldset', { class: 'seg days' }, h('legend', null, 'On these days'), [1, 2, 3, 4, 5, 6, 0].map((d) => h('label', null, h('input', { type: 'checkbox', checked: days.has(d), 'aria-label': WEEKDAYS[d], onchange: (e) => { if (e.target.checked) days.add(d); else days.delete(d); } }), h('span', null, WEEK[d]))));
    const showRepeat = () => { often.hidden = !unit.value; onDays.hidden = unit.value !== 'week'; unitName.textContent = unit.value && `${unit.value}${Number(every.value) === 1 ? '' : 's'}`; };
    every.addEventListener('input', showRepeat);
    showRepeat();
    const repeatNow = () => {
      if (!UNITS.includes(unit.value)) return null;
      const from = due.value || today(), sameDay = was?.day && due.value === t.due; // the 31st stays the 31st after a short month
      return cleanRepeat({ every: every.value, unit: unit.value, days: [...days], day: sameDay ? was.day : Number(from.slice(8)) });
    };
    const steps = h('ul', { class: 'stepedit' });
    const stepRow = (s) => {
      const text = h('input', { type: 'text', value: s.text, maxlength: 300, 'aria-label': 'Step', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); if (e.target.value.trim()) { const next = stepRow({ id: crypto.randomUUID(), text: '' }); e.target.closest('li').after(next); next.querySelector('[type=text]').focus(); } } } });
      const li = h('li', { data: { id: s.id } }, h('input', { type: 'checkbox', checked: !!s.done, 'aria-label': 'Step done' }), text, iconBtn('Remove step', 'close', () => li.remove()));
      return li;
    };
    steps.append(...stepsOf(t).map(stepRow));
    const readSteps = () => [...steps.children].map((li) => ({ id: li.dataset.id, text: li.querySelector('[type=text]').value.trim(), done: li.querySelector('[type=checkbox]').checked })).filter((s) => s.text);
    return h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      if (!title.value.trim()) return;
      const repeat = repeatNow(), list = readSteps(), at = isTime(remind.value) ? remind.value : null, from = due.value || (at ? (at > clock() ? today() : addDays(today(), 1)) : ''); // a time needs a day
      store.patch(t.id, { title: title.value.trim(), due: repeat ? firstDue(repeat, from || today()) : from || null, ...((at || t.remind) && { remind: at }), notes: notes.value, parentId: parent, repeat, ...((list.length || t.steps) && { steps: list }) });
      if (list.length && !stepsOf(t).length) { openSteps.add(t.id); render(); }
      close();
    } },
    h('label', { class: 'field' }, 'Task', title),
    h('label', { class: 'field' }, 'Due', due),
    h('div', { class: 'chips' }, btn('Today', setDue(today()), 'small'), btn('Tomorrow', setDue(addDays(today(), 1)), 'small'), btn('Next week', setDue(addDays(today(), 7)), 'small'), btn('No date', () => { due.value = ''; remind.value = ''; }, 'small')),
    h('label', { class: 'field' }, 'Time', remind), remindHint(),
    h('label', { class: 'field' }, 'Repeats', unit), often, onDays,
    h('div', { class: 'field' }, h('span', null, 'Steps'), steps, h('div', { class: 'chips' }, btn('Add step', () => { const li = stepRow({ id: crypto.randomUUID(), text: '' }); steps.append(li); li.querySelector('[type=text]').focus(); }, 'small', 'plus'))),
    h('label', { class: 'field' }, 'Belongs to', pick),
    h('label', { class: 'field' }, 'Details', notes),
    h('div', { class: 'foot' }, btn('Delete', () => { close(); removeWithUndo(t, t.repeat ? 'Repeating task deleted' : 'Task deleted'); }, 'quiet', 'trash'), h('button', { class: 'btn primary' }, 'Save')));
  });
}
function removeWithUndo(rec, text) {
  const undo = store.remove(rec.id);
  toast(text, { label: 'Undo', run: undo });
}

function editContainer(c, type = 'projects', done, cancelled) {
  let saved = false;
  sheet(c ? `Edit ${TYPES[c.type].one.toLowerCase()}` : `New ${TYPES[type].one.toLowerCase()}`, (close) => {
    const title = h('input', { type: 'text', value: c?.title || '', maxlength: 200, required: true, 'data-first': !c });
    const outcome = h('textarea', { rows: 2, value: c?.outcome || '' });
    const due = h('input', { type: 'date', value: c?.due || '' });
    const kind = h('select', { onchange: () => show() }, Object.entries(TYPES).map(([k, t]) => h('option', { value: k, selected: k === (c?.type || type) }, t.one)));
    const hint = h('p', { class: 'hint' });
    const dueField = h('label', { class: 'field' }, 'Finish by', due);
    const outcomeLabel = h('span');
    const show = () => {
      hint.textContent = TYPES[kind.value].hint;
      dueField.hidden = kind.value !== 'projects';
      outcomeLabel.textContent = { projects: 'What does done look like?', areas: 'What standard do you want to keep?', resources: 'Why are you collecting this?' }[kind.value];
    };
    show();
    return h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      if (!title.value.trim()) return;
      const f = { title: title.value.trim(), outcome: outcome.value.trim(), type: kind.value, due: kind.value === 'projects' ? due.value || null : null };
      saved = true;
      if (c) store.patch(c.id, f.title === c.title ? f : { ...f, aliases: aliasesAfterRename(c, c.title) }); else c = store.add('container', f);
      close();
      done?.(c);
    } },
    h('label', { class: 'field' }, 'Name', title),
    h('label', { class: 'field' }, 'Type', kind), hint,
    h('label', { class: 'field' }, outcomeLabel, outcome), dueField,
    h('div', { class: 'foot' }, h('span'), h('button', { class: 'btn primary' }, 'Save')));
  }, { onclose: () => { if (!saved) cancelled?.(); } });
}

// Says so when a time has been picked but this device would stay silent.
const remindHint = () => service.available() && !reminders.isOn() && h('p', { class: 'hint' }, 'To be reminded at this time, turn on reminders in Settings.');
function editHabit(hb) {
  sheet(hb ? 'Edit habit' : 'New habit', (close) => {
    const title = h('input', { type: 'text', value: hb?.title || '', maxlength: 120, required: true, placeholder: 'Read 10 pages', 'data-first': !hb });
    const days = new Set(hb?.days || [0, 1, 2, 3, 4, 5, 6]);
    const boxes = [1, 2, 3, 4, 5, 6, 0].map((d) => h('label', null, h('input', { type: 'checkbox', checked: days.has(d), 'aria-label': WEEKDAYS[d], onchange: (e) => { if (e.target.checked) days.add(d); else days.delete(d); } }), h('span', null, WEEK[d])));
    const remind = h('input', { type: 'time', value: isTime(hb?.remind) ? hb.remind : '' });
    const warn = h('p', { class: 'hint late', role: 'alert' });
    return h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      if (!title.value.trim()) return;
      if (!days.size) { warn.textContent = 'Pick at least one day.'; return; }
      const f = { title: title.value.trim(), days: [...days].sort(), ...((remind.value || hb?.remind) && { remind: remind.value || null }) };
      if (hb) store.patch(hb.id, f); else store.add('habit', f);
      close();
    } },
    h('label', { class: 'field' }, 'Habit', title),
    h('fieldset', { class: 'seg days' }, h('legend', null, 'On these days'), boxes), warn,
    h('label', { class: 'field' }, 'Remind me at (optional)', remind), remindHint(),
    h('div', { class: 'foot' }, hb ? btn('Delete', () => { close(); removeWithUndo(hb, 'Habit deleted'); }, 'quiet', 'trash') : h('span'), h('button', { class: 'btn primary' }, 'Save')));
  });
}

/* ---------- daily tasks: same list every day, ticked per day ---------- */
const dailies = (day) => store.all('daily').filter((d) => dayKey(new Date(d.createdAt)) <= day).sort((a, b) => a.createdAt - b.createdAt);
function dailyRow(d, day) {
  const done = doneDates(d.id).has(day);
  return h('li', { class: `row task${done ? ' done' : ''}` },
    h('input', { type: 'checkbox', checked: done, 'aria-label': `Done: ${d.title}`, data: { key: `d${d.id}${day}` }, onchange: (e) => store.setCheck(d.id, day, e.target.checked) }),
    h('button', { type: 'button', class: 'rowmain', onclick: () => editDaily(d) }, h('span', { class: 'rowtitle' }, d.title)));
}
const dailyList = (day) => { const l = dailies(day); return l.length > 0 && h('ul', { class: 'list' }, l.map((d) => dailyRow(d, day))); };
const addDaily = (key) => addForm(key, 'Add a task for every day', (v) => store.add('daily', { title: v }));
function editDaily(d) {
  sheet('Daily task', (close) => {
    const title = h('input', { type: 'text', value: d.title, maxlength: 500, required: true });
    return h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      if (!title.value.trim()) return;
      store.patch(d.id, { title: title.value.trim() });
      close();
    } }, h('label', { class: 'field' }, 'Task', title), h('p', { class: 'hint' }, 'Comes back unticked every morning.'),
    h('div', { class: 'foot' }, btn('Delete', () => { close(); removeWithUndo(d, 'Daily task deleted'); }, 'quiet', 'trash'), h('button', { class: 'btn primary' }, 'Save')));
  });
}

/* ---------- links and files ---------- */
function attachBar(ownerId, shown = []) { // photos already visible in the note aren't listed twice
  const list = attachments(ownerId).filter((a) => !shown.includes(a.id));
  const file = h('input', { type: 'file', multiple: true, class: 'sr', tabindex: -1, 'aria-hidden': 'true', onchange: async (e) => {
    try { for (const f of [...e.target.files]) await keepFile(f, ownerId); } catch { return; }
    if (drive.connected()) drive.syncSoon(300);
  } });
  return section('Links and files', [
    list.length > 0 && h('ul', { class: 'list' }, list.map(attachRow)),
    h('div', { class: 'chips' }, btn('Scan to PDF', () => scan(ownerId), 'small', 'camera'), btn('Add Drive or web link', () => addLink(ownerId), 'small', 'link'), btn('Add file', () => file.click(), 'small', 'clip'), file),
  ]);
}
function attachRow(a) {
  const url = safeUrl(a.url);
  const here = a.kind === 'file' && store.hasBlob(a.id);
  const size = a.size >= 1e6 ? `${(a.size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round((a.size || 0) / 1e3))} KB`;
  const where = a.kind === 'link' ? driveType(url) || (url ? new URL(url).hostname : 'Broken link')
    : a.pending ? (here ? (drive.connected() ? `${size}, waiting to upload` : `${size}, on this device only`) : `${size}, waiting on the device that added it`)
      : `${size}, in Drive${here ? ' and on this device' : ''}`;
  const name = a.kind === 'link' ? a.title || driveType(url) || url : a.name;
  const inner = [h('span', { class: 'rowtitle' }, icon(a.kind === 'link' ? 'link' : 'file'), name), h('span', { class: 'meta' }, where)];
  return h('li', { class: 'row' },
    here ? h('button', { type: 'button', class: 'rowmain', onclick: () => openFile(a) }, inner)
      : url ? h('a', { class: 'rowmain', href: url, target: '_blank', rel: 'noopener noreferrer' }, inner) : h('div', { class: 'rowmain' }, inner),
    here && url && h('a', { class: 'iconbtn', href: url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Open ${name} in Drive`, title: 'Open in Drive' }, icon('link')),
    iconBtn(`Remove ${name}`, 'close', () => removeWithUndo(a, a.driveId ? 'Removed here. The file is still in your Drive.' : 'Removed')));
}
async function openFile(a) {
  // Only types that cannot run scripts open in a tab; the rest download.
  const safe = /^(image\/(png|jpe?g|gif|webp|avif|heic)|application\/pdf|audio\/.+|video\/.+|text\/plain)$/.test(a.mime);
  const tab = safe ? window.open('', '_blank') : null;
  const url = URL.createObjectURL(await store.getBlob(a.id));
  if (tab) tab.location = url;
  else h('a', { href: url, download: a.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
function addLink(ownerId) {
  sheet('Add link', (close) => {
    const url = h('input', { type: 'text', inputmode: 'url', required: true, placeholder: 'https://drive.google.com/…', autocapitalize: 'off', autocomplete: 'off', 'data-first': true });
    const title = h('input', { type: 'text', maxlength: 200 });
    const warn = h('p', { class: 'hint late', role: 'alert' });
    return h('form', { class: 'stack', novalidate: true, onsubmit: (e) => {
      e.preventDefault();
      const raw = url.value.trim();
      const ok = safeUrl(raw) || (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(raw) && safeUrl(`https://${raw}`));
      if (!ok) { warn.textContent = 'That is not a web address. Copy the link from Drive and paste it here.'; url.focus(); return; }
      store.add('link', { ownerId, url: ok, title: title.value.trim() });
      close();
    } },
    h('label', { class: 'field' }, 'Link', url), warn,
    h('label', { class: 'field' }, 'Name (optional)', title),
    h('p', { class: 'hint' }, 'In Google Drive, use Share, then Copy link. Folders work too.'),
    h('div', { class: 'foot' }, h('span'), h('button', { class: 'btn primary' }, 'Add link')));
  });
}

/* ---------- screens ---------- */
function habitDay(hb, date, done, label) {
  const scheduled = hb.days.includes(parseDay(date).getDay());
  const on = done.has(date);
  const long = parseDay(date).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  return h('button', { type: 'button', class: `dot${on ? ' on' : ''}${scheduled ? '' : ' off'}`, 'aria-pressed': String(on), 'aria-label': `${hb.title}, ${long}`, data: { key: `h${hb.id}${date}` }, onclick: () => store.setCheck(hb.id, date, !on) }, on ? icon('check') : label);
}

function todayView() {
  const day = today();
  const due = openTasks().filter((t) => !t.top && t.due && t.due <= day);
  const doneToday = activeTasks().filter((t) => t.done && t.doneAt && dayKey(new Date(t.doneAt)) === day);
  const finished = doneToday.filter((t) => !t.top), top = [...starred(), ...doneToday.filter((t) => t.top)];
  const habits = store.all('habit').filter((x) => x.days.includes(new Date().getDay())).sort((a, b) => a.createdAt - b.createdAt);
  const waiting = inbox().length;
  const projects = containers('projects').sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || byNew(a, b));
  const back = daily(livingNotes(), store.get, day), past = onThisDay(livingNotes(), day).reduce((n, x) => n + x.notes.length, 0);
  const dump = h('textarea', { rows: 2, placeholder: 'Dump an idea. Sort it later.', 'aria-label': 'Dump an idea', data: { key: 'dump', draft: '1' } });
  const saveDump = () => {
    const text = dump.value.trim();
    if (!text) { dump.focus(); return; }
    dump.value = '';
    addIdea(text);
    toast('Saved to Inbox');
  };
  dump.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); saveDump(); } });
  return [
    head(new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }), btn('Journal', () => openJournal(day), 'small', 'journal')),
    h('form', { class: 'dump', onsubmit: (e) => { e.preventDefault(); saveDump(); } }, dump, h('button', { class: 'btn ink' }, 'Save')),
    h('div', { class: 'cols' },
      h('div', null,
        eventFinder()(day).length > 0 && section('Happening today', h('ul', { class: 'list' }, eventFinder()(day).map((t) => eventRow(t)))),
        section('Top three', top.length ? taskList(top) : empty('Tap the star on up to three tasks that matter most.')),
        section('Every day', [dailyList(day), addDaily('adddaily')]),
        section('To do today', [
          due.length + finished.length ? taskList([...due, ...finished]) : empty('Nothing due today.'),
          addTask('addtoday', 'Add a task for today', () => ({ due: day })),
        ], h('a', { href: '#/tasks' }, 'All tasks')),
        projects.length > 0 && section('Active projects', h('ul', { class: 'list' }, projects.slice(0, 5).map(containerRow)), projects.length > 5 && h('a', { href: '#/library/projects' }, `All ${projects.length}`))),
      h('div', null,
        section('Habits', habits.length ? h('ul', { class: 'list' }, habits.map((x) => {
          const done = doneDates(x.id), n = streak(x.days, done, day);
          return h('li', { class: 'row habit' }, habitDay(x, day, done, ''), h('div', { class: 'rowmain' }, h('span', { class: 'rowtitle' }, x.title), h('span', { class: 'meta' }, n ? `${n} in a row` : 'Start today')));
        })) : empty('No habits today.', btn('New habit', () => editHabit(), 'small', 'plus')), h('a', { href: '#/habits' }, 'Week view')),
        section('Inbox', waiting ? h('a', { class: 'btn wide', href: '#/inbox' }, `Sort ${count(waiting, 'idea')}`) : empty('All sorted.')),
        toReadList().length > 0 && section('To read', h('ul', { class: 'list' }, toReadList().slice(0, 2).map(readRow)), h('a', { href: '#/reading' }, toReadList().length > 2 ? `All ${toReadList().length}` : 'Reading list')),
        section('Worth rereading', [
          back.left.length > 0 && h('a', { class: 'gem', href: '#/resurface' }, h('mark', null, back.left[0].text), h('span', { class: 'meta' }, back.done.length ? `${back.left.length} left today` : back.left.length > 1 ? `Reread ${back.left.length} highlights` : 'Reread')),
          !back.left.length && empty(back.done.length ? 'Done for today. More tomorrow.' : 'Highlight the best lines in your notes. They come back here from the next day.'),
          past > 0 && h('div', { class: 'chips' }, h('a', { class: 'btn small', href: '#/resurface' }, icon('journal'), `${count(past, 'note')} from this day`))]))),
  ];
}

function containerRow(c) {
  const tasks = store.all('task').filter((t) => t.parentId === c.id && !(t.done && t.repeat));
  const done = tasks.filter((t) => t.done).length;
  const notes = notesIn(c.id).length;
  return h('li', { class: 'row' }, h('a', { class: 'rowmain', href: `#/c/${c.id}` },
    h('span', { class: 'rowtitle' }, swatch(c.archived ? 'archive' : c.type), c.title),
    h('span', { class: 'meta' },
      c.type === 'projects' && c.due && !c.archived && h('span', { class: c.due < today() ? 'late' : '' }, dueLabel(c.due)),
      tasks.length > 0 && h('span', null, `${done} of ${count(tasks.length, 'task')}`),
      h('span', null, count(notes, 'note')))),
  c.type === 'projects' && tasks.length > 0 && h('progress', { max: tasks.length, value: done, 'aria-label': `${c.title} progress` }));
}

function inboxView() {
  const list = inbox();
  return [
    head('Inbox', btn('New note', () => go(`#/note/${store.add('note', { title: '', body: '', parentId: null }).id}`), '', 'note'), btn('Capture', () => capture(), 'primary', 'plus')),
    h('p', { class: 'lead' }, 'Give each idea a home. Ask: which project will this help first?'),
    list.length ? h('ul', { class: 'list cards' }, list.map((n) => h('li', { class: 'card' },
      h('a', { class: 'rowmain', href: `#/note/${n.id}` }, h('span', { class: 'rowtitle' }, noteName(n)), n.body && n.title && h('span', { class: 'meta' }, h('span', { class: 'clip' }, plainText(n.body).slice(0, 200)))),
      h('div', { class: 'chips' },
        homePicker(n, { inboxLabel: 'File in…', label: `File ${noteName(n)} in`, onpick: (v) => resolveHome(v, (id) => { if (id) { store.patch(n.id, { parentId: id }); toast(`Filed in ${store.get(id).title}`, { label: 'Undo', run: () => store.patch(n.id, { parentId: null }) }); } }) }),
        attachments(n.id).length === 0 && btn('Make a task', () => {
          const t = store.add('task', { title: noteName(n), notes: n.title ? n.body : '', due: null, parentId: null, done: false });
          const undo = store.remove(n.id);
          toast('Moved to Tasks', { label: 'Undo', run: () => { undo(); store.remove(t.id); } });
        }, 'small', 'tasks'),
        btn('Archive', () => { store.patch(n.id, { archived: true }); toast('Archived', { label: 'Undo', run: () => store.patch(n.id, { archived: false }) }); }, 'small', 'archive'),
        iconBtn(`Delete ${noteName(n)}`, 'trash', () => removeWithUndo(n, 'Idea deleted'))))))
      : empty('Your inbox is clear. Anything you capture lands here first.'),
  ];
}

function libraryView(tab = 'projects') {
  if (tab !== 'archive' && !TYPES[tab]) tab = 'projects';
  const tabs = h('nav', { class: 'para', 'aria-label': 'Library sections' }, [...Object.keys(TYPES), 'archive'].map((k) =>
    h('a', { href: `#/library/${k}`, class: k, 'aria-current': k === tab ? 'page' : null }, TYPES[k]?.many || 'Archive')));
  if (tab === 'archive') {
    const cs = store.all('container').filter((c) => c.archived).sort(byNew), ns = store.all('note').filter((n) => n.archived).sort(byNew);
    return [head('Library'), tabs, h('p', { class: 'lead' }, 'Finished or paused. Still searchable, out of your way.'),
      cs.length > 0 && h('ul', { class: 'list' }, cs.map(containerRow)), ns.length > 0 && section('Notes', noteList(ns)),
      !cs.length && !ns.length && empty('Nothing archived yet.')];
  }
  const t = TYPES[tab], list = containers(tab);
  const have = new Set(list.map((c) => c.title));
  return [
    head('Library', btn(`New ${t.one.toLowerCase()}`, () => editContainer(null, tab, (c) => go(`#/c/${c.id}`)), 'primary', 'plus')),
    tabs, h('a', { class: 'btn small readlink', href: '#/reading' }, icon('book'), toReadList().length ? `Reading list (${toReadList().length})` : 'Reading list'), h('p', { class: 'lead' }, t.hint),
    list.length ? h('ul', { class: 'list' }, list.map(containerRow)) : empty(t.empty),
    tab === 'areas' && list.length < 3 && h('div', { class: 'chips' }, STARTER_AREAS.filter((a) => !have.has(a)).map((a) => btn(a, () => store.add('container', { type: 'areas', title: a, outcome: '', due: null }), 'small', 'plus'))),
  ];
}

function containerView(id) {
  const c = store.get(id);
  if (!c) return missing();
  const tasks = tasksIn(id), notes = notesIn(id);
  return [
    h('div', { class: 'crumb' }, h('a', { href: `#/library/${c.archived ? 'archive' : c.type}` }, icon('back'), c.archived ? 'Archive' : TYPES[c.type].many)),
    head([swatch(c.archived ? 'archive' : c.type), c.title], iconBtn('Edit', 'edit', () => editContainer(c)),
      iconBtn(c.archived ? 'Move out of archive' : 'Archive', 'archive', () => { store.patch(id, { archived: !c.archived, archivedAt: c.archived ? null : Date.now() }); toast(c.archived ? 'Back in your library' : 'Archived', { label: 'Undo', run: () => store.patch(id, { archived: c.archived }) }); }, c.archived ? 'on' : ''),
      iconBtn('Delete', 'trash', () => { go(`#/library/${c.type}`); removeWithUndo(c, 'Deleted. Its notes went back to the Inbox.'); })),
    (c.outcome || c.due) && h('p', { class: 'lead' }, c.outcome, c.due && h('span', { class: !c.archived && c.due < today() ? 'late due' : 'due' }, `Finish by ${dueLabel(c.due)}`)),
    section('Tasks', [tasks.length > 0 && taskList(tasks, { showHome: false }), addTask(`addtask${id}`, 'Add a task', () => ({ parentId: id }))]),
    section('Notes', [notes.length > 0 && noteList(notes),
      h('div', { class: 'chips' }, btn('New note', () => go(`#/note/${store.add('note', { title: '', body: '', parentId: id }).id}`), 'small', 'plus'),
        notes.length > 0 && btn('Combine key points', () => combine(c, notes), 'small', 'note'))]),
    backlinks(c),
    attachBar(id),
  ];
}
// Express: turn what you distilled into a first draft.
function combine(c, notes) {
  const body = notes.map((n) => {
    const points = distill(n.body, 'bold');
    if (!n.summary && !points.length) return '';
    return [`## ${noteName(n)}`, n.summary, ...points.map((p) => `- ${p}`)].filter(Boolean).join('\n');
  }).filter(Boolean).join('\n\n');
  if (!body) { toast('Bold or highlight something in these notes first.'); return; }
  go(`#/note/${store.add('note', { title: `${c.title}: draft`, body, parentId: c.id }).id}`);
}

function backlinks(r) {
  const from = linkedFrom(r.id).sort(byNew), near = r.kind === 'note' ? relatedByTag(r) : [];
  return [from.length > 0 && section('Linked from', noteList(from, { showHome: true })), near.length > 0 && section('Shares a tag', noteList(near, { showHome: true }))];
}
const tagLink = (tag, n) => h('a', { class: 'tag', href: `#/tag/${encodeURIComponent(tag)}` }, `#${tag}`, n && h('small', null, String(n)));
// What [[links]], #tags and photos look like when reading a note.
const richText = (note) => ({
  wiki: (k) => {
    const t = resolve(k.title);
    if (t) return h('a', { class: 'wiki', href: t.kind === 'note' ? `#/note/${t.id}` : `#/c/${t.id}` }, t.kind !== 'note' && swatch(t.archived ? 'archive' : t.type), t.title || k.title);
    return h('button', { type: 'button', class: 'wiki new', title: 'Create this note', onclick: () => go(`#/note/${store.add('note', { title: k.title, body: '', parentId: home(note)?.id || null }).id}`) }, k.title);
  },
  tag: (k) => tagLink(k.tag),
  img: (k) => photo(k.id, k.alt, openFile),
});
const longDate = (key) => parseDay(key).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const templates = () => [...store.all('template').sort((a, b) => a.name.localeCompare(b.name)), ...TEMPLATES];
function useTemplate(id, x) {
  const n = store.get(id), date = longDate(today());
  store.patch(id, { title: n.title || fill(x.title, date), body: fill(x.body, date) });
  const ta = main.querySelector('.body');
  if (!n.title && /: $/.test(x.title)) { const el = main.querySelector('.title'); el?.focus(); el?.setSelectionRange(el.value.length, el.value.length); } else ta?.focus();
}
function saveTemplate(n) {
  sheet('Save as template', (close) => {
    const name = h('input', { type: 'text', value: n.title || '', maxlength: 60, required: true, 'data-first': true }), own = store.all('template').sort((a, b) => a.name.localeCompare(b.name));
    return h('div', { class: 'stack' }, h('form', { class: 'stack wide', onsubmit: (e) => {
      e.preventDefault();
      if (!name.value.trim()) return;
      const now = store.get(n.id) || n;
      store.add('template', { name: name.value.trim(), title: now.title, body: now.body });
      close();
      toast('Template saved. New notes offer it under “Start from”.');
    } }, h('label', { class: 'field' }, 'Name', name), h('p', { class: 'hint' }, 'Write {{date}} in the note where you want the day it is used.'), h('button', { class: 'btn primary' }, 'Save')),
    own.length > 0 && h('div', { class: 'field' }, h('span', null, 'Your templates'), h('ul', { class: 'list' }, own.map((x) => h('li', { class: 'row' }, h('div', { class: 'rowmain' }, h('span', { class: 'rowtitle' }, x.name)), iconBtn(`Delete ${x.name}`, 'trash', () => { close(); removeWithUndo(x, 'Template deleted'); }))))));
  });
}
// One journal note a day, under an id every device agrees on.
function openJournal(day) {
  const id = `journal-${day}`;
  if (!store.get(id)) {
    store.writeAll([{ id, kind: 'note', now: { title: parseDay(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), body: JOURNAL, parentId: null, journal: day, createdAt: Date.now() } }]);
    noteMode = { id, read: false, layer: 'all' };
  }
  go(`#/note/${id}`);
}
const livingNotes = () => store.all('note').filter((n) => !n.archived && !home(n)?.archived);
function resurfaceView() {
  const day = today(), notes = livingNotes(), { done, left } = daily(notes, store.get, day), past = onThisDay(notes, day), card = left[0], total = done.length + left.length;
  const reply = (choice) => () => {
    const was = store.get(card.id);
    store.writeAll([{ id: card.id, kind: 'recall', now: { createdAt: Date.now(), ...answer(card, was, choice, day) } }]);
    const undo = { label: 'Undo', run: () => store.writeAll([{ id: card.id, kind: 'recall', now: was }]) };
    toast(choice === 'off' ? 'It won’t come back. The note is unchanged.' : `Back in ${waitLabel(waits(was)[choice])}`, undo);
    main.querySelector('[data-key=later]')?.focus({ preventScroll: true });
  };
  const n = card && store.get(card.noteId), c = n && home(n), wait = card && waits(store.get(card.id));
  return [h('div', { class: 'crumb' }, h('a', { href: '#/today' }, icon('back'), 'Today')), head('Worth rereading'),
    total > 0 && h('div', { class: 'recallbar' }, h('progress', { class: 'green', max: total, value: done.length, 'aria-label': 'Reread today' }), h('span', { class: 'meta', role: 'status' }, left.length ? `${done.length + 1} of ${total}` : `${total} of ${total}`)),
    card && h('article', { class: 'recall' }, h('p', null, h('mark', null, card.text)),
      h('a', { class: 'meta', href: `#/note/${n.id}` }, h('span', null, c ? swatch(c.type) : icon('note'), noteName(n))),
      h('div', { class: 'recallbtns' },
        h('button', { type: 'button', class: 'btn', data: { key: 'soon' }, onclick: reply('soon') }, h('span', null, 'Show sooner', h('small', null, waitLabel(wait.soon)))),
        h('button', { type: 'button', class: 'btn primary', data: { key: 'later' }, onclick: reply('later') }, h('span', null, 'Got it', h('small', null, waitLabel(wait.later))))),
      h('button', { type: 'button', class: 'textbtn', onclick: reply('off') }, 'Don’t show this again')),
    !card && empty(done.length ? 'Done for today. More tomorrow.' : 'Nothing to reread yet. In a note, highlight the lines worth keeping, or sum it up in your own words. They come back from the next day, less often each time.'),
    past.map((x) => section(x.label, noteList(x.notes, { showHome: true }), h('span', { class: 'meta' }, longDate(x.day))))];
}
function journalView() {
  const list = store.all('note').filter((n) => n.journal && !n.archived).sort((a, b) => b.journal.localeCompare(a.journal)), months = new Map();
  list.forEach((n) => { const m = n.journal.slice(0, 7); months.set(m, [...(months.get(m) || []), n]); });
  return [h('div', { class: 'crumb' }, h('a', { href: '#/today' }, icon('back'), 'Today')), head('Journal', btn(store.get(`journal-${today()}`) ? 'Open today' : 'Write today', () => openJournal(today()), 'primary', 'edit')),
    !list.length && empty('One short note a day. What is on your mind, what went well, what you learned.'),
    [...months].map(([m, l]) => section(parseDay(`${m}-01`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), noteList(l)))];
}
let noteMode = { id: null, read: true, layer: 'all' };
function noteView(id) {
  const n = store.get(id);
  if (!n) return missing();
  if (noteMode.id !== id) noteMode = { id, read: !!n.body, layer: 'all' };
  const c = home(n);
  const save = (f) => store.patch(id, f, { quiet: true });
  const firstTitle = n.title, aliases = aliasesAfterRename(n, firstTitle);
  const grow = (el) => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; };
  const title = h('textarea', { class: 'title', rows: 1, value: n.title, placeholder: 'Untitled note', 'aria-label': 'Title', maxlength: 500, data: { key: 'title' }, oninput: (e) => { e.target.value = e.target.value.replace(/\n/g, ' '); grow(e.target); save({ title: e.target.value, ...(aliases.length && { aliases }) }); } });
  const summary = h('textarea', { class: 'summary', rows: 1, value: n.summary || '', placeholder: 'Sum it up in your own words', 'aria-label': 'Summary', data: { key: 'summary' }, oninput: (e) => { grow(e.target); save({ summary: e.target.value }); } });
  requestAnimationFrame(() => [title, summary].forEach(grow));
  const setMode = (m) => { Object.assign(noteMode, m); render(); if (m.read === false) main.querySelector('.body')?.focus(); };

  let body, tools;
  if (noteMode.read) {
    const layer = noteMode.layer;
    const seg = (v, label) => h('label', null, h('input', { type: 'radio', name: 'layer', checked: layer === v, data: { key: `layer${v}` }, onchange: () => setMode({ layer: v }) }), h('span', null, label));
    tools = h('fieldset', { class: 'seg' }, h('legend', { class: 'sr' }, 'Show'), seg('all', 'Everything'), seg('bold', 'Bold'), seg('highlight', 'Highlights'));
    const points = layer === 'all' ? [] : distill(n.body, layer);
    body = layer === 'all' ? (n.body ? markdown(n.body, (line) => {
      const lines = store.get(id).body.split('\n');
      lines[line] = lines[line].replace(/\[([ xX])\]/, (_, x) => (x === ' ' ? '[x]' : '[ ]'));
      store.patch(id, { body: lines.join('\n') });
    }, richText(n)) : empty('This note is empty.'))
      : points.length ? h('ul', { class: `points ${layer}` }, points.map((p) => h('li', null, layer === 'highlight' ? h('mark', null, p) : p)))
        : empty(layer === 'bold' ? 'Nothing bold yet. Edit the note and bold the best lines.' : 'No highlights yet. Edit the note and highlight the best of the bold lines.');
  } else {
    const ta = h('textarea', { class: 'body', rows: 12, value: n.body, placeholder: 'Write here…', 'aria-label': 'Note', data: { key: 'body', note: id }, oninput: () => { grow(ta); save({ body: ta.value }); } });
    requestAnimationFrame(() => grow(ta));
    const surround = (mark) => () => {
      const { selectionStart: a, selectionEnd: b, value } = ta;
      const raw = value.slice(a, b), sel = raw.trim();
      const lead = raw.indexOf(sel), from = a + (sel ? lead : 0);
      const has = sel && value.slice(from - mark.length, from) === mark && value.slice(from + sel.length, from + sel.length + mark.length) === mark;
      ta.focus();
      // Marks work per line, so a selection over several lines is wrapped line by line.
      const wrapped = sel.split('\n').map((l) => (l.trim() ? l.replace(/^(\s*(?:[-*•]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|#{1,3}\s+|>\s?)?)(.*?)(\s*)$/, `$1${mark}$2${mark}$3`) : l)).join('\n');
      if (has) ta.setRangeText(sel, from - mark.length, from + sel.length + mark.length, 'select');
      else if (sel) {
        ta.setRangeText(wrapped, from, from + sel.length, 'select');
        if (wrapped === mark + sel + mark) ta.setSelectionRange(from + mark.length, from + mark.length + sel.length);
      } else { ta.setRangeText(mark + mark, a, b, 'end'); ta.setSelectionRange(a + mark.length, a + mark.length); }
      ta.dispatchEvent(new Event('input'));
    };
    const prefix = (p) => () => {
      const start = ta.value.lastIndexOf('\n', ta.selectionStart - 1) + 1;
      ta.focus();
      ta.setRangeText(p, start, start, 'end');
      ta.setSelectionRange(ta.value.indexOf('\n', start) < 0 ? ta.value.length : ta.value.indexOf('\n', start), ta.value.indexOf('\n', start) < 0 ? ta.value.length : ta.value.indexOf('\n', start));
      ta.dispatchEvent(new Event('input'));
    };
    // Types the opening mark, so the suggestions come up.
    const start = (mark) => () => {
      const gap = mark === '#' && /\S$/.test(ta.value.slice(0, ta.selectionStart)) ? ' ' : '';
      ta.focus();
      ta.setRangeText(gap + mark, ta.selectionStart, ta.selectionEnd, 'end');
      ta.dispatchEvent(new Event('input'));
    };
    const addPhotos = async (files) => {
      const marks = await savePhotos(files, id);
      if (!marks.length) return;
      const text = marks.join('\n');
      if (!ta.isConnected) { const now = store.get(id); if (now) store.patch(id, { body: `${now.body}\n${text}\n` }); return; } // the note was left meanwhile
      const before = ta.value.slice(0, ta.selectionStart);
      ta.setRangeText(`${before && !before.endsWith('\n') ? '\n' : ''}${text}\n`, ta.selectionStart, ta.selectionEnd, 'end');
      ta.dispatchEvent(new Event('input'));
      if (marks.length < files.length) toast(`${marks.length} of ${files.length} photos added. The rest could not be read or saved.`);
      else toast(marks.length === 1 ? 'Photo added. Tap Done to see it.' : `${marks.length} photos added. Tap Done to see them.`);
    };
    const pickPhoto = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'sr', tabindex: -1, 'aria-hidden': 'true', onchange: (e) => { addPhotos([...e.target.files]); e.target.value = ''; } });
    const pictures = (list) => [...(list || [])].filter((f) => f.type.startsWith('image/'));
    ta.addEventListener('paste', (e) => { const p = pictures(e.clipboardData?.files); if (p.length) { e.preventDefault(); addPhotos(p); } });
    ta.addEventListener('drop', (e) => { const p = pictures(e.dataTransfer?.files); if (p.length) { e.preventDefault(); addPhotos(p); } });
    ta.addEventListener('keydown', (e) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key === 'b') { e.preventDefault(); surround('**')(); }
      if (e.key === 'h' || e.key === 'e') { e.preventDefault(); surround('==')(); }
    });
    const tool = (label, run, cls = '') => h('button', { type: 'button', class: `btn small ${cls}`, onpointerdown: (e) => e.preventDefault(), onclick: run }, label);
    tools = h('div', { class: 'chips' }, tool('Link note', start('[[')), tool('Tag', start('#')), tool('Photo', () => pickPhoto.click()), tool('Bold', surround('**'), 'b'), tool('Highlight', surround('=='), 'hl'), tool('Heading', prefix('## ')), tool('List', prefix('- ')), tool('Checklist', prefix('- [ ] ')), pickPhoto);
    const starts = !n.body && h('div', { class: 'chips starts' }, h('span', { class: 'hint' }, 'Start from'), templates().map((x) => tool(x.name, () => useTemplate(id, x), 'quietly')));
    if (starts) ta.addEventListener('input', () => { starts.hidden = !!ta.value; });
    body = h('div', { class: 'write' }, starts, ta, suggest(ta));
  }
  return [
    h('div', { class: 'crumb' }, c ? h('a', { href: `#/c/${c.id}` }, icon('back'), c.title) : h('a', { href: n.archived ? '#/library/archive' : n.review ? `#/review/${n.review}` : n.journal ? '#/journal' : n.reading === 'later' ? '#/reading' : '#/inbox' }, icon('back'), n.archived ? 'Archive' : n.review ? 'Reviews' : n.journal ? 'Journal' : n.reading === 'later' ? 'Reading list' : 'Inbox'),
      h('div', { class: 'actions' },
        (n.reading || sourceOf(id)) && (n.reading === 'later' ? h('a', { class: 'iconbtn on', href: `#/read/${id}`, 'aria-label': 'Read it', title: 'Read it' }, icon('book')) : iconBtn('Put on the reading list', 'book', () => { store.patch(id, { reading: 'later', readAdded: Date.now(), readDone: null }); toast('On your reading list'); })),
        iconBtn('Save as template', 'note', () => saveTemplate(store.get(id))),
        iconBtn(n.pinned ? 'Unpin' : 'Pin to top', 'pin', () => store.patch(id, { pinned: !n.pinned }), n.pinned ? 'on' : ''),
        iconBtn(n.archived ? 'Move out of archive' : 'Archive', 'archive', () => { store.patch(id, { archived: !n.archived }); toast(n.archived ? 'Out of the archive' : 'Archived', { label: 'Undo', run: () => store.patch(id, { archived: n.archived }) }); }, n.archived ? 'on' : ''),
        iconBtn('Delete', 'trash', () => { go(c ? `#/c/${c.id}` : '#/inbox'); removeWithUndo(store.get(id), 'Note deleted'); }))),
    h('article', { class: 'note' }, title, summary,
      h('div', { class: 'notebar' }, tools, btn(noteMode.read ? 'Edit' : 'Done', () => setMode({ read: !noteMode.read, layer: 'all' }), noteMode.read ? 'small' : 'small primary')),
      body),
    h('label', { class: 'field inlinefield' }, 'Filed in', homePicker(n, { onpick: (v) => resolveHome(v, (p) => store.patch(id, { parentId: p })) })),
    backlinks(n),
    attachBar(id, refs(n.body).photos),
  ];
}

function tasksView() {
  const day = today(), open = openTasks();
  const done = activeTasks().filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const groups = [['Overdue', open.filter((t) => t.due && t.due < day)], ['Today', open.filter((t) => t.due === day)], ['Coming up', open.filter((t) => t.due > day)], ['No date', open.filter((t) => !t.due)]];
  return [head('Tasks'),
    section('Every day', [dailyList(day), addDaily('adddaily')]),

    addTask('addtask', 'Add a task, like “pay rent friday”', () => ({})),
    open.length ? groups.filter(([, l]) => l.length).map(([name, l]) => section(name, taskList(l))) : empty('No open tasks.'),
    done.length > 0 && h('details', { data: { key: 'done' } }, h('summary', null, `Done (${done.length})`), taskList(done.slice(0, 50)))];
}

function habitsView(arg) {
  if (arg === 'year') return habitYearView();
  const day = today(), week = Array.from({ length: 7 }, (_, i) => addDays(day, i - 6));
  const list = store.all('habit').sort((a, b) => a.createdAt - b.createdAt);
  return [head('Habits', h('a', { class: 'btn', href: '#/habits/year' }, 'Year'), btn('New habit', () => editHabit(), 'primary', 'plus')),
    list.length ? h('ul', { class: 'list cards' }, list.map((x) => {
      const done = doneDates(x.id), n = streak(x.days, done, day);
      const since = Math.max(0, Math.round((parseDay(day) - parseDay(dayKey(new Date(x.createdAt)))) / 864e5));
      const span = Array.from({ length: Math.min(28, since + 1) }, (_, i) => addDays(day, -i)).filter((d) => x.days.includes(parseDay(d).getDay()));
      const hit = span.filter((d) => done.has(d)).length;
      return h('li', { class: 'card habitcard' },
        h('button', { type: 'button', class: 'rowmain', onclick: () => editHabit(x) }, h('span', { class: 'rowtitle' }, x.title),
          h('span', { class: 'meta' }, h('span', null, n ? `${n} in a row` : 'No streak yet'), span.length > 0 && h('span', null, `${hit} of ${count(span.length, 'day')} lately`))),
        h('div', { class: 'hweek' }, week.map((d) => h('div', { class: d === day ? 'now' : '' }, h('span', { 'aria-hidden': 'true' }, WEEK[parseDay(d).getDay()]), habitDay(x, d, done, String(parseDay(d).getDate()))))));
    })) : empty('Start with one small habit you can do on a bad day.')];
}

// Calendar: tasks by due date, project deadlines, daily tasks and habits, per day.
const cal = { mode: null, day: null, at: null, only: '' };
const mondayOf = (key) => addDays(key, -((parseDay(key).getDay() + 6) % 7));
function habitsOn(day) {
  return store.all('habit').filter((x) => x.days.includes(parseDay(day).getDay()) && dayKey(new Date(x.createdAt)) <= day).sort((a, b) => a.createdAt - b.createdAt);
}
const calMode = () => cal.mode || store.setting('calView') || 'year';
const setCalMode = (mode) => { cal.mode = mode; if (cal.day) cal.at = cal.day; store.setSetting('calView', mode); render(); };
const calModes = () => h('fieldset', { class: 'seg' }, h('legend', { class: 'sr' }, 'View'), [['year', 'Year'], ['month', 'Month'], ['week', 'Week']].map(([v, label]) =>
  h('label', null, h('input', { type: 'radio', name: 'calmode', checked: calMode() === v, data: { key: `mode${v}` }, onchange: () => setCalMode(v) }), h('span', null, label))));

// A year of habits on one screen, opened from Habits. Shade = share of that day's habits and daily tasks done.
function habitYearView() {
  const now = today();
  cal.day ||= now;
  cal.at ||= now;
  const year = Number(cal.at.slice(0, 4));
  const routines = [...store.all('habit'), ...store.all('daily')].sort(byTitle);
  const only = routines.find((x) => x.id === cal.only);
  const list = (only ? [only] : routines).map((x) => ({ id: x.id, days: x.days, from: dayKey(new Date(x.createdAt)) }));
  const checks = new Set(store.all('check').filter((c) => c.on).map((c) => `${c.habitId}:${c.date}`));
  let doneDays = 0;
  const move = (n) => { const d = `${year + n}${cal.at.slice(4, 7)}-01`; cal.at = cal.day = d.slice(0, 4) === now.slice(0, 4) ? now : d; render(); };
  const open = (d) => { cal.day = d; cal.mode = 'month'; cal.at = d; go('#/calendar'); };
  const month = (m) => {
    const first = dayKey(new Date(year, m, 1, 12)), name = parseDay(first).toLocaleDateString(undefined, { month: 'long' });
    const cells = Array.from({ length: (parseDay(first).getDay() + 6) % 7 }, () => h('span'));
    let full = 0;
    for (let d = first; Number(d.slice(5, 7)) === m + 1; d = addDays(d, 1)) {
      const wd = parseDay(d).getDay();
      let total = 0, did = 0;
      for (const x of d > now ? [] : list) {
        const on = checks.has(`${x.id}:${d}`);
        if (on || (d >= x.from && (!x.days || x.days.includes(wd)))) total++;
        if (on) did++;
      }
      if (did) doneDays++;
      if (total && did === total) full++;
      const tip = [parseDay(d).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }), total && `${did} of ${total} done`].filter(Boolean).join('\n');
      cells.push(h('span', { class: `yd l${did ? Math.max(1, Math.ceil((did / total) * 4)) : 0}${d === now ? ' now' : ''}`, title: tip, data: { day: d } }, String(Number(d.slice(8)))));
    }
    return h('button', { type: 'button', class: `ym${first.slice(0, 7) === now.slice(0, 7) ? ' current' : ''}`, 'aria-label': `Open ${name} ${year}. ${only ? only.title : 'Everything'} done on ${count(full, 'day')}`,
      data: { key: `y${first}` }, onclick: (e) => open(e.target.closest('[data-day]')?.dataset.day || (first.slice(0, 7) === now.slice(0, 7) ? now : first)) },
    h('span', { class: 'yname' }, name), h('span', { class: 'ygrid', 'aria-hidden': 'true' }, cells));
  };
  const months = Array.from({ length: 12 }, (_, m) => month(m));
  const swatches = (cls, label) => h('span', null, h('i', { class: cls }), label);
  return [
    h('div', { class: 'crumb' }, h('a', { href: '#/habits' }, icon('back'), 'Habits')),
    head(String(year), iconBtn('Previous year', 'back', () => move(-1)), iconBtn('Next year', 'back', () => move(1), 'flip'),
      btn('Today', () => { cal.day = cal.at = now; render(); }, 'small')),
    routines.length > 0 && h('div', { class: 'ybar' }, h('select', { class: 'pick', 'aria-label': 'Show', data: { key: 'yonly' }, onchange: (e) => { cal.only = e.target.value; render(); } },
      h('option', { value: '', selected: !only }, 'Everything'), routines.map((x) => h('option', { value: x.id, selected: x === only }, x.title))),
    h('span', { class: 'hint' }, only ? `Done on ${count(doneDays, 'day')} in ${year}` : `Active on ${count(doneDays, 'day')} in ${year}`)),
    h('div', { class: 'year' }, months),
    h('div', { class: 'legend' }, only ? swatches('l4', 'Done') : [h('span', null, h('i', { class: 'l1' }), h('i', { class: 'l2' }), h('i', { class: 'l3' }), h('i', { class: 'l4' }), 'Some to all done')]),
  ];
}
function calendarView() {
  const now = today();
  cal.day ||= now;
  cal.at ||= now; // any day inside the year, month or week on screen
  const findEvents = eventFinder();
  const month = calMode() === 'month', atDate = parseDay(cal.at);
  const first = month ? mondayOf(`${cal.at.slice(0, 7)}-01`) : mondayOf(cal.at);
  const lastOfMonth = dayKey(new Date(atDate.getFullYear(), atDate.getMonth() + 1, 0, 12));
  const end = month ? addDays(mondayOf(lastOfMonth), 6) : addDays(first, 6);
  const days = [];
  for (let d = first; d <= end; d = addDays(d, 1)) days.push(d);
  const byDay = Map.groupBy ? Map.groupBy(activeTasks().filter((t) => t.due), (t) => t.due) : activeTasks().filter((t) => t.due).reduce((m, t) => m.set(t.due, [...(m.get(t.due) || []), t]), new Map());
  const deadlines = containers('projects').filter((p) => p.due);
  const checks = new Set(store.all('check').filter((c) => c.on).map((c) => `${c.habitId}:${c.date}`));
  const pick = (d) => { cal.day = d; if (month && d.slice(0, 7) !== cal.at.slice(0, 7)) cal.at = d; render(); };
  const move = (n) => {
    cal.at = month ? dayKey(new Date(atDate.getFullYear(), atDate.getMonth() + n, 1, 12)) : addDays(cal.at, 7 * n);
    cal.day = month ? (cal.at.slice(0, 7) === now.slice(0, 7) ? now : cal.at) : addDays(cal.day, 7 * n);
    render();
  };
  const cell = (d) => {
    const tasks = (byDay.get(d) || []).sort((a, b) => !!a.done - !!b.done), ends = deadlines.filter((p) => p.due === d);
    const routine = [...habitsOn(d), ...dailies(d)], did = routine.filter((x) => checks.has(`${x.id}:${d}`)).length;
    const off = holidayOn(d), evs = findEvents(d);
    const room = month ? 3 : 12, chips = [off && h('span', { class: 'ev holiday' }, off.name), ...evs.map((t) => h('span', { class: `ev event c-${t.plan.color}` }, t.plan.title)), ...ends.map((p) => h('span', { class: 'ev deadline' }, p.title)), ...tasks.map((t) => h('span', { class: `ev${t.done ? ' done' : ''}` }, t.title))].filter(Boolean);
    const label = [parseDay(d).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }), off?.name, evs.length && count(evs.length, 'event'), tasks.length && count(tasks.length, 'task'), ends.length && count(ends.length, 'deadline'), routine.length && d <= now && `${did} of ${routine.length} daily tasks and habits done`].filter(Boolean).join(', ');
    return h('button', { type: 'button', class: `day${month && d.slice(0, 7) !== cal.at.slice(0, 7) ? ' out' : ''}${d === now ? ' now' : ''}`, 'aria-pressed': String(d === cal.day), 'aria-label': label, data: { key: `c${d}` }, onclick: () => pick(d) },
      h('span', { class: 'num' }, String(parseDay(d).getDate())),
      h('span', { class: 'evs' }, chips.slice(0, room), chips.length > room && h('span', { class: 'more' }, `+${chips.length - room} more`)),
      routine.length > 0 && d <= now && h('progress', { max: routine.length, value: did, 'aria-hidden': 'true' }));
  };
  const d = cal.day, tasks = (byDay.get(d) || []), ends = deadlines.filter((p) => p.due === d), habits = habitsOn(d);
  const title = month ? atDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    : `${parseDay(first).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${parseDay(end).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
  return [
    head(title, iconBtn(month ? 'Previous month' : 'Previous week', 'back', () => move(-1)), iconBtn(month ? 'Next month' : 'Next week', 'back', () => move(1), 'flip'),
      btn('Today', () => { cal.day = cal.at = today(); render(); }, 'small'),
      calModes()),
    h('div', { class: `cal ${calMode()}` }, [1, 2, 3, 4, 5, 6, 0].map((w) => h('span', { class: 'dow', 'aria-hidden': 'true' }, WEEKDAYS[w].slice(0, 3))), days.map(cell)),
    h('div', { class: 'cols' },
      section(parseDay(d).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }), [
        holidayOn(d) && h('p', { class: 'lead' }, holidayOn(d).name),
        findEvents(d).length > 0 && h('ul', { class: 'list deadlines' }, findEvents(d).map((t) => eventRow(t))),
        ends.length > 0 && h('ul', { class: 'list deadlines' }, ends.map(containerRow)),
        tasks.length > 0 && taskList(tasks),
        addTask(`addcal${d}`, 'Add a task on this day', () => ({ due: d })),
        h('div', { class: 'chips' }, btn('Add an event', () => newEvent(d), 'small', 'plus'))]),
      d <= now && (dailies(d).length || habits.length) ? section('Daily tasks and habits', [dailyList(d),
        habits.length > 0 && h('ul', { class: 'list gaptop' }, habits.map((x) => h('li', { class: 'row habit' }, habitDay(x, d, doneDates(x.id), ''), h('div', { class: 'rowmain' }, h('span', { class: 'rowtitle' }, x.title)))))]) : ''),
  ];
}

let query = '';
function searchView() {
  const results = h('div');
  const run = () => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const match = (...texts) => { const s = texts.filter(Boolean).join(' ').toLowerCase(); return words.every((w) => s.includes(w)); };
    if (!words.length) { const tags = allTags(); results.replaceChildren(tags.length ? section('Tags', h('div', { class: 'chips' }, tags.map((t) => tagLink(t.tag, t.n)))) : empty('Search notes, tasks, projects, links and files. Write #anything in a note to tag it, and your tags appear here.')); return; }
    const extra = (id) => attachments(id).map((a) => `${a.title || ''} ${a.name || ''} ${a.url || ''}`).join(' ');
    const cs = store.all('container').filter((c) => match(c.title, c.outcome, extra(c.id)));
    const ns = store.all('note').filter((n) => match(n.title, n.summary, n.body, extra(n.id))).sort(byNew);
    const ds = store.all('daily').filter((d) => match(d.title));
    const ts = store.all('task').filter((t) => match(t.title, t.notes, stepsOf(t).map((s) => s.text).join(' '))).sort((a, b) => !!a.done - !!b.done || byNew(a, b));
    const es = searchEvents(match);
    const parts = [es.length > 0 && section('Events', h('ul', { class: 'list' }, es.slice(0, 50).map((p) => eventRow({ plan: p, start: p.start, end: p.end })))), cs.length > 0 && section('Library', h('ul', { class: 'list' }, cs.map(containerRow))), ns.length > 0 && section('Notes', noteList(ns.slice(0, 100), { showHome: true })), ts.length > 0 && section('Tasks', taskList(ts.slice(0, 100))), ds.length > 0 && section('Every day', h('ul', { class: 'list' }, ds.map((d) => dailyRow(d, today()))))].filter(Boolean);
    results.replaceChildren(...(parts.length ? parts : [empty('No matches. Try fewer words.')]));
  };
  run();
  return [head('Search'), h('input', { type: 'search', class: 'big', value: query, placeholder: 'Search everything', 'aria-label': 'Search everything', data: { key: 'search', focus: '1' }, oninput: (e) => { query = e.target.value; run(); } }), results];
}

function tagView(raw = '') {
  let tag = raw;
  try { tag = decodeURIComponent(raw); } catch { /* shown as it is */ }
  const list = tagged(tag), notes = list.filter((r) => r.kind === 'note').sort(byNew), tasks = list.filter((r) => r.kind === 'task');
  return [h('div', { class: 'crumb' }, h('a', { href: '#/search' }, icon('back'), 'All tags')), head(`#${tag}`),
    !list.length && empty('Nothing has this tag any more.'),
    notes.length > 0 && section('Notes', noteList(notes, { showHome: true })), tasks.length > 0 && section('Tasks', taskList(tasks))];
}

const REVIEWS = [['week', 'Weekly'], ['month', 'Monthly'], ['year', 'Yearly']];
const reviewTabs = (on) => h('nav', { class: 'seg reviewtabs', 'aria-label': 'Reviews' }, REVIEWS.map(([k, label]) => h('a', { href: `#/review/${k}`, 'aria-current': k === on ? 'page' : null }, label)));
let looking = { month: null, year: null };
// In the first days of a month or year, the one that just ended is the one to look back on.
function reviewStart(kind) {
  const d = new Date();
  if (kind === 'month') return dayKey(new Date(d.getFullYear(), d.getMonth() - (d.getDate() <= 7 ? 1 : 0), 1, 12)).slice(0, 7);
  return String(d.getFullYear() - (d.getMonth() === 0 ? 1 : 0));
}
function longReview(kind) {
  const key = (looking[kind] ||= reviewStart(kind)), month = kind === 'month', year = Number(key.slice(0, 4)), m = Number(key.slice(5, 7)) - 1;
  const from = month ? `${key}-01` : `${key}-01-01`, to = month ? dayKey(new Date(year, m + 1, 0, 12)) : `${key}-12-31`;
  const name = month ? parseDay(from).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : key;
  const p = period(from, to), goals = goalsOf(year), noteId = `review-${key}`, written = store.get(noteId);
  const move = (n) => { looking[kind] = month ? dayKey(new Date(year, m + n, 1, 12)).slice(0, 7) : String(year + n); render(); };
  const stat = (n, label) => h('div', null, h('strong', null, String(n)), h('span', null, label));
  const write = () => {
    if (!written) {
      const facts = [`- ${count(p.tasks.length, 'task')} done`, `- ${count(p.notes.length, 'new note')}`, p.rate !== null && `- ${p.rate}% of habits kept`, ...p.projects.map((c) => `- Finished project: [[${c.title}]]`), ...goals.map((g) => `- Goal ${g.done ? 'reached' : 'still open'}: ${g.text}`)].filter(Boolean);
      const ask = month ? ['What went well?', 'What got in the way?', 'What did I learn?', 'What matters most next month?'] : ['What am I proud of?', 'What was hard?', 'What did I learn?', 'What do I want to stop, start and keep doing?', `What matters most in ${year + 1}?`];
      store.add('note', { id: noteId, review: kind, title: `${month ? 'Monthly' : 'Yearly'} review: ${name}`, parentId: null, body: [`## ${name} in numbers`, ...facts, '', ...ask.flatMap((q) => [`## ${q}`, '', ''])].join('\n') });
      noteMode = { id: noteId, read: false, layer: 'all' };
    }
    go(`#/note/${noteId}`);
  };
  const past = store.all('note').filter((n) => n.review === kind || (!month && n.review === 'month' && n.id.startsWith(`review-${key}-`))).filter((n) => n.id !== noteId).sort((a, b) => b.id.localeCompare(a.id));
  return [head('Reviews'), reviewTabs(kind),
    h('div', { class: 'sechead period' }, h('h2', null, name), h('div', { class: 'actions' }, iconBtn(`Previous ${kind}`, 'back', () => move(-1)), iconBtn(`Next ${kind}`, 'back', () => move(1), 'flip'))),
    h('div', { class: 'stats' }, stat(p.tasks.length, p.tasks.length === 1 ? 'task done' : 'tasks done'), stat(p.notes.length, p.notes.length === 1 ? 'new note' : 'new notes'), stat(p.rate === null ? '–' : `${p.rate}%`, 'habits kept'), stat(p.projects.length, p.projects.length === 1 ? 'project finished' : 'projects finished')),
    btn(written ? 'Open my review' : `Write my ${month ? 'monthly' : 'yearly'} review`, write, 'primary', 'edit'),
    section(`Goals for ${year}`, goals.length ? h('ul', { class: 'list' }, goals.map((g) => h('li', { class: `row task${g.done ? ' done' : ''}` }, h('input', { type: 'checkbox', checked: !!g.done, 'aria-label': `Reached: ${g.text}`, data: { key: g.id }, onchange: (e) => tickLine(g.id, e.target.checked) }), h('div', { class: 'rowmain' }, h('span', { class: 'rowtitle' }, g.text)))))
      : empty('No goals yet. They live on your year planner.'), h('button', { type: 'button', class: 'textbtn', onclick: () => openGoals(year) }, goals.length ? 'Edit goals' : 'Set goals')),
    !month && h('div', { class: 'chips' }, btn(`Set goals for ${year + 1}`, () => openGoals(year + 1), 'small', 'flag')),
    p.habits.length > 0 && section('Habits', h('ul', { class: 'list' }, p.habits.map((x) => h('li', { class: 'row' }, h('div', { class: 'rowmain' }, h('span', { class: 'rowtitle' }, x.title), h('span', { class: 'meta' }, `${x.done} of ${count(x.due, 'day')}`)), h('progress', { class: 'green', max: x.due, value: x.done, 'aria-label': `${x.title}, share done` }))))),
    p.projects.length > 0 && section('Finished projects', h('ul', { class: 'list' }, p.projects.map(containerRow))),
    p.tasks.length > 0 && h('details', { data: { key: 'rdone' } }, h('summary', null, `Tasks done (${p.tasks.length})`), taskList(p.tasks.slice(0, 200))),
    past.length > 0 && section('Earlier reviews', noteList(past))];
}
function reviewView(kind) {
  if (kind === 'month' || kind === 'year') return longReview(kind);
  const day = today();
  const late = openTasks().filter((t) => t.due && t.due < day);
  const projects = containers('projects');
  const stuck = projects.filter((p) => !store.all('task').some((t) => t.parentId === p.id && !t.done));
  const waiting = inbox().length;
  const last = store.all('review').sort(byNew)[0];
  const step = (ok, title, text, body) => h('li', { class: `step${ok ? ' ok' : ''}` }, h('span', { class: 'tick' }, ok && icon('check')), h('div', null, h('h2', null, title), h('p', null, text), body));
  return [head('Reviews'), reviewTabs('week'),
    h('p', { class: 'lead' }, last ? `Last done ${dueLabel(dayKey(new Date(last.updatedAt))).toLowerCase()}. ` : '', 'Ten minutes, once a week, keeps the system trustworthy.'),
    h('ol', { class: 'steps' },
      step(!waiting, 'Clear the inbox', waiting ? `${count(waiting, 'idea')} to sort.` : 'All sorted.', waiting > 0 && h('a', { class: 'btn small', href: '#/inbox' }, 'Open inbox')),
      step(!late.length, 'Deal with overdue tasks', late.length ? 'Do it, move the date, or delete it.' : 'Nothing overdue.', late.length > 0 && taskList(late)),
      step(!stuck.length, 'Give every project a next task', stuck.length ? 'These have nothing left to do. Add a task, or archive the project if it is finished.' : projects.length ? 'Every project has a next task.' : 'You have no active projects.', stuck.length > 0 && h('ul', { class: 'list' }, stuck.map(containerRow)))),
    btn('Finish review', () => { if (last) store.patch(last.id, { at: day }); else store.add('review', { at: day }); toast('Review finished'); go('#/today'); }, 'primary')];
}

let installEvent = null;
const signInDrive = () => { if (navigator.onLine) drive.connect(); else toast('You are offline. Connect when you are back online.'); };
function remindersSection(needsInstall) {
  const on = reminders.isOn(), p = reminders.prefs();
  const morning = h('input', { type: 'time', value: isTime(p.morning) ? p.morning : '', data: { key: 'morning' }, onchange: (e) => reminders.setMorning(e.target.value) });
  const why = needsInstall ? 'On iPhone and iPad, first add the app to your Home Screen: in Safari tap Share, then Add to Home Screen. Then open it from there and come back to this page.'
    : !reminders.supported() ? 'This browser can’t show reminders. Try Chrome, Edge, or Safari with the app installed.'
      : !drive.staysOn() ? 'Reminders need Google Drive connected with “stay signed in”, above.' : '';
  const turnOn = btn('Turn on reminders', async () => { turnOn.disabled = true; const problem = await reminders.turnOn(); render(); toast(problem || 'Reminders are on for this device'); }, 'primary');
  return section('Reminders', [
    h('p', null, on ? 'On for this device. They arrive even when the app is closed.' : 'Get a notification for tasks and habits that have a time, and a short plan each morning. Turn it on for each device that should ring.'),
    why && !on ? h('p', { class: 'hint' }, why) : on ? [
      h('label', { class: 'field' }, 'Morning plan at', morning), h('p', { class: 'hint' }, 'Same time on all your devices. Clear it for no morning plan.'),
      h('div', { class: 'chips' }, btn('Send a test', async () => { toast(await reminders.test().catch(() => false) ? 'Sent. It should show in a few seconds.' : 'The test did not go out. Turn reminders off and on again.'); }), btn('Turn off here', async () => { await reminders.turnOff(); render(); }))] : turnOn,
    h('p', { class: 'hint' }, 'The online service only learns the times, never what they are for.')]);
}
function settingsView() {
  const on = drive.connected(), id = drive.clientId();
  const idInput = h('input', { type: 'text', value: store.setting('clientId') || '', placeholder: 'xxxxx.apps.googleusercontent.com', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' });
  const restore = h('input', { type: 'file', accept: '.json,application/json', class: 'sr', tabindex: -1, 'aria-hidden': 'true', onchange: async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { const n = store.importBackup(await f.text()); toast(n ? `${count(n, 'item')} restored` : 'Everything in that backup is already here'); } catch { toast('That file is not a Second Brain backup.'); }
  } });
  const last = store.setting('lastSync'), half = service.available() && on && !drive.staysOn();
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return [head('Settings'),
    section('Google Drive', [
      h('p', null, on ? 'Your notes, tasks and habits sync through a folder called “JM Second Brain” in your Drive. Files you add upload there too.' : 'Connect Drive to use the app on all your devices and to upload files. Without it, everything stays on this device and you can still paste Drive links.'),
      on ? [h('p', { class: 'hint' }, drive.status().text, last ? `. Last synced ${new Date(last).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.` : '.'),
        half && h('p', null, 'This device still signs in by the hour. Sign in once more and it stays connected.'),
        h('div', { class: 'chips' }, half && btn('Stay signed in', signInDrive, 'primary'), btn('Sync now', syncTap, half ? '' : 'primary'), service.available() && drive.status().code === 'error' && btn('Sign in for an hour', () => drive.connect({ hour: true })), btn('Disconnect', async () => { if (store.setting('remindHere')) await reminders.turnOff().catch(() => {}); await drive.disconnect(); render(); }))]
        : [!id && h('p', { class: 'hint' }, 'This needs a free Google Client ID, set up once. The steps are in README.md.'),
          h('details', { open: !id }, h('summary', null, 'Client ID'), h('form', { class: 'stack', onsubmit: async (e) => { e.preventDefault(); await store.setSetting('clientId', idInput.value.trim()); render(); toast('Client ID saved'); } },
            h('label', { class: 'field' }, 'Google Client ID', idInput),
            h('p', { class: 'hint' }, 'Redirect address to register with Google: ', h('code', null, drive.redirectUri())),
            h('button', { class: 'btn small' }, 'Save Client ID'))),
          id && btn('Connect Google Drive', signInDrive, 'primary')],
    ]),
    service.available() && remindersSection(ios && !standalone),
    section('Save from the web', [
      matchMedia('(any-hover: hover)').matches && [h('p', null, 'On a computer, drag this button to your bookmarks bar. On any page, select the part you like, then click it. Select nothing to save the whole article for reading.'),
        h('a', { class: 'btn primary bookmark', href: bookmarklet(drive.redirectUri()), onclick: (e) => { e.preventDefault(); toast('Drag it to your bookmarks bar. If the bar is hidden, press Cmd+Shift+B, or Ctrl+Shift+B on Windows.'); } }, icon('pin'), 'Save to Second Brain')],
      h('p', null, h('strong', null, 'Android: '), 'install the app, then use Share in any app and pick Second Brain.'),
      h('p', null, h('strong', null, 'iPhone: '), 'copy the link, then here tap +, Save a web page, Paste.')]),
    !standalone && section('Install', [installEvent ? btn('Install on this device', async () => { installEvent.prompt(); await installEvent.userChoice; installEvent = null; render(); }, 'primary')
      : h('p', null, ios ? 'In Safari, tap Share, then Add to Home Screen.' : 'In Chrome or Edge, use the install icon in the address bar. In Safari on Mac, choose File, then Add to Dock.'),
    h('p', { class: 'hint' }, 'Once installed it opens like any other app and works offline.')]),
    section('Backup', [h('p', null, 'Save a copy of all notes, tasks and habits. Attached files are not included.'),
      h('div', { class: 'chips' }, btn('Download backup', () => {
        const url = URL.createObjectURL(new Blob([JSON.stringify({ app: 'jm-second-brain', version: 1, records: store.snapshot() }, null, 1)], { type: 'application/json' }));
        h('a', { href: url, download: `second-brain-${today()}.json` }).click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }), btn('Restore backup', () => restore.click()), restore),
      h('p', { class: 'hint' }, 'Restoring merges with what is here. If an item differs, the newer one is kept.')])];
}
const missing = () => [head('Not here'), empty('This was deleted or moved.', h('a', { class: 'btn', href: '#/today' }, 'Go to Today'))];

/* ---------- navigation ---------- */
const VIEWS = { today: todayView, inbox: inboxView, library: libraryView, c: containerView, note: noteView, tasks: tasksView, calendar: calendarView, habits: habitsView, search: searchView, tag: tagView, journal: journalView, reading: readingView, read: readView, resurface: resurfaceView, review: reviewView, settings: settingsView };
const route = () => { const [, name, arg] = location.hash.split('/'); return VIEWS[name] ? { name, arg } : { name: 'today' }; };
function syncTap() {
  const s = drive.status().code;
  if (s === 'off') go('#/settings');
  else if (s === 'expired') drive.connect();
  else if (s === 'offline') toast('You are offline. Everything is saved here and will sync later.');
  else drive.sync();
}
function renderNav() {
  const r = route(), n = inbox().length;
  const where = r.name === 'read' ? 'reading' : r.name === 'c' || r.name === 'note' ? 'library' : r.name === 'tag' ? 'search' : ['journal', 'resurface'].includes(r.name) ? 'today' : r.name;
  const link = (name, label, ic, badge) => h('a', { href: `#/${name}`, 'aria-current': where === name ? 'page' : null }, icon(ic), h('span', null, label), badge > 0 && h('span', { class: 'badge', 'aria-label': `${badge} to sort` }, String(badge)));
  const s = drive.status();
  const syncBtn = h('button', { type: 'button', class: `sync ${s.code}`, onclick: syncTap }, h('span', { class: 'led', 'aria-hidden': 'true' }), h('span', null, s.text));
  const open = r.name === 'library' ? r.arg || 'projects' : null;
  document.getElementById('side').replaceChildren(
    h('div', { class: 'brand' }, 'Second Brain'),
    btn('Capture', () => capture(), 'capture', 'plus'),
    link('today', 'Today', 'today'), link('inbox', 'Inbox', 'inbox', n), link('tasks', 'Tasks', 'tasks'), link('calendar', 'Calendar', 'calendar'), link('habits', 'Habits', 'habits'), link('reading', 'Reading list', 'book'), link('search', 'Search', 'search'), link('review', 'Reviews', 'review'),
    h('div', { class: 'sidepara' }, Object.entries(TYPES).map(([k, t]) => [
      h('a', { class: 'parahead', href: `#/library/${k}`, 'aria-current': open === k ? 'page' : null }, swatch(k), t.many),
      containers(k).slice(0, 8).map((c) => h('a', { class: 'sub', href: `#/c/${c.id}`, 'aria-current': r.name === 'c' && r.arg === c.id ? 'page' : null }, c.title))]),
    h('a', { class: 'parahead', href: '#/library/archive', 'aria-current': open === 'archive' ? 'page' : null }, swatch('archive'), 'Archive')),
    h('div', { class: 'sidefoot' }, syncBtn, h('a', { class: 'iconbtn', href: '#/settings', 'aria-label': 'Settings', title: 'Settings' }, icon('settings'))));
  document.getElementById('tabs').replaceChildren(link('today', 'Today', 'today'), link('calendar', 'Calendar', 'calendar'),
    h('button', { type: 'button', class: 'fab', 'aria-label': 'Quick capture', onclick: () => capture() }, icon('plus')), link('library', 'Library', 'library'), link('habits', 'Habits', 'habits'));
  if (planner) return;
  const top = main.querySelector('.topbar');
  const bar = h('div', { class: 'topbar' }, syncBtn.cloneNode(true), h('div', { class: 'actions' },
    h('a', { class: 'iconbtn', href: '#/inbox', 'aria-label': `Inbox, ${n} to sort` }, icon('inbox'), n > 0 && h('span', { class: 'badge' }, String(n))),
    h('a', { class: 'iconbtn', href: '#/tasks', 'aria-label': 'Tasks' }, icon('tasks')),
    h('a', { class: 'iconbtn', href: '#/review', 'aria-label': 'Reviews' }, icon('review')),
    h('a', { class: 'iconbtn', href: '#/search', 'aria-label': 'Search' }, icon('search')),
    h('a', { class: 'iconbtn', href: '#/settings', 'aria-label': 'Settings' }, icon('settings'))));
  bar.querySelector('.sync').addEventListener('click', syncTap);
  if (top) top.replaceWith(bar); else main.prepend(bar);
}

let shown = '', renderLater = false, planner = null;
function render() {
  renderLater = false;
  const r = route(), wall = r.name === 'calendar' && calMode() === 'year', key = `${r.name}/${r.arg || ''}${wall ? 'year' : ''}`, moved = key !== shown;
  document.body.classList.toggle('full', wall);
  if (wall) { // the planner keeps its place and zoom, so it is updated rather than built again
    shown = key;
    main.className = 'v-planner';
    if (planner) planner.update();
    else {
      planner = mountPlanner(main, { back: () => go('#/today'), modes: calModes, tasks: activeTasks, projects: () => containers('projects'), taskList, addForm: (key, label, onadd) => addForm(key, label, onadd, true) });
      document.title = 'Year planner · Second Brain';
    }
    renderNav();
    return;
  }
  planner?.close();
  planner = null;
  const focus = !moved && main.contains(document.activeElement) && document.activeElement.dataset.key;
  const caret = focus && document.activeElement.matches('textarea') ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
  const drafts = moved ? [] : [...main.querySelectorAll('[data-draft]')].map((el) => [el.dataset.key, el.value]);
  const opened = moved ? [] : [...main.querySelectorAll('details[data-key][open]')].map((el) => el.dataset.key);
  const at = window.scrollY;
  const byKey = (k) => main.querySelector(`[data-key="${CSS.escape(k)}"]`);
  main.replaceChildren(...[VIEWS[r.name](r.arg)].flat(9).filter(Boolean));
  main.className = `v-${r.name}`;
  shown = key;
  renderNav();
  drafts.forEach(([k, v]) => { const el = byKey(k); if (el && v) { el.value = v; el.dispatchEvent(new Event('input')); } });
  opened.forEach((k) => { const el = byKey(k); if (el) el.open = true; });
  document.title = `${main.querySelector('h1')?.textContent || (r.name === 'note' && store.get(r.arg) ? noteName(store.get(r.arg)) : 'Today')} · Second Brain`;
  if (moved) { window.scrollTo(0, 0); if (r.name === 'read') requestAnimationFrame(() => restorePlace(r.arg)); (main.querySelector('[data-focus]') || main).focus({ preventScroll: true }); }
  else { window.scrollTo(0, at); if (focus) { const el = byKey(focus); el?.focus({ preventScroll: true }); if (caret) el?.setSelectionRange(...caret); } }
}
const typing = () => main.contains(document.activeElement) && document.activeElement.matches('textarea, input:not([type=checkbox]):not([type=radio])');

/* ---------- start ---------- */
store.on((type, ids) => {
  if (type === 'error') { toast(ids[0]); return; }
  if (type === 'quiet') renderNav();
  else if (type === 'local') render();
  else { // arrived from another device or tab
    const r = route();
    if (r.name === 'note' && ids.includes(r.arg)) { const was = typing(); render(); if (was) toast('This note was updated from another device.'); }
    else if (typing()) { renderLater = true; renderNav(); } else render();
  }
  reminders.rebuildSoon();
  if (type !== 'remote') drive.syncSoon();
});
drive.onSynced(reminders.send);
navigator.serviceWorker?.addEventListener('message', ({ data }) => { if (typeof data?.go === 'string' && data.go.startsWith('#/')) go(data.go); });
drive.onStatus(() => { if (route().name === 'settings' && !typing()) render(); else renderNav(); });
main.addEventListener('focusout', () => setTimeout(() => { if (renderLater && !typing()) render(); }, 200));
addEventListener('hashchange', () => { const clip = takeClip(); render(); if (clip) savePage(clip, { popup: clip.popup }); });
addEventListener('online', () => { renderNav(); drive.sync(); });
addEventListener('offline', renderNav);
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; if (route().name === 'settings') render(); });
addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'k' && !document.querySelector('dialog[open]')) { e.preventDefault(); capture(); }
});
let drawnDay = today();
const wake = () => {
  if (document.visibilityState !== 'visible') { drive.flush(); return; }
  if (today() !== drawnDay && !typing()) { drawnDay = today(); render(); }
  drive.sync();
};
document.addEventListener('visibilitychange', wake);
setInterval(wake, 120_000);

async function start() {
  try { await store.init(); } catch (e) {
    console.error(e);
    main.replaceChildren(head('Storage is blocked'), empty('This browser is not letting the app save data. Leave private browsing, or allow site data, then reload.'));
    return;
  }
  if (drive.returning()) main.replaceChildren(empty('Connecting to Google Drive…'));
  const message = await drive.finishSignIn();
  const params = new URLSearchParams(location.search), clip = takeClip();
  if (location.search) history.replaceState(null, '', location.pathname + location.hash);
  render();
  if (message) toast(message);
  if (clip) savePage(clip, { popup: clip.popup });
  else if (params.has('shared')) {
    const got = await takeShared().catch((e) => { console.error('Share not read', e); return null; });
    if (got) savePage(got.clip, { files: got.files }); else toast('That share did not come through. Try again.');
  } else if (params.has('title') || params.has('text') || params.has('url')) savePage(readClip(Object.fromEntries(params))); // installs from before v10
  else if (params.has('capture')) capture();
  drive.sync();
  navigator.storage?.persist?.().catch(() => {});
  if ('serviceWorker' in navigator) {
    const hadOne = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadOne) location.reload(); });
    const reg = await navigator.serviceWorker.register('sw.js').catch((e) => { console.error(e); return null; });
    const offer = () => { if (reg.waiting && navigator.serviceWorker.controller) toast('A new version is ready.', { label: 'Update', stay: true, run: () => reg.waiting.postMessage('update') }); };
    reminders.keepUp();
    if (reg) { offer(); reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', offer)); }
  }
}
start();
