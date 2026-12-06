import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { roadmap, topic } from './lib/content.js';
import { topicState, save } from './lib/store.js';
import * as quiz from './lib/quiz.js';
import * as lab from './lib/lab.js';
import * as explain from './lib/explain.js';
import { addTime, totals, addDays } from './lib/stats.js';
import { judge, runSnippet } from './lib/judge.js';
import { ask } from './lib/gemini.js';
import { translateChapter, readRu } from './lib/translate.js';

const PORT = Number(process.env.PORT) || 4747;
const PUB = path.join(import.meta.dirname, 'public');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const MIN_NOTE = 200;

class Fail extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const need = (cond, status, msg) => { if (!cond) throw new Fail(status, msg); };

const notesDone = (st, id) => { const n = st.notes[id]; return !!n?.done && (n.paper || (n.text || '').trim().length >= MIN_NOTE); };
// A chapter is done by notes or by an explanation that passed.
const chapterDone = (st, id) => notesDone(st, id) || !!st.explain?.[id]?.passed;
const doneAt = (st, id) => notesDone(st, id) ? st.notes[id].doneAt : st.explain?.[id]?.passed ? st.explain[id].passedAt : null;
const busy = new Set();

function explainView(t, st, ch) {
  if (!t.explain?.[ch]) return null;
  const e = st.explain?.[ch] || {};
  return { stage: e.passed ? 'done' : e.stage || 'write', passed: !!e.passed, text: e.text || '', result: e.result || null, tries: e.tries || 0,
    question: e.question || '', answer: e.answer || '', answerOk: e.answerOk ?? null, answerReason: e.answerReason || '', min: explain.MIN, max: explain.MAX, minAnswer: explain.MIN_ANSWER };
}
async function gemini(key, fn) {
  need(!busy.has(key), 409, 'Gemini is already reading this chapter; wait for the answer');
  busy.add(key);
  try { return await fn(); } catch (e) { throw e.status ? e : new Fail(502, e.message); } finally { busy.delete(key); }
}
const quizOpen = (t, st) => t.chapters.every(c => chapterDone(st, c.id));
// Practice opens after the quiz or, in a topic that has one, after the lab.
const practiceOpen = (t, st) => st.quiz.passed || (t.lab.length > 0 && !!st.lab?.passed);
const LOCKED = 'Practice opens after scoring 80% on the quiz or the lab';

function summary(t, st) {
  const solved = t.tasks.filter(x => st.tasks[x.id]?.solved);
  return { id: t.id, title: t.title, chapters: t.chapters.length,
    chaptersDone: t.chapters.filter(c => chapterDone(st, c.id)).length,
    quizOpen: quizOpen(t, st), quizPassed: st.quiz.passed, hasLab: t.lab.length > 0, labPassed: !!st.lab?.passed, practice: practiceOpen(t, st),
    labBest: (st.lab?.history || []).reduce((m, h) => Math.max(m, h.score), 0), labAttempts: st.lab?.history.length || 0, best: st.quiz.history.reduce((m, h) => Math.max(m, h.score), 0),
    attempts: st.quiz.history.length, tasks: t.tasks.length, solved: solved.length,
    kg: solved.reduce((s, x) => s + x.kg, 0), plates: t.tasks.map(x => ({ kg: x.kg, solved: !!st.tasks[x.id]?.solved })), time: totals(st) };
}

const taskBrief = (x, st) => ({ id: x.id, title: x.title, kg: x.kg, langs: x.langs, ch: x.ch,
  solved: !!st.tasks[x.id]?.solved, tries: st.tasks[x.id]?.subs.length || 0 });

