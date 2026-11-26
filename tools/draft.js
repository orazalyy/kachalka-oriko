// Drafts a topic with Gemini: node tools/draft.js <topic> lectures|quiz|tasks [id...]
// Every draft is checked by the compiler and the judge; failures go back to Gemini up to ROUNDS times.
// Files that already exist are skipped. What never passes is saved as *.rejected for a human to look at.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { ask, STRONG } from '../lib/gemini.js';
import { runSnippet, judge, compile, run, taskFiles, describeCrash } from '../lib/judge.js';
import { parseTask } from '../lib/content.js';
import { accept, SCHEMA } from '../lib/quiz.js';

const [topicId, what, ...only] = process.argv.slice(2);
const ROOT = path.join(import.meta.dirname, '..'), DIR = path.join(ROOT, 'content', topicId), ROUNDS = 4;
const outline = JSON.parse(readFileSync(path.join(DIR, 'outline.json'), 'utf8'));
// outline.lang: "cpp" makes a topic C++ only (the Algorithms & data structures group); otherwise C and C++ side by side.
const LANG_RULE = outline.lang === 'cpp'
  ? 'technically exact for x86-64 Linux, GCC and C++20. Every example is C++ (```cpp run, ```cpp run ub, ```cpp bad or plain ```cpp); never write C examples or compare with C. Use the standard library (std::vector, std::sort, std::unordered_map, ...) where a C++ programmer would. Code is built with -std=gnu++20.'
  : 'technically exact for x86-64 Linux, GCC, C17/C23 and C++20; say explicitly where C and C++ differ. C code is built with -std=gnu17, C++ with -std=gnu++20, so C23-only syntax goes into plain unexecuted blocks.';
const guide = readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8');
const model = f => readFileSync(path.join(ROOT, 'content', 'pointers', f), 'utf8');
const log = (...a) => console.log(new Date().toTimeString().slice(0, 8), ...a);
const S = { type: 'string' }, A = i => ({ type: 'array', items: i }), O = (properties, required) => ({ type: 'object', properties, required: required || Object.keys(properties) });
const call = async (prompt, schema) => {
  for (let i = 0; ; i++) {
    try { const r = await ask(prompt, { model: STRONG, schema, timeoutMs: 900000 }); return typeof r === 'string' ? JSON.parse(r) : r; }
    catch (e) { if (i === 2 || /quota/i.test(e.message)) throw e; log('retry:', e.message.slice(0, 160)); await new Promise(r => setTimeout(r, 20000)); }
  }
};
async function pool(items, n, fn) {
  const q = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (q.length) { const x = q.shift(); try { await fn(x); } catch (e) { log('FAILED', x.file || x.id, e.message.slice(0, 300)); } } }));
}

