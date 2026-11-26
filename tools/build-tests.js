// Builds tests: input from the problem's generator, answer from the reference solution.
import { mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { topic } from '../lib/content.js';
import { compile, run, taskFiles, describeCrash } from '../lib/judge.js';

function rng(seed) {
  let s = seed >>> 0;
  const next = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const r = { int: (a, b) => a + Math.floor(next() * (b - a + 1)), pick: a => a[r.int(0, a.length - 1)],
    ints: (n, a, b) => Array.from({ length: n }, () => r.int(a, b)), str: (n, abc) => Array.from({ length: n }, () => abc[r.int(0, abc.length - 1)]).join('') };
  return r;
}
const only = process.argv[2];
let bad = 0;
for (const id of readdirSync(path.join(import.meta.dirname, '..', 'content'))) {
  const t = id.includes('.') ? null : await topic(id);
  if (!t) continue;
  mkdirSync(path.join(t.dir, 'tests'), { recursive: true });
  for (const x of t.tasks) {
    if (only && x.id !== only) continue;
    const inputs = new Function('r', x.gen)(rng(x.id.length * 7919 + x.kg));
    const [lang, code] = Object.entries(x.solution)[0];
    const { files, main } = taskFiles(x, code, lang);
    const c = await compile(files, lang, { main });
    if (!c.ok) { console.log(x.id, 'the reference does not compile\n' + c.log); bad++; continue; }
    const tests = [], times = [];
    for (const [i, input] of inputs.entries()) {
      const r = await run(c.dir, { input, tl: 20000, ml: x.ml || 256 });
      if (r.code !== 0) { console.log(x.id, 'test', i + 1, describeCrash(r), r.stderr.slice(0, 1500)); bad++; }
      times.push(r.ms);
      tests.push({ in: input, out: r.stdout });
    }
    await c.cleanup();
    const json = JSON.stringify(tests);
    writeFileSync(path.join(t.dir, 'tests', x.id + '.json'), json);
    console.log(x.id.padEnd(10), 'tests', tests.length, 'max', Math.max(...times) + ' ms', (json.length / 1024 | 0) + ' KB', /warning/.test(c.log) ? 'WARNINGS ' + c.log.match(/warning:.*/)[0] : '');
  }
}
process.exit(bad ? 1 : 0);
