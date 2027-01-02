// The year planner: one wall-sized board per year, modelled on the one in Beaverks.
// Saved as ordinary records, so it works offline and syncs: 'event', 'line' (goals and month notes), 'ink' (drawings and sticky notes).
import * as store from './store.js';
import { tickEdits, readTask } from './when.js';
import { clock } from './remind.js';
import { h, icon, toast, sheet } from './dom.js';
import { Board } from './planner/board.js';
import { B, cellAt, FIRST, GRID, HEIGHT, LAST, monthCells, MONTHS, NOTES, openingYear, rowTop, WEEK, WIDTH } from './planner/grid.js';
import { COLORS, dayAt, goalId, layRow, LINES, moved, noteId, SLOTS, turns, wrongDates, yearTodos } from './planner/plans.js';
import { isInk, noteAt, noteSize, onBoard, PAPERS, PENS, penWidth, sizeOf, SIZES, thin, touches, trail } from './planner/ink.js';
import { HOLIDAY_KIND, HOLIDAYS } from './planner/holidays.js';
import { History, same } from './planner/history.js';
import { dayAfter, daysBetween, isDay, niceDay, today } from './planner/days.js';

const TOOLS = [
  ['move', 'Move', 'move', ''],
  ['plan', 'Plan', 'calendar', 'Drag across the days to plan them. Two fingers move the board.'],
  ['draw', 'Draw', 'draw', 'Draw with a finger or a pen. Tap with two fingers to undo, with three to redo.'],
  ['note', 'Note', 'sticky', 'Tap where the note should go.'],
  ['erase', 'Erase', 'erase', 'Touch a drawing or a note to erase it. Events are safe.'],
];
const pad = (n) => String(n).padStart(2, '0');
const known = (list, id) => (list.some((x) => x.id === id) ? id : list[0].id);
const range = (t) => (t.start === t.end ? niceDay(t.start) : `${niceDay(t.start)} to ${niceDay(t.end)}`);
const svg = (tag, attrs) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };

/* ---------- events, also used by the month, week and Today screens ---------- */
const events = () => store.all('event').filter((e) => isDay(e.start) && isDay(e.end) && e.end >= e.start).map((e) => ({ ...e, color: known(COLORS, e.color), made: e.createdAt || 0 }));
export const searchEvents = (match) => events().filter((e) => match(e.title));
// Returns a lookup for one or two years, so a month of cells doesn't work everything out again per day.
export function eventFinder() {
  const all = events(), byYear = new Map();
  return (day) => {
    const y = Number(day.slice(0, 4));
    if (!byYear.has(y)) byYear.set(y, all.flatMap((p) => turns(p, y)));
    return byYear.get(y).filter((t) => t.start <= day && t.end >= day);
  };
}
const look = () => ({ holidays: true, dates: true, ...store.setting('planner') });
export const holidayOn = (day) => (look().holidays ? HOLIDAYS[day.slice(0, 4)]?.list.find((x) => x.day === day) : undefined);
export const eventRow = (t, onclick) => h('li', { class: 'row' }, h('button', { type: 'button', class: 'rowmain', onclick: onclick || (() => editEvent(t.plan)) },
  h('span', { class: 'rowtitle' }, h('span', { class: `swatch c-${t.plan.color}` }), t.plan.title),
  (t.start !== t.end || t.plan.yearly) && h('span', { class: 'meta' }, t.start !== t.end && range(t), t.plan.yearly && h('span', null, 'Every year'))));

/* ---------- saving, with undo ---------- */
const content = (r) => { if (!r || r.deleted) return undefined; const { updatedAt, ...rest } = r; return rest; };
let history = null, historyYear = 0;
function commit(changes) {
  const edits = changes.map((c) => ({ table: c.kind, id: c.id, was: content(store.get(c.id)), now: c.now && { ...content(c.now), id: c.id, kind: c.kind } })).filter((e) => !same(e.was, e.now));
  if (!edits.length) return;
  history?.add(edits, historyYear); // first, so the Undo button is right when the screen is drawn again
  store.writeAll(edits.map((e) => ({ ...e, kind: e.table })));
}
const put = (kind, rec) => commit([{ kind, id: rec.id, now: { createdAt: Date.now(), ...rec } }]);
const drop = (kind, id) => commit([{ kind, id }]);
const bare = ({ made, ...rec }) => rec;

