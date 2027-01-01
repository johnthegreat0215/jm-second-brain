// The maths behind scanning: find the page in a photo, flatten it, clean it, and write a PDF.
// Pictures are {data, w, h} with 4 bytes a pixel. Corners run clockwise from top left, as shares (0 to 1) of the photo.

export const WHOLE = [[0, 0], [1, 0], [1, 1], [0, 1]];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const light = (d, i) => d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;

const quadArea = (q) => Math.abs(q.reduce((s, [x, y], i) => { const [a, b] = q[(i + 1) % 4]; return s + x * b - a * y; }, 0)) / 2;
// All four turns go the same way: no crossed or folded shape.
export const usable = (q) => q.every((p, i) => {
  const a = q[(i + 1) % 4], b = q[(i + 2) % 4];
  return (a[0] - p[0]) * (b[1] - a[1]) - (a[1] - p[1]) * (b[0] - a[0]) > 0.0005;
}) && quadArea(q) > 0.01;

// Looks for the biggest bright shape. Returns its corners, or null when there is no clear page. Give it a small picture.
export function findPage({ data, w, h }) {
  const n = w * h, raw = new Float32Array(n), grey = new Uint8Array(n), hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) raw[i] = light(data, i * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { // a light blur, so texture and print matter less
    let s = 0, c = 0;
    for (let v = Math.max(0, y - 2); v <= Math.min(h - 1, y + 2); v++) for (let u = Math.max(0, x - 2); u <= Math.min(w - 1, x + 2); u++) { s += raw[v * w + u]; c++; }
    hist[(grey[y * w + x] = (s / c) | 0)]++;
  }
  // Otsu: the level that best splits dark from bright.
  let total = 0, below = 0, count = 0, best = 0, level = 0, gap = 0;
  for (let i = 0; i < 256; i++) total += i * hist[i];
  for (let i = 0; i < 255; i++) {
    count += hist[i]; below += i * hist[i];
    if (!count || count === n) continue;
    const diff = (total - below) / (n - count) - below / count, score = count * (n - count) * diff * diff;
    if (score > best) { best = score; level = i; gap = diff; }
  }
  if (gap < 35) return null;
  const seen = new Uint8Array(n), stack = new Int32Array(n);
  let top = null;
  for (let s = 0; s < n; s++) {
    if (seen[s] || grey[s] <= level) continue;
    let len = 1, size = 0;
    const c = { tl: [Infinity], tr: [-Infinity], br: [-Infinity], bl: [Infinity], left: new Int32Array(h).fill(w), right: new Int32Array(h).fill(-1) };
    stack[0] = s; seen[s] = 1;
    while (len) {
      const p = stack[--len], x = p % w, y = (p - x) / w;
      size++;
      if (x + y < c.tl[0]) c.tl = [x + y, x, y];
      if (x - y > c.tr[0]) c.tr = [x - y, x + 1, y];
      if (x + y > c.br[0]) c.br = [x + y, x + 1, y + 1];
      if (x - y < c.bl[0]) c.bl = [x - y, x, y + 1];
      c.left[y] = Math.min(c.left[y], x); c.right[y] = Math.max(c.right[y], x);
      for (const q of [x > 0 && p - 1, x < w - 1 && p + 1, y > 0 && p - w, y < h - 1 && p + w]) if (q !== false && !seen[q] && grey[q] > level) { seen[q] = 1; stack[len++] = q; }
    }
    if (!top || size > top.size) top = { ...c, size };
  }
  const quad = [top.tl, top.tr, top.br, top.bl].map(([, x, y]) => [x / w, y / h]);
  const filled = top.left.reduce((s, l, y) => s + Math.max(0, top.right[y] - l + 1), 0) / n, area = quadArea(quad);
  if (area < 0.12 || area > 0.97 || filled / area < 0.85 || filled / area > 1.15 || !usable(quad)) return null;
  const cx = quad.reduce((s, p) => s + p[0], 0) / 4, cy = quad.reduce((s, p) => s + p[1], 0) / 4;
  return quad.map(([x, y]) => [x + (cx - x) * 0.008, y + (cy - y) * 0.008]); // a hair inside, so no table shows
}

