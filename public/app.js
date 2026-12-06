import { md, hl, inline, esc, slug } from './md.js';
import { editor } from './editor.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), crumbs = $('#crumbs');
let cleanup = [], seq = 0;

async function api(path, body) {
  const r = await fetch('/api/' + path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .catch(() => { throw new Error('The server is not responding. Run npm start and reload the page.'); });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || 'Server error');
  return d;
}
let toastT;
const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3500); };
const debounce = (f, ms) => { let t, last; const d = (...a) => { last = a; clearTimeout(t); t = setTimeout(() => { t = 0; f(...last); }, ms); }; d.flush = () => { if (t) { clearTimeout(t); t = 0; return f(...last); } }; return d; };
const when = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const pad = n => String(n).padStart(2, '0');
const day = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dur = s => !s ? '-' : s < 60 ? '<1 min' : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${pad(Math.floor(s % 3600 / 60))} min`;
const num = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const fail = e => { app.innerHTML = `<div class="page"><h2>Something went wrong</h2><p>${esc(e.message)}</p><p><a class="btn" href="#/">Home</a></p></div>`; };

function nav(t, at) {
  const L = (k, href, name, locked) => `<a href="${href}" ${k === at ? 'aria-current="page"' : ''} class="${locked ? 'locked' : ''}">${name}</a>`;
  const lock = on => on ? '' : ' <small aria-label="locked">🔒</small>';
  crumbs.innerHTML = t ? `<span class="where">${esc(t.title)}</span>` + L('ch', `#/${t.id}`, `Lectures ${t.chaptersDone}/${t.chapters.length ?? t.chapters}`) + (t.hasLab ? L('quiz', `#/${t.id}/lab`, 'Quiz / Lab' + (t.practice ? ' ✓' : '')) : L('quiz', `#/${t.id}/quiz`, (t.quizPassed ? 'Quiz ✓' : 'Quiz') + lock(t.quizOpen || t.quizPassed), !t.quizOpen && !t.quizPassed)) + L('tasks', `#/${t.id}/tasks`, `Problems ${t.solved}/${t.tasks.length ?? t.tasks}` + lock(t.practice), !t.practice) + L('stats', `#/${t.id}/stats`, 'Stats') : '';
}
/* ---------- study time ---------- */
// Counts only while the tab is visible and there was some input in the last 5 minutes.
const IDLE = 5 * 60000;
let where = null, spent = 0, tick = Date.now(), input = Date.now();
for (const e of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'scroll', 'touchstart']) addEventListener(e, () => { input = Date.now(); }, { passive: true, capture: true });
function count() {
  const now = Date.now(), gap = now - tick; tick = now;
  if (where && document.visibilityState === 'visible' && now - input < IDLE) spent += Math.min(gap, 10000);
}
function sendTime() {
  const sec = Math.round(spent / 1000), at = where;
  if (!at || !sec) return;
  spent = 0;
  fetch('/api/time', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...at, sec }) }).catch(() => { if (where === at) spent += sec * 1000; });
}
setInterval(() => { count(); if (spent >= 30000) sendTime(); }, 5000);
document.addEventListener('visibilitychange', () => { if (document.hidden) { spent += where && Date.now() - input < IDLE ? Math.min(Date.now() - tick, 10000) : 0; tick = Date.now(); sendTime(); } else tick = input = Date.now(); });
addEventListener('pagehide', () => { count(); sendTime(); });

/* ---------- calendar ---------- */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function calendar(days) {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth(), d = now.getDate(), back = n => new Date(y, m, d - n);
  const did = k => (days[k]?.lectures || 0) + (days[k]?.tasks || 0);
  let streak = 0, best = 0, run = 0;
  for (let n = did(day(now)) ? 0 : 1; did(day(back(n))); n++) streak++;
  const first = Object.keys(days).filter(did).sort()[0];
  if (first) for (let n = Math.round((new Date(y, m, d) - new Date(first + 'T00:00')) / 864e5); n >= 0; n--) { run = did(day(back(n))) ? run + 1 : 0; best = Math.max(best, run); }
  const start = 52 * 7 + (now.getDay() + 6) % 7;
  let cells = '', month = -1;
  for (let n = start; n >= 0; n--) {
    const x = back(n), k = day(x), i = start - n, col = 2 + Math.floor(i / 7), row = 2 + i % 7, c = did(k), v = days[k] || { lectures: 0, tasks: 0, sec: 0 };
    if (i % 7 === 0 && x.getMonth() !== month) { if (month >= 0 || x.getDate() < 15) cells += `<span style="grid-area:1/${col}">${MONTHS[x.getMonth()]}</span>`; month = x.getMonth(); }
    cells += `<i class="${c ? `g${c < 3 ? c : c < 5 ? 3 : 4}` : ''}" style="grid-area:${row}/${col}" title="${k}: ${num(v.lectures, 'lecture')}, ${num(v.tasks, 'problem')}, ${v.sec ? dur(v.sec) : '0 min'}"></i>`;
  }
  const t = days[day(now)] || { lectures: 0, tasks: 0, sec: 0 }, all = Object.values(days).reduce((s, v) => [s[0] + v.lectures, s[1] + v.tasks, s[2] + v.sec], [0, 0, 0]);
  return `<section style="display:grid;gap:8px"><div class="row between"><h2>Streak: <span class="${streak ? 'ok' : ''}">${num(streak, 'day')}</span></h2><span class="muted small">best: ${num(best, 'day')}</span></div>
    <div class="cal" role="img" aria-label="Activity over the last year. Current streak ${num(streak, 'day')}, best ${num(best, 'day')}."><div><span style="grid-area:2/1">Mon</span><span style="grid-area:4/1">Wed</span><span style="grid-area:6/1">Fri</span>${cells}</div></div>
    <div class="row between"><span class="small">Today: ${num(t.lectures, 'lecture')}, ${num(t.tasks, 'problem')}, ${t.sec ? dur(t.sec) : '0 min'}</span><span class="scale">Less <i></i><i class="g1"></i><i class="g2"></i><i class="g3"></i><i class="g4"></i> More</span></div>
    <span class="small muted">All time: ${num(all[0], 'lecture')}, ${num(all[1], 'problem')}, ${all[2] ? dur(all[2]) : '0 min'}</span></section>`;
}

/* ---------- topic stats ---------- */
async function statsPage(id) {
  const t = await api(`stats?topic=${id}`);
  nav(t, 'stats');
  const date = at => at ? new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const total = t.plates.reduce((s, p) => s + p.kg, 0), tries = t.tasks.reduce((s, x) => s + x.tries, 0);
  return `<div class="page"><h1>${esc(t.title)}: stats</h1>
    <div class="tbl"><table class="list"><thead><tr><th>Stage</th><th class="c">Time</th><th>Result</th></tr></thead><tbody>
      <tr><td><a href="#/${id}">Lectures</a></td><td class="c">${dur(t.time.lecture)}</td><td>${t.chaptersDone} of ${t.chapters.length} chapters</td></tr>
      <tr><td><a href="#/${id}/quiz">Quiz</a></td><td class="c">${dur(t.time.quiz)}</td><td>${t.attempts ? `<span class="${t.quizPassed ? 'ok' : 'no'}">${t.quizPassed ? 'passed' : 'not passed'}</span>, best ${t.best}/20, ${num(t.attempts, 'attempt')}` : 'no attempts'}</td></tr>
      ${t.hasLab ? `<tr><td><a href="#/${id}/lab">Lab</a></td><td class="c"></td><td>${t.labAttempts ? `<span class="${t.labPassed ? 'ok' : 'no'}">${t.labPassed ? 'passed' : 'not passed'}</span>, best ${t.labBest}/10, ${num(t.labAttempts, 'attempt')}` : 'no attempts'}</td></tr>` : ''}
      <tr><td><a href="#/${id}/tasks">Practice</a></td><td class="c">${dur(t.time.task)}</td><td>${t.solved} of ${t.tasks.length} problems, ${t.kg} of ${total} kg, ${num(tries, 'submission')}</td></tr>
      <tr><th>Total</th><th class="c">${dur(t.time.all)}</th><th></th></tr></tbody></table></div>
    <p class="muted small">Time counts only while the page is visible and you were active in the last 5 minutes.</p>
    <h2>Chapters</h2><div class="tbl"><table class="list"><thead><tr><th class="c">#</th><th>Chapter</th><th class="c">Time</th><th class="c">Done</th><th class="c">Quiz mistakes</th></tr></thead><tbody>${t.chapters.map(c => `<tr class="${c.done ? 'solved' : ''}"><td class="c">${+c.id}</td><td><a href="#/${id}/ch/${c.id}">${esc(c.title)}</a></td><td class="c">${dur(c.sec)}</td><td class="c">${c.done ? date(c.doneAt) || 'yes' : ''}</td><td class="c">${c.mistakes || ''}</td></tr>`).join('')}</tbody></table></div>
    ${t.history.length ? `<h2>Quiz attempts</h2><div class="tbl"><table class="list"><thead><tr><th class="c">#</th><th>Date</th><th class="c">Score</th><th class="c">Result</th><th class="c">Time</th></tr></thead><tbody>${t.history.map((h, k) => `<tr><td class="c">${k + 1}</td><td>${when(h.at)}</td><td class="c">${h.score}/${h.total}</td><td class="c"><span class="${h.passed ? 'ok' : 'no'}">${h.passed ? 'passed' : 'failed'}</span></td><td class="c">${dur(Math.round(h.ms / 1000))}</td></tr>`).join('')}</tbody></table></div>` : ''}
    <h2>Problems</h2><div class="tbl"><table class="list"><thead><tr><th class="c">#</th><th>Problem</th><th class="c">Weight</th><th class="c">Time</th><th class="c">Tries</th><th class="c">Result</th></tr></thead><tbody>${[...t.tasks].sort((a, b) => a.kg - b.kg).map((x, k) => `<tr class="${x.solved ? 'solved' : ''}"><td class="c">${k + 1}</td><td>${t.practice ? `<a href="#/${id}/task/${x.id}">${esc(x.title)}</a>` : esc(x.title)}</td><td class="c">${x.kg} kg</td><td class="c">${dur(x.sec)}</td><td class="c">${x.tries || ''}</td><td class="c">${x.solved ? `<span class="ok">${date(x.solvedAt) || 'solved'}</span>` : x.last ? `<span class="no">${VERD[x.last] || x.last}</span>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
}