/* ---------- forms ---------- */
const swatches = (label, list, cls, value, onpick) => {
  const box = h('div', { class: 'swatches', role: 'group', 'aria-label': label }, list.map((c) => h('button', { type: 'button', class: `${cls}-${c.id}`, 'aria-label': c.name, 'aria-pressed': String(c.id === value), onclick: (e) => {
    box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
    onpick(c.id);
  } })));
  return box;
};
const named = (label, control) => h('div', { class: 'field' }, h('span', null, label), control);

let eventColor = 'blue', paperColor = 'yellow';
export function newEvent(start, end = start) { editEvent({ id: crypto.randomUUID(), title: '', start, end, color: eventColor }); }
function editEvent(p) {
  const old = store.get(p.id);
  sheet(old ? 'Edit event' : 'Add an event', (close) => {
    let color = p.color;
    const title = h('input', { type: 'text', value: p.title, maxlength: 120, required: true, placeholder: 'Trip, exam, leave, birthday', 'data-first': !old });
    const start = h('input', { type: 'date', value: p.start, required: true }), end = h('input', { type: 'date', value: p.end, required: true });
    const yearly = h('input', { type: 'checkbox', checked: !!p.yearly });
    const warn = h('p', { class: 'hint late', role: 'alert' });
    start.addEventListener('change', () => { if (start.value && end.value < start.value) end.value = start.value; });
    return h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      if (!title.value.trim() || !isDay(start.value) || !isDay(end.value)) { warn.textContent = 'Fill in the name and both days.'; return; }
      const wrong = wrongDates(start.value, end.value, yearly.checked);
      if (wrong) { warn.textContent = wrong; return; }
      eventColor = color;
      const { yearly: _, ...rest } = bare(p);
      put('event', { ...rest, title: title.value.trim(), start: start.value, end: end.value, color, ...(yearly.checked && { yearly: true }) });
      close();
    } },
    h('label', { class: 'field' }, 'What is it?', title),
    h('div', { class: 'two' }, h('label', { class: 'field' }, 'First day', start), h('label', { class: 'field' }, 'Last day', end)), warn,
    named('Colour', swatches('Colour', COLORS, 'c', color, (c) => { color = c; })),
    h('label', { class: 'check' }, yearly, h('span', null, 'Repeat every year')),
    h('div', { class: 'foot' }, old ? h('button', { type: 'button', class: 'btn quiet', onclick: () => { const was = store.get(p.id); close(); drop('event', p.id); toast('Event deleted', { label: 'Undo', run: () => put('event', was) }); } }, icon('trash'), p.yearly ? 'Delete from every year' : 'Delete') : h('span'), h('button', { class: 'btn primary' }, 'Save')));
  });
}
function editNote(n) {
  const old = store.get(n.id);
  sheet(old ? 'Edit sticky note' : 'Sticky note', (close) => {
    let { color } = n, size = sizeOf(n), at = { x: n.x, y: n.y };
    const text = h('textarea', { rows: 4, value: n.text, maxlength: 300, 'aria-label': 'Note', 'data-first': !old });
    const sizes = h('div', { class: 'chips' }, SIZES.map((s) => h('button', { type: 'button', class: 'btn small', 'aria-pressed': String(s.size.w === size.w && s.size.h === size.h), onclick: (e) => {
      at = noteAt(at.x + size.w / 2, at.y + size.h / 2, s.size);
      size = s.size;
      sizes.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
    } }, s.name)));
    return h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      if (!text.value.trim()) { text.focus(); return; }
      paperColor = color;
      put('ink', { ...bare(n), ...at, size, color, text: text.value.trim() });
      close();
    } }, text, named('Colour', swatches('Colour', PAPERS, 'n', color, (c) => { color = c; })), named('Size', sizes),
    h('div', { class: 'foot' }, old ? h('button', { type: 'button', class: 'btn quiet', onclick: () => { close(); drop('ink', n.id); } }, icon('trash'), 'Delete') : h('span'), h('button', { class: 'btn primary' }, 'Save')));
  });
}
// A box that saves by itself: shortly after typing stops, when it is left, and when the app is hidden.
function auto(el, save) {
  let timer, saved = el.value.trim();
  const flush = (left) => {
    clearTimeout(timer);
    const t = el.value.trim();
    if (t === saved || (!t && !left)) return;
    saved = t;
    save(t);
  };
  el.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => flush(false), 400); });
  el.addEventListener('blur', () => flush(true));
  return () => flush(true);
}
function autoSheet(title, hint, build) {
  const flushes = [];
  const all = () => flushes.forEach((f) => f());
  const hide = () => { if (document.hidden) all(); };
  document.addEventListener('visibilitychange', hide);
  addEventListener('pagehide', all);
  sheet(title, () => h('div', { class: 'stack' }, h('p', { class: 'hint' }, hint), build(flushes)), { onclose: () => { all(); document.removeEventListener('visibilitychange', hide); removeEventListener('pagehide', all); } });
}
const lineList = (flushes, label, rows) => h('ol', { class: 'ylist' }, rows.map(({ text, done, save, tick }, i) => {
  const box = h('input', { type: 'checkbox', checked: !!done, disabled: !text, 'aria-label': `${label} ${i + 1} done` });
  const input = h('input', { type: 'text', value: text, maxlength: 200, 'aria-label': `${label} ${i + 1}` });
  const flush = auto(input, (t) => { save(t); box.disabled = !t; if (!t) box.checked = false; });
  box.addEventListener('change', () => { flush(); tick(box.checked); });
  flushes.push(flush);
  return h('li', null, box, input);
}));
const line = (id) => store.get(id);
const saveLine = (id, text) => (text ? put('line', { ...(line(id) || { id }), text }) : drop('line', id));
export const tickLine = (id, done) => { const l = line(id); if (l) put('line', { ...l, done }); };
const tickTask = (id, done) => { const t = store.get(id); if (t) commit(tickEdits(t, done, today(), store.get)); };
const todosFor = (year) => yearTodos(store.all('task').map((t) => ({ ...t, made: t.createdAt })), year);

