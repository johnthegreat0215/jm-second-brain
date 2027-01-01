// Carried over from the Beaverks year planner.
import { lastDate } from './days.js';

/** The year planner's board, in board units (1 unit is 1 pixel at 100%). Drawings are kept in these units, so these sizes must not change. */
export const B = { pad: 40, label: 150, cell: 92, row: 150, gap: 8, notes: 420, head: 460 };
export const GRID = B.pad + B.label, NOTES = GRID + 31 * B.cell + B.gap;
export const WIDTH = NOTES + B.notes + B.pad, HEIGHT = B.pad * 2 + B.head + 12 * (B.row + B.gap) - B.gap;
export const rowTop = (month) => B.pad + B.head + (month - 1) * (B.row + B.gap);
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const FIRST = 1900, LAST = 2199;
const pad = (n) => String(n).padStart(2, '0');

/** Cells 1 to 31. A date the month doesn't have is empty. */
export const monthCells = (year, month) => {
  const n = lastDate(year, month), first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return Array.from({ length: 31 }, (_, i) => (i < n ? { day: `${year}-${pad(month)}-${pad(i + 1)}`, date: i + 1, week: (first + i) % 7 } : undefined));
};
/** In December people plan the year ahead. */
export const openingYear = (now, last) => (last && last >= FIRST && last <= LAST ? last : Number(now.slice(0, 4)) + (now.slice(5, 7) === '12' ? 1 : 0));
export const cellAt = (day) => ({ x: GRID + (Number(day.slice(8)) - 1) * B.cell, y: rowTop(Number(day.slice(5, 7))) });
