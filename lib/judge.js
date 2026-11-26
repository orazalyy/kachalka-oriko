// Compiles and runs in a bwrap sandbox: no network, no access to the home folder.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const HAS_BWRAP = existsSync('/usr/bin/bwrap');
const OUT_LIMIT = 8 * 1024 * 1024;

function box(dir, { writable = false } = {}) {
  const ro = ['/usr', '/etc/ld.so.cache', '/etc/alternatives'].filter(existsSync).flatMap(p => ['--ro-bind', p, p]);
  const links = ['lib', 'lib64', 'bin', 'sbin'].flatMap(n =>
    existsSync('/usr/' + (n === 'lib64' && !existsSync('/usr/lib64') ? 'lib' : n)) ? ['--symlink', 'usr/' + (n === 'lib64' && !existsSync('/usr/lib64') ? 'lib' : n), '/' + n] : []);
  return ['--unshare-all', '--die-with-parent', '--new-session', '--clearenv',
    '--setenv', 'PATH', '/usr/bin', '--setenv', 'LANG', 'C.UTF-8',
    ...ro, ...links, '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp',
    writable ? '--bind' : '--ro-bind', dir, '/w', '--chdir', '/w'];
}

function exec(args, { input = '', timeoutMs, outLimit = OUT_LIMIT }) {
  return new Promise((resolve) => {
    const t0 = process.hrtime.bigint();
    const p = spawn('/usr/bin/bwrap', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [], err = [];
    let outLen = 0, errLen = 0, timedOut = false, overflow = false, done = false;
    const kill = () => { try { p.kill('SIGKILL'); } catch { /* already finished */ } };
    const timer = setTimeout(() => { timedOut = true; kill(); }, timeoutMs);
    p.stdout.on('data', d => { outLen += d.length; if (outLen > outLimit) { overflow = true; kill(); } else out.push(d); });
    p.stderr.on('data', d => { errLen += d.length; if (errLen <= 256 * 1024) err.push(d); });
    p.stdin.on('error', () => { /* the program did not read all its input, that is fine */ });
    const finish = (code, signal, failure) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, signal, timedOut, overflow, failure,
        ms: Number((process.hrtime.bigint() - t0) / 1000000n),
        stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    };
    p.on('error', e => finish(null, null, e.message));
    p.on('close', (c, s) => finish(c, s));
    p.stdin.end(input);
  });
}

// At most four runs at a time, so that timings do not depend on neighbours.
let active = 0;
const waiting = [];
async function slot(fn) {
  if (active >= 4) await new Promise(r => waiting.push(r));
  active++;
  try { return await fn(); } finally { active--; waiting.shift()?.(); }
}

export async function compile(files, lang, { main, sanitize = true, lib = [], opt = '-O1' } = {}) {
  if (!HAS_BWRAP) throw new Error('/usr/bin/bwrap not found. Install the bubblewrap package.');
  const dir = await mkdtemp(path.join(tmpdir(), 'kachalka-'));
  for (const [name, text] of Object.entries(files)) await writeFile(path.join(dir, name), text);
  // LeakSanitizer ends the process before stdout is flushed, so we flush a bit earlier ourselves.
  const hook = lang === 'c' ? 'kachalka_hook.c' : 'kachalka_hook.cpp';
  await writeFile(path.join(dir, hook), '#include <stdio.h>\n#include <stdlib.h>\nstatic void kachalka_flush(void) { fflush(NULL); }\n__attribute__((constructor)) static void kachalka_init(void) { atexit(kachalka_flush); }\n');
  const cc = lang === 'c'
    ? ['gcc', '-std=gnu17']
    : ['g++', '-std=gnu++20'];
  const flags = [opt, '-g', '-Wall', '-Wextra', '-fno-omit-frame-pointer', '-fdiagnostics-color=never',
    ...(sanitize ? ['-fsanitize=address,undefined', '-fno-sanitize-recover=all'] : [])];
  const r = await slot(() => exec([...box(dir, { writable: true }), '--setenv', 'TMPDIR', '/tmp',
    'prlimit', '--fsize=200000000', '--', ...cc, ...flags, main, hook, '-o', 'prog', ...lib, '-lm', '-pthread'],
    { timeoutMs: 30000, outLimit: 1 << 20 }));
  const log = (r.failure || r.stderr || '').slice(0, 12000);
  return { ok: r.code === 0, dir, log: r.timedOut ? 'Compilation took longer than 30 seconds and was stopped.' : log,
    cleanup: () => rm(dir, { recursive: true, force: true }) };
}