export const goalsOf = (year) => Array.from({ length: LINES }, (_, i) => line(goalId(year, i))).filter(Boolean);
export const openGoals = (year) => autoSheet(`Goals for ${year}`, 'Saved as you type.', (fl) => lineList(fl, 'Goal', Array.from({ length: LINES }, (_, i) => {
  const id = goalId(year, i), l = line(id);
  return { text: l?.text || '', done: l?.done, save: (t) => saveLine(id, t), tick: (on) => tickLine(id, on) };
})));
const openTodos = (year) => autoSheet(`To-do list for ${year}`, 'Saved as you type. These also show under Tasks.', (fl) => lineList(fl, 'To-do', todosFor(year).lines.map((t, i) => {
  const id = t?.id || crypto.randomUUID();
  return { text: t?.title || '', done: t?.done, tick: (on) => tickTask(id, on), save: (title) => (title ? put('task', { due: null, parentId: null, done: false, ...store.get(id), id, title, year, line: i }) : drop('task', id)) };
})));
const openMonthNotes = (year, m) => autoSheet(`Notes for ${MONTHS[m - 1]} ${year}`, 'Saved as you type.', (fl) => {
  const id = noteId(year, m), area = h('textarea', { rows: 8, maxlength: 2000, value: line(id)?.text || '', 'aria-label': 'Notes', placeholder: 'Anything to remember this month', 'data-first': true });
  fl.push(auto(area, (t) => saveLine(id, t)));
  return area;
});

/* ---------- the board ---------- */
const shift = (t, by) => ({ start: dayAfter(t.start, by), end: dayAfter(t.end, by) });

