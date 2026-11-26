// Turns reviewed quiz drafts into content/<topic>/quiz.js: node tools/assemble-quiz.js <topic> [--drop id,id]
// Run it after judging the doubts in quiz-drafts/*.json; afterwards quiz.js is the source and drafts can go.
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
const [id, flag, list] = process.argv.slice(2);
const DIR = path.join(import.meta.dirname, '..', 'content', id), drafts = path.join(DIR, 'quiz-drafts');
const drop = new Set(flag === '--drop' ? list.split(',') : []);
const out = path.join(DIR, 'quiz.js');
if (existsSync(out)) { console.log(`${out} exists, not overwriting`); process.exit(1); }
const J = JSON.stringify, lines = [], open = [];
for (const f of readdirSync(drafts).filter(f => /^\d\d\.json$/.test(f)).sort()) {
  const { good, doubts } = JSON.parse(readFileSync(path.join(drafts, f), 'utf8'));
  for (const d of doubts) if (!drop.has(d.id)) open.push(d.id);
  lines.push(`\n// ---------- ${f.slice(0, 2)}`);
  for (const q of good) {
    if (drop.has(q.id)) continue;
    if (q.ans) lines.push(`out(${J(q.ch)}, ${J(q.lang)}, ${J(q.code)}, ${J([].concat(q.ans)[0])}, ${J(q.why)}, ${J(q.q)});`);
    else lines.push(`one(${J(q.ch)}, ${J(q.q)}, ${J(q.ok)}, ${J(q.no)}, ${J(q.why)}${q.code ? `, ${J(q.code)}, ${J(q.lang)}` : ''});`);
  }
}
if (open.length) { console.log('Doubts not judged (pass them to --drop or fix the draft):', open.join(',')); process.exit(1); }
writeFileSync(out, `// Question bank. The id is derived from the text, so questions can be reordered freely.
import { createHash } from 'node:crypto';
const B = [];
const id = s => 'b-' + createHash('sha1').update(s).digest('hex').slice(0, 10);
const one = (ch, q, ok, no, why, code, lang) => B.push({ id: id(q + (code || '')), ch, q, ok, no, why, code, lang });
const out = (ch, lang, code, ans, why, q = 'What does the program print?') => B.push({ id: id(q + code), ch, q, code, ans, why, lang });
${lines.join('\n')}

export default B;
`);
console.log('written', out);