const routes = {
  'GET /api/home': async () => {
    const days = {};
    const groups = await Promise.all(roadmap.map(async g => ({ ...g, topics: await Promise.all(g.topics.map(async x => {
      const t = await topic(x.id);
      if (!t) return { ...x, ready: false };
      const st = topicState(t.id);
      addDays(days, t, st, doneAt);
      return { ...x, ready: true, ...summary(t, st) };
    })) })));
    return { roadmap: groups, days };
  },

  'GET /api/stats': async ({ t, st }) => ({ ...summary(t, st), history: st.quiz.history.map(({ at, ms, score, total, passed }) => ({ at, ms, score, total, passed })),
    chapters: t.chapters.map(c => ({ id: c.id, title: c.title, done: chapterDone(st, c.id), doneAt: doneAt(st, c.id), explained: !!st.explain?.[c.id]?.passed, sec: st.spent?.['ch:' + c.id] || 0,
      mistakes: st.quiz.history.reduce((s, h) => s + (h.wrong || []).filter(w => (w.ch ?? w) === c.id).length, 0) })),
    tasks: t.tasks.map(x => ({ ...taskBrief(x, st), solvedAt: st.tasks[x.id]?.solvedAt, sec: st.spent?.['task:' + x.id] || 0, last: st.tasks[x.id]?.subs?.at(-1)?.verdict })) }),
  'POST /api/time': async ({ t, st, body }) => {
    const item = t.chapters.some(c => 'ch:' + c.id === body.item) || t.tasks.some(x => 'task:' + x.id === body.item) ? body.item : null;
    const added = addTime(st, body.kind, item, Number(body.sec));
    if (added) save();
    return { added };
  },

  'GET /api/topic': async ({ t, st }) => ({ ...summary(t, st), lead: t.lead, minNote: MIN_NOTE, pass: quiz.PASS, size: quiz.SIZE,
    chapters: t.chapters.map(ch => (ch.ru ??= readRu(t.dir, ch.file), ch)).map(({ text, ru, file, ...c }) => ({ ...c, titleRu: ru?.title, done: chapterDone(st, c.id), explained: !!st.explain?.[c.id]?.passed, noteLen: (st.notes[c.id]?.text || '').trim().length })),
    tasks: t.tasks.map(x => taskBrief(x, st)), history: st.quiz.history, left: quiz.remaining(t, st), activeQuiz: !!st.quiz.active }),

  'GET /api/chapter': async ({ t, st, q }) => {
    const c = t.chapters.find(c => c.id === q.get('ch'));
    need(c, 404, 'No such chapter');
    c.ru ??= readRu(t.dir, c.file);
    const { ru, file, ...en } = c, note = st.notes[c.id] || { text: '', paper: false, done: false };
    const ex = explainView(t, st, c.id), notesOk = notesDone(st, c.id);
    return q.get('lang') === 'ru' && ru ? { ...en, ...ru, lang: 'ru', note, explain: ex, notesOk } : { ...en, lang: 'en', hasRu: !!ru, note, explain: ex, notesOk };
  },
  'POST /api/translate': async ({ t, body }) => {
    const c = t.chapters.find(c => c.id === body.ch);
    need(c, 404, 'No such chapter');
    if (!c.ru) {
      try { c.ru = await translateChapter(t.dir, c.id); }
      catch (e) { throw new Fail(502, 'Translation failed: ' + e.message); }
    }
    return { title: c.ru.title, text: c.ru.text, lang: 'ru' };
  },
  'POST /api/note': async ({ t, st, body }) => {
    need(t.chapters.some(c => c.id === body.ch), 404, 'No such chapter');
    const n = st.notes[body.ch] ??= { text: '', paper: false, done: false };
    if (typeof body.text === 'string') n.text = body.text.slice(0, 200000);
    if (typeof body.paper === 'boolean') n.paper = body.paper;
    if (typeof body.done === 'boolean') {
      need(!body.done || n.paper || n.text.trim().length >= MIN_NOTE, 400, `Notes first: at least ${MIN_NOTE} characters, or tick "in a notebook".`);
      n.done = body.done;
      if (n.done) n.doneAt ??= Date.now();
    }
    save();
    return { note: n, done: chapterDone(st, body.ch) };
  },
  'POST /api/explain': async ({ t, st, body }) => {
    const c = t.chapters.find(c => c.id === body.ch), rubric = t.explain?.[body.ch];
    need(c && rubric, 404, 'This chapter has no explanation check');
    const text = String(body.text || '').trim();
    const bad = explain.precheck(text, [c.text, (c.ru ??= readRu(t.dir, c.file))?.text || '']);
    need(!bad, 400, bad);
    return gemini(`${t.id}:${c.id}`, async () => {
      const d = explain.decide(rubric, text, await explain.judge(t.title, c.title, rubric, text));
      const e = (st.explain ??= {})[c.id] ??= {};
      Object.assign(e, { text, tries: (e.tries || 0) + 1, result: { points: d.points, traps: d.traps, covered: d.covered, total: d.total, ok: d.ok, feedback: d.feedback },
        stage: d.ok ? 'child' : 'write', question: d.ok ? d.question || rubric.points[0].hint : '', answer: '', answerOk: null, answerReason: '' });
      save();
      return explainView(t, st, c.id);
    });
  },
  'POST /api/explain/answer': async ({ t, st, body }) => {
    const c = t.chapters.find(c => c.id === body.ch), e = st.explain?.[body.ch];
    need(c && t.explain?.[body.ch], 404, 'This chapter has no explanation check');
    need(e?.stage === 'child' && e.question, 409, 'Explain the chapter first');
    const answer = String(body.answer || '').trim();
    need(answer.length >= explain.MIN_ANSWER, 400, `Answer in at least ${explain.MIN_ANSWER} characters`);
    need(answer.length <= 3000, 400, 'The answer is too long: at most 3000 characters');
    return gemini(`${t.id}:${c.id}`, async () => {
      const r = await explain.judgeAnswer(c.title, t.explain[c.id], e.question, answer);
      Object.assign(e, { answer, answerOk: r.ok, answerReason: r.reason });
      if (r.ok) { e.passed = true; e.passedAt ??= Date.now(); e.stage = 'done'; }
      save();
      return explainView(t, st, c.id);
    });
  },
  'GET /api/notes': async ({ t, st }) => ({ md: `# Notes: ${t.title}\n\n` + t.chapters.map(c => `## ${c.title}\n\n${st.notes[c.id]?.text || '(empty)'}\n`).join('\n') }),

  'POST /api/quiz/start': async ({ t, st }) => {
    need(quizOpen(t, st), 403, 'The quiz opens when every chapter has notes');
    const a = quiz.start(t, st);
    save();
    return quiz.publicView(a);
  },
  'POST /api/quiz/save': async ({ st, body }) => {
    need(st.quiz.active?.id === body.id, 409, 'This attempt is already finished');
    st.quiz.active.saved = body.answers || {};
    save();
    return { ok: true };
  },
  'POST /api/quiz/finish': async ({ t, st, body }) => {
    need(st.quiz.active?.id === body.id, 409, 'This attempt is already finished');
    const r = quiz.finish(t, st, body.answers || {});
    save();
    return r;
  },
  'POST /api/quiz/refill': async ({ t, st }) => {
    const n = await quiz.refill(t, st);
    save();
    return { added: n, left: quiz.remaining(t, st) };
  },

  'GET /api/lab': async ({ t, st }) => {
    need(t.lab.length, 404, 'This topic has no lab');
    const s = lab.labState(st);
    return { size: Math.min(lab.SIZE, t.lab.length), pass: lab.PASS, total: t.lab.length, unseen: t.lab.filter(x => !s.seen.includes(x.id)).length,
      history: s.history, passed: s.passed, active: !!s.active };
  },
  'POST /api/lab/start': async ({ t, st }) => {
    need(t.lab.length, 404, 'This topic has no lab');
    const a = lab.start(t, st);
    save();
    return lab.publicView(t, a);
  },
  'POST /api/lab/answer': async ({ t, st, body }) => {
    const r = lab.answer(t, st, String(body.id), String(body.item), String(body.choice));
    save();
    return r;
  },
  'POST /api/lab/measure': async ({ t, st, body }) => {
    const x = t.lab.find(x => x.id === body.item);
    need(x, 404, 'No such lab item');
    need(lab.mayMeasure(st, x.id), 403, 'Answer first, then measure');
    return lab.measure(x);
  },
  'POST /api/lab/finish': async ({ t, st, body }) => {
    const r = lab.finish(t, st, String(body.id));
    save();
    return r;
  },

  'GET /api/task': async ({ t, st, q }) => {
    need(practiceOpen(t, st), 403, LOCKED);
    const x = t.tasks.find(x => x.id === q.get('task'));
    need(x, 404, 'No such problem');
    const s = st.tasks[x.id] || { subs: [] };
    return { ...taskBrief(x, st), text: x.text, tl: x.tl || 2000, ml: x.ml || 256, starter: x.starter, grader: !!x.grader,
      samples: x.grader ? [] : x.tests.slice(0, x.samples || 1), total: x.tests.length, hints: x.hints || [],
      drafts: s.drafts || {}, lang: s.lang || x.langs[0], subs: (s.subs || []).slice(-30).reverse(),
      editorial: s.solved ? x.editorial : null, solution: s.solved ? x.solution : null };
  },
  'POST /api/task/draft': async ({ t, st, body }) => {
    need(t.tasks.some(x => x.id === body.task) && ['c', 'cpp'].includes(body.lang), 400, 'Bad request');
    const s = st.tasks[body.task] ??= { solved: false, subs: [], drafts: {} };
    (s.drafts ??= {})[body.lang] = String(body.source).slice(0, 100000);
    s.lang = body.lang;
    save();
    return { ok: true };
  },
  'POST /api/task/submit': async ({ t, st, body }) => {
    need(practiceOpen(t, st), 403, LOCKED);
    const x = t.tasks.find(x => x.id === body.task);
    need(x, 404, 'No such problem');
    need(x.langs.includes(body.lang), 400, 'This problem does not accept this language');
    need(x.tests.length, 500, 'This problem has no tests. Run npm run tests');
    const source = String(body.source || '').slice(0, 100000);
    const r = await judge(x, source, body.lang, x.tests);
    const s = st.tasks[x.id] ??= { solved: false, subs: [], drafts: {} };
    s.subs.push({ at: Date.now(), lang: body.lang, verdict: r.verdict, passed: r.passed, total: r.total, ms: r.maxMs, source });
    if (s.subs.length > 100) s.subs.shift();
    if (r.verdict === 'OK') { s.solved = true; s.solvedAt ??= Date.now(); }
    save();
    return { ...r, solved: s.solved, editorial: s.solved ? x.editorial : null, solution: s.solved ? x.solution : null };
  },
  'POST /api/run': async ({ body }) => runSnippet(String(body.source || '').slice(0, 100000), body.lang === 'c' ? 'c' : 'cpp', String(body.input || '').slice(0, 1 << 20)),

  'POST /api/ask': async ({ t, body }) => {
    const c = t.chapters.find(c => c.id === body.ch);
    need(c && String(body.question || '').trim(), 400, 'Empty question');
    const ru = body.lang === 'ru', text = ru && (c.ru ??= readRu(t.dir, c.file)) ? c.ru.text : c.text;
    const past = (Array.isArray(body.history) ? body.history : []).slice(-12)
      .map(m => `${m?.role === 'user' ? 'Student' : 'Teacher'}: ${String(m?.text || '').slice(0, 6000)}`).join('\n\n');
    return { answer: await ask(`You are a patient C and C++ teacher in a chat with a student who is reading the chapter "${c.title}" of the topic "${t.title}". Answer in ${ru ? 'Russian' : 'English'}, precisely, with short code where it helps. Do not solve whole problems for the student. Write math as plain text or inline code such as \`O(n log n)\`; never use LaTeX or dollar signs. Continue the conversation: the student may be replying to your previous message.\n\nChapter text:\n${text}\n\n${past ? `Conversation so far:\n${past}\n\n` : ''}Student: ${String(body.question).slice(0, 4000)}\n\nTeacher:`) };
  },
};

