import test from 'node:test';
import assert from 'node:assert/strict';
import { WHOLE, clean, findPage, flatten, makePdf, mapping, paper, shapeOf, usable } from '../js/scan-page.js';

const picture = (w, h, at) => { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = at(x / w, y / h); data.set([...(Array.isArray(v) ? v : [v, v, v]), 255], (y * w + x) * 4); } return { data, w, h }; };
const inside = (q, x, y) => q.every((p, i) => { const b = q[(i + 1) % 4]; return (b[0] - p[0]) * (y - p[1]) - (b[1] - p[1]) * (x - p[0]) >= 0; });
const PAGE = [[0.2, 0.15], [0.78, 0.1], [0.88, 0.9], [0.1, 0.85]];

test('a tilted page is found on a darker table, print and shadow included', () => {
  const img = picture(240, 320, (x, y) => (inside(PAGE, x, y) ? ((y * 40 | 0) % 3 === 0 && x > 0.3 && x < 0.7 ? 60 : 235 - x * 50) : 70 + ((x * 97 + y * 31) % 1) * 25));
  const q = findPage(img);
  assert.ok(q);
  q.forEach((p, i) => assert.ok(Math.hypot(p[0] - PAGE[i][0], p[1] - PAGE[i][1]) < 0.025, `${i}: ${p}`));
});
test('no clear page gives null instead of a wrong guess', () => {
  assert.equal(findPage(picture(200, 200, () => 200)), null);
  assert.equal(findPage(picture(200, 200, (x, y) => (Math.hypot(x - 0.5, y - 0.5) < 0.15 ? 240 : 40))), null);
  assert.equal(findPage(picture(200, 200, (x, y) => (x < 0.5 && y < 0.5) || (x < 0.16) || (y < 0.16) ? 240 : 30)), null);
});
test('flattening lands each corner in its place', () => {
  const m = mapping(PAGE), at = (u, v) => { const z = m.g * u + m.k * v + 1; return [(m.a * u + m.b * v + m.c) / z, (m.d * u + m.e * v + m.f) / z]; };
  WHOLE.forEach(([u, v], i) => at(u, v).forEach((n, k) => assert.ok(Math.abs(n - PAGE[i][k]) < 1e-9)));
  const flat = flatten(picture(200, 200, (x) => (x < 0.5 ? 10 : 240)), WHOLE, 100, 100);
  assert.equal(flat.data[(50 * 100 + 20) * 4], 10); assert.equal(flat.data[(50 * 100 + 80) * 4], 240);
});
test('the true page shape survives an angled photo', () => {
  const W = 3000, H = 4000, f = 0.62 * 5000;
  for (const [name, pw, ph] of [['A4', 210, 297], ['Letter', 216, 279], ['Folio', 216, 330], ['sideways A4', 297, 210]]) for (const [tilt, turn] of [[0, 0], [25, 10], [-35, -15], [10, 30]]) {
    const a = (tilt * Math.PI) / 180, b = (turn * Math.PI) / 180;
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => {
      const X = (x * pw) / 2, Y = (y * ph) / 2, x1 = X * Math.cos(b) - Y * Math.sin(b), y1 = X * Math.sin(b) + Y * Math.cos(b), z = 420 + y1 * Math.sin(a);
      return [(f * x1) / z / W + 0.5, (f * y1 * Math.cos(a)) / z / H + 0.5];
    });
    assert.ok(Math.abs(shapeOf(q, W, H) / (pw / ph) - 1) < 1e-6, `${name} ${tilt} ${turn}: ${shapeOf(q, W, H)}`);
  }
});
test('paper sizes: A4, Letter, sideways and receipts', () => {
  assert.deepEqual([paper(WHOLE, 1000, 1400).pw, paper(WHOLE, 1000, 1300).pw], [595.28, 612]);
  assert.equal(paper(WHOLE, 1400, 1000).pw, 841.89);
  assert.equal(paper(WHOLE, 3000, 4200).h, 2200);
  const r = paper(WHOLE, 500, 2000); assert.ok(Math.abs(r.ph / r.pw - 4) < 0.01);
});
test('cleaning whitens shaded paper, keeps ink dark and colour coloured', () => {
  const ink = (x, y) => (y * 30 | 0) % 4 === 1 && (x * 60 | 0) % 2 === 0;
  const make = () => picture(300, 400, (x, y) => { const s = 1 - x * 0.5; return ink(x, y) ? (y > 0.5 ? [200 * s, 30 * s, 30 * s] : [30 * s, 30 * s, 30 * s]) : [240 * s, 232 * s, 210 * s]; });
  const at = (img, x, y) => [...img.data.slice((Math.floor(y * 400) * 300 + Math.floor(x * 300)) * 4, (Math.floor(y * 400) * 300 + Math.floor(x * 300)) * 4 + 3)];
  for (const look of ['clean', 'bw']) { const img = clean(make(), look); for (const x of [0.03, 0.5, 0.95]) assert.ok(Math.min(...at(img, x, 0.01)) > 240, `${look} ${x} ${at(img, x, 0.01)}`); }
  const c = at(clean(make(), 'clean'), 0.842, 0.58); assert.ok(c[0] > 150 && c[1] < 60, String(c));
});
test('crossed corners are refused', () => { assert.ok(usable(WHOLE)); assert.ok(!usable([[0, 0], [1, 1], [1, 0], [0, 1]])); assert.ok(!usable([[0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]])); });
test('the PDF index points at every object', () => {
  const pdf = makePdf([1, 2].map(() => ({ jpeg: new Uint8Array([255, 216, 255, 217]), w: 1, h: 1, pw: 595.28, ph: 841.89 })), 'Résumé (1)');
  const s = Buffer.from(pdf).toString('latin1'), at = Number(s.match(/startxref\n(\d+)/)[1]);
  assert.ok(s.slice(at).startsWith('xref\n0 10\n'));
  [...s.slice(at).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) => assert.ok(s.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)));
  assert.match(s, /\/Count 2 /);
});
