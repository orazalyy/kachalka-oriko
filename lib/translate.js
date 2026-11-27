// Russian versions of lectures: content/<topic>/lectures-ru/NN-name.md, same file names as lectures/.
// Gemini translates only the prose: code blocks and inline code are swapped for placeholders first
// and put back unchanged, so every example stays exactly the one that tools/check-lectures.js ran.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { ask, STRONG } from './gemini.js';

export const ruDir = dir => path.join(dir, 'lectures-ru');

export function readRu(dir, file) {
  const f = path.join(ruDir(dir), file);
  if (!existsSync(f)) return null;
  const text = readFileSync(f, 'utf8');
  return { title: text.match(/^# (.+)$/m)?.[1] || '', text: text.replace(/^# .+\n/, '') };
}

export function lectureFile(dir, ch) {
  return readdirSync(path.join(dir, 'lectures')).find(f => f.startsWith(ch + '-') && f.endsWith('.md'));
}

// Splits Markdown into prose with placeholders and the protected pieces.
export function protect(md) {
  const keep = [];
  const put = s => `@@${keep.push(s) - 1}@@`;
  const lines = md.split('\n'), out = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^```/.test(lines[i])) {
      let j = i + 1;
      while (j < lines.length && !/^```\s*$/.test(lines[j])) j++;
      out.push(put(lines.slice(i, j + 1).join('\n')));
      i = j;
      continue;
    }
    // Table rows of memory sketches and callout tags stay as they are; inline code is protected everywhere.
    out.push(lines[i].replace(/^> \[(ub|note|c|cpp)\]/, m => put(m)).replace(/`[^`\n]+`/g, m => put(m)));
  }
  return { text: out.join('\n'), keep };
}

export function restore(text, keep) {
  const seen = new Array(keep.length).fill(0);
  const res = text.replace(/@@(\d+)@@/g, (m, n) => { seen[n]++; return keep[n] ?? m; });
  const bad = seen.map((c, i) => c === 1 ? null : i).filter(i => i !== null);
  if (bad.length) throw new Error(`placeholders lost or repeated: ${bad.slice(0, 8).join(', ')}`);
  return res;
}

const PROMPT = `Translate this lecture from a C and C++ course from English into Russian.
Rules:
- Keep the Markdown structure exactly: the same headings (# and ##), lists, tables, blank lines and paragraph breaks.
- Tokens like @@12@@ are code that must not change. Copy every one exactly once, in the right place, without spaces inside and without quotes around it.
- Use the usual Russian programming terms (указатель, массив, неопределённое поведение, единица трансляции, компоновщик, куча, стек). When a term is less common, add the English one in parentheses the first time.
- Translate the heading "What to put in your notes" as "Что записать в конспект".
- Plain, precise style for a student.
- Output only the translated Markdown, with no comments before or after.

Lecture:
`;

const running = new Map();

// Translates one chapter and writes the file. Concurrent calls for the same chapter share one run.
export function translateChapter(dir, ch) {
  const key = dir + ':' + ch;
  if (!running.has(key)) running.set(key, (async () => {
    const file = lectureFile(dir, ch);
    if (!file) throw new Error('No such chapter');
    const src = readFileSync(path.join(dir, 'lectures', file), 'utf8');
    const { text, keep } = protect(src);
    let out = await ask(PROMPT + text, { model: STRONG, timeoutMs: 600000 });
    out = out.replace(/^```(?:markdown|md)?\n([\s\S]*)\n```$/, '$1').trim() + '\n';
    const md = restore(out, keep);
    const heads = s => (s.match(/^#{1,2} /gm) || []).length;
    if (heads(md) !== heads(src)) throw new Error('the translation lost headings');
    if (!/^# /.test(md)) throw new Error('the translation has no title');
    mkdirSync(ruDir(dir), { recursive: true });
    const dst = path.join(ruDir(dir), file);
    writeFileSync(dst + '.tmp', md);
    renameSync(dst + '.tmp', dst);
    return readRu(dir, file);
  })().finally(() => running.delete(key)));
  return running.get(key);
}
