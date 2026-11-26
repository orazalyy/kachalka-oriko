// Independent technical review of lecture chapters: node tools/review.js <topic> [chapter ids...]
// Two other models look for errors. The list goes to content/<topic>/reviews/<ch>.json for a human to judge.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { ask } from '../lib/gemini.js';
const [id, ...only] = process.argv.slice(2);
const DIR = path.join(import.meta.dirname, '..', 'content', id), S = { type: 'string' };
const SCHEMA = { type: 'object', required: ['issues'], properties: { issues: { type: 'array', items: { type: 'object', required: ['quote', 'problem', 'fix', 'severity'], properties: { quote: S, problem: S, fix: S, severity: { type: 'string', enum: ['wrong', 'misleading'] } } } } } };
mkdirSync(path.join(DIR, 'reviews'), { recursive: true });
const jobs = readdirSync(path.join(DIR, 'lectures')).filter(f => f.endsWith('.md') && (!only.length || only.includes(f.slice(0, 2))));
await Promise.all([0, 1, 2].map(async () => {
  for (let f; (f = jobs.shift());) {
    const out = path.join(DIR, 'reviews', f.slice(0, 2) + '.json');
    if (existsSync(out)) continue;
    const text = readFileSync(path.join(DIR, 'lectures', f), 'utf8');
    const prompt = `You are a C and C++ standards expert reviewing a lecture chapter (C17/C23, C++20, GCC 16, x86-64 Linux, System V ABI). Find statements that are technically FALSE or would teach something wrong: wrong rules, wrong language attribution, wrong UB claims, wrong numbers, code that does not do what the text says. Marked output in examples (//>) has been verified by running, do not check it. Ignore style, omissions and simplifications that are not wrong. Report only what you are sure of, citing the rule. Quote the exact text (a substring of the chapter) and give the exact replacement text in fix. An empty list is a fine answer.\n\n${text}`;
    const all = [];
    for (const model of ['claude-opus-4-6-thinking', 'gemini-4-hydrogen-xhigh']) {
      try { const r = await ask(prompt, { model, schema: SCHEMA, timeoutMs: 900000 }); all.push(...(typeof r === 'string' ? JSON.parse(r) : r).issues.map(x => ({ model: model.slice(0, 6), ...x }))); }
      catch (e) { all.push({ model: model.slice(0, 6), severity: 'FAILED', quote: '', problem: e.message.slice(0, 200), fix: '' }); }
    }
    const failed = all.find(x => x.severity === 'FAILED');
    if (failed) { console.log(f, 'incomplete:', failed.problem); continue; }
    writeFileSync(out, JSON.stringify(all, null, 1));
    console.log(f, all.length);
  }
}));
