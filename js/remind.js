// Works out when to remind, and what to say. No DOM, no storage. Covered by tests/remind.test.mjs.
import { addDays, dayKey, parseDay } from './logic.js';
import { nextDue } from './when.js';

export const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');
export const clock = (d = new Date()) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
export const DAYS_AHEAD = 60, MAX = 2000;
export const momentOf = (day, time) => { const [y, m, d] = day.split('-').map(Number), [hh, mm] = time.split(':').map(Number); return new Date(y, m - 1, d, hh, mm).getTime(); };
export const timeLabel = (time) => momentOf('2026-01-01', time) && new Date(momentOf('2026-01-01', time)).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

// Every day a task falls on, from its due date to the last day looked at.
function turns(t, today, last) {
  const out = [];
  for (let d = t.due; d && d <= last; ) { out.push(d); d = nextDue(t.repeat, d, d > today ? d : today); }
  return out;
}
const some = (names) => (names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(', '));
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

// `checks` holds "id:day" for everything ticked. Returns [{at, title, body, url, tag}] in order, all still to come.
export function buildReminders({ tasks = [], habits = [], dailies = [], checks = new Set(), morning = null }, now = Date.now()) {
  const today = dayKey(new Date(now)), last = addDays(today, DAYS_AHEAD), out = [], on = new Map();
  const add = (day, time, r) => { const at = momentOf(day, time); if (at > now) out.push({ at, ...r }); };
  const open = tasks.filter((t) => !t.done && t.due);
  for (const t of open) for (const day of turns(t, today, last)) {
    on.set(day, [...(on.get(day) || []), t]);
    if (isTime(t.remind)) add(day, t.remind, { title: t.title, body: t.repeat ? 'Repeating task' : 'Task', url: '#/tasks', tag: `${t.id}:${day}` });
  }
  const routine = (day) => [...habits.filter((x) => x.days?.includes(parseDay(day).getDay())), ...dailies].filter((x) => !checks.has(`${x.id}:${day}`));
  for (let day = today; day <= last; day = addDays(day, 1)) {
    for (const x of routine(day)) if (isTime(x.remind)) add(day, x.remind, { title: x.title, body: 'Habit', url: '#/habits', tag: `${x.id}:${day}` });
    if (!isTime(morning)) continue;
    const list = on.get(day) || [], late = day === today ? open.filter((t) => t.due < today).length : 0, n = routine(day).length;
    const parts = [list.length && `${count(list.length, 'task')}: ${some(list.map((t) => t.title))}`, late && `${late} overdue`, n && `${n} on your daily list`].filter(Boolean);
    if (parts.length) add(day, morning, { title: 'Your day', body: parts.join('. '), url: '#/today', tag: `morning:${day}` });
  }
  return out.sort((a, b) => a.at - b.at).slice(0, MAX);
}
