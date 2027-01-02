// The service's checks, with no network or storage. Covered by tests/service.test.mjs.
export const MAX_TIMES = 3000, MAX_DEVICES = 20;
export const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// Only the browsers' own push services may be called, so the service can't be pointed at anything else.
const PUSH = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
export function pushAddress(raw, extra = '') {
  if (typeof raw !== 'string' || raw.length > 2000) return null;
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (extra && u.origin === extra) return u.href;
  return u.protocol === 'https:' && !u.port && !u.username && PUSH.some((p) => p.test(u.hostname)) ? u.href : null;
}
// Times only, as whole minutes: sorted, no repeats, nothing already past.
export function cleanTimes(raw, now) {
  if (!Array.isArray(raw)) return null;
  const year = now + 366 * 864e5;
  return [...new Set(raw.filter((t) => Number.isFinite(t) && t > now && t < year).map((t) => Math.floor(t / 60_000) * 60_000))].filter((t) => t > now).sort((a, b) => a - b).slice(0, MAX_TIMES);
}
// What rings now and what waits. A time missed by more than two hours is let go.
export function dueNow(times, now) {
  const past = times.filter((t) => t <= now);
  return { ring: past.some((t) => now - t < 2 * 3600_000), rest: times.slice(past.length) };
}
