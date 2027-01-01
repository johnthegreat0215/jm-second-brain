// Draws the app icons (no dependencies): node tools/make-icons.mjs
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync } from 'node:fs';
const INK = [22, 32, 58], WHITE = [240, 244, 250], YELLOW = [255, 224, 71];
// Lines of a note, one highlighted: x, y, w, h, radius on a 100-unit grid
const shapes = [[27, 29, 46, 7, 3.5, WHITE], [20, 42, 60, 17, 4, YELLOW], [27, 47, 46, 7, 3.5, INK], [27, 65, 30, 7, 3.5, WHITE]];
const inside = (px, py, [x, y, w, h, r]) => {
  const dx = Math.max(x + r - px, 0, px - (x + w - r)), dy = Math.max(y + r - py, 0, py - (y + h - r));
  return dx * dx + dy * dy <= r * r;
};
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};
for (const n of [180, 192, 512]) {
  const S = 4, raw = Buffer.alloc(n * (n * 3 + 1));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const sum = [0, 0, 0];
    for (let i = 0; i < S * S; i++) {
      const px = ((x + (i % S + .5) / S) / n) * 100, py = ((y + (Math.floor(i / S) + .5) / S) / n) * 100;
      const c = shapes.findLast((s) => inside(px, py, s))?.[5] ?? INK;
      c.forEach((v, k) => { sum[k] += v; });
    }
    sum.forEach((v, k) => { raw[y * (n * 3 + 1) + 1 + x * 3 + k] = Math.round(v / (S * S)); });
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(n); head.writeUInt32BE(n, 4); head[8] = 8; head[9] = 2;
  writeFileSync(new URL(`../icons/icon-${n}.png`, import.meta.url), Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
