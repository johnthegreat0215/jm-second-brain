// Dates in plain words, and tasks that come back. No DOM, no storage. Covered by tests/when.test.mjs.
// A repeat is {every, unit: 'day'|'week'|'month'|'year', days?: weekdays (0 = Sunday), day?: day of the month}.
import { addDays, dayKey, parseDay } from './logic.js';

export const UNITS = ['day', 'week', 'month', 'year'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const weekday = (key) => parseDay(key).getDay();
const gap = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 864e5);
const monday = (key) => addDays(key, -((weekday(key) + 6) % 7));
// The same day some months on; the 31st becomes the last day of a shorter month.
export function addMonths(key, n, day = Number(key.slice(8))) {
  const [y, m] = key.split('-').map(Number), last = new Date(y, m + n, 0, 12).getDate();
  return dayKey(new Date(y, m - 1 + n, Math.min(day, last), 12));
}

/* ---------- repeating ---------- */
// Repeats can come from another device or a backup, so they are checked before use.
export function cleanRepeat(r) {
  if (!r || !UNITS.includes(r.unit)) return null;
  const every = Math.min(99, Math.max(1, Math.round(Number(r.every)) || 1)), out = { every, unit: r.unit };
  if (r.unit === 'week' && Array.isArray(r.days)) { const days = [...new Set(r.days.filter((d) => Number.isInteger(d) && d >= 0 && d < 7))].sort(); if (days.length) out.days = days; }
  if ((r.unit === 'month' || r.unit === 'year') && r.day >= 1 && r.day <= 31) out.day = Math.round(r.day);
  return out;
}
// The first turn after `due` that isn't already past, so a missed week doesn't pile up.
export function nextDue(raw, due, today) {
  const r = cleanRepeat(raw);
  if (!r) return null;
  if (r.unit === 'day') {
    const behind = Math.max(0, gap(due, today));
    return addDays(due, Math.max(1, Math.ceil(behind / r.every)) * r.every);
  }
  if (r.unit === 'week') {
    const days = r.days || [weekday(due)], start = monday(due);
    for (let d = addDays(due, 1); ; d = addDays(d, 1)) if (d >= today && days.includes(weekday(d)) && Math.floor(gap(start, d) / 7) % r.every === 0) return d;
  }
  const step = r.every * (r.unit === 'year' ? 12 : 1);
  for (let n = 1; ; n++) { const d = addMonths(due, n * step, r.day); if (d >= today) return d; }
}
// The first day a new repeat falls on, from a given day on.
export function firstDue(raw, from) {
  const r = cleanRepeat(raw);
  if (!r?.days) return from;
  let d = from;
  while (!r.days.includes(weekday(d))) d = addDays(d, 1);
  return d;
}
export function repeatLabel(raw) {
  const r = cleanRepeat(raw);
  if (!r) return '';
  if (r.days?.join() === '1,2,3,4,5' && r.every === 1) return 'Every weekday';
  const base = r.every === 1 ? `Every ${r.unit}` : `Every ${r.every} ${r.unit}s`;
  return r.days ? `${base}: ${[1, 2, 3, 4, 5, 6, 0].filter((d) => r.days.includes(d)).map((d) => DAYS[d][0].toUpperCase() + DAYS[d].slice(1, 3)).join(', ')}` : base;
}
// Everything that changes when a task is ticked or unticked, as whole records ready to save.
// The next turn's id comes from the task's own id, so two devices ticking it make one copy, not two.
export function tickEdits(t, done, today, get, now = Date.now()) {
  const edits = [{ id: t.id, kind: 'task', now: { ...t, done, doneAt: done ? now : null } }];
  const r = cleanRepeat(t.repeat), root = t.series || t.id;
  if (!r) return edits;
  if (done) {
    const due = nextDue(r, t.due || today, today), id = `${root}~${due}`;
    const { year, line, top, next, deleted, ...rest } = t; // a place on the year list or in the top three stays behind
    if (!get(id)) edits.push({ id, kind: 'task', now: { ...rest, id, series: root, due, done: false, doneAt: null, createdAt: now, ...(t.steps && { steps: t.steps.map((s) => ({ ...s, done: false })) }) } });
    edits[0].now.next = id;
  } else {
    const made = t.next && get(t.next);
    if (made && !made.done) edits.push({ id: made.id, kind: 'task', now: null });
    edits[0].now.next = null;
  }
  return edits;
}