/* ---------- home ---------- */
async function home() {
  const { roadmap, days } = await api('home');
  nav(null);
  const ready = roadmap.flatMap(g => g.topics).filter(t => t.ready);
  const cur = ready.find(t => t.chaptersDone || t.attempts ? t.solved < t.tasks : false) || ready.find(t => t.id === 'pointers' && t.solved < t.tasks) || ready.find(t => t.solved < t.tasks) || ready[0];
  const go = cur.hasLab && !cur.practice && cur.chaptersDone < cur.chapters ? [`#/${cur.id}/lab`, 'Open the lab', `Guess the complexity of code, then time it. 8 of 10 open the problems; or read the lectures (${cur.chaptersDone} of ${cur.chapters}) and take the quiz`]
    : cur.chaptersDone < cur.chapters ? [`#/${cur.id}`, cur.chaptersDone ? 'Continue reading' : 'Start reading', `Lectures: ${cur.chaptersDone} of ${cur.chapters} chapters done`]
    : !cur.practice ? [`#/${cur.id}/quiz`, 'Take the quiz', `All chapters read. Pass the quiz (${Math.ceil(20 * 0.8)} of 20) to open the problems`]
    : [`#/${cur.id}/tasks`, 'Solve problems', `Problems: ${cur.solved} of ${cur.tasks} solved`];
  const cell = (href, text, cls = '') => `<td class="c"><a class="${cls}" href="${href}">${text}</a></td>`, locked = why => `<td class="c muted" title="${why}">🔒</td>`;
  const line = t => !t.ready ? `<tr class="soon" title="Not written yet"><td colspan="6">${esc(t.title)}</td></tr>` : `<tr><td><a href="#/${t.id}">${esc(t.title)}</a></td>
    ${cell(`#/${t.id}`, `${t.chaptersDone}/${t.chapters}`, t.chaptersDone === t.chapters ? 'ok' : '')}
    ${t.hasLab ? cell(`#/${t.id}/lab`, t.labAttempts || t.attempts ? `best ${t.attempts ? `${t.best}/20` : `${t.labBest}/10`}` : 'lab open', t.practice ? 'ok' : '') : t.quizOpen || t.quizPassed ? cell(`#/${t.id}/quiz`, t.attempts ? `best ${t.best}/20` : 'open', t.quizPassed ? 'ok' : '') : locked('Opens when all chapters are done')}
    ${t.practice ? cell(`#/${t.id}/tasks`, `${t.solved}/${t.tasks}`, t.solved === t.tasks ? 'ok' : '') : locked('Opens when the quiz is passed')}
    <td class="c">${t.kg} / ${t.plates.reduce((s, p) => s + p.kg, 0)}</td>${t.time.all ? cell(`#/${t.id}/stats`, dur(t.time.all)) : '<td class="c muted">–</td>'}</tr>`;
  return { init: () => { const c = $('.cal'); c.scrollLeft = c.scrollWidth; }, html: `<div class="page">${calendar(days)}<div class="resume"><div><div class="muted small">Next up</div><h2>${esc(cur.title)}</h2><div class="small">${go[2]}</div></div><a class="btn" href="${go[0]}">${go[1]} →</a></div>
    <h1>Topics</h1>
    <div class="tbl"><table class="list"><thead><tr><th>Topic</th><th class="c">Lectures</th><th class="c">Quiz</th><th class="c">Problems</th><th class="c" title="Every problem weighs 10 to 25 kg depending on difficulty">Kg lifted</th><th class="c">Time</th></tr></thead>
    <tbody>${roadmap.map(g => `<tr class="group"><th colspan="6">${esc(g.group)}</th></tr>${g.topics.map(line).join('')}`).join('')}</tbody></table></div>
    <p class="muted small">Grey topics are not written yet. How a topic works: read every chapter and mark it done, then pass the quiz (16 of 20) to open the problems. A problem weighs 10 to 25 kg depending on difficulty; solving it adds the weight to "Kg lifted".</p></div>` };
}

/* ---------- lecture ---------- */
// Gemini sometimes answers with LaTeX; the page has no math renderer, so turn it into readable code spans.
const TEX = [[/\\approx/g, '≈'], [/\\le(q)?\b/g, '≤'], [/\\ge(q)?\b/g, '≥'], [/\\neq?\b/g, '≠'], [/\\cdot/g, '·'], [/\\times/g, '×'], [/\\to\b|\\rightarrow/g, '→'], [/\\infty/g, '∞'],
  [/\\(log|ln|sin|cos|max|min)\b/g, '$1'], [/\\sqrt\{([^{}]*)\}/g, 'sqrt($1)'], [/\\(?:text|mathrm|operatorname|mathbf)\{([^{}]*)\}/g, '$1'], [/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)'],
  [/\^\{([^{}]*)\}/g, '^($1)'], [/_\{([^{}]*)\}/g, '_$1'], [/\\[,;! ]/g, ' '], [/\\([{}%$&_#])/g, '$1'], [/\\(Theta|Omega|Omicron|alpha|beta|lambda|epsilon)/g, '$1'], [/\\dots|\\ldots/g, '...']];
const fixMath = s => s.replace(/\$\$([\s\S]+?)\$\$/g, (m, x) => '\n```\n' + TEX.reduce((a, [r, b]) => a.replace(r, b), x.trim()) + '\n```\n')
  .replace(/(^|[^\\$`])\$([^$\n`]+?)\$/g, (m, pre, x) => pre + '`' + TEX.reduce((a, [r, b]) => a.replace(r, b), x).trim() + '`');
const FLAGS = {
  en: '<svg viewBox="0 0 60 30" aria-hidden="true"><clipPath id="fu"><path d="M0 0v30h60V0z"/></clipPath><g clip-path="url(#fu)"><path d="M0 0v30h60V0z" fill="#012169"/><path d="M0 0l60 30m0-30L0 30" stroke="#fff" stroke-width="6"/><path d="M0 0l60 30m0-30L0 30" stroke="#C8102E" stroke-width="2"/><path d="M30 0v30M0 15h60" stroke="#fff" stroke-width="10"/><path d="M30 0v30M0 15h60" stroke="#C8102E" stroke-width="6"/></g></svg>',
  ru: '<svg viewBox="0 0 9 6" aria-hidden="true"><path fill="#fff" d="M0 0h9v2H0z"/><path fill="#0039A6" d="M0 2h9v2H0z"/><path fill="#D52B1E" d="M0 4h9v2H0z"/></svg>',
};
let lang = 'en';
try { lang = localStorage.getItem('lectureLang') === 'ru' ? 'ru' : 'en'; } catch { /* default English */ }
const RU = {
  head: (n, all, min) => `Глава ${n} из ${all}, примерно ${min} мин вместе с конспектом. Ожидаемый вывод в примерах размыт: сначала угадай, потом нажми на него или Run.`,
  back: 'Назад', next: 'Далее', quiz: 'Перейти к квизу',
};
async function lecture(id, ch) {
  const t = await api(`topic?topic=${id}`);
  ch ||= (t.chapters.find(c => !c.done) || t.chapters[0]).id;
  const c = await api(`chapter?topic=${id}&ch=${ch}&lang=${lang}`);
  const ru = c.lang === 'ru', name = x => ru && x.titleRu || x.title, missing = lang === 'ru' && !ru;
  nav(t, 'ch'); const at = { topic: id, kind: 'lecture', item: 'ch:' + ch };
  const i = t.chapters.findIndex(x => x.id === ch), next = t.chapters[i + 1], prev = t.chapters[i - 1];
  const heads = [...c.text.matchAll(/^## (.+)$/gm)].map(m => m[1]);
  return { at, html: `<div class="study">
    <nav class="rail" aria-label="Chapters"><ol>${t.chapters.map(x => `<li class="${x.done ? 'done' : ''}" ${x.id === ch ? 'aria-current="true"' : ''}><a href="#/${id}/ch/${x.id}"><i>${x.done ? '✓' : +x.id}</i><span>${esc(name(x))}</span></a>${x.id === ch ? `<div class="sub">${heads.map(h => `<a href="#" data-to="${slug(h)}">${inline(h)}</a>`).join('')}</div>` : ''}</li>`).join('')}</ol></nav>
    <article><div class="prose"><div class="langs" role="group" aria-label="Lecture language">${['en', 'ru'].map(l => `<button type="button" class="flag" data-lang="${l}" aria-pressed="${l === lang}" title="${l === 'en' ? 'English' : 'Русский'}">${FLAGS[l]}<span>${l.toUpperCase()}</span></button>`).join('')}</div>
      <div id="trans" class="trans" ${missing ? '' : 'hidden'}></div>
      <h1>${esc(c.title)}</h1><p class="muted">${ru ? RU.head(+ch, t.chapters.length, c.minutes) : `Chapter ${+ch} of ${t.chapters.length}, about ${c.minutes} minutes with notes. Expected output in the examples is blurred: guess it first, then click it or press Run.`}</p>${md(c.text, { runnable: true })}
      <div class="next">${prev ? `<a class="btn second" href="#/${id}/ch/${prev.id}">${ru ? RU.back : 'Back'}: ${esc(name(prev))}</a>` : '<span></span>'}${next ? `<a class="btn second" href="#/${id}/ch/${next.id}">${ru ? RU.next : 'Next'}: ${esc(name(next))}</a>` : `<a class="btn second" href="#/${id}/quiz">${ru ? RU.quiz : 'Go to the quiz'}</a>`}</div></div></article>
    <aside class="notes" aria-label="Notes"><div class="row between">${c.explain ? `<div class="ptabs" role="tablist" aria-label="Two ways to finish the chapter"><button type="button" role="tab" data-pane="notes">Notes</button><button type="button" role="tab" data-pane="explain">Explain${c.explain.passed ? ' ✓' : ''}</button></div>` : '<h3>Notes</h3>'}<span class="muted small" id="saved"></span></div>
      <div class="pane" id="pnotes"><textarea id="note" aria-label="Notes text" placeholder="Write the key points in your own words: definitions, memory sketches, traps. ${t.minNote} characters are needed to mark the chapter as done (or tick the notebook box). Saved automatically.">${esc(c.note.text)}</textarea>
      <div class="row between"><label class="check"><input type="checkbox" id="paper" ${c.note.paper ? 'checked' : ''}> I write in a notebook</label><span class="muted small" id="count"></span></div>
      <button id="done" type="button"></button></div>
      ${c.explain ? '<div class="pane" id="pexplain" hidden></div>' : ''}
      <details id="gem"><summary>Ask Gemini about this chapter</summary><div class="gembox" id="gembox">
        <div class="gemhead"><b class="gemtitle">Gemini · ${esc(c.title)}</b><span class="sp"></span><button class="quiet" id="gemnew" type="button">New chat</button><button class="quiet" id="gemwide" type="button">Expand</button></div>
        <div class="chat" id="chat" aria-live="polite"></div>
        <div class="gemin"><textarea id="ask" rows="2" aria-label="Message to Gemini" placeholder="${ru ? 'Спроси про главу или ответь на сообщение Gemini' : 'Ask about the chapter or reply to Gemini'}"></textarea><button id="askgo" type="button" title="Ctrl+Enter">Send</button></div>
        <div class="muted small">Ctrl+Enter sends · Gemini sees the chapter and this whole conversation</div>
      </div></details></aside></div>`,
  init() {
    const here = () => location.hash === `#/${id}/ch/${ch}` || location.hash === `#/${id}`;
    const redraw = () => { const y = scrollY; return route().then(() => scrollTo(0, y)); };
    $$('.flag').forEach(b => b.onclick = () => {
      if (b.dataset.lang === lang) return;
      lang = b.dataset.lang; try { localStorage.setItem('lectureLang', lang); } catch { /* not remembered */ }
      redraw();
    });
    if (missing) {
      const box = $('#trans');
      box.innerHTML = '<span class="spin"></span> Перевожу главу на русский через Gemini, это 1–3 минуты. Пока можно читать английский текст.';
      api('translate', { topic: id, ch }).then(() => { if (here() && lang === 'ru') redraw(); })
        .catch(e => {
          if (!box.isConnected) return;
          const q = e.message.match(/quota.*?Resets in (?:(\d+)h)?(?:(\d+)m)?/i);
          const why = q ? `Лимит Gemini на сегодня закончился, он обновится примерно через ${q[1] ? q[1] + ' ч ' : ''}${q[2] || 0} мин. Пока текст на английском.` : esc(e.message);
          box.innerHTML = `Перевода этой главы пока нет. ${why} <button class="quiet" type="button" id="retr">Попробовать ещё раз</button>`; $('#retr').onclick = () => route(); });
    }
    const note = $('#note'), paper = $('#paper'), done = $('#done'); let isDone = c.note.done;
    if (c.explain) explainPane(id, ch, c, redraw);
    const draw = () => {
      if (c.explain?.passed && !isDone) { done.disabled = true; done.className = 'second'; done.textContent = '✓ Done: you explained it'; $('#count').textContent = ''; return; }
      const n = note.value.trim().length, ok = paper.checked || n >= t.minNote;
      $('#count').textContent = paper.checked || isDone ? '' : n >= t.minNote ? 'enough notes' : `${n} / ${t.minNote} characters`;
      done.disabled = !ok && !isDone; done.className = isDone ? 'second' : '';
      done.textContent = isDone ? '✓ Done · mark as not done' : ok ? 'Mark chapter as done' : 'Write notes to mark as done';
    };
    const put = body => api('note', { topic: id, ch, ...body });
    const save = debounce(() => put({ text: note.value }).then(() => $('#saved') && ($('#saved').textContent = 'Saved')).catch(e => toast(e.message)), 700);
    cleanup.push(() => save.flush());
    note.oninput = () => { $('#saved').textContent = 'Saving…'; draw(); save(); };
    paper.onchange = () => { put({ paper: paper.checked }).catch(e => toast(e.message)); draw(); };
    done.onclick = async () => {
      try {
        await save.flush();
        await put({ text: note.value, paper: paper.checked, done: !isDone });
        isDone = !isDone; draw();
        if (!isDone) return route();
        const left = t.chapters.filter(x => !x.done && x.id !== ch);
        if (!left.length) { toast('All chapters done, the quiz is open'); location.hash = `#/${id}/quiz`; }
        else location.hash = `#/${id}/ch/${(left.find(x => x.id > ch) || left[0]).id}`;
      } catch (e) { toast(e.message); }
    };
    draw();
    $$('[data-to]').forEach(a => a.onclick = e => { e.preventDefault(); document.getElementById(a.dataset.to)?.scrollIntoView(); });
    const gem = $('#gem'), box = $('#gembox'), wide = $('#gemwide'), chat = $('#chat'), key = `chat:${id}:${ch}`;
    const setWide = on => { box.classList.toggle('wide', on); document.body.classList.toggle('noscroll', on); wide.textContent = on ? 'Close' : 'Expand'; if (on) { gem.open = true; $('#ask').focus(); } };
    wide.onclick = () => setWide(!box.classList.contains('wide'));
    gem.addEventListener('keydown', e => { if (e.key === 'Escape' && box.classList.contains('wide')) setWide(false); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('#askgo').click(); } });
    let msgs = [];
    try { msgs = JSON.parse(localStorage.getItem(key) || '[]'); } catch { msgs = []; }
    const keep = () => { try { localStorage.setItem(key, JSON.stringify(msgs.slice(-40))); } catch { /* not remembered */ } };
    const bubble = m => `<div class="msg ${m.role}"><div class="who">${m.role === 'user' ? (ru ? 'Ты' : 'You') : 'Gemini'}</div><div class="${m.role === 'user' ? 'utext' : 'prose'}">${m.role === 'user' ? esc(m.text) : md(fixMath(m.text))}</div></div>`;
    const drawChat = () => { chat.innerHTML = msgs.length ? msgs.map(bubble).join('') : `<p class="muted small">${ru ? 'Здесь будет переписка. Gemini помнит всё, что вы обсудили в этой главе.' : 'The conversation appears here. Gemini remembers everything you discussed in this chapter.'}</p>`; };
    drawChat(); if (msgs.length) gem.open = true;
    $('#gemnew').onclick = () => { msgs = []; keep(); drawChat(); $('#ask').focus(); };
    cleanup.push(() => setWide(false));
    $('#askgo').onclick = async () => {
      const b = $('#askgo'), f = $('#ask'), q = f.value.trim(); if (!q || b.disabled) return;
      const history = msgs.slice(-12);
      msgs.push({ role: 'user', text: q }); keep(); drawChat(); f.value = '';
      chat.insertAdjacentHTML('beforeend', `<div class="msg model" id="typing"><div class="who">Gemini</div><div class="muted"><span class="spin"></span> ${ru ? 'думает…' : 'thinking…'}</div></div>`);
      chat.scrollTop = chat.scrollHeight;
      b.disabled = true;
      try {
        const r = await api('ask', { topic: id, ch, question: q, lang, history });
        msgs.push({ role: 'model', text: r.answer.replace(/^(\s*)[*+] /gm, '$1- ') }); keep();
        if (!chat.isConnected) return;
        drawChat();
        chat.scrollTop = chat.lastElementChild.offsetTop - 8;
      } catch (x) {
        if (!chat.isConnected) return;
        $('#typing')?.remove(); msgs.pop(); keep(); drawChat(); f.value = q;
        chat.insertAdjacentHTML('beforeend', `<p class="no small">${esc(x.message)}</p>`); chat.scrollTop = chat.scrollHeight;
      }
      finally { b.disabled = false; }
    };
    $$('.snip[data-code]').forEach(snippet);
  } };
}
/* ---------- explain it to a child ---------- */
function explainPane(id, ch, c, redraw) {
  const box = $('#pexplain'), key = `exp:${id}:${ch}`;
  const store = (k, val) => { try { if (val === null) localStorage.removeItem(k); else localStorage.setItem(k, val); } catch { /* not remembered */ } };
  let pane = 'explain';
  try { pane = localStorage.getItem('pane') === 'notes' ? 'notes' : 'explain'; } catch { /* default */ }
  const show = p => { $('#pnotes').hidden = p !== 'notes'; box.hidden = p !== 'explain'; $$('.ptabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.pane === p)); store('pane', p); };
  $$('.ptabs button').forEach(b => b.onclick = () => show(b.dataset.pane));
  show(pane);
  let v = c.explain, draft = '';
  try { draft = localStorage.getItem(key) || ''; } catch { /* no draft */ }
  const quote = q => `<q>${esc(q)}</q>`;
  const result = r => !r ? '' : `<div class="exres"><b class="${r.ok ? 'ok' : 'no'}">Key ideas: ${r.covered} of ${r.total}${r.traps.length ? `, wrong ideas: ${r.traps.length}` : ''}</b>
    <ul>${r.points.map(p => p.ok ? `<li class="hit"><span>✓</span><div>${inline(p.idea)}${quote(p.quote)}</div></li>` : `<li class="miss"><span>✗</span><div>${inline(p.hint)}${p.unverified ? '<br><small class="muted">Gemini quoted words that are not in your text, so this idea does not count.</small>' : ''}</div></li>`).join('')}</ul>
    ${r.traps.map(x => `<div class="trap"><b>Wrong idea:</b>${quote(x.quote)}${inline(x.right)}</div>`).join('')}
    ${r.feedback ? `<p class="muted">${esc(r.feedback)}</p>` : ''}</div>`;
  const kid = () => `<div class="kid"><b>🧒 A kid asks:</b> ${esc(v.question)}</div>`;
  const busy = (b, on, label) => { b.disabled = on; b.innerHTML = on ? '<span class="spin"></span> Gemini is reading: usually 1 to 3 min, up to 8' : label; };
  const draw = () => {
    const passed = v.passed, child = v.stage === 'child';
    box.innerHTML = passed ? `<div class="exdone"><b class="ok">✓ Chapter done: you explained it</b>${v.answer ? `${kid()}<div class="small"><b>You:</b> ${esc(v.answer)}</div>` : ''}${v.answerReason ? `<p class="muted small">${esc(v.answerReason)}</p>` : ''}</div><details><summary>Your explanation</summary><p class="extext">${esc(v.text)}</p>${result(v.result)}</details>`
      : child ? `${result(v.result)}${kid()}<textarea id="ans" rows="4" aria-label="Your answer to the kid" placeholder="Answer simply, the way you would answer a child."></textarea>
        ${v.answerOk === false ? `<p class="no small">${esc(v.answerReason) || 'Not quite.'}</p>` : ''}<div class="row between"><span class="muted small" id="acount"></span><button id="ansgo" type="button">Answer</button></div>
        <button class="quiet small" id="rewrite" type="button">Rewrite the explanation</button>`
      : `<p class="muted small" style="margin:0">Explain this chapter so that a 10-year-old would understand: your own words, simple examples, Russian or English. Gemini checks it against the key ideas of the chapter, and an idea counts only if it can quote your text. Then a curious kid asks you one question. This finishes the chapter instead of notes.</p>
        <textarea id="exp" rows="12" aria-label="Your explanation">${esc(draft || v.text)}</textarea>
        <div class="row between"><span class="muted small" id="ecount"></span><button id="expgo" type="button">Check</button></div>${result(v.result)}`;
    if (!passed && !child) {
      const f = $('#exp'), go = $('#expgo');
      const count = () => { const n = f.value.trim().length; $('#ecount').textContent = n < v.min ? `${n} / ${v.min} characters` : n > v.max ? `${n} / ${v.max}, too long` : `${n} characters`; go.disabled = n < v.min || n > v.max; };
      f.oninput = () => { store(key, f.value); count(); };
      count();
      go.onclick = async () => {
        busy(go, true);
        try { v = await api('explain', { topic: id, ch, text: f.value }); draft = ''; store(key, null); if (box.isConnected) draw(); }
        catch (e) { if (box.isConnected) { busy(go, false, 'Check'); count(); toast(e.message); } }
      };
    }
    if (child) {
      const f = $('#ans'), go = $('#ansgo');
      const count = () => { const n = f.value.trim().length; $('#acount').textContent = n < v.minAnswer ? `${n} / ${v.minAnswer}` : ''; go.disabled = n < v.minAnswer; };
      f.oninput = count; count();
      go.onclick = async () => {
        busy(go, true); box.querySelector('.no.small')?.remove();
        try { v = await api('explain/answer', { topic: id, ch, answer: f.value }); if (!box.isConnected) return; if (v.passed) { toast('Chapter done'); redraw(); } else draw(); }
        catch (e) { if (box.isConnected) { busy(go, false, 'Answer'); count(); toast(e.message); } }
      };
      $('#rewrite').onclick = () => { draft = v.text; v = { ...v, stage: 'write' }; draw(); };
    }
  };
  draw();
}

function snippet(box) {
  const lang = box.dataset.lang; let ed = null;
  box.addEventListener('click', e => { if (e.target.classList.contains('exp')) e.target.classList.add('show'); });
  $('[data-act=edit]', box).onclick = e => {
    if (ed) { ed.set(box.dataset.code); return; }
    ed = editor(box.dataset.code, { onSubmit: run, label: 'Example code' });
    $('pre', box).replaceWith(ed); e.currentTarget.textContent = 'Restore original'; ed.focusEnd();
  };
  const btn = $('[data-act=run]', box); btn.onclick = run;
  async function run() {
    btn.disabled = true; btn.textContent = 'Building…';
    let out = $('.out', box); if (!out) { out = document.createElement('pre'); out.className = 'out'; box.append(out); }
    try {
      const r = await api('run', { lang, source: ed ? ed.get() : box.dataset.code });
      out.innerHTML = r.stage === 'compile' ? `<span class="err">Does not compile</span>\n${esc(r.log)}` : `${esc(r.stdout) || (r.ok ? '<span class="muted">(no output)</span>' : '')}${r.ok ? '' : `<span class="err">${esc(r.info)}</span>\n${esc(r.report)}`}`;
      if (!ed) $$('.exp', box).forEach(x => x.classList.add('show'));
    } catch (e) { out.textContent = e.message; }
    btn.disabled = false; btn.textContent = 'Run';
  }
}

/* ---------- quiz ---------- */
async function quizPage(id) {
  const t = await api(`topic?topic=${id}`);
  nav(t, 'quiz');
  const left = t.chapters.filter(c => !c.done);
  if (!t.quizOpen && !t.quizPassed) return `<div class="quiz">${modes(t, 'quiz')}${t.hasLab && !t.practice ? `<div class="resume"><div>Don't want to write notes? The lab opens the problems too: no notes needed.</div><a class="btn" href="#/${id}/lab">Go to the lab →</a></div>` : ''}<h1>The quiz is locked</h1><p>It opens when every chapter is marked as done. Chapters left: ${left.length} of ${t.chapters.length}.</p><p class="muted">To mark a chapter as done, write notes in the panel next to the lecture (or tick "I write in a notebook") and press "Mark chapter as done".</p><ul>${left.map(c => `<li><a href="#/${id}/ch/${c.id}">${esc(c.title)}</a></li>`).join('')}</ul></div>`;
  const gen = t.left < 15;
  return { html: `<div class="quiz">${modes(t, 'quiz')}<h1>${t.quizPassed ? 'Quiz passed' : 'Quiz'}</h1>
    <p style="margin:0">${t.size} questions over all chapters, ${Math.ceil(t.size * t.pass)} right answers to pass. A question you have seen never comes up again. If you fail, the next attempt has new questions, starting with the chapters where you made mistakes.</p>
    <div class="row"><button id="start" type="button">${t.activeQuiz ? 'Continue attempt' : t.history.length ? 'New attempt' : 'Start'}</button>${t.practice ? `<a class="btn second" href="#/${id}/tasks">Go to problems</a>` : ''}</div>
    <div class="row between"><p class="muted small" style="margin:0">Questions you have not seen yet: ${t.left}.${gen ? ' When they run out, questions with new numbers are generated.' : ''}</p>${gen ? '<button class="second" id="refill" type="button">Write more questions with Gemini</button>' : ''}</div>
    ${t.history.length ? `<div><h3>Attempts</h3><div class="tbl"><table><tbody>${[...t.history].reverse().map(h => `<tr><td>${when(h.at)}</td><td>${h.score} of ${h.total}</td><td class="${h.passed ? 'ok' : 'no'}">${h.passed ? 'passed' : 'failed'}</td><td class="muted">${Math.max(1, Math.round(h.ms / 60000))} min</td></tr>`).join('')}</tbody></table></div></div>` : ''}</div>`,
  init() {
    $('#start').onclick = async () => { try { runQuiz(t, await api('quiz/start', { topic: id })); } catch (e) { toast(e.message); } };
    if ($('#refill')) $('#refill').onclick = async e => {
      const b = e.currentTarget; b.disabled = true; b.textContent = 'Gemini is writing questions…';
      try { const r = await api('quiz/refill', { topic: id }); toast(`Questions added: ${r.added}`); return route(); } catch (x) { toast(x.message); }
      b.disabled = false; b.textContent = 'Write more questions with Gemini';
    };
  } };
}
function runQuiz(t, a) {
  const ans = { ...a.saved }; let i = 0, sure = false;
  const has = q => q.type === 'many' ? ans[q.id]?.length : ans[q.id] !== undefined && ans[q.id] !== '';
  const save = debounce(() => api('quiz/save', { topic: t.id, id: a.id, answers: ans }).catch(e => toast(e.message)), 400);
  cleanup.push(() => save.flush());
  app.innerHTML = '<div class="quiz"><div class="row between"><b id="qpos"></b><span class="muted small">Answers are saved; you can leave and continue later.</span></div><div class="dots"></div><div class="qcard"></div><div class="row between"><button class="second" id="prev" type="button">Back</button><button id="nextq" type="button">Next</button></div></div>';
  const dots = () => { $('.dots').innerHTML = a.qs.map((q, k) => `<button type="button" data-k="${k}" class="${has(q) ? 'has' : ''}" ${k === i ? 'aria-current="true"' : ''} aria-label="Question ${k + 1}">${k + 1}</button>`).join(''); $$('.dots button').forEach(b => b.onclick = () => { i = +b.dataset.k; draw(); }); };
  const foot = () => { const empty = a.qs.filter(q => !has(q)).length; $('#qpos').textContent = `Question ${i + 1} of ${a.qs.length} · answered ${a.qs.length - empty}`; $('#prev').disabled = !i; $('#nextq').textContent = i < a.qs.length - 1 ? 'Next' : sure && empty ? `Submit, ${empty} unanswered` : 'Submit quiz'; };
  const draw = () => {
    const q = a.qs[i]; sure = false; dots();
    $('.qcard').innerHTML = `<div class="qtext">${inline(q.q)}</div>${q.code ? `<pre><code>${hl(q.code)}</code></pre>` : ''}` + (q.type === 'text'
      ? `<div><input type="text" id="qa" autocomplete="off" aria-label="Answer" placeholder="Exact program output" value="${esc(ans[q.id] ?? '')}" style="font-family:var(--mono)"><p class="muted small" style="margin:6px 0 0">If there are several output lines, separate them with spaces.</p></div>`
      : `<div class="opts">${q.type === 'many' ? '<p class="muted small" style="margin:0">Several answers are right, tick all of them.</p>' : ''}${q.opts.map((o, k) => `<label class="opt"><input type="${q.type === 'many' ? 'checkbox' : 'radio'}" name="qo" value="${k}" ${[].concat(ans[q.id] ?? []).includes(k) ? 'checked' : ''}><span>${inline(o)}</span></label>`).join('')}</div>`);
    if (q.type === 'text') { const f = $('#qa'); f.oninput = () => { ans[q.id] = f.value; dots(); foot(); save(); }; f.onkeydown = e => { if (e.key === 'Enter') step(); }; f.focus(); }
    else $$('[name=qo]').forEach(x => x.onchange = () => { ans[q.id] = q.type === 'many' ? $$('[name=qo]:checked').map(y => +y.value) : +x.value; dots(); foot(); save(); });
    foot(); window.scrollTo(0, 0);
  };
  const step = async () => {
    if (i < a.qs.length - 1) { i++; return draw(); }
    if (a.qs.some(q => !has(q)) && !sure) { sure = true; return foot(); }
    $('#nextq').disabled = true;
    try { await save.flush(); const r = await api('quiz/finish', { topic: t.id, id: a.id, answers: ans }); nav(await api(`topic?topic=${t.id}`), 'quiz'); review(t, r); }
    catch (e) { toast(e.message); $('#nextq').disabled = false; }
  };
  $('#prev').onclick = () => { i--; draw(); }; $('#nextq').onclick = step;
  draw();
}
function review(t, r) {
  const ch = Object.fromEntries(t.chapters.map(c => [c.id, c.title])), weak = [...new Set(r.wrong.map(w => w.ch))].sort();
  app.innerHTML = `<div class="quiz"><div><div class="score ${r.passed ? 'ok' : 'no'}">${r.score} of ${r.total}</div><h2>${r.passed ? 'Quiz passed, practice is open' : 'Below 80%'}</h2></div>
    ${weak.length ? `<div><p style="margin:0 0 6px">${r.passed ? 'Where you made mistakes:' : 'Reread before a new attempt:'}</p><ul style="margin:0">${weak.map(c => `<li><a href="#/${t.id}/ch/${c}">${esc(ch[c])}</a></li>`).join('')}</ul></div>` : ''}
    <div class="row">${r.passed ? `<a class="btn" href="#/${t.id}/tasks">Go to problems</a>` : ''}<button class="second" id="again" type="button">Back to attempts</button></div>
    ${[...r.review].sort((a, b) => a.correct - b.correct).map(q => `<div class="qcard"><div class="${q.correct ? 'ok' : 'no'}">${q.correct ? 'Right' : 'Wrong'} <span class="muted" style="font-weight:400">${esc(ch[q.ch])}</span></div><div class="qtext">${inline(q.q)}</div>${q.code ? `<pre><code>${hl(q.code)}</code></pre>` : ''}${q.type === 'text' ? `<div>Your answer: <code>${esc(q.given ?? '') || 'empty'}</code>${q.correct ? '' : `, right: <code>${esc(q.ans[0])}</code>`}</div>` : `<div class="opts">${q.opts.map((o, k) => { const g = [].concat(q.given ?? []).includes(k), ok = q.right.includes(k); return `<div class="opt ${ok ? 'right' : g ? 'wrong' : ''}" style="cursor:default"><span>${inline(o)}${g ? ' <span class="muted small">(your answer)</span>' : ''}</span></div>`; }).join('')}</div>`}<div class="why">${inline(q.why)}</div></div>`).join('')}</div>`;
  $('#again').onclick = route; window.scrollTo(0, 0);
}

/* ---------- lab ---------- */
// Quiz and lab are two ways to open the problems; a topic with a lab shows a switch between them.
const modes = (t, at) => t.hasLab ? `<div class="modes" role="group" aria-label="How to open the problems">${[['quiz', 'Quiz', '20 questions, needs notes'], ['lab', 'Lab', '10 pieces of code, timed']].map(([k, name, sub]) => `<a href="#/${t.id}/${k}" ${k === at ? 'aria-current="page"' : ''}><b>${name}${k === 'quiz' && t.quizPassed || k === 'lab' && t.labPassed ? ' ✓' : ''}</b><span class="muted small">${sub}</span></a>`).join('')}</div>` : '';
const secs = s => s < 1e-6 ? `${(s * 1e9).toFixed(1)} ns` : s < 1e-3 ? `${(s * 1e6).toFixed(1)} µs` : s < 1 ? `${(s * 1e3).toFixed(s < 1e-2 ? 2 : 1)} ms` : `${s.toFixed(2)} s`;
const big = n => n >= 1e9 && n % 1e8 === 0 ? `${n / 1e9}e9` : n >= 1e6 && n % 1e5 === 0 ? `${n / 1e6}M` : n >= 1e3 && n % 100 === 0 && (n >= 1e4 || n % 1000 === 0) ? `${n / 1e3}k` : String(n);
const times = x => x >= 100 ? `×${Math.round(x)}` : `×${x.toFixed(x >= 10 ? 0 : 1)}`;
// Growth functions, the same as CLASSES in lib/lab.js: predictions are drawn from the first measured point.
const lg2 = Math.log2;
const GROW = { '1': () => 1, 'log n': lg2, 'sqrt n': Math.sqrt, 'n': n => n, 'n log log n': n => n * lg2(lg2(n)), 'n log n': n => n * lg2(n), 'n^1.58': n => n ** lg2(3),
  'n sqrt n': n => n * Math.sqrt(n), 'n^2': n => n * n, 'n^3': n => n ** 3, 'phi^n': n => 1.618034 ** n, '2^n': n => 2 ** n, 'n 2^n': n => n * 2 ** n };
const predict = (k, ns) => GROW[k](ns.at(-1)) / GROW[k](ns[0]);

// Log-log plot: a power law is a straight line whose slope is the exponent.
function chart(points, item) {
  const W = 560, H = 250, L = 62, R = 14, T = 12, B = 34, ns = points.map(p => p.n), n0 = ns[0], s0 = points[0].sec;
  const lines = item.opts.map(o => ({ ...o, pts: Array.from({ length: 41 }, (_, i) => { const n = n0 * (ns.at(-1) / n0) ** (i / 40); return { n, sec: s0 * GROW[o.key](n) / GROW[o.key](n0) }; }) }));
  const xs = ns.map(Math.log), lo = Math.min(...points.map(p => Math.log(p.sec))), hi0 = Math.max(...points.map(p => Math.log(p.sec)));
  const keep = lines.filter(l => l.key === item.right || l.key === item.given).flatMap(l => l.pts.map(p => Math.log(p.sec)));
  const ylo = lo - 0.4, yhi = Math.max(hi0, ...keep) + 0.4;
  const X = v => L + (v - xs[0]) / (xs.at(-1) - xs[0] || 1) * (W - L - R), Y = v => T + (yhi - v) / (yhi - ylo || 1) * (H - T - B);
  const path = pts => pts.map((p, i) => `${i ? 'L' : 'M'}${X(Math.log(p.n)).toFixed(1)},${Y(Math.log(p.sec)).toFixed(1)}`).join('');
  const cls = l => l.key === item.right ? 'right' : l.key === item.given ? 'wrong' : 'other';
  const yt = [lo, hi0];
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Measured time against n on log-log axes, with the predictions of each option">
    <defs><clipPath id="plot"><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/></clipPath></defs>
    <rect class="frame" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/>
    ${ns.map(n => `<line class="grid" x1="${X(Math.log(n))}" x2="${X(Math.log(n))}" y1="${T}" y2="${H - B}"/><text x="${X(Math.log(n))}" y="${H - B + 16}" text-anchor="middle">${big(n)}</text>`).join('')}
    ${yt.map(v => `<text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${secs(Math.exp(v))}</text>`).join('')}
    <text x="${W - R}" y="${H - 4}" text-anchor="end">n (log scale)</text>
    <g clip-path="url(#plot)">${lines.filter(l => cls(l) === 'other').concat(lines.filter(l => cls(l) !== 'other')).map(l => `<path class="pred ${cls(l)}" d="${path(l.pts)}"/>`).join('')}
    <path class="meas" d="${path(points)}"/>${points.map(p => `<circle class="meas" cx="${X(Math.log(p.n))}" cy="${Y(Math.log(p.sec))}" r="4"/>`).join('')}</g></svg>`;
}

function measured(points, item) {
  const ns = points.map(p => p.n), got = points.at(-1).sec / points[0].sec;
  const opts = [...item.opts].sort((a, b) => predict(a.key, ns) - predict(b.key, ns));
  const near = opts.reduce((b, o) => Math.abs(Math.log(predict(o.key, ns) / got)) < Math.abs(Math.log(predict(b.key, ns) / got)) ? o : b);
  return `<div class="lab-out">${chart(points, item)}
    <div class="legend small"><span><i class="meas"></i>measured</span><span><i class="right"></i>${esc(item.opts.find(o => o.key === item.right).label)} (right)</span>${item.given !== item.right ? `<span><i class="wrong"></i>${esc(item.opts.find(o => o.key === item.given).label)} (your answer)</span>` : ''}<span><i class="other"></i>other options</span></div>
    <div class="tbl"><table class="list"><thead><tr><th>n</th><th class="c">time per call</th><th class="c">growth</th></tr></thead><tbody>${points.map((p, i) => `<tr><td>${p.n.toLocaleString('en-US')}</td><td class="c">${secs(p.sec)}</td><td class="c">${i ? times(p.sec / points[i - 1].sec) : ''}</td></tr>`).join('')}</tbody></table></div>
    <p>From n = ${big(ns[0])} to n = ${big(ns.at(-1))} the time grew <b>${times(got)}</b>. What each option predicts for that step:</p>
    <ul class="growth">${opts.map(o => `<li class="${o.key === item.right ? 'ok' : o.key === item.given ? 'no' : ''}">${esc(o.label)}: ${times(predict(o.key, ns))}${o.key === near.key ? ' ← closest to the measurement' : ''}</li>`).join('')}</ul>
    <p class="muted small">Real timings are noisy: caches and memory allocation can bend the line by a factor of 2. Look at which prediction is closest, not for an exact match.</p></div>`;
}

async function labPage(id) {
  const [t, l] = await Promise.all([api(`topic?topic=${id}`), api(`lab?topic=${id}`)]);
  nav(t, 'quiz');
  return { html: `<div class="quiz">${modes(t, 'lab')}<h1>${l.passed ? 'Lab passed' : 'Lab'}</h1>
    <p>${l.size} pieces of code. For each one pick its time complexity. Then the server compiles it and times it for growing n, and the chart shows which prediction the real measurement follows. ${Math.ceil(l.size * l.pass)} right answers open the problems, the same as the quiz. No notes needed.</p>
    <div class="row"><button id="start" type="button">${l.active ? 'Continue attempt' : l.history.length ? 'New attempt' : 'Start'}</button>${t.practice ? `<a class="btn second" href="#/${id}/tasks">Go to problems</a>` : ''}</div>
    <p class="muted small">Pieces of code you have not seen yet: ${l.unseen} of ${l.total}. When they run out, the ones you saw longest ago come back.</p>
    ${l.history.length ? `<div><h3>Attempts</h3><div class="tbl"><table><tbody>${[...l.history].reverse().map(h => `<tr><td>${when(h.at)}</td><td>${h.score} of ${h.total}</td><td class="${h.passed ? 'ok' : 'no'}">${h.passed ? 'passed' : 'failed'}</td><td class="muted">${Math.max(1, Math.round(h.ms / 60000))} min</td></tr>`).join('')}</tbody></table></div></div>` : ''}</div>`,
  init() { $('#start').onclick = async () => { try { runLab(t, await api('lab/start', { topic: id })); } catch (e) { toast(e.message); } }; } };
}

function runLab(t, a) {
  let i = a.items.findIndex(x => !x.given), sure = false;
  if (i < 0) i = a.items.length - 1;
  const runs = new Map();
  app.innerHTML = '<div class="quiz"><div class="row between"><b id="qpos"></b><span class="muted small">Your first answer counts. You can leave and continue later.</span></div><div class="dots"></div><div class="qcard" id="lcard"></div><div class="row between"><button class="second" id="prev" type="button">Back</button><button id="nextq" type="button">Next</button></div></div>';
  const dots = () => { $('.dots').innerHTML = a.items.map((x, k) => `<button type="button" data-k="${k}" class="${x.given ? (x.correct ? 'good' : 'bad') : ''}" ${k === i ? 'aria-current="true"' : ''} aria-label="Item ${k + 1}${x.given ? (x.correct ? ', right' : ', wrong') : ''}">${k + 1}</button>`).join(''); $$('.dots button').forEach(b => b.onclick = () => { i = +b.dataset.k; draw(); }); };
  const foot = () => { const done = a.items.filter(x => x.given).length, empty = a.items.length - done; $('#qpos').textContent = `Code ${i + 1} of ${a.items.length} · right ${a.items.filter(x => x.correct).length} of ${done}`; $('#prev').disabled = !i; $('#nextq').textContent = i < a.items.length - 1 ? 'Next' : sure && empty ? `Finish, ${empty} unanswered` : 'Finish lab'; };
  async function measure(x) {
    const box = $('#meas'); if (!box) return;
    if (!runs.has(x.id)) runs.set(x.id, api('lab/measure', { topic: t.id, item: x.id }));
    box.innerHTML = `<p class="muted"><span class="spin"></span> Compiling and timing for n = ${x.ns.map(big).join(', ')}…</p>`;
    try {
      const r = await runs.get(x.id);
      if (a.items[i] !== x || !$('#meas')) return;
      $('#meas').innerHTML = r.ok ? measured(r.points, x) + '<button class="second" id="again" type="button">Measure again</button>' : `<p class="no">${esc(r.error)}</p><button class="second" id="again" type="button">Try again</button>`;
    } catch (e) { runs.delete(x.id); if (a.items[i] === x && $('#meas')) $('#meas').innerHTML = `<p class="no">${esc(e.message)}</p><button class="second" id="again" type="button">Try again</button>`; }
    const again = $('#again'); if (again) again.onclick = () => { runs.delete(x.id); measure(x); };
  }
  const draw = () => {
    const x = a.items[i]; sure = false; dots();
    const how = x.prepNote ? `<code>in</code> is ${esc(x.prepNote)}. Timed call: <code>${esc(x.call)}</code>` : `Timed call: <code>${esc(x.call.replace(/\bin\b/g, 'n'))}</code>`;
    $('#lcard').innerHTML = `<div class="qtext">${inline(x.q)}</div><div class="muted small">${how}</div><pre><code>${hl(x.code)}</code></pre>
      <div class="opts">${x.opts.map(o => `<label class="opt ${x.given ? (o.key === x.right ? 'right' : o.key === x.given ? 'wrong' : '') : ''}"><input type="radio" name="qo" value="${esc(o.key)}" ${o.key === x.given ? 'checked' : ''} ${x.given ? 'disabled' : ''}><span>${esc(o.label)}${x.given && o.key === x.given ? ' <span class="muted small">(your answer)</span>' : ''}</span></label>`).join('')}</div>
      ${x.given ? `<div class="why"><b class="${x.correct ? 'ok' : 'no'}">${x.correct ? 'Right.' : 'Wrong.'}</b> ${inline(x.why)}</div><div id="meas"></div>` : '<div><button id="check" type="button" disabled>Check and measure</button></div>'}`;
    if (x.given) measure(x);
    else {
      $$('[name=qo]').forEach(r => r.onchange = () => { $('#check').disabled = false; });
      $('#check').onclick = async e => {
        const pick = $('[name=qo]:checked')?.value; if (!pick) return;
        e.currentTarget.disabled = true;
        try { Object.assign(x, await api('lab/answer', { topic: t.id, id: a.id, item: x.id, choice: pick })); draw(); }
        catch (err) { toast(err.message); if ($('#check')) $('#check').disabled = false; }
      };
    }
    foot(); window.scrollTo(0, 0);
  };
  const step = async () => {
    if (i < a.items.length - 1) { i++; return draw(); }
    if (a.items.some(x => !x.given) && !sure) { sure = true; return foot(); }
    $('#nextq').disabled = true;
    try { const r = await api('lab/finish', { topic: t.id, id: a.id }); nav(await api(`topic?topic=${t.id}`), 'quiz'); labResult(t, r); }
    catch (e) { toast(e.message); $('#nextq').disabled = false; }
  };
  $('#prev').onclick = () => { i--; draw(); }; $('#nextq').onclick = step;
  draw();
}
function labResult(t, r) {
  const ch = Object.fromEntries(t.chapters.map(c => [c.id, c.title])), weak = [...new Set(r.wrong.map(w => w.ch))].sort();
  app.innerHTML = `<div class="quiz"><div><div class="score ${r.passed ? 'ok' : 'no'}">${r.score} of ${r.total}</div><h2>${r.passed ? 'Lab passed, practice is open' : 'Below 80%'}</h2></div>
    ${weak.length ? `<div><p style="margin:0 0 6px">${r.passed ? 'Where you made mistakes:' : 'Worth a look before a new attempt:'}</p><ul style="margin:0">${weak.map(c => `<li><a href="#/${t.id}/ch/${c}">${esc(ch[c])}</a></li>`).join('')}</ul></div>` : ''}
    <div class="row">${r.passed ? `<a class="btn" href="#/${t.id}/tasks">Go to problems</a>` : ''}<button class="second" id="again" type="button">Back to the lab</button></div></div>`;
  $('#again').onclick = route; window.scrollTo(0, 0);
}

/* ---------- practice ---------- */
async function tasksPage(id) {
  const t = await api(`topic?topic=${id}`);
  nav(t, 'tasks');
  if (!t.practice) return `<div class="quiz"><h1>Practice is locked</h1><p>Pass the quiz first: at least ${Math.ceil(t.size * t.pass)} of ${t.size} right answers.${t.hasLab ? ' Or pass the lab: 8 of 10.' : ''}</p><p class="row"><a class="btn" href="#/${id}/quiz">Go to the quiz</a>${t.hasLab ? `<a class="btn" href="#/${id}/lab">Go to the lab</a>` : ''}</p></div>`;
  const ch = Object.fromEntries(t.chapters.map(c => [c.id, c.title]));
  return `<div class="page"><h1>Problems</h1><p>Solved ${t.solved} of ${t.tasks.length}, ${t.kg} of ${t.plates.reduce((s, p) => s + p.kg, 0)} kg lifted. Sorted from easy to hard; the grey label is the chapter the problem practises.</p>
    <div class="tbl"><table class="list"><thead><tr><th class="c">#</th><th>Name</th><th class="c wide">Language</th><th class="c">Weight</th><th class="c">Status</th></tr></thead>
    <tbody>${[...t.tasks].sort((a, b) => a.kg - b.kg).map((x, k) => `<tr class="${x.solved ? 'solved' : ''}"><td class="c">${k + 1}</td><td><span class="tag muted small">${esc(ch[x.ch])}</span><a href="#/${id}/task/${x.id}">${esc(x.title)}</a></td><td class="c wide">${x.langs.map(l => l === 'c' ? 'C' : 'C++').join(', ')}</td><td class="c">${x.kg} kg</td><td class="c">${x.solved ? '<span class="ok">✓ solved</span>' : x.tries ? `<span class="muted">${x.tries === 1 ? '1 try' : `${x.tries} tries`}</span>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
}
const VERD = { OK: 'Accepted', WA: 'Wrong answer', RE: 'Runtime error', TL: 'Time limit exceeded', ML: 'Memory limit exceeded', CE: 'Compilation error', LEAK: 'Memory leak', OL: 'Output limit exceeded', FORBIDDEN: 'Forbidden technique', ERR: 'Judge failure' };
async function taskPage(id, tid) {
  const [t, x] = await Promise.all([api(`topic?topic=${id}`), api(`task?topic=${id}&task=${tid}`)]);
  nav(t, 'tasks');
  let lang = x.lang, drafts = { ...x.drafts };
  const extra = r => r.editorial ? `<details><summary>Editorial and reference solution</summary><div class="prose">${md(r.editorial)}</div>${Object.entries(r.solution).map(([l, s]) => `<div class="snip"><div class="snip-bar"><span>${l === 'c' ? 'C' : 'C++'}</span></div><pre><code>${hl(s)}</code></pre></div>`).join('')}</details>` : '';
  const subs = L => L.length ? `<details><summary>Submissions: ${L.length}</summary><div class="tbl"><table><tbody>${L.map((s, k) => `<tr><td>${when(s.at)}</td><td class="${s.verdict === 'OK' ? 'ok' : 'no'}">${VERD[s.verdict] || s.verdict}</td><td>${s.passed}/${s.total}</td><td><button class="quiet" data-sub="${k}" type="button">Load code</button></td></tr>`).join('')}</tbody></table></div></details>` : '';
  return { html: `<div class="solve"><section class="stmt"><div><a href="#/${id}/tasks" class="small">← All problems</a><div class="head"><h1>${esc(x.title)}</h1><div class="small">time limit per test: ${x.tl / 1000} s<br>memory limit per test: ${x.ml} MB<br>weight: ${x.kg} kg, tests: ${x.total}</div></div></div>
    <div class="prose">${md(x.text)}<p class="muted small">Your code is built with AddressSanitizer and UndefinedBehaviorSanitizer: out-of-bounds access, undefined behaviour and memory leaks fail the test.</p></div>
    ${x.samples.length ? `<h3>${x.samples.length > 1 ? 'Examples' : 'Example'}</h3>` : ''}${x.samples.map(s => `<div class="sample"><h4>Input</h4><pre>${esc(s.in)}</pre><h4>Output</h4><pre>${esc(s.out)}</pre></div>`).join('')}
    ${x.hints.map((h, k) => `<details><summary>Hint ${k + 1}</summary><div class="prose">${md(h)}</div></details>`).join('')}<div id="extra">${extra(x)}</div><div id="subs">${subs(x.subs)}</div></section>
    <section class="work"><div class="workbar">${x.langs.length > 1 ? `<select id="lang" aria-label="Language">${x.langs.map(l => `<option value="${l}" ${l === lang ? 'selected' : ''}>${l === 'c' ? 'C17' : 'C++20'}</option>`).join('')}</select>` : `<span class="muted small">${lang === 'c' ? 'C17' : 'C++20'}</span>`}<button class="quiet" id="reset" type="button">Reset</button><span class="sp"></span>${x.grader ? '' : '<button class="second" id="try" type="button" title="Run your code on your own input without submitting">Run on my input</button>'}<button id="send" type="button" title="Ctrl+Enter">Submit</button></div><div id="edhost" style="display:contents"></div><div id="custom" class="custom" hidden><textarea id="stdin" rows="4" aria-label="Custom input">${esc(x.samples[0]?.in ?? '')}</textarea><button class="second" id="rungo" type="button" style="margin-top:8px">Run</button></div><div class="res" id="res" aria-live="polite"></div></section></div>`,
  init() {
    const save = debounce(() => api('task/draft', { topic: id, task: tid, lang, source: ed.get() }).catch(e => toast(e.message)), 800);
    const ed = editor(drafts[lang] ?? x.starter[lang], { onChange: () => save(), onSubmit: send });
    cleanup.push(() => save.flush());
    $('#edhost').append(ed);
    const res = $('#res');
    if ($('#lang')) $('#lang').onchange = async e => { await save.flush(); drafts[lang] = ed.get(); lang = e.target.value; ed.set(drafts[lang] ?? x.starter[lang]); };
    $('#reset').onclick = e => { const b = e.currentTarget; if (b.dataset.sure) { ed.set(x.starter[lang]); save(); b.textContent = 'Reset'; delete b.dataset.sure; } else { b.dataset.sure = 1; b.textContent = 'Really erase the code?'; setTimeout(() => { if (b.dataset.sure) { delete b.dataset.sure; b.textContent = 'Reset'; } }, 4000); } };
    let list = x.subs;
    const bind = () => $$('[data-sub]').forEach(b => b.onclick = () => { const s = list[+b.dataset.sub]; if (s.lang !== lang) { drafts[lang] = ed.get(); lang = s.lang; if ($('#lang')) $('#lang').value = lang; } ed.set(s.source); save(); toast('Code loaded into the editor'); });
    bind();
    let busy = false;
    async function send() {
      if (busy) return; busy = true; $('#send').disabled = true;
      res.innerHTML = '<div class="verdict wait">Judging…</div>';
      try {
        await save.flush();
        const r = await api('task/submit', { topic: id, task: tid, lang, source: ed.get() });
        if (!$('#res')) return;
        const bad = r.tests.find(q => q.verdict !== 'OK');
        res.innerHTML = `<div><div class="verdict ${r.verdict}">${VERD[r.verdict] || r.verdict}</div><div>${esc(r.message)}${r.verdict === 'OK' ? `, worst time ${r.maxMs} ms` : ''}</div>${bad && r.tests.length < r.total ? '<div class="muted small">Testing stops at the first failed test; grey tests were not run.</div>' : ''}</div>
          ${r.tests.length ? `<div class="cells">${Array.from({ length: r.total }, (_, k) => { const q = r.tests[k]; return `<i class="${!q ? '' : q.verdict === 'OK' ? 'OK' : 'bad'}" title="${q ? `${q.verdict}, ${q.ms} ms` : 'not run'}">${k + 1}</i>`; }).join('')}</div>` : ''}
          ${bad ? `<div class="io"><div><h4>Input</h4><pre>${esc(bad.in)}</pre></div><div><h4>Expected</h4><pre>${esc(bad.expected)}</pre></div><div><h4>Got</h4><pre>${esc(bad.got) || '(empty)'}</pre></div></div>${bad.report ? `<div><h4 class="small" style="margin:0 0 4px">Sanitizer report</h4><pre>${esc(bad.report)}</pre></div>` : ''}` : ''}
          ${r.log ? `<details ${r.verdict === 'CE' ? 'open' : ''}><summary>${r.verdict === 'CE' ? 'Compiler errors' : 'Compiler warnings'}</summary><pre>${esc(r.log)}</pre></details>` : ''}`;
        res.scrollTop = 0;
        const y = await api(`task?topic=${id}&task=${tid}`);
        if (!$('#subs')) return;
        list = y.subs; $('#subs').innerHTML = subs(list); bind(); $('#extra').innerHTML = extra(y);
        nav(await api(`topic?topic=${id}`), 'tasks');
        if (r.verdict === 'OK') toast(`Solved, plus ${x.kg} kg`);
      } catch (e) { if ($('#res')) res.innerHTML = `<div class="verdict ERR">Failure</div><div>${esc(e.message)}</div>`; }
      finally { busy = false; if ($('#send')) $('#send').disabled = false; }
    }
    $('#send').onclick = send;
    if ($('#try')) {
      $('#try').onclick = () => { $('#custom').hidden = !$('#custom').hidden; };
      $('#rungo').onclick = async e => {
        const b = e.currentTarget; b.disabled = true;
        try { const r = await api('run', { lang, source: ed.get(), input: $('#stdin').value }); res.innerHTML = r.stage === 'compile' ? `<div class="verdict CE">Does not compile</div><pre>${esc(r.log)}</pre>` : `<div class="${r.ok ? 'ok' : 'no'}">${r.ok ? `Finished in ${r.ms} ms` : esc(r.info)}</div><pre>${esc(r.stdout) || '(no output)'}</pre>${r.report ? `<pre>${esc(r.report)}</pre>` : ''}`; } catch (x) { toast(x.message); }
        b.disabled = false;
      };
    }
  } };
}

/* ---------- routes ---------- */
async function route() {
  const my = ++seq;
  count(); sendTime(); where = null; spent = 0;
  for (const f of cleanup.splice(0)) { try { await f(); } catch { /* the save error has already been shown */ } }
  const [id, page, arg] = location.hash.replace(/^#\/?/, '').split('/');
  try {
    const v = !id ? await home() : page === 'stats' ? await statsPage(id) : page === 'quiz' ? await quizPage(id) : page === 'lab' ? await labPage(id) : page === 'tasks' ? await tasksPage(id) : page === 'task' ? await taskPage(id, arg) : await lecture(id, arg);
    if (my !== seq) return;
    if (id) where = v.html && v.at || (page === 'quiz' || page === 'lab' ? { topic: id, kind: 'quiz' } : page === 'tasks' ? { topic: id, kind: 'task' } : page === 'task' ? { topic: id, kind: 'task', item: 'task:' + arg } : null);
    app.innerHTML = v.html ?? v; v.init?.(); window.scrollTo(0, 0); app.focus({ preventScroll: true });
  } catch (e) { if (my === seq) fail(e); }
}
addEventListener('hashchange', route);
addEventListener('beforeunload', () => cleanup.forEach(f => f()));
const isDark = () => { const d = document.documentElement; return d.dataset.theme ? d.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
const themeLabel = () => { $('#theme').textContent = isDark() ? '☀ Light' : '☾ Dark'; $('#theme').title = isDark() ? 'Switch to the light theme' : 'Switch to the dark theme'; };
$('#theme').onclick = () => { const d = document.documentElement; d.dataset.theme = isDark() ? 'light' : 'dark'; themeLabel(); try { localStorage.setItem('theme', d.dataset.theme); } catch { /* theme is not remembered */ } };
themeLabel();
route();
