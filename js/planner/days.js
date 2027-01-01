// Carried over from the Beaverks year planner.
const pad = (n) => String(n).padStart(2, '0');
export const toDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = (at = new Date()) => toDay(at);
const parts = (d) => d.split('-').map(Number);
const utc = (d) => { const [y, m, n] = parts(d); return Date.UTC(y, m - 1, n); };
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
export const dayAfter = (d, n) => new Date(utc(d) + n * 86400000).toISOString().slice(0, 10);
export const monthOf = (d) => d.slice(0, 7);
export const lastDate = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const monthEnd = (d) => { const [y, m] = parts(d); return `${y}-${pad(m)}-${pad(lastDate(y, m))}`; };
export const isDay = (d) => { if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false; const [y, m, n] = parts(d); return m >= 1 && m <= 12 && n >= 1 && n <= lastDate(y, m); };
export const yearAfter = (d) => { const [y, m, n] = parts(d); return `${y + 1}-${pad(m)}-${pad(Math.min(n, lastDate(y + 1, m)))}`; };
const show = (d, o) => new Date(utc(d)).toLocaleDateString('en-PH', { ...o, timeZone: 'UTC' });
export const niceDay = (d) => show(d, { month: 'short', day: 'numeric' });
export const fullDay = (d) => show(d, { month: 'short', day: 'numeric', year: 'numeric' });
export const longDay = (d) => { const gap = daysBetween(d, today()); return gap === 0 ? 'Today' : gap === 1 ? 'Yesterday' : show(d, { weekday: 'short', month: 'short', day: 'numeric', ...(d.slice(0, 4) === today().slice(0, 4) ? {} : { year: 'numeric' }) }); };
export const niceMonth = (m) => show(`${m}-01`, { month: 'long', year: 'numeric' });
export const isTime = (t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
/** "14:30" as "2:30 PM". */
export const clockTime = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`; };
/** "in 3 days", "2 days ago". */
export const gap = (d, from) => { const n = daysBetween(from, d), s = Math.abs(n) === 1 ? '' : 's'; return n === 0 ? 'today' : n > 0 ? `in ${n} day${s}` : `${-n} day${s} ago`; };