/* ---------- "pay rent friday" ---------- */
const short = (list, n) => list.map((w) => `${w}|${w.slice(0, n)}`).join('|');
const DAY = `${DAYS.join('|')}|tues|tue|thurs|thur|thu|fri`, DAY3 = `${DAY}|${DAYS.map((d) => d.slice(0, 3)).join('|')}`; // "sun" and "wed" alone are also plain words
const MONTH = `(?:${short(MONTHS, 3)}|sept)\\.?`, NUM = '\\d{1,2}|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve';
const number = (s) => ({ a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 })[s] ?? Number(s);
const dayOf = (s) => DAYS.findIndex((d) => d.startsWith(s.slice(0, 3)));
const monthOf = (s) => MONTHS.findIndex((m) => m.startsWith(s.slice(0, 3)));
const coming = (day, today) => addDays(today, (day - weekday(today) + 7) % 7 || 7);
function onDate(month, day, year, today) {
  const make = (y) => { const d = new Date(y, month, day, 12); return d.getMonth() === month && d.getDate() === day ? dayKey(d) : null; };
  if (year) return make(year);
  const y = Number(today.slice(0, 4)), d = make(y);
  return d && d >= today ? d : make(y + 1) || make(y + 2) || make(y + 3) || make(y + 4); // 29 February can be years away
}
// Each rule: what to look for, and what it means. They only count at the start or the end of the text.
const RULES = [
  [`every (${DAY3})s?((?:(?:, ?| and | & )(?:${DAY3})s?)*)`, (m) => ({ repeat: { every: 1, unit: 'week', days: [m[1], ...m[2].split(/, ?| and | & /).filter(Boolean)].map(dayOf) } })],
  ['every (?:weekday|workday)', () => ({ repeat: { every: 1, unit: 'week', days: [1, 2, 3, 4, 5] } })],
  ['every weekend', () => ({ repeat: { every: 1, unit: 'week', days: [6] } })],
  [`every (\\d{1,2})(?:st|nd|rd|th)(?: of the month)?`, (m, today) => { const d = Number(m[1]); if (d < 1 || d > 31) return null; const here = addMonths(today, 0, d); return { repeat: { every: 1, unit: 'month', day: d }, due: here >= today ? here : addMonths(today, 1, d) }; }],
  ['every other (day|week|month|year)', (m) => ({ repeat: { every: 2, unit: m[1] } })],
  [`every (?:(${NUM}) )?(day|week|month|year)s?`, (m) => ({ repeat: { every: m[1] ? number(m[1]) : 1, unit: m[2] } })],
  ['everyday', () => ({ repeat: { every: 1, unit: 'day' } })],
  ['(daily|weekly|monthly|yearly)', (m) => ({ repeat: { every: 1, unit: { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[m[1]] } }), 'end'],
  ['(?:by |due |for )?(today|tonight)', (m, today) => ({ due: today })],
  ['(?:by |due |for )?(tomorrow|tmrw|tmr)', (m, today) => ({ due: addDays(today, 1) })],
  ['(?:by |due |for )?next week', (m, today) => ({ due: addDays(today, 7) })],
  ['(?:by |due |for )?next month', (m, today) => ({ due: addMonths(today, 1) })],
  ['(?:by |due |for )?this weekend', (m, today) => ({ due: weekday(today) === 0 ? today : addDays(today, 6 - weekday(today)) })],
  [`(?:due )?in (${NUM}) (day|week|month|year)s?`, (m, today) => { const n = number(m[1]); return { due: m[2] === 'day' ? addDays(today, n) : m[2] === 'week' ? addDays(today, n * 7) : addMonths(today, m[2] === 'year' ? n * 12 : n) }; }],
  [`(?:by |due |on )?next (${DAY3})`, (m, today) => ({ due: addDays(monday(today), 7 + ((dayOf(m[1]) + 6) % 7)) })],
  [`(?:by |due |on )?this (${DAY3})`, (m, today) => ({ due: addDays(today, (dayOf(m[1]) - weekday(today) + 7) % 7) })],
  [`(?:by|due|on) (${DAY3})`, (m, today) => ({ due: coming(dayOf(m[1]), today) })],
  [`(${DAY})`, (m, today) => ({ due: coming(dayOf(m[1]), today) })],
  [`(?:by |due |on )?(${MONTH}) (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?`, (m, today) => ({ due: onDate(monthOf(m[1]), Number(m[2]), Number(m[3]), today) })],
  [`(?:by |due |on )?(?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${MONTH})(?:,? (\\d{4}))?`, (m, today) => ({ due: onDate(monthOf(m[2]), Number(m[1]), Number(m[3]), today) })],
  ['(?:at )?(\\d{1,2})(?::([0-5]\\d))? ?([ap])\\.?m\\.?', (m) => { const hh = Number(m[1]); return hh < 1 || hh > 12 ? null : { at: `${String((hh % 12) + (m[3] === 'p' ? 12 : 0)).padStart(2, '0')}:${m[2] || '00'}` }; }],
  ['at ([01]?\\d|2[0-3]):([0-5]\\d)', (m) => ({ at: `${m[1].padStart(2, '0')}:${m[2]}` })],
  ['(?:by |due |on )?(\\d{4})-(\\d{2})-(\\d{2})', (m, today) => ({ due: onDate(Number(m[2]) - 1, Number(m[3]), Number(m[1]), today) })],
].map(([src, read, where]) => ({ read, end: new RegExp(`(?:^|[\\s,(])${src}[\\s.!)]*$`, 'i'), start: where === 'end' ? null : new RegExp(`^${src}(?:\\s*[:,]\\s*|\\s+(?=\\S))`, 'i') }));

// Reads a date, a repeat and a closing "!" (top three) out of a task. Anything unclear stays in the title.
// `clock` is the time now, so "at 9am" typed at ten means tomorrow.
export function readTask(text, today, clock = '') {
  let title = text.trim(), due = null, repeat = null, top = false, at = null;
  const bang = title.match(/\s!+$/);
  if (bang) { top = true; title = title.slice(0, bang.index).trim(); }
  for (let round = 0; round < 3; round++) { // a repeat, a date and a time may all be there: "every month on jan 15"
    let hit = null;
    for (const { read, end, start } of RULES) for (const re of [end, start]) {
      const m = re && title.match(re);
      if (!m) continue;
      const got = read(m.map((s) => s?.toLowerCase()), today);
      if (!got || (!got.due && !got.repeat && !got.at) || (got.at && at) || (got.due && !got.repeat && due) || (got.repeat && repeat)) continue;
      const rest = (re === end ? title.slice(0, m.index) : title.slice(m[0].length)).replace(/[\s,(:-]+$/, '').trim();
      if (!/[\p{L}\p{N}]/u.test(rest)) continue; // nothing would be left to do
      if (!hit || m[0].trim().length > hit.size) hit = { ...got, rest, size: m[0].trim().length };
    }
    if (!hit) break;
    title = hit.rest; due = hit.due || due; repeat = hit.repeat || repeat; at = hit.at || at;
  }
  if (repeat) {
    due = firstDue(repeat, due || today);
    if (repeat.unit === 'month' || repeat.unit === 'year') repeat.day ??= Number(due.slice(8));
    repeat = cleanRepeat(repeat);
  }
  if (at && !due) due = at > clock ? today : addDays(today, 1);
  return { title, due, repeat, top, at };
}