// app: { back, modes, tasks, projects, editTask, addForm }
export function mountPlanner(root, app) {
  let year = openingYear(today()), tool = 'move', pen = 'ink', byPen = false, focusDay = '';
  let list = [], inks = [], paperKey = '', inkKey = '', waiting = 0, redrawDay = null;
  const told = new Set(), stop = new AbortController();
  history = new History(() => showUndo());
  historyYear = year;

  const at = (el, style) => { Object.assign(el.style, style); return el; };
  const px = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, `${v}px`]));
  const paper = h('div'), notes = h('div'), ghost = h('div', { 'aria-hidden': 'true' });
  const size = { width: WIDTH, height: HEIGHT, viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: 'inks', 'aria-hidden': 'true' };
  const dry = svg('svg', size), wet = svg('svg', size);
  const board = at(h('div', { class: 'yearboard' }, paper, dry, notes, wet, ghost), px({ width: WIDTH, height: HEIGHT }));
  const zoomText = h('small', { 'aria-hidden': 'true' });
  const pens = h('div', { class: 'pens', hidden: true }, swatches('Pen colour', PENS, 'k', pen, (c) => { pen = c; }));
  const tap = (label, ic, onclick, cls = 'iconbtn') => h('button', { type: 'button', class: cls, 'aria-label': label, title: label, onclick }, icon(ic));
  const zoomer = h('div', { class: 'zoomer', role: 'group', 'aria-label': 'Zoom' }, tap('Zoom in', 'plus', () => view.zoom(1.5)), tap('Zoom out', 'minus', () => view.zoom(1 / 1.5)), tap('Fit year', 'fit', () => view.fit()), zoomText);
  const frame = h('div', { class: 'yearview' }, board, pens, zoomer);
  const title = h('h1', { 'aria-live': 'polite' });
  const prev = tap('Previous year', 'back', () => turn(-1)), next = tap('Next year', 'back', () => turn(1), 'iconbtn flip');
  const chip = (key, label, ic) => h('button', { type: 'button', class: 'btn small', 'aria-pressed': String(look()[key]), onclick: async (e) => {
    const on = !look()[key];
    e.currentTarget.setAttribute('aria-pressed', String(on));
    store.setSetting('planner', { ...look(), [key]: on });
    draw();
  } }, icon(ic), label);
  const toolBtns = TOOLS.map(([id, name, ic]) => h('button', { type: 'button', 'aria-pressed': String(id === tool), data: { tool: id }, onclick: () => choose(id) }, icon(ic), name));
  const undoBtn = h('button', { type: 'button', onclick: () => step(true) }, icon('undo'), 'Undo'), redoBtn = h('button', { type: 'button', onclick: () => step(false) }, icon('redo'), 'Redo');
  const el = h('div', { class: 'planner' },
    h('header', { class: 'ptop' }, tap('Back', 'back', app.back), h('span', { class: 'pname' }, 'Year planner'), prev, title, next),
    h('div', { class: 'pbar' }, app.modes(), h('button', { type: 'button', class: 'btn small primary', onclick: () => newEvent(inYear(today()) ? today() : `${year}-01-01`) }, icon('plus'), 'Event'),
      chip('holidays', 'Holidays', 'flag'), chip('dates', 'Tasks', 'tasks')),
    h('div', { class: 'ptools', role: 'toolbar', 'aria-label': 'Planner tools' }, toolBtns, h('i', { 'aria-hidden': 'true' }), undoBtn, redoBtn), frame);
  root.replaceChildren(el);

  const inYear = (d) => d.startsWith(`${year}-`);
  function showUndo() { undoBtn.disabled = !history.canUndo; redoBtn.disabled = !history.canRedo; }
  function turn(n) { const y = year + n; if (y < FIRST || y > LAST) return; year = historyYear = y; focusDay = ''; draw(); }
  function choose(id) {
    if (id === tool) id = 'move';
    byPen = false;
    tool = id;
    toolBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === id)));
    pens.hidden = id !== 'draw';
    frame.classList.toggle('planning', id !== 'move');
    const hint = TOOLS.find((t) => t[0] === id)[3];
    if (hint && !told.has(id)) { told.add(id); toast(hint); }
  }
  async function step(back) {
    const s = await history.go(back, async (edits) => {
      if (edits.some((e) => !same(content(store.get(e.id)), e.was))) return false;
      store.writeAll(edits.map((e) => ({ ...e, kind: e.table })));
      return true;
    });
    if (s === 'changed') toast('That was changed somewhere else since, so it stays as it is.');
    else if (s && s.year !== year) { year = historyYear = s.year; draw(); }
  }

  /* drawing it */
  const dated = () => {
    const m = new Map(), add = (d, x) => { if (inYear(d)) m.set(d, [...(m.get(d) || []), x]); };
    if (look().dates) {
      app.projects().forEach((p) => p.due && add(p.due, { id: p.id, kind: 'deadline', title: p.title }));
      app.tasks().forEach((t) => t.due && add(t.due, { id: t.id, kind: 'task', title: t.title, done: t.done }));
    }
    return m;
  };
  function draw() {
    if (view?.lifted) { clearTimeout(waiting); waiting = setTimeout(draw, 200); return; } // never under a moving finger
    title.textContent = String(year);
    prev.disabled = year <= FIRST; next.disabled = year >= LAST;
    showUndo();
    list = events().flatMap((p) => turns(p, year));
    inks = store.all('ink').filter((k) => k.year === year && isInk(k)).sort((a, b) => a.createdAt - b.createdAt);
    const dates = dated(), todos = todosFor(year).lines, lines = store.all('line').filter((l) => l.id.includes(`-${year}-`));
    const pk = JSON.stringify([year, today(), look(), list, [...dates], todos, lines]);
    if (pk !== paperKey) { paperKey = pk; drawPaper(dates, todos); }
    const ik = JSON.stringify([year, inks.map((k) => [k.id, k.updatedAt])]);
    if (ik !== inkKey) { inkKey = ik; drawInks(); }
    redrawDay?.();
  }
  function drawInks() {
    dry.replaceChildren(...inks.filter((k) => k.ink === 'pen').map((k) => svg('path', { class: `k-${k.color}`, 'stroke-width': k.w, d: trail(k.pts), 'data-ink': k.id })));
    notes.replaceChildren(...inks.filter((k) => k.ink === 'note').map((k) => at(h('button', { type: 'button', class: `sticky n-${k.color}`, data: { ink: k.id }, 'aria-label': `Sticky note. ${k.text}`, onclick: () => editNote(store.get(k.id) || k) }, h('span', null, k.text), h('i', { class: 'grip', 'aria-hidden': 'true' })), px({ left: k.x, top: k.y, width: sizeOf(k).w, height: sizeOf(k).h }))));
  }
  function drawPaper(dates, todos) {
    const active = paper.contains(document.activeElement) && document.activeElement.dataset.day;
    const now = inYear(today()) ? today() : '', stopAt = inYear(focusDay) ? focusDay : now || `${year}-01-01`;
    const own = HOLIDAYS[year], shown = look().holidays, holidays = new Map((shown && own ? own.list : []).map((x) => [x.day, x]));
    const box = (name, label, open, rows) => h('section', { class: 'ylines' }, h('h2', null, name), h('button', { type: 'button', class: 'cover', 'aria-label': label, onclick: () => open(year) }),
      rows.map((x) => h('div', { class: x?.done ? 'struck' : '' }, x ? h('button', { type: 'button', role: 'checkbox', 'aria-checked': String(!!x.done), 'aria-label': x.text, onclick: x.flip }, x.done && icon('check')) : h('i', { 'aria-hidden': 'true' }), h('span', null, x?.text || ''))));
    const top = at(h('div', { class: 'yearhead' },
      h('div', { class: 'bigyear' }, h('strong', null, String(year)), h('p', null, !shown ? '' : own ? [`Philippine holidays: ${own.source}.`, own.awaited.length > 0 && [h('br'), `${own.awaited.join(' and ')}: not on the list until proclaimed.`]] : `No holiday list for ${year} yet.`)),
      box('Yearly Goals', 'Write in the yearly goals', openGoals, Array.from({ length: LINES }, (_, i) => { const l = line(goalId(year, i)); return l && { text: l.text, done: l.done, flip: () => tickLine(l.id, !l.done) }; })),
      box('To-Do List', 'Write in the to-do list', openTodos, todos.map((t) => t && { text: t.title, done: t.done, flip: () => tickTask(t.id, !t.done) }))),
    px({ left: B.pad, top: B.pad, width: WIDTH - B.pad * 2, height: B.head - 40 }));
    const rows = MONTHS.map((name, i) => {
      const m = i + 1, row = layRow(list, year, m, (n) => dates.get(`${year}-${pad(m)}-${pad(n)}`)?.length ?? 0), note = line(noteId(year, m))?.text;
      const cells = monthCells(year, m).map((c) => {
        if (!c) return at(h('span', { class: 'none' }), px({ width: B.cell }));
        const off = holidays.get(c.day), due = dates.get(c.day) || [], { slots, more } = row.days.get(c.date) ?? { slots: [], more: 0 };
        const bars = row.bars.filter((b) => b.from <= c.date && b.to >= c.date);
        return at(h('button', { type: 'button', class: `cell${c.week % 6 === 0 ? ' end' : ''}${c.day === now ? ' now' : ''}`, data: { day: c.day }, tabindex: c.day === stopAt ? '0' : '-1', 'aria-current': c.day === now ? 'date' : null,
          'aria-label': [`${name} ${c.date}, ${WEEK[c.week]}`, off && `${off.name}, ${HOLIDAY_KIND[off.kind].toLowerCase()}`, ...bars.map((b) => b.turn.plan.title), ...due.map((x) => x.title), more > 0 && `${more} not shown`].filter(Boolean).join('. '), onclick: () => openDay(c.day) },
        h('span', { class: 'date' }, h('b', null, String(c.date)), h('small', null, WEEK[c.week])),
        off && h('span', { class: `hol ${off.kind}` }, h('span', null, off.name)),
        h('span', { class: 'pins' }, due.slice(0, slots.length).map((x, k) => at(h('span', { class: `pin pin-${x.kind}${x.done ? ' done' : ''}` }, h('i'), h('span', null, x.title)), { gridRow: String(slots[k] + 1) })), more > 0 && at(h('span', { class: 'pmore' }, `+${more} more`), { gridRow: String(SLOTS) }))), px({ width: B.cell }));
      });
      const bars = row.bars.map((b) => at(h('button', { type: 'button', tabindex: '-1', class: `bar c-${b.turn.plan.color}${b.first ? ' first' : ''}${b.last ? ' last' : ''}`, data: { turn: `${b.turn.plan.id}/${b.turn.on}` }, 'aria-label': `${b.turn.plan.title}, ${range(b.turn)}`, onclick: () => editEvent(b.turn.plan) }, h('span', null, b.turn.plan.title)),
        px({ left: B.label + (b.from - 1) * B.cell + (b.first ? 4 : 0), width: (b.to - b.from + 1) * B.cell - (b.first ? 4 : 0) - (b.last ? 3 : 0), top: 62 + b.lane * 20 })));
      return at(h('div', { class: 'yrow', role: 'group', 'aria-label': `${name} ${year}` },
        at(h('button', { type: 'button', class: 'mon', 'aria-label': `Zoom to ${name}`, onclick: () => showMonth(m) }, name.slice(0, 3)), px({ width: B.label - 6 })), cells, bars,
        at(h('button', { type: 'button', class: 'mnotes', 'aria-label': `Notes for ${name}${note ? `. ${note}` : ''}`, onclick: () => openMonthNotes(year, m) }, note ? h('p', null, note) : h('span', null, 'Notes')), px({ left: NOTES - B.pad, width: B.notes }))),
      px({ top: rowTop(m), left: B.pad, width: WIDTH - B.pad * 2, height: B.row }));
    });
    paper.replaceChildren(top, ...rows);
    if (active) paper.querySelector(`[data-day="${active}"]`)?.focus({ preventScroll: true });
  }
  // The grid is one stop for the Tab key; the arrows move inside it.
  paper.addEventListener('keydown', (e) => {
    const day = e.target.dataset.day, by = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (!day || !by) return;
    e.preventDefault();
    const m = Math.min(12, Math.max(1, Number(day.slice(5, 7)) + by[0])), n = monthCells(year, m).filter(Boolean).length;
    focusDay = `${year}-${pad(m)}-${pad(Math.min(n, Math.max(1, Number(day.slice(8)) + by[1])))}`;
    e.target.tabIndex = -1;
    const to = paper.querySelector(`[data-day="${focusDay}"]`);
    to.tabIndex = 0;
    to.focus({ preventScroll: true });
    view.reveal({ ...cellAt(focusDay), w: B.cell, h: B.row });
  });
  function showMonth(m) {
    const t = today(), d = t.startsWith(`${year}-${pad(m)}`) ? Math.max(1, Number(t.slice(8)) - 1) : 1;
    view.show({ x: B.pad, y: rowTop(m), w: WIDTH - B.pad * 2, h: B.row }, d > 1 ? GRID + (d - 1) * B.cell : B.pad);
  }
  function openDay(day) {
    if (tool === 'plan') { newEvent(day); return; }
    if (tool === 'note') { const c = cellAt(day); placeNote(c.x + B.cell / 2, c.y + B.row / 2); return; }
    sheet(new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }), (close) => {
      const body = h('div', { class: 'stack' });
      redrawDay = () => {
        const off = holidayOn(day), own = eventFinder()(day), tasks = app.tasks().filter((t) => t.due === day), ends = app.projects().filter((p) => p.due === day);
        body.replaceChildren(...[
          off && h('p', { class: `offday ${off.kind}` }, h('strong', null, off.name), h('small', null, HOLIDAY_KIND[off.kind])),
          own.length > 0 && h('ul', { class: 'list' }, own.map((t) => eventRow(t, () => { close(); editEvent(t.plan); }))),
          ends.length > 0 && h('ul', { class: 'list' }, ends.map((p) => h('li', { class: 'row' }, h('a', { class: 'rowmain', href: `#/c/${p.id}`, onclick: close }, h('span', { class: 'rowtitle' }, h('span', { class: 'swatch projects' }), p.title), h('span', { class: 'meta' }, 'Project deadline'))))),
          tasks.length > 0 && app.taskList(tasks),
          !off && !own.length && !tasks.length && !ends.length && h('p', { class: 'hint' }, 'Nothing on this day.'),
        ].filter(Boolean));
      };
      redrawDay();
      return h('div', { class: 'stack' }, body, app.addForm(`plday${day}`, 'Add a task on this day', (text) => { const t = readTask(text, today(), clock()); put('task', { id: crypto.randomUUID(), title: t.title, due: t.due || day, parentId: null, done: false, ...(t.at && { remind: t.at }), ...(t.repeat && { repeat: t.repeat }), ...(t.top && { top: today() }) }); }),
        h('button', { type: 'button', class: 'btn primary wide', onclick: () => { close(); newEvent(day); } }, icon('plus'), 'Add an event'));
    }, { onclose: () => { redrawDay = null; } });
  }
  function placeNote(x, y) { choose('move'); editNote({ id: crypto.randomUUID(), year, ink: 'note', color: paperColor, text: '', ...noteAt(x, y) }); }

  /* pan, zoom and the tools */
  let view = null;
  view = new Board(frame, board, { w: WIDTH, h: HEIGHT }, (z) => { zoomText.textContent = `${Math.round(z * 100)}%`; });
  view.tapMany = (n) => { if (tool !== 'draw' || n > 3) return false; step(n === 2); return true; };
  view.tap = (p) => { if (tool === 'draw' || tool === 'erase') return true; if (tool !== 'note') return false; placeNote(p.x, p.y); return true; };
  const shade = (g) => ghost.replaceChildren(...(g ? MONTHS.map((_, i) => {
    const n = monthCells(year, i + 1).filter(Boolean).length, a = `${year}-${pad(i + 1)}-`;
    if (g.start > `${a}${n}` || g.end < `${a}01`) return null;
    const from = g.start > `${a}01` ? Number(g.start.slice(8)) : 1, to = g.end < `${a}${n}` ? Number(g.end.slice(8)) : n;
    return at(h('i', { class: `shade c-${g.color}` }), px({ left: GRID + (from - 1) * B.cell, width: (to - from + 1) * B.cell, top: rowTop(i + 1), height: B.row }));
  }).filter(Boolean) : []));

  const drawStroke = () => {
    const { z } = view.view, w = penWidth(z), pts = [], path = svg('path', { class: `k-${pen}`, 'stroke-width': w });
    let due = 0;
    const show = () => { due = 0; path.setAttribute('d', trail(pts)); };
    return { now: true, start: () => wet.append(path),
      move: (x, y) => { const [a, b] = onBoard(x, y), n = pts.length; if (n && Math.hypot(a - pts[n - 2], b - pts[n - 1]) < 0.7 / z) return; pts.push(a, b); due ||= requestAnimationFrame(show); },
      cancel: () => { cancelAnimationFrame(due); path.remove(); },
      drop: () => { cancelAnimationFrame(due); put('ink', { id: crypto.randomUUID(), year, ink: 'pen', color: pen, w, pts: thin(pts, 0.4 / z) }); path.remove(); } };
  };
  const eraseAlong = (start) => {
    const reach = 10 / view.view.z, hit = new Map(), shownAs = (k, v) => { const x = board.querySelector(`[data-ink="${CSS.escape(k.id)}"]`); if (x) x.style.visibility = v; };
    let last = start;
    const check = (x, y) => { for (const k of inks) if (!hit.has(k.id) && touches(k, x, y, reach)) { hit.set(k.id, k); shownAs(k, 'hidden'); } };
    return { now: true,
      move: (x, y) => { const n = Math.max(1, Math.ceil(Math.hypot(x - last.x, y - last.y) / reach)); for (let i = 1; i <= n; i++) check(last.x + ((x - last.x) * i) / n, last.y + ((y - last.y) * i) / n); last = { x, y }; },
      cancel: () => hit.forEach((k) => shownAs(k, '')), drop: () => commit([...hit.keys()].map((id) => ({ kind: 'ink', id }))) };
  };
  const resizeNote = (note, box, start) => {
    const old = sizeOf(note), show = (s) => Object.assign(box.style, px({ width: s.w, height: s.h })), rest = () => box.classList.remove('up');
    let to = old;
    return { start: () => box.classList.add('up'), move: (x, y) => { to = noteSize(note, old.w + x - start.x, old.h + y - start.y); show(to); }, cancel: () => { show(old); rest(); }, drop: () => { rest(); put('ink', { ...note, size: to }); } };
  };
  const moveNote = (note, box, start, touch) => {
    const s = sizeOf(note), rest = () => { box.style.translate = ''; box.classList.remove('up'); };
    let to = { x: note.x, y: note.y };
    return { hold: touch, start: () => box.classList.add('up'), move: (x, y) => { to = noteAt(note.x + x - start.x + s.w / 2, note.y + y - start.y + s.h / 2, s); box.style.translate = `${to.x - note.x}px ${to.y - note.y}px`; }, cancel: rest, drop: () => { rest(); put('ink', { ...note, ...to }); } };
  };
  const moveEvent = (t, start, touch) => {
    const from = dayAt(year, start.x, start.y);
    let to = from;
    const show = () => shade({ ...shift(t, daysBetween(from, to)), color: t.plan.color });
    return { hold: touch, start: show, move: (x, y) => { const n = dayAt(year, x, y); if (n !== to) { to = n; show(); } }, cancel: () => shade(), drop: () => {
      shade();
      const by = daysBetween(from, to);
      if (!by) return;
      put('event', bare(moved(t, by)));
      toast(`Moved to ${range(shift(t, by))}${t.plan.yearly ? ', in every year' : ''}`, { label: 'Undo', run: () => step(true) });
    } };
  };
  const planDays = (start) => {
    const from = dayAt(year, start.x, start.y);
    let to = from;
    const both = () => (from <= to ? { start: from, end: to } : { start: to, end: from }), show = () => shade({ ...both(), color: eventColor });
    return { start: show, move: (x, y) => { const n = dayAt(year, x, y); if (n !== to) { to = n; show(); } }, cancel: () => shade(), drop: () => { shade(); const r = both(); newEvent(r.start, r.end); } };
  };
  view.pick = (p, on, touch, stylus) => {
    if (stylus) byPen = true;
    else if (touch && byPen && (tool === 'draw' || tool === 'erase')) return undefined; // with a pen in use, fingers only move the board
    if (tool === 'draw') return drawStroke();
    if (tool === 'erase') return eraseAlong(p);
    if (tool === 'plan') return on.closest('.yrow') ? planDays(p) : undefined;
    if (tool !== 'move') return undefined;
    const box = on.closest('.sticky'), note = box && store.get(box.dataset.ink);
    if (note) return on.closest('.grip') ? resizeNote(note, box, p) : moveNote(note, box, p, touch);
    const id = on.closest('.bar')?.dataset.turn, t = id && list.find((x) => `${x.plan.id}/${x.on}` === id);
    return t ? moveEvent(t, p, touch) : undefined;
  };
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]') || e.target.closest?.('input, textarea, select')) return;
    const k = e.key.toLowerCase(), mod = e.metaKey || e.ctrlKey;
    if (mod && !e.altKey && (k === 'z' || k === 'y')) { e.preventDefault(); step(k === 'z' && !e.shiftKey); return; }
    if (mod || e.altKey) return;
    const act = { escape: () => tool !== 'move' && choose('move'), '+': () => view.zoom(1.4), '=': () => view.zoom(1.4), '-': () => view.zoom(1 / 1.4), 0: () => view.fit() }[k];
    if (act) { e.preventDefault(); act(); }
  }, { signal: stop.signal });

  draw();
  return { update: draw, close: () => { clearTimeout(waiting); stop.abort(); view.close(); history = null; } };
}