export function run(dir, { input = '', tl = 2000, ml = 256 } = {}) {
  return slot(() => exec([...box(dir),
    '--setenv', 'ASAN_OPTIONS', `detect_leaks=1:exitcode=99:hard_rss_limit_mb=${ml}:detect_stack_use_after_return=1:alloc_dealloc_mismatch=1:color=never:allocator_may_return_null=1`,
    '--setenv', 'UBSAN_OPTIONS', 'print_stacktrace=1:exitcode=99:color=never',
    'prlimit', '--nproc=64', '--core=0', '--fsize=1000000', `--cpu=${Math.ceil(tl / 1000) + 2}`, '--',
    './prog'], { input, timeoutMs: tl }));
}

const ASAN = [
  [/heap-use-after-free/, 'Access to freed memory (use-after-free)'],
  [/heap-buffer-overflow/, 'Out of bounds on the heap'],
  [/stack-buffer-overflow/, 'Out of bounds on the stack'],
  [/global-buffer-overflow/, 'Out of bounds of a global array'],
  [/stack-use-after-(return|scope)/, 'Access to a local variable after its lifetime'],
  [/attempting double-free/, 'Double free'],
  [/attempting free on address which was not malloc/, 'free of an address malloc did not return'],
  [/alloc-dealloc-mismatch/, 'Wrong way to release (malloc/delete, new[]/delete)'],
  [/new-delete-type-mismatch/, 'delete of the wrong type (no virtual destructor?)'],
  [/LeakSanitizer: detected memory leaks/, 'Memory leak'],
  [/hard rss limit exhausted/i, 'Memory limit exceeded'],
  [/stack-overflow/, 'Stack overflow (recursion too deep)'],
  [/memcpy-param-overlap/, 'memcpy with overlapping regions'],
  [/null pointer/, 'Null pointer use'],
  [/misaligned address/, 'Misaligned access'],
  [/runtime error: (.+)/, 'Undefined behavior'],
  [/SEGV on unknown address/, 'Segmentation fault'],
  [/FPE/, 'Division by zero'],
];

export function describeCrash(r) {
  for (const [re, text] of ASAN) {
    const m = r.stderr.match(re);
    if (m) return m[1] && text === 'Undefined behavior' ? `${text}: ${m[1]}` : text;
  }
  if (r.signal) return `The program was killed by signal ${r.signal}`;
  if (r.code === 139) return 'Segmentation fault';
  if (r.code === 137) return 'The process was killed by a limit';
  if (r.code === 134) return 'abort() or an uncaught exception';
  return `Exit code ${r.code}`;
}

