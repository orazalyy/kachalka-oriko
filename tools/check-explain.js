// Checks "explain it to a child" rubrics. Without arguments it needs no Gemini: rubric shape, samples that
// pass the precheck, and the server's quote verification on made-up Gemini answers.
// With --gemini it also sends every sample to Gemini (uses quota, several minutes):
// the good sample must pass and the bad one must fail on a misconception.
// Usage: node tools/check-explain.js [--gemini] [chapter]
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { topic } from '../lib/content.js';
import { found, copied, precheck, decide, judge, MIN } from '../lib/explain.js';

const live = process.argv.includes('--gemini'), only = process.argv.slice(2).find(a => !a.startsWith('--'));
let bad = 0;
const fail = (where, m) => { bad++; console.log('!!!', where, m); };
const expect = (cond, m) => { if (!cond) fail('verification', m); };

// The quote check itself.
const T = 'A loop inside a loop is n², but two pointers only move forward, so the total is O(n). Прыгаем ёлкой: шаг за шагом.';
expect(found('two pointers only move forward', T), 'exact quote');
expect(found('Two Pointers, only move forward!', T), 'case and punctuation are ignored');
expect(found('a loop inside a loop ... the total is O(n)', T), 'quote cut with ...');
expect(!found('the total is O(n) ... a loop inside a loop', T), 'parts out of order');
expect(!found('two pointers always move forward', T), 'a changed word');
expect(!found('pointers move', T), 'a quote that is not one run of words');
expect(!found('only move', T), 'fewer than three words');
expect(!found('', T), 'empty quote');
expect(found('прыгаем елкой шаг за шагом', T), 'ё equals е');
const R = { points: [{ id: 'a', idea: 'A', hint: 'ha' }, { id: 'b', idea: 'B', hint: 'hb' }], traps: [{ id: 't', wrong: 'W', right: 'R' }] };
let d = decide(R, T, { points: [{ id: 'a', covered: true, quote: 'two pointers only move forward' }, { id: 'b', covered: true, quote: 'pointers jump back and forth' }], traps: [{ id: 't', present: false, quote: '' }] });
expect(!d.ok && d.covered === 1 && d.points[1].unverified && d.points[1].hint === 'hb', 'an invented quote does not count');
d = decide(R, T, { points: [{ id: 'a', covered: true, quote: 'two pointers only move forward' }, { id: 'b', covered: true, quote: 'a loop inside a loop is n²' }], traps: [{ id: 't', present: true, quote: 'a loop inside a loop is n²' }] });
expect(!d.ok && d.traps.length === 1, 'a quoted misconception fails the explanation');
d = decide(R, T, { points: [{ id: 'a', covered: true, quote: 'two pointers only move forward' }, { id: 'b', covered: true, quote: 'a loop inside a loop is n²' }], traps: [{ id: 't', present: true, quote: 'loops are always quadratic forever' }] });
expect(d.ok && !d.traps.length, 'an invented misconception quote is ignored');
d = decide(R, T, { points: [{ id: 'a', covered: true, quote: 'two pointers only move forward' }], traps: [] });
expect(!d.ok, 'a point missing from the answer is not covered');
d = decide(R, T, null);
expect(!d.ok && d.covered === 0, 'no answer covers nothing');

for (const id of readdirSync(path.join(import.meta.dirname, '..', 'content'))) {
  const t = id.includes('.') ? null : await topic(id);
  if (!t?.explain) continue;
  const jobs = [];
  for (const c of t.chapters) {
    if (only && c.id !== only) continue;
    const r = t.explain[c.id], where = `${t.id}/${c.id}`;
    if (!r) { fail(where, 'no rubric for this chapter'); continue; }
    if (!(r.points?.length >= 3 && r.points.length <= 5)) fail(where, 'needs 3 to 5 points');
    if (!(r.traps?.length >= 1)) fail(where, 'needs at least one trap');
    const ids = [...(r.points || []), ...(r.traps || [])].map(x => x.id);
    if (new Set(ids).size !== ids.length) fail(where, 'duplicate ids');
    for (const p of r.points || []) if (!p.id || !p.idea || !p.hint) fail(where, 'point without id, idea or hint');
    for (const x of r.traps || []) if (!x.id || !x.wrong || !x.right) fail(where, 'trap without id, wrong or right');
    const sources = [c.text, c.ru?.text || ''];
    const pre = precheck(r.good || '', sources);
    if (pre) fail(where, 'good sample: ' + pre);
    if (!r.bad || r.bad.trim().length < MIN) fail(where, 'bad sample missing or shorter than the minimum');
    if (copied(r.good || '', sources) > 0.1) fail(where, 'good sample repeats the lecture');
    if (live) jobs.push({ where, c, r });
  }
  // Two Gemini requests at a time: more makes each one slow enough to time out.
  const run = async ({ where, c, r }) => {
    for (const [kind, text] of [['good', r.good], ['bad', r.bad]]) {
      let v;
      // Gemini sometimes times out under load: one retry.
      const ask = () => judge(t.title, c.title, r, text);
      try { v = decide(r, text, await ask().catch(ask)); }
      catch (e) { fail(where, `${kind}: Gemini failed: ${e.message}`); continue; }
      const summary = `${kind}: ${v.covered}/${v.total} ideas${v.points.some(p => p.unverified) ? ` (unverified quotes: ${v.points.filter(p => p.unverified).map(p => p.id).join(', ')})` : ''}, traps [${v.traps.map(x => x.id).join(', ')}]`;
      if (kind === 'good' && !v.ok) fail(where, `${summary}; missing: ${v.points.filter(p => !p.ok).map(p => p.id).join(', ')}`);
      else if (kind === 'bad' && (v.ok || !v.traps.length)) fail(where, `${summary}; the bad sample must fail on a trap`);
      else console.log(where.padEnd(10), summary);
    }
  };
  const queue = [...jobs];
  await Promise.all(Array.from({ length: 2 }, async () => { while (queue.length) await run(queue.shift()); }));
  console.log(`${t.title}: ${Object.keys(t.explain).length} rubrics${live ? ', samples checked with Gemini' : ''}`);
}
console.log('Errors:', bad);
process.exit(bad ? 1 : 0);
