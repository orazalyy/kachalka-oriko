// Lab: guess the complexity of a piece of code, then the server times it for growing n.
// Passing a lab attempt opens practice, the same way the quiz does.
import { randomInt } from 'node:crypto';
import { compile, run } from './judge.js';

export const SIZE = 10, PASS = 0.8;

// Every complexity class an item may use: a label for the page and a growth function for predictions.
const lg = n => Math.log2(n);
export const CLASSES = {
  '1': { label: 'O(1)', f: () => 1 },
  'log n': { label: 'O(log n)', f: lg },
  'sqrt n': { label: 'O(√n)', f: n => Math.sqrt(n) },
  'n': { label: 'O(n)', f: n => n },
  'n log log n': { label: 'O(n log log n)', f: n => n * lg(lg(n)) },
  'n log n': { label: 'O(n log n)', f: n => n * lg(n) },
  'n^1.58': { label: 'O(n^1.58)', f: n => n ** Math.log2(3) },
  'n sqrt n': { label: 'O(n√n)', f: n => n * Math.sqrt(n) },
  'n^2': { label: 'O(n²)', f: n => n * n },
  'n^3': { label: 'O(n³)', f: n => n ** 3 },
  'phi^n': { label: 'O(1.62ⁿ)', f: n => 1.618034 ** n },
  '2^n': { label: 'O(2ⁿ)', f: n => 2 ** n },
  'n 2^n': { label: 'O(n·2ⁿ)', f: n => n * 2 ** n },
};

const shuffle = a => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = randomInt(i + 1); [r[i], r[j]] = [r[j], r[i]]; } return r; };

// The visible code, a hidden prep that builds the input for a given n outside the timed region,
// and a call expression over `in`. Each n is timed in batches: the batch grows until it takes 2 ms,
// then the best of several batches is kept. The empty asm makes the compiler forget what it knows
// about `in`, so a pure call is not hoisted out of the batch.
export function program(item) {
  return `#include <bits/stdc++.h>
using namespace std;

${item.code.trim()}

${(item.prep || 'static long long prep(long long n) { return n; }').trim()}

static void lab_escape(void *p) { asm volatile("" : : "g"(p) : "memory"); }

int main() {
    long long n;
    volatile long long lab_sink = 0;
    while (scanf("%lld", &n) == 1) {
        auto in = prep(n);
        using C = chrono::steady_clock;
        auto batch = [&](long long k) {
            auto t0 = C::now();
            for (long long r = 0; r < k; r++) { lab_escape(&in); lab_sink = lab_sink + (long long)(${item.call}); }
            return chrono::duration<double>(C::now() - t0).count();
        };
        long long k = 1;
        double t = batch(k), spent = t;
        while (t < 2e-3 && k < (1LL << 40)) { k *= 2; t = batch(k); spent += t; }
        double best = t / k;
        for (int rep = 0; rep < 6 && spent < 0.25; rep++) { t = batch(k); spent += t; best = min(best, t / k); }
        printf("%lld %.12f\\n", n, best);
        fflush(stdout);
    }
}
`;
}

export async function measure(item) {
  const c = await compile({ 'lab.cpp': program(item) }, 'cpp', { main: 'lab.cpp', sanitize: false, opt: '-O1' });
  try {
    if (!c.ok) return { ok: false, error: 'The lab program does not compile:\n' + c.log };
    const r = await run(c.dir, { input: item.ns.join('\n') + '\n', tl: 15000, ml: 1024 });
    const points = r.stdout.trim().split('\n').filter(Boolean).map(l => { const [n, sec] = l.split(' ').map(Number); return { n, sec }; });
    if (r.timedOut || r.code !== 0 || points.length !== item.ns.length) return { ok: false, error: r.timedOut ? 'The measurement took longer than 15 seconds' : `The measurement failed (exit code ${r.code})`, points };
    return { ok: true, points };
  } finally { await c.cleanup(); }
}

// How much the time should grow from the first n to the last one if the code were in class k.
export const predicted = (k, ns) => CLASSES[k].f(ns.at(-1)) / CLASSES[k].f(ns[0]);

// The class among `keys` whose predicted growth is closest to the measured one, in log scale.
export function closest(points, keys) {
  const ns = points.map(p => p.n), got = Math.log(points.at(-1).sec / points[0].sec);
  return keys.reduce((b, k) => Math.abs(Math.log(predicted(k, ns)) - got) < Math.abs(Math.log(predicted(b, ns)) - got) ? k : b);
}

/* ---------- attempts ---------- */
export const labState = st => st.lab ??= { seen: [], active: null, history: [], passed: false };

const view = (item, opts) => ({ id: item.id, ch: item.ch, q: item.q || 'What is the time complexity of the call, as a function of n?', code: item.code.trim(), call: item.call, ns: item.ns, prepNote: item.prepNote || '',
  opts: opts.map(k => ({ key: k, label: CLASSES[k].label })) });

export function start(topic, st) {
  const s = labState(st);
  if (s.active) return s.active;
  // Unseen items first; when they run out, the ones seen longest ago.
  const order = new Map(s.seen.map((id, i) => [id, i]));
  const pool = shuffle(topic.lab).sort((a, b) => (order.get(a.id) ?? -1) - (order.get(b.id) ?? -1));
  const items = pool.slice(0, Math.min(SIZE, pool.length)).map(x => ({ id: x.id, opts: shuffle([x.ok, ...x.no]) }));
  s.seen = [...s.seen.filter(id => !items.some(x => x.id === id)), ...items.map(x => x.id)];
  return s.active = { id: Date.now().toString(36), started: Date.now(), items, answers: {} };
}

const byId = (topic, id) => topic.lab.find(x => x.id === id);
const verdict = (item, given) => ({ given, right: item.ok, correct: given === item.ok, why: item.why });

export function publicView(topic, a) {
  return { id: a.id, started: a.started, items: a.items.map(x => {
    const item = byId(topic, x.id);
    const v = view(item, x.opts);
    return x.id in a.answers ? { ...v, ...verdict(item, a.answers[x.id]) } : v;
  }) };
}

export function answer(topic, st, attempt, id, given) {
  const a = labState(st).active;
  if (!a || a.id !== attempt) throw Object.assign(new Error('This attempt is already finished'), { status: 409 });
  const x = a.items.find(x => x.id === id);
  if (!x || !x.opts.includes(given)) throw Object.assign(new Error('Bad answer'), { status: 400 });
  a.answers[id] ??= given; // the first answer counts
  return verdict(byId(topic, id), a.answers[id]);
}

export function finish(topic, st, attempt) {
  const s = labState(st), a = s.active;
  if (!a || a.id !== attempt) throw Object.assign(new Error('This attempt is already finished'), { status: 409 });
  const review = a.items.map(x => ({ id: x.id, ch: byId(topic, x.id).ch, correct: a.answers[x.id] === byId(topic, x.id).ok }));
  const score = review.filter(r => r.correct).length, passed = score / a.items.length >= PASS;
  const rec = { id: a.id, at: Date.now(), ms: Date.now() - a.started, score, total: a.items.length, passed, wrong: review.filter(r => !r.correct).map(({ id, ch }) => ({ id, ch })) };
  s.history.push(rec);
  s.passed ||= passed;
  s.active = null;
  return rec;
}

// The timing of an item is shown only after it was answered, so it cannot be used to guess.
export function mayMeasure(st, id) {
  const s = labState(st), a = s.active;
  if (a?.items.some(x => x.id === id)) return id in a.answers;
  return s.seen.includes(id);
}
