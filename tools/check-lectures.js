// Compiles every lecture example: run is compared with //> marks, ub must fail under sanitizers, bad must not compile.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { runSnippet } from '../lib/judge.js';
const root = path.join(import.meta.dirname, '..', 'content');
let bad = 0, n = 0;
const only = process.argv[2]; // optional: one topic
for (const t of readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory() && (!only || d.name === only))) {
  const dir = path.join(root, t.name, 'lectures');
  await Promise.all(readdirSync(dir).map(async f => {
    const text = readFileSync(path.join(dir, f), 'utf8');
    let k = 0;
    for (const m of text.matchAll(/^```(c|cpp) (run ub|run|bad)\n([\s\S]*?)^```/gm)) {
      k++; n++;
      const [, lang, kind, code] = m;
      const fail = msg => { bad++; console.log(`\n--- ${f} #${k} (${kind}): ${msg}`); };
      const r = await runSnippet(code, lang);
      if (kind === 'bad') { if (r.stage !== 'compile') fail('compiled, but must not'); continue; }
      if (r.stage === 'compile') { fail('does not compile\n' + r.log); continue; }
      if (kind === 'run ub') { if (r.ok) fail('the sanitizer found nothing, output: ' + r.stdout); continue; }
      if (!r.ok) { fail(r.info + '\n' + r.report); continue; }
      const want = [...code.matchAll(/\/\/> ?(.*)$/gm)].map(x => x[1].trimEnd());
      if (!want.length) continue;
      const got = r.stdout.trimEnd().split('\n').map(l => l.trimEnd());
      if (want.join('\n') !== got.join('\n')) fail(`expected:\n${want.join('\n')}\ngot:\n${got.join('\n')}`);
      if (/warning:/.test(r.log)) console.log(`(warning) ${f} #${k}: ${r.log.match(/warning: .*/)[0]}`);
    }
  }));
}
// Russian versions must keep every code block and the same headings as the English original.
const blocks = s => [...s.matchAll(/^```[^\n]*\n[\s\S]*?^```/gm)].map(m => m[0]);
const heads = s => (s.match(/^#{1,2} /gm) || []).length;
for (const t of readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory() && (!only || d.name === only))) {
  const ru = path.join(root, t.name, 'lectures-ru');
  if (!existsSync(ru)) continue;
  for (const f of readdirSync(ru).filter(f => f.endsWith('.md'))) {
    const en = path.join(root, t.name, 'lectures', f), fail = msg => { bad++; console.log(`\n--- ${t.name}/lectures-ru/${f}: ${msg}`); };
    if (!existsSync(en)) { fail('no English original with this name'); continue; }
    const a = readFileSync(en, 'utf8'), b = readFileSync(path.join(ru, f), 'utf8');
    if (blocks(a).join('\n') !== blocks(b).join('\n')) fail('code blocks differ from the English version');
    if (heads(a) !== heads(b)) fail(`headings: ${heads(a)} in English, ${heads(b)} in Russian`);
  }
}
console.log(`\nExamples: ${n}, errors: ${bad}`);
process.exit(bad ? 1 : 0);
