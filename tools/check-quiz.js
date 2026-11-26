// Compares "what does it print" answers with real runs, checks the bank and the generators.
import { readdirSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import path from 'node:path';
import { runSnippet } from '../lib/judge.js';
import { topic } from '../lib/content.js';
const r = { rnd: (a, b) => randomInt(a, b + 1), pick: a => a[randomInt(a.length)],
  shuffle: a => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = randomInt(i + 1); [x[i], x[j]] = [x[j], x[i]]; } return x; } };
const norm = s => String(s).trim().replace(/\s+/g, ' ');
let bad = 0;
const fail = (q, m) => { bad++; console.log('---', q.ch, q.q, '\n', m, '\n', q.code || ''); };
for (const id of readdirSync(path.join(import.meta.dirname, '..', 'content'))) {
  const t = id.includes('.') ? null : await topic(id);
  if (!t) continue;
  const ids = new Set(), chs = new Set(t.chapters.map(c => c.id)), count = {};
  for (const q of t.bank) {
    if (ids.has(q.id)) fail(q, 'duplicate id'); ids.add(q.id);
    if (!chs.has(q.ch)) fail(q, 'no such chapter');
    count[q.ch] = (count[q.ch] || 0) + 1;
    if (q.ok) { const o = [].concat(q.ok, q.no); if (o.length < 4 || new Set(o).size !== o.length) fail(q, 'bad options: ' + o.length); }
  }
  const gen = t.templates.flatMap(x => Array.from({ length: 4 }, () => ({ ...x.make(r), ch: x.ch, tpl: x.id })));
  const runs = [...t.bank.filter(q => q.ans), ...gen];
  await Promise.all(runs.map(async q => {
    const x = await runSnippet(q.code, q.lang);
    if (!x.ok) return fail(q, x.stage + ': ' + (x.info || x.log) + (x.report || ''));
    if (norm(x.stdout) !== norm(q.ans)) fail(q, `bank says "${q.ans}", actual "${norm(x.stdout)}"`);
  }));
  console.log(`${t.title}: ${t.bank.length} questions, ${t.templates.length} generators, ${runs.length} verified by running`, JSON.stringify(count));
}
console.log('Errors:', bad);
process.exit(bad ? 1 : 0);
