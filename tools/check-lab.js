// Times every lab item and checks that the measured growth agrees with its stated class:
// of the item's options, the stated one must be the closest to the measurement, and within a factor of the prediction.
// Options whose predictions are too close to the stated one to tell apart by timing are skipped.
// Usage: node tools/check-lab.js [item id]
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { topic } from '../lib/content.js';
import { CLASSES, measure, predicted } from '../lib/lab.js';

const only = process.argv[2];
let bad = 0;
const fail = (x, m) => { bad++; console.log('!!!', x.id, m); };
const L = Math.log;

for (const id of readdirSync(path.join(import.meta.dirname, '..', 'content'))) {
  const t = id.includes('.') ? null : await topic(id);
  if (!t?.lab.length) continue;
  const ids = new Set(), chs = new Set(t.chapters.map(c => c.id));
  for (const x of t.lab) {
    if (only && x.id !== only) continue;
    const keys = [x.ok, ...(x.no || [])];
    if (ids.has(x.id)) fail(x, 'duplicate id'); ids.add(x.id);
    if (!chs.has(x.ch)) fail(x, 'no such chapter ' + x.ch);
    if (keys.length !== 4 || new Set(keys).size !== 4 || !keys.every(k => CLASSES[k])) { fail(x, 'needs ok and three different known classes in no'); continue; }
    if (!x.code || !x.call || !x.why || !(x.ns?.length >= 3)) { fail(x, 'missing code, call, why or ns'); continue; }
    // Timing is noisy, so the best of three runs per n.
    const runs = [];
    for (let i = 0; i < 3; i++) {
      const r = await measure(x);
      if (!r.ok) { fail(x, r.error); break; }
      runs.push(r.points);
    }
    if (runs.length < 3) continue;
    const points = x.ns.map((n, i) => ({ n, sec: Math.min(...runs.map(p => p[i].sec)) }));
    const got = points.at(-1).sec / points[0].sec, want = predicted(x.ok, x.ns);
    const apart = x.no.filter(k => Math.abs(L(predicted(k, x.ns)) - L(want)) > L(1.5));
    const err = k => Math.abs(L(predicted(k, x.ns)) - L(got));
    const near = apart.find(k => err(k) <= err(x.ok));
    const line = `${x.id.padEnd(16)} ${CLASSES[x.ok].label.padEnd(15)} measured x${got.toFixed(1).padStart(7)}, predicted x${want.toFixed(1).padStart(7)}  ${points.map(p => (p.sec * 1e3).toFixed(3) + 'ms').join(' ')}`;
    console.log(line);
    if (near) fail(x, `the measurement is closer to ${CLASSES[near].label} (x${predicted(near, x.ns).toFixed(1)})`);
    else if (Math.abs(L(got) - L(want)) > L(2.2)) fail(x, 'the measurement is too far from the prediction');
    if (points.at(-1).sec > 0.6) fail(x, `the largest n takes ${points.at(-1).sec.toFixed(2)} s, keep it under 0.6 s`);
  }
  console.log(`${t.title}: ${t.lab.length} lab items`);
}
console.log('Errors:', bad);
process.exit(bad ? 1 : 0);
