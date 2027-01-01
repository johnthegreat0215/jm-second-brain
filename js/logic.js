// Pure functions: no DOM, no storage. Covered by tests/logic.test.mjs.

/* ---------- dates (always local calendar days, "YYYY-MM-DD") ---------- */
export function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function parseDay(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}
export function addDays(key, n) {
  const d = parseDay(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

/* ---------- habits ---------- */
// Counts completed scheduled days in a row. Today only counts once done; it never breaks a streak.
export function streak(days, doneDates, today) {
  if (!days?.length) return 0;
  let n = 0;
  for (let i = 0, day = today; i < 3660; i++, day = addDays(day, -1)) {
    if (!days.includes(parseDay(day).getDay())) continue;
    if (doneDates.has(day)) n++;
    else if (day !== today) break;
  }
  return n;
}

/* ---------- links ---------- */
export function safeUrl(s) {
  try {
    const u = new URL(String(s).trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch { return null; }
}
const DRIVE_TYPES = {
  document: 'Google Doc', spreadsheets: 'Google Sheet', presentation: 'Google Slides',
  forms: 'Google Form', folders: 'Drive folder', file: 'Drive file',
};
export function driveType(url) {
  const safe = safeUrl(url);
  if (!safe) return null;
  const u = new URL(safe);
  if (u.hostname !== 'drive.google.com' && u.hostname !== 'docs.google.com') return null;
  const hit = u.pathname.split('/').find((p) => Object.hasOwn(DRIVE_TYPES, p));
  return DRIVE_TYPES[hit] || 'Drive file';
}

/* ---------- capture ---------- */
export function splitIdea(text) {
  const lines = text.trim().split('\n');
  const first = lines[0].trim();
  // A long first line stays whole in the body, so nothing is cut off.
  if (first.length > 90) return { title: first.slice(0, 80).replace(/\s+\S*$/, '') + '…', body: text.trim() };
  return { title: first, body: lines.slice(1).join('\n').trim() };
}
export function splitLines(text) {
  return text.split('\n').map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
}

/* ---------- markdown (small subset) ---------- */
const INLINE = /\*\*(.+?)\*\*|==(.+?)==|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>]+)|\*([^*\s][^*]*?)\*|!\[([^\]]*)\]\(photo:([\w-]+)\)|\[\[([^[\]\n]+)\]\]|(^|[\s(])#(\p{L}[\p{L}\p{N}_-]*)/gu;
export function inline(text) {
  const out = [];
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push({ t: 'text', v: text.slice(at, m.index) });
    at = m.index + m[0].length;
    if (m[1]) out.push({ t: 'strong', kids: inline(m[1]) });
    else if (m[2]) out.push({ t: 'mark', kids: inline(m[2]) });
    else if (m[3]) out.push({ t: 'code', kids: [{ t: 'text', v: m[3] }] });
    else if (m[4]) out.push({ t: 'a', href: m[5], kids: [{ t: 'text', v: m[4] }] });
    else if (m[6]) {
      const url = m[6].replace(/[.,;:!?)]+$/, '');
      out.push({ t: 'a', href: url, kids: [{ t: 'text', v: url }] });
      at -= m[6].length - url.length;
    } else if (m[7]) out.push({ t: 'em', kids: inline(m[7]) });
    else if (m[9]) out.push({ t: 'img', id: m[9], alt: m[8], kids: [] });
    else if (m[10]) out.push({ t: 'wiki', title: m[10].trim(), kids: [{ t: 'text', v: m[10].trim() }] });
    else {
      if (m[11]) out.push({ t: 'text', v: m[11] });
      out.push({ t: 'tag', tag: m[12].toLowerCase(), kids: [{ t: 'text', v: `#${m[12]}` }] });
    }
  }
  if (at < text.length) out.push({ t: 'text', v: text.slice(at) });
  return out;
}
export function blocks(src) {
  const out = [];
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m;
    if (/^```/.test(l)) {
      const code = [];
      while (++i < lines.length && !/^```/.test(lines[i])) code.push(lines[i]);
      out.push({ t: 'pre', v: code.join('\n') });
    } else if (!l.trim()) out.push({ t: 'gap' });
    else if ((m = l.match(/^(#{1,3})\s+(.*)/))) out.push({ t: 'h', level: m[1].length, kids: inline(m[2]) });
    else if ((m = l.match(/^\s*[-*]\s+\[([ xX])\]\s+(.*)/))) out.push({ t: 'check', on: m[1] !== ' ', line: i, kids: inline(m[2]) });
    else if ((m = l.match(/^\s*[-*•]\s+(.*)/))) out.push({ t: 'li', kids: inline(m[1]) });
    else if ((m = l.match(/^\s*(\d+)[.)]\s+(.*)/))) out.push({ t: 'ol', n: m[1], kids: inline(m[2]) });
    else if ((m = l.match(/^>\s?(.*)/))) out.push({ t: 'quote', kids: inline(m[1]) });
    else out.push({ t: 'p', kids: inline(l) });
  }
  return out;
}
const plain = (kids) => kids.map((k) => (k.t === 'text' ? k.v : plain(k.kids))).join('');

// Two titles are the same link target when these match.
export const linkKey = (s) => s.trim().toLowerCase().replace(/\[/g, '(').replace(/\]/g, ')').replace(/\s+/g, ' ');
// Every [[link]], #tag and photo in a text, ignoring code.
export function refs(text) {
  const links = new Set(), tags = new Set(), photos = new Set();
  const walk = (kids) => kids.forEach((k) => {
    if (k.t === 'wiki') links.add(linkKey(k.title));
    else if (k.t === 'tag') tags.add(k.tag);
    else if (k.t === 'img') photos.add(k.id);
    else if (k.t !== 'code' && k.kids) walk(k.kids);
  });
  blocks(text || '').forEach((b) => b.kids && walk(b.kids));
  return { links: [...links], tags: [...tags], photos: [...photos] };
}
// The words alone, for lists and previews.
export const plainText = (text) => blocks(text || '').map((b) => (b.kids ? plain(b.kids) : b.v || '')).join(' ').replace(/\s+/g, ' ').trim();

// Progressive summarization: layer "bold" keeps bold + highlighted passages, "highlight" only highlights.
export function distill(body, layer) {
  const want = layer === 'highlight' ? ['mark'] : ['strong', 'mark'];
  const out = [];
  const walk = (kids) => kids.forEach((k) => {
    if (want.includes(k.t)) out.push(plain(k.kids));
    else if (k.kids) walk(k.kids);
  });
  blocks(body || '').forEach((b) => b.kids && walk(b.kids));
  return out;
}

/* ---------- sync merge ---------- */
export function cleanRecord(r) {
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || typeof r.kind !== 'string' || !Number.isFinite(r.updatedAt)) return null;
  const c = { ...r };
  for (const f of ['title', 'body', 'summary', 'outcome', 'name', 'url']) if (f in c && typeof c[f] !== 'string') c[f] = c[f] == null ? '' : String(c[f]);
  if (c.due && !/^\d{4}-\d{2}-\d{2}$/.test(c.due)) c.due = null;
  if (c.kind === 'habit' && !c.deleted && !Array.isArray(c.days)) c.days = [0, 1, 2, 3, 4, 5, 6];
  return c;
}
const stable = (r) => JSON.stringify(r, Object.keys(r).sort());
const same = (a, b) => a.updatedAt === b.updatedAt && stable(a) === stable(b);
const newer = (a, b) => (a.updatedAt !== b.updatedAt ? a.updatedAt > b.updatedAt : stable(a) > stable(b));

