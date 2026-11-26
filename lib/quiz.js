// Quiz: 20 questions, 80% to pass, a question that was shown is never given again.
import { randomInt, createHash } from 'node:crypto';
import { ask, STRONG } from './gemini.js';
import { runSnippet } from './judge.js';

export const SIZE = 20, PASS = 0.8, GENERATED = 5;

const shuffle = a => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = randomInt(i + 1); [r[i], r[j]] = [r[j], r[i]]; } return r; };
const rnd = (a, b) => randomInt(a, b + 1);
const hash = s => createHash('sha1').update(s).digest('hex').slice(0, 12);

// A question instance: the right answer stays on the server.
function instance(q) {
  const base = { id: q.id, ch: q.ch, q: q.q, code: q.code, lang: q.lang || 'cpp', why: q.why };
  if (q.ans) return { ...base, type: 'text', ans: [].concat(q.ans).map(String) };
  const right = [].concat(q.ok);
  const opts = shuffle([...right, ...q.no]);
  return { ...base, type: right.length > 1 ? 'many' : 'one', opts, right: right.map(r => opts.indexOf(r)).sort((a, b) => a - b) };
}

function fromTemplate(t, seen) {
  for (let i = 0; i < 60; i++) {
    const q = t.make({ rnd, shuffle, pick: a => a[randomInt(a.length)] });
    const id = 'g-' + t.id + '-' + hash(q.q + (q.code || ''));
    if (!seen.has(id)) return { ...q, id, ch: t.ch };
  }
  return null;
}

// Round-robin over chapters; chapters with mistakes in the last attempt come first.
function stratified(pool, n, weak) {
  const by = new Map();
  for (const q of shuffle(pool)) by.set(q.ch, [...(by.get(q.ch) || []), q]);
  const chs = shuffle([...by.keys()]).sort((a, b) => (weak.get(b) || 0) - (weak.get(a) || 0));
  const out = [];
  while (out.length < n && chs.some(c => by.get(c).length)) for (const c of chs) {
    const q = by.get(c).pop();
    if (q && out.length < n) out.push(q);
  }
  return out;
}

export function remaining(topic, st) {
  const seen = new Set(st.quiz.seen);
  return [...topic.bank, ...st.quiz.extra].filter(q => !seen.has(q.id)).length;
}

export function start(topic, st) {
  if (st.quiz.active) return st.quiz.active;
  const seen = new Set(st.quiz.seen);
  const last = st.quiz.history.at(-1);
  const weak = new Map();
  for (const w of last?.wrong || []) weak.set(w.ch, (weak.get(w.ch) || 0) + 1);
  const pool = [...topic.bank, ...st.quiz.extra].filter(q => !seen.has(q.id));
  const picked = stratified(pool, SIZE - GENERATED, weak);
  const used = new Set(seen);
  let tpls = shuffle(topic.templates), i = 0, misses = 0;
  while (picked.length < SIZE && misses < tpls.length * 3) {
    const q = fromTemplate(tpls[i++ % tpls.length], used);
    if (!q) { misses++; continue; }
    used.add(q.id);
    picked.push(q);
  }
  const qs = shuffle(picked).map(instance);
  st.quiz.seen.push(...qs.map(q => q.id));
  return st.quiz.active = { id: Date.now().toString(36), started: Date.now(), qs, saved: {} };
}

export const publicView = a => ({ id: a.id, started: a.started, saved: a.saved,
  qs: a.qs.map(({ right, ans, why, ...q }) => q) });

