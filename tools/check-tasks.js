// Every reference must pass, every wrong solution must get its stated verdict, a starter must not pass.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { topic } from '../lib/content.js';
import { judge } from '../lib/judge.js';
let bad = 0;
const only = process.argv[2];
for (const id of readdirSync(path.join(import.meta.dirname, '..', 'content'))) {
  const t = id.includes('.') ? null : await topic(id);
  if (!t) continue;
  for (const x of t.tasks) {
    if (only && x.id !== only) continue;
    const line = [];
    const runs = [...Object.entries(x.solution).map(([lang, code]) => ({ lang, code, want: 'OK' })),
      ...x.wrong.map(w => ({ ...w, want: w.verdict })), ...x.langs.map(lang => ({ lang, code: x.starter[lang] || '', want: '!OK' }))];
    const [ml, base] = Object.entries(x.solution)[0];
    for (const [from, to] of x.mutants || []) {
      if (!base.includes(from)) { bad++; console.log('!!!', x.id, 'mutant does not apply:', from); continue; }
      runs.push({ lang: ml, code: base.replace(from, to), want: '!OK', name: from });
    }
    for (const w of runs) {
      const r = await judge(x, w.code, w.lang, x.tests);
      const ok = w.want === '!OK' ? r.verdict !== 'OK' : r.verdict === w.want;
      line.push(`${w.want}→${r.verdict}${r.verdict === 'OK' ? ' ' + r.maxMs + 'ms' : ''}`);
      if (!ok) { bad++; console.log('!!!', x.id, w.lang, 'expected', w.want, 'got', r.verdict, r.message, w.name || '', JSON.stringify(r.tests.at(-1) || r.log).slice(0, 900)); }
    }
    console.log(x.id.padEnd(10), x.kg, 'kg', line.join(' | '));
  }
}
console.log('Errors:', bad);
process.exit(bad ? 1 : 0);
