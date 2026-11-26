// Gemini is reached through the Antigravity CLI (agy -p). The site works without it.
// Gemini CLI stopped serving personal Google accounts (AI Pro included) on 18 June 2026.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

const cwd = mkdtempSync(path.join(tmpdir(), 'oriko-gemini-'));
const LOCAL = path.join(homedir(), '.local', 'bin', 'agy');

// Commands and file edits are denied in headless mode, and a denied tool call ends the run with no answer.
const RULES = 'Answer directly in text from your own knowledge. Do not call any tools: do not run commands, do not compile, do not read or write files, do not make a plan document. Your whole reply is the answer itself.\n\n';

// Fast model for questions about a chapter, the strong one for writing content.
export const FAST = process.env.GEMINI_FAST || 'gemini-3.8-flash-high';
export const STRONG = process.env.GEMINI_STRONG || 'gemini-4-hydrogen-high';
const MAX_ARG = 120 * 1024; // Linux allows 128 KiB for one argument

export function ask(prompt, { model = FAST, schema, timeoutMs = 300000 } = {}) {
  return new Promise((resolve, reject) => {
    if (Buffer.byteLength(RULES + prompt) > MAX_ARG) return reject(new Error('The request to Gemini is too long'));
    // Empty folder, plan mode, closed stdin: agy only answers with text and has nothing to edit.
    const p = spawn(existsSync(LOCAL) ? LOCAL : 'agy', ['-p', RULES + prompt, '--mode', 'plan', '--sandbox', '--disable-slash-commands', '--model', model, ...(schema ? ['--json-schema', JSON.stringify(schema)] : []), '--output-format', 'json', '--print-timeout', `${Math.floor(timeoutMs / 1000)}s`],
      { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('Gemini did not answer in time')); }, timeoutMs + 10000);
    p.stdout.on('data', d => out += d);
    p.stderr.on('data', d => err += d);
    p.on('error', e => { clearTimeout(timer); reject(new Error(e.code === 'ENOENT' ? 'Antigravity CLI (agy) is not installed. See README, section Gemini.' : e.message)); });
    p.on('close', code => {
      clearTimeout(timer);
      let r = {};
      try { r = JSON.parse(out); } catch { /* not JSON: handled below */ }
      if (code === 0 && schema && r.structured_output) return resolve(r.structured_output);
      if (code === 0 && !schema && r.response?.trim()) return resolve(r.response.trim());
      const msg = (r.error || err || out).toString().trim();
      if (/auth/i.test(msg)) return reject(new Error('Antigravity CLI is not signed in. Run agy in a terminal once, sign in with your Google account, then try again.'));
      reject(new Error('Gemini returned an error: ' + (msg.slice(-300) || `exit code ${code}`)));
    });
  });
}
