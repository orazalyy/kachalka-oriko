// Study time and results. Time is stored per topic: time[day] = { lecture, quiz, task } and spent['ch:03' | 'task:merge'], in seconds.
export const dayOf = (at = Date.now()) => { const d = new Date(at), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const KINDS = ['lecture', 'quiz', 'task'], MAX_BEAT = 60;
let lastBeat = 0;

// Two open windows must not count the same minute twice, so a beat is never longer than the real time since the previous one.
export function addTime(st, kind, item, sec, now = Date.now()) {
  if (!KINDS.includes(kind) || !(sec > 0)) return 0;
  const n = Math.round(Math.min(sec, MAX_BEAT, (now - lastBeat) / 1000 + 1));
  lastBeat = now;
  if (n <= 0) return 0;
  const d = (st.time ??= {})[dayOf(now)] ??= {};
  d[kind] = (d[kind] || 0) + n;
  if (item) { st.spent ??= {}; st.spent[item] = (st.spent[item] || 0) + n; }
  return n;
}
export function totals(st) {
  const r = { lecture: 0, quiz: 0, task: 0 };
  for (const d of Object.values(st.time || {})) for (const k of KINDS) r[k] += d[k] || 0;
  return { ...r, all: r.lecture + r.quiz + r.task };
}
// Adds one topic to the calendar: finished chapters (doneAt gives the time a chapter was finished, or null), solved problems and time, by day.
export function addDays(days, t, st, doneAt) {
  const at = d => days[d] ??= { lectures: 0, tasks: 0, sec: 0 };
  for (const c of t.chapters) { const when = doneAt(st, c.id); if (when) at(dayOf(when)).lectures++; }
  for (const x of t.tasks) if (st.tasks[x.id]?.solved && st.tasks[x.id].solvedAt) at(dayOf(st.tasks[x.id].solvedAt)).tasks++;
  for (const [d, v] of Object.entries(st.time || {})) for (const k of KINDS) at(d).sec += v[k] || 0;
}
