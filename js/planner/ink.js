// Carried over from the Beaverks year planner.
import { HEIGHT, WIDTH } from './grid.js';

/** Drawings and sticky notes on the year planner. Everything is kept in board units, so it stays where it was put at any zoom. */
export const PENS = [{ id: 'ink', name: 'Black' }, { id: 'blue', name: 'Blue' }, { id: 'red', name: 'Red' }, { id: 'green', name: 'Green' }, { id: 'orange', name: 'Orange' }];
export const PAPERS = [{ id: 'yellow', name: 'Yellow' }, { id: 'sky', name: 'Blue' }, { id: 'mint', name: 'Green' }, { id: 'rose', name: 'Rose' }];

export const NOTE = { w: 184, h: 150 }, NOTE_MIN = { w: 110, h: 80 }, NOTE_MAX = { w: 920, h: 700 };
export const SIZES = [{ name: 'Small', size: { w: 130, h: 96 } }, { name: 'Medium', size: NOTE }, { name: 'Large', size: { w: 368, h: 300 } }];
export const sizeOf = (k) => k.size ?? NOTE;
const r1 = (n) => Math.round(n * 10) / 10, keepIn = (n, max) => Math.min(max, Math.max(0, n));
/** As thick as a pen looks on the screen at this zoom, within reason. */
export const penWidth = (zoom) => r1(Math.min(24, Math.max(3, 3 / zoom)));
/** Where a note goes when its middle is put here: never over the edge of the board. */
export const noteAt = (x, y, s = NOTE) => ({ x: Math.round(keepIn(x - s.w / 2, WIDTH - s.w)), y: Math.round(keepIn(y - s.h / 2, HEIGHT - s.h)) });
/** A size that can be read, held and seen: the note's corner stays on the board. */
export const noteSize = (k, w, h) => ({ w: Math.round(Math.max(NOTE_MIN.w, Math.min(w, NOTE_MAX.w, WIDTH - k.x))), h: Math.round(Math.max(NOTE_MIN.h, Math.min(h, NOTE_MAX.h, HEIGHT - k.y))) });
const away = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, n = dx * dx + dy * dy, t = n ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / n)) : 0; return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
/** Leaves out the points that make no visible difference. Points are x, y, x, y. */
export const thin = (pts, slack) => {
  const n = pts.length / 2; if (n < 3) return pts.map(r1); const keep = new Uint8Array(n), todo = [[0, n - 1]]; keep[0] = keep[n - 1] = 1;
  while (todo.length) { const [a, b] = todo.pop(); let far = 0, at = 0; for (let i = a + 1; i < b; i++) { const k = away(pts[i * 2], pts[i * 2 + 1], pts[a * 2], pts[a * 2 + 1], pts[b * 2], pts[b * 2 + 1]); if (k > far) { far = k; at = i; } } if (far > slack) { keep[at] = 1; todo.push([a, at], [at, b]); } }
  return pts.filter((_, i) => keep[i >> 1]).map(r1);
};
export const onBoard = (x, y) => [keepIn(x, WIDTH), keepIn(y, HEIGHT)];
/** The line as an SVG path, rounded between points. One point is a dot. */
export const trail = (p) => {
  if (p.length < 4) return `M${p[0]} ${p[1]}h.01`; let s = `M${p[0]} ${p[1]}`;
  for (let i = 2; i < p.length - 2; i += 2) s += `Q${p[i]} ${p[i + 1]} ${r1((p[i] + p[i + 2]) / 2)} ${r1((p[i + 1] + p[i + 3]) / 2)}`; return `${s}L${p[p.length - 2]} ${p[p.length - 1]}`;
};
/** Does the eraser touch it? `reach` is how near counts, in board units. */
export const touches = (k, x, y, reach) => {
  if (k.ink === 'note') { const s = sizeOf(k); return x >= k.x && x <= k.x + s.w && y >= k.y && y <= k.y + s.h; } const p = k.pts, near = reach + k.w / 2; if (p.length < 4) return Math.hypot(x - p[0], y - p[1]) <= near;
  for (let i = 0; i < p.length - 2; i += 2) if (away(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= near) return true; return false;
};
const num = (n) => typeof n === 'number' && Number.isFinite(n);
export const isInk = (k) => typeof k.id === 'string' && Number.isInteger(k.year) && (k.ink === 'pen' ? PENS.some((c) => c.id === k.color) && num(k.w) && Array.isArray(k.pts) && k.pts.length >= 2 && k.pts.length % 2 === 0 && k.pts.every(num) : k.ink === 'note' && PAPERS.some((c) => c.id === k.color) && num(k.x) && num(k.y) && typeof k.text === 'string' && (k.size === undefined || (!!k.size && num(k.size.w) && num(k.size.h) && k.size.w > 0 && k.size.h > 0 && k.size.w <= NOTE_MAX.w && k.size.h <= NOTE_MAX.h)));
