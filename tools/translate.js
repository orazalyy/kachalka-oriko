// Translates every lecture that has no Russian version yet: node tools/translate.js [topic...]
// Stops at the first quota error; run it again later and it continues where it stopped.
import { readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { translateChapter, ruDir } from '../lib/translate.js';

const ROOT = path.join(import.meta.dirname, '..', 'content');
const only = process.argv.slice(2);
let done = 0, failed = 0;
for (const id of readdirSync(ROOT).sort()) {
  const dir = path.join(ROOT, id);
  if (only.length && !only.includes(id)) continue;
  if (!existsSync(path.join(dir, 'topic.json'))) continue;
  for (const f of readdirSync(path.join(dir, 'lectures')).filter(f => f.endsWith('.md')).sort()) {
    if (existsSync(path.join(ruDir(dir), f))) continue;
    process.stdout.write(`${id}/${f} … `);
    try { await translateChapter(dir, f.slice(0, 2)); done++; console.log('ok'); }
    catch (e) {
      failed++; console.log('FAILED: ' + e.message);
      if (/quota/i.test(e.message)) { console.log('Quota reached, stopping. Run again later.'); process.exit(1); }
    }
  }
}
console.log(`Translated: ${done}, failed: ${failed}`);
process.exit(failed ? 1 : 0);