/* ---------- lectures ---------- */
async function lectureProblems(md, ch) {
  const bad = [];
  if (!md.startsWith('# ' + ch.title + '\n')) bad.push(`The first line must be exactly "# ${ch.title}"`);
  if (!/^## What to put in your notes$/m.test(md)) bad.push('The last section "## What to put in your notes" is missing');
  if (md.length < 7500) bad.push(`Too short: ${md.length} characters, at least 8500 wanted`);
  if ((md.match(/^```/gm) || []).length % 2) bad.push('Unbalanced code fences');
  if ((md.match(/^```(c|cpp) run/gm) || []).length < 4) bad.push('At least 5 runnable examples are needed');
  let k = 0;
  for (const m of md.matchAll(/^```(c|cpp) (run ub|run|bad)\n([\s\S]*?)^```/gm)) {
    const [, lang, kind, code] = m, at = `Example ${++k} (${lang} ${kind}) beginning "${code.slice(0, 60).replace(/\n/g, ' ')}": `;
    const r = await runSnippet(code, lang);
    if (kind === 'bad') { if (r.stage !== 'compile') bad.push(at + 'compiles, but is marked bad'); continue; }
    if (r.stage === 'compile') { bad.push(at + 'does not compile\n' + r.log.slice(0, 900)); continue; }
    if (kind === 'run ub') { if (r.ok) bad.push(at + 'ASan and UBSan found nothing at -O0, so use a bug they detect or make it a plain ```c block'); continue; }
    if (!r.ok) { bad.push(at + r.info + '\n' + r.report.slice(0, 700)); continue; }
    const want = [...code.matchAll(/\/\/> ?(.*)$/gm)].map(x => x[1].trimEnd()).join('\n'), got = r.stdout.trimEnd().split('\n').map(l => l.trimEnd()).join('\n');
    if (want && want !== got) bad.push(at + `//> marks say:\n${want}\nreal stdout is:\n${got}`);
  }
  return bad;
}
async function lecture(ch) {
  const file = path.join(DIR, 'lectures', `${ch.id}-${ch.file}.md`);
  if (existsSync(file)) return;
  const plan = outline.chapters.map(c => `${c.id} ${c.title}`).join('\n');
  let { markdown } = await call(`${guide}\n\nYou write one lecture chapter for the topic "${outline.title}". ${outline.note}\nAll chapters:\n${plan}\n\nModel chapter (format, density and tone to match):\n<model>\n${model('lectures/13-structs.md')}\n</model>\n\nWrite chapter ${ch.id} "${ch.title}". Cover ALL of: ${ch.points}.\nRules: ${LANG_RULE} 9000 to 13000 characters. 6 to 10 examples, most of them runnable, short, each showing one thing, with //> marks (they are verified against the real output; a mark is written at the end of the line that prints). Use mem sketches, tables and callouts where they help. Plain short sentences, no filler, no emoji, no greetings. The last section is "## What to put in your notes". Put the whole chapter into the markdown field.`, O({ markdown: S }));
  for (let i = 0; i <= ROUNDS; i++) {
    markdown = markdown.trim() + '\n';
    const bad = await lectureProblems(markdown, ch);
    if (!bad.length) { writeFileSync(file, markdown); log('lecture', ch.id, 'ok, rounds', i, markdown.length); return; }
    if (i === ROUNDS) { writeFileSync(file + '.rejected', markdown + '\n<!--\n' + bad.join('\n') + '\n-->'); return log('lecture', ch.id, 'REJECTED', bad.length); }
    log('lecture', ch.id, 'round', i + 1, 'problems', bad.length);
    ({ markdown } = await call(`This lecture chapter failed automatic checks (real GCC 16, x86-64 Linux, ASan and UBSan). Fix every problem, also correct the surrounding prose if it was wrong, and return the whole chapter in the markdown field.\n\nPROBLEMS:\n${bad.join('\n\n')}\n\nCHAPTER:\n${markdown}`, O({ markdown: S })));
  }
}

/* ---------- quiz ---------- */
async function quiz(ch) {
  const file = path.join(DIR, 'quiz-drafts', ch.id + '.json');
  if (existsSync(file)) return;
  mkdirSync(path.dirname(file), { recursive: true });
  const text = readFileSync(path.join(DIR, 'lectures', `${ch.id}-${ch.file}.md`), 'utf8');
  const out = await call(`Write 12 quiz questions for the chapter below, in English, hard but fair: they test understanding, not trivia or wording.${outline.lang === 'cpp' ? ' Every program and code fragment is C++20 (lang "cpp").' : ''} Mix: 4 "what does the program print" (full programs, no UB, deterministic on x86-64 Linux GCC, output short enough to type), 6 with one right option, 2 with several right options. Every question must be answerable from C/C++ knowledge with exactly the stated answer: no ambiguous or disputable options, wrong options plausible but clearly wrong, about the same length as the right one. Say the language or standard when it matters. "ch" is always "${ch.id}".\nElements:\n{"ch":"${ch.id}","q":"...","ok":["right"],"no":["wrong","wrong","wrong"],"why":"..."}\n{"ch":"${ch.id}","q":"Which are true?","ok":["right","right"],"no":["wrong","wrong"],"why":"..."}\n{"ch":"${ch.id}","q":"What does the program print?","lang":"c","code":"...","ans":"exact output","why":"..."}\n\nCHAPTER:\n${text}`, SCHEMA);
  const T = { chapters: outline.chapters };
  let { good, broken } = await accept(T, out.items, []);
  if (broken.length) {
    const fix = await call(`Fix these quiz questions: the program, answer and explanation must agree with a real run, with no UB. Return them in items.\n\n${broken.map(b => JSON.stringify(b.q) + '\nPROBLEM: ' + b.problem).join('\n\n')}`, SCHEMA).catch(() => ({ items: [] }));
    good.push(...(await accept(T, fix.items, good)).good);
  }
  // A blind second opinion: a fresh call answers the choice questions without seeing the key.
  const choice = good.filter(q => q.ok), view = choice.map((q, i) => ({ i, q: q.q, code: q.code, opts: [...[].concat(q.ok), ...q.no].sort() }));
  const blind = await call(`Answer these questions about ${outline.lang === 'cpp' ? 'C++ and algorithms' : 'C and C++'} (x86-64 Linux, GCC). For each give the list of ALL correct options, copied exactly, and set doubtful to true with a reason if the question is ambiguous, wrong, or has a different number of correct answers than one would expect.\n\n${JSON.stringify(view, null, 1)}`, O({ items: A(O({ i: { type: 'integer' }, right: A(S), doubtful: { type: 'boolean' }, reason: S })) }));
  const doubts = [];
  for (const b of blind.items) {
    const q = choice[b.i];
    if (!q) continue;
    if ([...b.right].sort().join('\u0001') !== [].concat(q.ok).sort().join('\u0001') || b.doubtful) doubts.push({ id: q.id, q: q.q, key: q.ok, blind: b.right, reason: b.reason });
  }
  writeFileSync(file, JSON.stringify({ good, doubts }, null, 1));
  log('quiz', ch.id, 'good', good.length, 'doubts', doubts.length);
}

/* ---------- tasks ---------- */
export function rng(seed) {
  let s = seed >>> 0;
  const next = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const r = { int: (a, b) => a + Math.floor(next() * (b - a + 1)), pick: a => a[r.int(0, a.length - 1)], ints: (n, a, b) => Array.from({ length: n }, () => r.int(a, b)), str: (n, abc) => Array.from({ length: n }, () => abc[r.int(0, abc.length - 1)]).join('') };
  return r;
}
const CODE = O({ lang: { type: 'string', enum: ['c', 'cpp'] }, code: S });
const TASK = O({ title: S, text: S, samples: { type: 'integer' }, tl: { type: 'integer' }, forbid: A(O({ re: S, msg: S, raw: { type: 'boolean' } }, ['re', 'msg'])), headers: A(O({ name: S, code: S })), starters: A(CODE), grader: S, solution: CODE,
  wrong: A(O({ verdict: { type: 'string', enum: ['WA', 'RE', 'TL', 'LEAK'] }, lang: { type: 'string', enum: ['c', 'cpp'] }, code: S })), mutants: A(O({ from: S, to: S })), hints: A(S), editorial: S, gen: S });
const nl = s => s.replace(/\r/g, '').trimEnd() + '\n';
function toFile(t, d) {
  const meta = { id: t.id, title: d.title, kg: t.kg, ch: t.ch, langs: t.langs, ...(t.kind === 'stdin' ? { samples: d.samples || 1 } : {}), tl: d.tl || 2000, ...(d.forbid?.length ? { forbid: d.forbid } : {}) };
  let s = `=== meta\n${JSON.stringify(meta)}\n=== text\n${nl(d.text)}`;
  for (const h of d.headers || []) s += `=== header ${h.name}\n${nl(h.code)}`;
  for (const x of d.starters) s += `=== starter ${x.lang}\n${nl(x.code)}`;
  if (t.kind === 'grader') s += `=== grader\n${nl(d.grader)}`;
  s += `=== solution ${d.solution.lang}\n${nl(d.solution.code)}`;
  for (const w of d.wrong) s += `=== wrong ${w.verdict} ${w.lang}\n${nl(w.code)}`;
  if (d.mutants?.length) s += `=== mutants\n${JSON.stringify(d.mutants.map(m => [m.from, m.to]))}\n`;
  return s + `=== hints\n${nl(d.hints.join('\n---\n'))}=== editorial\n${nl(d.editorial)}=== gen\n${nl(d.gen)}`;
}
async function taskProblems(src, t) {
  const bad = [];
  let x;
  try { x = parseTask(src, t.file); } catch (e) { return ['The file does not parse: ' + e.message]; }
  for (const l of t.langs) if (!x.starter[l]) bad.push('No starter for ' + l);
  for (const f of x.forbid || []) { try { new RegExp(f.re, 'm'); } catch (e) { return [`Bad regex ${f.re}`]; } }
  let inputs;
  try { inputs = new Function('r', x.gen)(rng(x.id.length * 7919 + x.kg)); } catch (e) { return ['gen throws: ' + e.message]; }
  if (!Array.isArray(inputs) || inputs.length < 8 || inputs.some(i => typeof i !== 'string')) return ['gen must return an array of at least 8 strings'];
  if (inputs.reduce((s, i) => s + i.length, 0) > 12e6) return ['All inputs together are larger than 12 MB'];
  const [lang, code] = Object.entries(x.solution)[0], { files, main } = taskFiles(x, code, lang);
  const c = await compile(files, lang, { main });
  if (!c.ok) { await c.cleanup(); return ['The reference with the grader does not compile:\n' + c.log.slice(0, 3000)]; }
  x.tests = [];
  for (const [i, input] of inputs.entries()) {
    const r = await run(c.dir, { input, tl: 15000 });
    if (r.code !== 0) bad.push(`Reference fails on test ${i + 1}: ${describeCrash(r)}\n${r.stderr.slice(0, 900)}`);
    else if (!r.stdout.trim()) bad.push(`Reference prints nothing on test ${i + 1}`);
    x.tests.push({ in: input, out: r.stdout });
  }
  await c.cleanup();
  if (/warning:/.test(c.log)) bad.push('Compiler warnings (-Wall -Wextra) in reference or grader:\n' + c.log.slice(0, 1200));
  if (bad.length) return bad;
  const ref = await judge(x, code, lang, x.tests);
  if (ref.verdict !== 'OK') return [`Reference gets ${ref.verdict}: ${ref.message}`];
  if (ref.maxMs * 4 > (x.tl || 2000)) bad.push(`Reference takes ${ref.maxMs} ms, tl must be at least 4 times that`);
  if (x.wrong.length < 2) bad.push('At least 2 wrong solutions');
  for (const [i, w] of x.wrong.entries()) { const r = await judge(x, w.code, w.lang, x.tests); if (r.verdict !== w.verdict) bad.push(`Wrong solution ${i + 1} should get ${w.verdict} but gets ${r.verdict}: ${r.message}${r.verdict === 'OK' ? ' (the tests are too weak)' : ''}\n${(r.log || '').slice(0, 500)}`); }
  for (const [a, b] of x.mutants || []) {
    if (!code.includes(a)) { bad.push(`Mutant "from" is not in the reference: ${a.slice(0, 120)}`); continue; }
    const r = await judge(x, code.replace(a, b), lang, x.tests);
    if (r.verdict === 'OK') bad.push(`Mutant survives, so tests or grader are too weak (or the mutant is equivalent, then replace it): ${a.slice(0, 160)} -> ${b.slice(0, 160)}`);
  }
  if ((x.mutants || []).length < 5) bad.push('At least 5 mutants');
  for (const l of t.langs) { const r = await judge(x, x.starter[l] || '', l, x.tests); if (r.verdict === 'OK') bad.push(`The ${l} starter passes`); }
  return bad;
}
async function task(t) {
  const file = path.join(DIR, 'tasks', t.file + '.task');
  if (existsSync(file)) return;
  const example = t.kind === 'grader' ? model('tasks/152-remove.task') + '\n\n=====\n\n' + model('tasks/205-xor.task') : model('tasks/155-rpn.task');
  const rules = `The judge builds with gcc -std=gnu17 or g++ -std=gnu++20, -O1 -Wall -Wextra -fsanitize=address,undefined -fno-sanitize-recover=all; leaks fail; memory 256 MB. ${t.kind === 'grader' ? 'grader is a full program that #includes "solution.c" (or "solution.cpp"), reads the test from stdin and prints results; it must not contain mistakes a correct solution could trip over, must not depend on addresses or on unspecified choices, and must free what it allocates. Give starters with the empty functions. Headers the solution needs go to headers with include guards; the starter includes them.' : 'The solution is a whole program reading stdin. The statement must specify input, output and every edge case exactly. grader is an empty string, headers an empty array.'} gen is the BODY of a JavaScript function with parameter r (r.int(a,b) inclusive, r.ints(n,a,b), r.pick(array), r.str(n, alphabet)) that returns an array of 9 to 12 input strings: the first is a small sample, then edge cases (minimum, empty, extreme values), then random, then the largest allowed (total under 8 MB). mutants: 6 to 8 realistic one-place bugs as exact substrings of the reference ("from") and replacements ("to"), each must compile and must be caught by the tests. wrong: 2 or 3 complete plausible wrong solutions with the verdict they get (WA, RE, TL or LEAK). Statement: precise, plain, original, in the style of the model, 900 to 2500 characters; it states every requirement the tests check. hints: 2 to 4, from gentle to concrete. forbid only what the statement forbids (regexes in JavaScript syntax, matched against code without comments and strings; raw: true to also see #include lines).`;
  let d = await call(`${guide}\n\nModel problem files, in the stored text form:\n<model>\n${example}\n</model>\n\nWrite a new problem for the topic "${outline.title}". Id ${t.id}, difficulty ${t.kg} kg, languages ${t.langs.join(', ')}, kind ${t.kind}.\nSpecification: ${t.spec}\n\n${rules}\nReturn it as the structured object.`, TASK);
  for (let i = 0; i <= ROUNDS; i++) {
    const src = toFile(t, d), bad = await taskProblems(src, t);
    if (!bad.length) { writeFileSync(file, src); log('task', t.id, 'ok, rounds', i); return; }
    if (i === ROUNDS) { writeFileSync(file + '.rejected', src + '\n=== problems\n' + bad.join('\n')); return log('task', t.id, 'REJECTED', bad.length, bad[0].slice(0, 200)); }
    log('task', t.id, 'round', i + 1, 'problems', bad.length, '|', bad[0].slice(0, 130).replace(/\n/g, ' '));
    d = await call(`This problem failed automatic checks by the real judge. Fix every point. Strengthen tests rather than weakening requirements. Return the whole corrected object.\n\nRULES:\n${rules}\n\nSPECIFICATION: ${t.spec}\n\nPROBLEMS:\n${bad.join('\n\n').slice(0, 9000)}\n\nOBJECT:\n${JSON.stringify(d)}`, TASK);
  }
}

if (what) {
  const pick = L => only.length ? L.filter(x => only.includes(x.id)) : L;
  if (what === 'lectures') await pool(pick(outline.chapters), 5, lecture);
  else if (what === 'quiz') await pool(pick(outline.chapters), 5, quiz);
  else if (what === 'tasks') await pool(pick(outline.tasks), 4, task);
  log('done');
}