// Newest edit wins per record. If a note's text was edited on both sides since the last sync
// (`base` = id -> updatedAt at that sync), the losing version is kept as a separate note.
export function merge(local, remote, base = {}) {
  const out = new Map(local.map((r) => [r.id, r]));
  const remoteById = new Map();
  for (const raw of remote) {
    const r = cleanRecord(raw);
    if (!r) continue;
    remoteById.set(r.id, r);
    const l = out.get(r.id);
    if (!l) { out.set(r.id, r); continue; }
    if (same(l, r)) continue;
    const win = newer(l, r) ? l : r;
    const lose = win === l ? r : l;
    out.set(r.id, win);
    const b = base[r.id];
    if (b !== undefined && l.updatedAt > b && r.updatedAt > b && l.kind === 'note' && !l.deleted && !r.deleted &&
        (l.body !== r.body || l.title !== r.title || l.summary !== r.summary)) {
      const id = `${r.id}~${lose.updatedAt}`;
      if (!out.has(id)) out.set(id, { ...lose, id, title: `${lose.title || 'Untitled'} (other version)` });
    }
  }
  const localById = new Map(local.map((r) => [r.id, r]));
  const records = [...out.values()];
  return {
    records,
    changed: records.filter((r) => { const l = localById.get(r.id); return !l || !same(l, r); }),
    remoteStale: records.some((r) => { const x = remoteById.get(r.id); return !x || !same(x, r); }),
  };
}