async function readBody(req) {
  const chunks = [];
  let n = 0;
  for await (const c of req) { n += c.length; need(n < 4 << 20, 413, 'Request too large'); chunks.push(c); }
  if (!n) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new Fail(400, 'Bad JSON'); }
}

const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

http.createServer(async (req, res) => {
  const json = (status, data) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)); };
  try {
    // The server runs the code it receives, so it accepts requests only from its own page.
    need(HOSTS.has(req.headers.host), 403, 'Open the site via localhost');
    const origin = req.headers.origin;
    need(!origin || HOSTS.has(origin.replace(/^http:\/\//, '')), 403, 'Foreign origin');
    const url = new URL(req.url, 'http://localhost');
    const fn = routes[`${req.method} ${url.pathname}`];
    if (fn) {
      if (req.method === 'POST') need((req.headers['content-type'] || '').startsWith('application/json'), 415, 'JSON required');
      const body = req.method === 'POST' ? await readBody(req) : {};
      const ctx = { q: url.searchParams, body };
      const id = url.searchParams.get('topic') || body.topic;
      if (id) { ctx.t = await topic(String(id)); need(ctx.t, 404, 'No such topic'); ctx.st = topicState(ctx.t.id); }
      else need(['/api/home', '/api/run'].includes(url.pathname), 400, 'No topic given');
      return json(200, await fn(ctx));
    }
    need(req.method === 'GET' && !url.pathname.startsWith('/api/'), 404, 'No such address');
    const file = path.join(PUB, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
    need(file.startsWith(PUB + path.sep), 403, 'Forbidden');
    const data = await readFile(file).catch(() => { throw new Fail(404, 'Not found'); });
    res.writeHead(200, { 'content-type': (MIME[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'cache-control': 'no-cache' });
    res.end(data);
  } catch (e) {
    if (!e.status) console.error(e);
    json(e.status || 500, { error: e.message });
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Oriko's Personal Gym is open: http://localhost:${PORT}`));
