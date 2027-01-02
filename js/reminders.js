// Keeps this device's reminder list up to date, tells the service when to ring, and turns notifications on or off.
import * as store from './store.js';
import * as service from './service.js';
import { buildReminders, isTime } from './remind.js';

const PREFS = 'prefs:reminders';
export const prefs = () => store.get(PREFS) || {};
const savePrefs = (changes) => { const p = prefs(); store.writeAll([{ id: PREFS, kind: 'prefs', now: { createdAt: Date.now(), ...p, ...changes } }]); };
export const setMorning = (time) => savePrefs({ morning: isTime(time) ? time : null });

export const supported = () => 'Notification' in self && 'PushManager' in self && 'serviceWorker' in navigator;
export const isOn = () => service.signedIn() && !!store.setting('remindHere') && supported() && Notification.permission === 'granted';

// The list stays on this device: the service worker reads it to know what a ring was for.
export async function rebuild() {
  const shelved = (t) => t.parentId && store.get(t.parentId)?.archived;
  const list = buildReminders({
    tasks: store.all('task').filter((t) => !shelved(t)), habits: store.all('habit'), dailies: store.all('daily'),
    checks: new Set(store.all('check').filter((c) => c.on).map((c) => `${c.habitId}:${c.date}`)), morning: prefs().morning });
  if (JSON.stringify(list) !== JSON.stringify(store.setting('reminders') || [])) await store.setSetting('reminders', list);
  return list;
}
let timer;
export const rebuildSoon = () => { clearTimeout(timer); timer = setTimeout(rebuild, 400); };

// Sends the times alone, and only once reminders are in use. Called after a sync, so it speaks for every device.
export async function send() {
  if (!service.signedIn() || !prefs().used) return;
  const now = Date.now(), times = [...new Set((await rebuild()).map((r) => r.at))], left = (store.setting('sentTimes') || []).filter((t) => t > now);
  if (JSON.stringify(times) === JSON.stringify(left) && store.setting('sentAt') > now - 864e5) return; // repeated daily, in case another device sent an older list
  await service.ask('reminders', { times });
  await store.setSetting('sentTimes', times);
  await store.setSetting('sentAt', now);
}

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const same = (buffer, key) => !!buffer && btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === key;
async function subscribe() {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && !same(sub.options.applicationServerKey, service.pushKey())) { await sub.unsubscribe(); sub = null; }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(service.pushKey()) });
  const mark = `${store.setting('service').key.slice(0, 12)} ${sub.endpoint}`;
  if (store.setting('pushSent') !== mark) { await service.ask('push', { endpoint: sub.endpoint }); await store.setSetting('pushSent', mark); }
}
// Returns '' when it worked, or what to tell the person.
export async function turnOn() {
  const answer = await Notification.requestPermission(); // must come first, straight from the tap
  if (answer !== 'granted') return answer === 'denied' ? 'Notifications are blocked for this app. Allow them in your browser or phone settings, then try again.' : 'Reminders need your OK to show notifications.';
  try { await subscribe(); } catch (e) { console.error('Reminders not turned on', e); return 'Could not turn reminders on. Check your connection and try again.'; }
  await store.setSetting('remindHere', true);
  const p = prefs();
  if (!p.used) savePrefs({ used: true, morning: p.morning === undefined ? '07:30' : p.morning });
  await store.setSetting('sentTimes', null);
  await send().catch((e) => console.error('Times not sent', e));
  return '';
}
export async function turnOff() {
  await store.setSetting('remindHere', false);
  await store.setSetting('pushSent', null);
  const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();
  if (service.signedIn()) await service.ask('push', { endpoint: null }).catch((e) => console.warn(e));
  await sub?.unsubscribe().catch(() => {});
}
export async function test() {
  await store.setSetting('testRing', Date.now());
  return (await service.ask('test')).ok;
}
// Browsers renew push addresses now and then, and a new sign-in starts fresh.
export async function keepUp() {
  rebuildSoon();
  if (isOn() && navigator.onLine) await subscribe().catch((e) => console.warn('Push address not renewed', e));
}