// Width over height of the real page. A page photographed at an angle looks shorter than it is, so this works back
// through the camera (Zhang and He's whiteboard method), taking the focal length of a usual phone camera.
export function shapeOf(corners, w, h) {
  const f = 0.62 * Math.hypot(w, h), [tl, tr, br, bl] = corners.map(([x, y]) => [((x - 0.5) * w) / f, ((y - 0.5) * h) / f, 1]);
  const mix = (a, b, c) => (a[1] * b[2] - a[2] * b[1]) * c[0] + (a[2] * b[0] - a[0] * b[2]) * c[1] + (a[0] * b[1] - a[1] * b[0]) * c[2];
  const edge = (p, k) => Math.hypot(...p.map((v, i) => k * v - tl[i]));
  return edge(tr, mix(tl, br, bl) / mix(tr, br, bl)) / edge(bl, mix(tl, br, tr) / mix(bl, br, tr));
}
const PAPERS = [[595.28, 841.89], [612, 792], [612, 936]]; // A4, Letter, Folio (long bond)
// Pixel size for the flat page, and its size on paper in points. Pages close to a usual paper size become exactly that.
export function paper(corners, w, h, longest = 2200) {
  const side = (a, b) => Math.hypot((corners[a][0] - corners[b][0]) * w, (corners[a][1] - corners[b][1]) * h);
  const across = Math.max(side(0, 1), side(3, 2), 1), down = Math.max(side(0, 3), side(1, 2), 1);
  const shape = shapeOf(corners, w, h), wide = shape > 0 && Number.isFinite(shape) ? shape : across / down, tall = wide <= 1, real = tall ? 1 / wide : wide;
  const known = PAPERS.map(([s, l]) => ({ s, l, off: Math.abs(real / (l / s) - 1) })).sort((a, b) => a.off - b.off)[0];
  const [s, l] = known.off < 0.045 ? [known.s, known.l] : [841.89 / real, 841.89];
  const long = Math.round(Math.min(longest, Math.max(across, down))), short = Math.max(1, Math.round((long * s) / l));
  return tall ? { w: short, h: long, pw: s, ph: l } : { w: long, h: short, pw: l, ph: s };
}

// Maps a flat page onto the four corners; returns (u, v) from 0 to 1 -> [x, y] in the photo.
export function mapping([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const ax = x1 - x2, ay = y1 - y2, bx = x3 - x2, by = y3 - y2, cx = x0 - x1 + x2 - x3, cy = y0 - y1 + y2 - y3, den = ax * by - bx * ay;
  const g = (cx * by - bx * cy) / den, k = (ax * cy - cx * ay) / den;
  return { a: x1 - x0 + g * x1, b: x3 - x0 + k * x3, c: x0, d: y1 - y0 + g * y1, e: y3 - y0 + k * y3, f: y0, g, k };
}
export function flatten(src, corners, w, h) {
  const m = mapping(corners.map(([x, y]) => [x * src.w, y * src.h])), from = src.data, sw = src.w, out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
    const u = (x + 0.5) / w, v = (y + 0.5) / h, z = m.g * u + m.k * v + 1;
    const px = clamp((m.a * u + m.b * v + m.c) / z - 0.5, 0, sw - 1.001), py = clamp((m.d * u + m.e * v + m.f) / z - 0.5, 0, src.h - 1.001);
    const ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy, i = (iy * sw + ix) * 4, j = i + sw * 4;
    for (let c = 0; c < 3; c++) out[o + c] = (from[i + c] * (1 - fx) + from[i + 4 + c] * fx) * (1 - fy) + (from[j + c] * (1 - fx) + from[j + 4 + c] * fx) * fy;
    out[o + 3] = 255;
  }
  return { data: out, w, h };
}

