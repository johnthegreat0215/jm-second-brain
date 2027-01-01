// Carried over from the Beaverks year planner.
import { dayAfter, daysBetween, lastDate } from './days.js';
import { B, GRID, monthCells, rowTop } from './grid.js';

/** Events on the year planner: which days they take in a year, and where their bars go. */
export const COLORS = [{ id: 'blue', name: 'Blue' }, { id: 'teal', name: 'Teal' }, { id: 'green', name: 'Green' }, { id: 'gold', name: 'Gold' }, { id: 'red', name: 'Red' }, { id: 'slate', name: 'Grey' }];
export const LINES = 8, /** Places for bars and dates in one day. */ SLOTS = 4;
const pad = (n) => String(n).padStart(2, '0'), yearOf = (d) => Number(d.slice(0, 4));
/** The same date some years on. Feb 29 falls on Feb 28 in a year without one. */
export const yearsOn = (d, n) => { const y = yearOf(d) + n, m = Number(d.slice(5, 7)); return `${y}-${pad(m)}-${pad(Math.min(Number(d.slice(8)), lastDate(y, m)))}`; };
/** One time an event happens. `on` is how many years after the first. */

/** Each time an event touches a year. A repeating one can touch it twice, when it runs over New Year. */
export const turns = (p, year) => {
  const from = `${year}-01-01`, to = `${year}-12-31`, base = yearOf(p.start), tries = p.yearly ? [year - 1 - base, year - base].filter((n) => n >= 0) : [0];
  return tries.map((on) => ({ plan: p, start: on ? yearsOn(p.start, on) : p.start, end: on ? yearsOn(p.end, on) : p.end, on })).filter((t) => t.start <= to && t.end >= from);
};
/** What is wrong with these dates, if anything. */
export const wrongDates = (start, end, yearly) => (end < start ? 'The last day is before the first day.' : yearly && end >= yearsOn(start, 1) ? 'An event that repeats every year has to be shorter than a year.' : '');
/** Moves one time it happens by some days. A repeating event moves in every year. */
export const moved = (t, by) => {
  if (!by) return t.plan; const start = yearsOn(dayAfter(t.start, by), -t.on);
  return { ...t.plan, start, end: t.plan.yearly ? dayAfter(start, daysBetween(t.start, t.end)) : dayAfter(t.end, by) };
};

/** Places a month's bars so that none covers another. `pins` says how many other dates a date has. */
export const layRow = (list, year, month, pins) => {
  const n = lastDate(year, month), head = `${year}-${pad(month)}-`, a = `${head}01`, z = `${head}${pad(n)}`, ends = [];
  let bars = list.filter((t) => t.start <= z && t.end >= a).sort((x, y) => (x.start !== y.start ? (x.start < y.start ? -1 : 1) : x.end !== y.end ? (x.end > y.end ? -1 : 1) : x.plan.made - y.plan.made)).map((turn) => {
    const first = turn.start >= a, last = turn.end <= z, from = first ? Number(turn.start.slice(8)) : 1, to = last ? Number(turn.end.slice(8)) : n; let lane = ends.findIndex((e) => e < from); if (lane < 0) lane = ends.length; ends[lane] = to; return { turn, from, to, lane, first, last };
  });
  const all = bars, on = (l, d) => l.filter((b) => b.from <= d && b.to >= d); bars = bars.filter((b) => b.lane < SLOTS);
  for (;;) {
    const days = new Map(); let cut = false;
    for (let d = 1; d <= n; d++) {
      const here = on(bars, d), count = pins(d), gone = on(all, d).length - here.length, free = Array.from({ length: SLOTS }, (_, i) => i).filter((i) => !here.some((b) => b.lane === i)); if (!count && !gone) continue;
      const tight = gone > 0 || count > free.length; if (tight && here.some((b) => b.lane === SLOTS - 1)) { bars = bars.filter((b) => !(b.lane === SLOTS - 1 && b.from <= d && b.to >= d)); cut = true; break; } // its place is needed for "+2 more"
      const slots = (tight ? free.filter((i) => i < SLOTS - 1) : free).slice(0, count); days.set(d, { slots, more: gone + count - slots.length });
    }
    if (!cut) return { bars, days };
  }
};
/** The day under a place on the board. Outside the grid it is the nearest one. */
export const dayAt = (year, x, y) => { const m = Math.min(12, Math.max(1, Math.floor((y - rowTop(1)) / (B.row + B.gap)) + 1)), n = monthCells(year, m).filter(Boolean).length; return `${year}-${pad(m)}-${pad(Math.min(n, Math.max(1, Math.floor((x - GRID) / B.cell) + 1)))}`; };

export const goalId = (year, i) => `goal-${year}-${i + 1}`, noteId = (year, month) => `note-${year}-${pad(month)}`;
export const lineOf = (l, id) => l.find((x) => x.id === id);
/** A year's to-dos on their lines. Two phones may fill the same line while offline: the later one takes the next free line, and none is lost. */
export const yearTodos = (tasks, year) => {
  const own = tasks.filter((t) => t.year === year).sort((a, b) => a.made - b.made || (a.id < b.id ? -1 : 1)), lines = Array(LINES).fill(undefined), rest = [];
  for (const t of own) if (t.line !== undefined && t.line >= 0 && t.line < LINES && !lines[t.line]) lines[t.line] = t; else rest.push(t);
  let more = 0; for (const t of rest) { const i = lines.findIndex((x) => !x); if (i < 0) more++; else lines[i] = t; } return { lines, more };
};