const normText = s => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/^['"]|['"]$/g, '');

export function isRight(q, given) {
  if (q.type === 'text') return normText(given) !== '' && q.ans.some(a => normText(a) === normText(given));
  const g = [].concat(given ?? []).map(Number).sort((a, b) => a - b);
  return g.length === q.right.length && g.every((x, i) => x === q.right[i]);
}

export function finish(topic, st, answers) {
  const a = st.quiz.active;
  const review = a.qs.map(q => ({ ...q, given: answers[q.id] ?? null, correct: isRight(q, answers[q.id]) }));
  const score = review.filter(r => r.correct).length;
  const passed = score / a.qs.length >= PASS;
  const rec = { id: a.id, at: Date.now(), ms: Date.now() - a.started, score, total: a.qs.length, passed,
    wrong: review.filter(r => !r.correct).map(r => ({ id: r.id, ch: r.ch })) };
  st.quiz.history.push(rec);
  st.quiz.passed ||= passed;
  st.quiz.active = null;
  return { ...rec, review };
}

export const STR = { type: 'string' }, LIST = { type: 'array', items: STR };
export const SCHEMA = { type: 'object', required: ['items'], properties: { items: { type: 'array', items: { type: 'object', required: ['ch', 'q', 'why'],
  properties: { ch: STR, q: STR, why: STR, lang: { type: 'string', enum: ['c', 'cpp'] }, code: STR, ans: STR, ok: LIST, no: LIST } } } } };

// Sorts Gemini's questions: good ones, and ones whose program or answer does not match a real run.
export async function accept(topic, raw, known) {
  const chs = new Set(topic.chapters.map(c => c.id)), ids = new Set(known.map(q => q.id));
  const good = [], broken = [];
  for (const q of raw) {
    if (!q || !chs.has(q.ch) || typeof q.q !== 'string' || typeof q.why !== 'string') continue;
    const item = { id: 'x-' + hash(q.q + (q.code || '')), ch: q.ch, q: q.q, why: q.why, lang: q.lang === 'c' ? 'c' : 'cpp' };
    if (q.code) item.code = String(q.code);
    if (q.ans) {
      if (!q.code) continue;
      const r = await runSnippet(item.code, item.lang);
      const problem = r.stage === 'compile' ? 'does not compile:\n' + r.log.slice(0, 1500)
        : !r.ok ? `fails: ${r.info}\n${r.report.slice(0, 1000)}`
        : !r.stdout.trim() ? 'prints nothing'
        : normText(r.stdout) !== normText(q.ans) ? `the stated answer is ${JSON.stringify(q.ans)}, the real output is ${JSON.stringify(r.stdout.trim().slice(0, 300))}` : '';
      if (problem) { broken.push({ q, problem }); continue; }
      item.ans = [r.stdout.trim()];
    } else {
      const ok = [].concat(q.ok ?? []).map(String), no = [].concat(q.no ?? []).map(String);
      if (!ok.length || no.length < 2 || new Set([...ok, ...no]).size !== ok.length + no.length) continue;
      item.ok = ok.length === 1 ? ok[0] : ok; item.no = no;
    }
    if (ids.has(item.id)) continue;
    ids.add(item.id);
    good.push(item);
  }
  return { good, broken };
}

// Refilling the bank with Gemini. Output questions are verified with a real compiler.
export async function refill(topic, st) {
  const known = [...topic.bank, ...st.quiz.extra].map(q => '- ' + q.q.replace(/\s+/g, ' ').slice(0, 110)).join('\n');
  const list = topic.chapters.map(c => `${c.id}: ${c.title}`).join('\n');
  const out = await ask(`You teach C and C++. Topic: "${topic.title}". Chapters:\n${list}\n
Write 15 new hard questions in English. Do not repeat or rephrase these:\n${known}\n
Put them into the items array. Element kinds:
{"ch":"03","q":"question","ok":["right option"],"no":["wrong","wrong","wrong"],"why":"explanation"}
{"ch":"03","q":"several right?","ok":["right","right"],"no":["wrong","wrong"],"why":"..."}
{"ch":"03","q":"What does the program print?","lang":"cpp","code":"a full program with includes and main","ans":"exact output","why":"..."}
The code must contain no UB and target x86-64 Linux. At least five output questions.`, { model: STRONG, schema: SCHEMA, timeoutMs: 600000 });
  const raw = typeof out === 'string' ? JSON.parse(out).items : out.items;
  if (!Array.isArray(raw)) throw new Error('Gemini returned no questions');
  const existing = [...topic.bank, ...st.quiz.extra];
  const { good, broken } = await accept(topic, raw, existing);
  if (broken.length) {
    // Gemini sees what the real compiler and the real run said, and gets one chance to fix its questions.
    const fix = await ask(`These quiz questions about C and C++ contain programs. Each was compiled (gcc, -std=gnu17 or -std=gnu++20, ASan and UBSan) and run, and something is wrong. Fix each one: correct the program, the answer and the explanation so that they agree with each other, with no undefined behavior. Keep ch and the idea of the question. Put the fixed questions into the items array.\n\n${broken.map(b => JSON.stringify(b.q) + '\nPROBLEM: ' + b.problem).join('\n\n')}`,
      { model: STRONG, schema: SCHEMA, timeoutMs: 600000 }).catch(() => null);
    if (Array.isArray(fix?.items)) good.push(...(await accept(topic, fix.items, [...existing, ...good])).good);
  }
  st.quiz.extra.push(...good);
  return good.length;
}