// Evens out shadows by comparing each pixel with the paper around it. look: 'clean' keeps colour, 'bw' is black on white.
export function clean(img, look) {
  if (look === 'photo') return img;
  const { data, w, h } = img, size = Math.max(8, Math.round(Math.max(w, h) / 48)), gw = Math.ceil(w / size), gh = Math.ceil(h / size);
  let paperAt = new Float32Array(gw * gh * 3);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) { // the brighter part of each block is the paper
    const px = [];
    for (let y = gy * size; y < Math.min(h, (gy + 1) * size); y += 3) for (let x = gx * size; x < Math.min(w, (gx + 1) * size); x += 3) px.push((y * w + x) * 4);
    px.sort((a, b) => light(data, b) - light(data, a));
    const some = px.slice(0, Math.max(1, px.length >> 2));
    for (let c = 0; c < 3; c++) paperAt[(gy * gw + gx) * 3 + c] = some.reduce((s, i) => s + data[i + c], 0) / some.length;
  }
  const around = (from, pick) => {
    const to = new Float32Array(from.length);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) for (let c = 0; c < 3; c++) {
      const near = [];
      for (let v = Math.max(0, y - 1); v <= Math.min(gh - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(gw - 1, x + 1); u++) near.push(from[(v * gw + u) * 3 + c]);
      to[(y * gw + x) * 3 + c] = pick(near);
    }
    return to;
  };
  paperAt = around(around(paperAt, (a) => Math.max(...a)), (a) => a.reduce((s, v) => s + v, 0) / a.length);
  const lo = look === 'bw' ? 95 : 25, span = (look === 'bw' ? 205 : 232) - lo, v = [0, 0, 0];
  for (let y = 0, o = 0; y < h; y++) {
    const gy = clamp((y + 0.5) / size - 0.5, 0, gh - 1), y0 = gy | 0, y1 = Math.min(gh - 1, y0 + 1), fy = gy - y0;
    for (let x = 0; x < w; x++, o += 4) {
      const gx = clamp((x + 0.5) / size - 0.5, 0, gw - 1), x0 = gx | 0, x1 = Math.min(gw - 1, x0 + 1), fx = gx - x0;
      for (let c = 0; c < 3; c++) {
        const at = (r, q) => paperAt[(r * gw + q) * 3 + c];
        const bg = (at(y0, x0) * (1 - fx) + at(y0, x1) * fx) * (1 - fy) + (at(y1, x0) * (1 - fx) + at(y1, x1) * fx) * fy;
        v[c] = data[o + c] * Math.min(3, 245 / Math.max(1, bg)); // the limit keeps dark pictures dark
      }
      if (look === 'bw') v[0] = v[1] = v[2] = v[0] * 0.299 + v[1] * 0.587 + v[2] * 0.114;
      for (let c = 0; c < 3; c++) data[o + c] = ((v[c] - lo) * 255) / span;
    }
  }
  return img;
}

// A plain PDF: one JPEG filling each page. pages: [{jpeg: Uint8Array, w, h, pw, ph}]
export function makePdf(pages, title, when = new Date()) {
  const parts = [], offsets = [], enc = new TextEncoder();
  let at = 0;
  const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); at += b.length; };
  const obj = (n, head, stream) => {
    offsets[n] = at;
    put(`${n} 0 obj\n${head}\n`);
    if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); }
    put('endobj\n');
  };
  const num = (v) => String(Math.round(v * 100) / 100), stamp = when.toISOString().replace(/\D/g, '').slice(0, 14);
  const hex = [...`\ufeff${title}`.split('')].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('');
  put('%PDF-1.4\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`);
  obj(3, `<< /Title <${hex}> /Producer (JM Second Brain) /CreationDate (D:${stamp}Z) >>`);
  pages.forEach((p, i) => {
    const n = 4 + i * 3, draw = enc.encode(`q ${num(p.pw)} 0 0 ${num(p.ph)} 0 0 cm /P Do Q`);
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(p.pw)} ${num(p.ph)}] /Resources << /XObject << /P ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, `<< /Length ${draw.length} >>`, draw);
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
  });
  const xref = at;
  put(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  put(`trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(at);
  let pos = 0;
  parts.forEach((b) => { out.set(b, pos); pos += b.length; });
  return out;
}