// First useful lines of a sanitizer report, without sandbox paths and runtime internals.
export function trimReport(s) {
  return s.split('\n').filter(l => !/^\s*$|^={10,}|BuildId: .*libc|Shadow|=>0x|^\s+0x[0-9a-f]+:/.test(l))
    .map(l => l.replace(/\(BuildId: [0-9a-f]+\)/g, '').replace(/\/w\//g, '')).slice(0, 22).join('\n').slice(0, 3000);
}

const norm = s => s.replace(/\r/g, '').split('\n').map(l => l.trimEnd()).join('\n').trimEnd();
const cut = (s, n = 1500) => s.length > n ? s.slice(0, n) + `\n… (${s.length - n} more characters)` : s;

function stripCode(src) {
  // Blank out comments, strings and characters so that bans apply to code only.
  return src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g,
    m => m.startsWith('"') ? '""' : m.startsWith("'") ? "' '" : ' ');
}

export function checkForbidden(task, source) {
  const code = stripCode(source);
  const includes = source; // includes with <> are kept
  for (const f of task.forbid || []) {
    const re = new RegExp(f.re, 'm');
    if (re.test(f.raw ? includes : code)) return f.msg;
  }
  return null;
}

export function taskFiles(task, source, lang) {
  if (task.grader) {
    const ext = lang === 'c' ? 'c' : 'cpp';
    return { files: { ...task.headers, [`solution.${ext}`]: source, [`main.${ext}`]: task.grader }, main: `main.${ext}` };
  }
  const name = lang === 'c' ? 'solution.c' : 'solution.cpp';
  return { files: { [name]: source }, main: name };
}

export async function judge(task, source, lang, tests, { stopOnFail = true, onTest } = {}) {
  const bad = checkForbidden(task, source);
  if (bad) return { verdict: 'FORBIDDEN', message: bad, passed: 0, total: tests.length, tests: [] };
  const { files, main } = taskFiles(task, source, lang);
  const c = await compile(files, lang, { main });
  try {
    if (!c.ok) return { verdict: 'CE', message: 'Compile error', log: c.log, passed: 0, total: tests.length, tests: [] };
    const results = [];
    let verdict = 'OK', message = 'All tests passed', maxMs = 0;
    for (let i = 0; i < tests.length; i++) {
      const t = tests[i];
      const tl = task.tl || 2000;
      const r = await run(c.dir, { input: t.in, tl, ml: task.ml || 256 });
      let v = 'OK', info = '', report = '';
      if (r.failure) { v = 'ERR'; info = 'Could not start the sandbox: ' + r.failure; }
      else if (r.timedOut) { v = 'TL'; info = `Did not finish in ${tl} ms`; }
      else if (r.overflow) { v = 'OL'; info = 'Too much output'; }
      else if (r.code !== 0) {
        info = describeCrash(r);
        v = info === 'Memory leak' ? 'LEAK' : info === 'Memory limit exceeded' ? 'ML' : 'RE';
        report = trimReport(r.stderr);
        const got = norm(r.stdout);
        if (v === 'LEAK' && got && !norm(t.out).startsWith(got)) { v = 'WA'; info = 'Output differs from expected (and there is a leak)'; }
      } else if (norm(r.stdout) !== norm(t.out)) { v = 'WA'; info = 'Output differs from expected'; }
      maxMs = Math.max(maxMs, r.ms);
      const item = { n: i + 1, verdict: v, ms: r.ms };
      if (v !== 'OK') {
        Object.assign(item, { info, report, in: cut(t.in, 800), expected: cut(t.out), got: cut(r.stdout) });
        if (verdict === 'OK') { verdict = v; message = `${info} (test ${i + 1})`; }
      }
      results.push(item);
      onTest?.(item, tests.length);
      if (v !== 'OK' && stopOnFail) break;
    }
    return { verdict, message, log: c.log, passed: results.filter(r => r.verdict === 'OK').length, total: tests.length, maxMs, tests: results };
  } finally { await c.cleanup(); }
}

export async function runSnippet(source, lang, input = '') {
  const name = lang === 'c' ? 'main.c' : 'main.cpp';
  const c = await compile({ [name]: source }, lang, { main: name, opt: '-O0' });
  try {
    if (!c.ok) return { stage: 'compile', ok: false, log: c.log };
    const r = await run(c.dir, { input, tl: 5000 });
    const ok = r.code === 0 && !r.timedOut && !r.overflow;
    return { stage: 'run', ok, log: c.log, stdout: cut(r.stdout, 20000), ms: r.ms, code: r.code,
      info: r.timedOut ? 'Took longer than 5 seconds' : r.overflow ? 'Too much output' : ok ? '' : (r.failure || describeCrash(r)),
      report: ok ? '' : trimReport(r.stderr), stderr: ok ? cut(r.stderr, 4000) : '' };
  } finally { await c.cleanup(); }
}
