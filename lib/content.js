import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { readRu } from './translate.js';
import { pathToFileURL } from 'node:url';

const ROOT = path.join(import.meta.dirname, '..', 'content');
export const roadmap = JSON.parse(readFileSync(path.join(ROOT, 'roadmap.json'), 'utf8'));
const cache = new Map();

// A problem file: sections separated by "=== name" lines.
export function parseTask(src, file) {
  const parts = src.split(/^=== (.+)$/m).slice(1);
  const t = { starter: {}, solution: {}, headers: {}, wrong: [], hints: [] };
  for (let i = 0; i < parts.length; i += 2) {
    const [name, ...arg] = parts[i].trim().split(' ');
    const body = parts[i + 1].replace(/^\n/, '');
    if (name === 'meta') Object.assign(t, JSON.parse(body));
    else if (name === 'starter' || name === 'solution') t[name][arg[0]] = body;
    else if (name === 'header') t.headers[arg[0]] = body;
    else if (name === 'wrong') t.wrong.push({ verdict: arg[0], lang: arg[1], code: body });
    else if (name === 'mutants') t.mutants = JSON.parse(body);
    else if (name === 'hints') t.hints = body.trim().split(/\n-{3,}\n/);
    else t[name] = body;
  }
  if (!t.id || !t.text || !t.gen) throw new Error('Incomplete problem: ' + file);
  return t;
}

export async function topic(id) {
  if (!/^[a-z0-9-]+$/.test(id)) return null;
  if (cache.has(id)) return cache.get(id);
  const dir = path.join(ROOT, id);
  if (!existsSync(path.join(dir, 'topic.json'))) return null;
  const meta = JSON.parse(readFileSync(path.join(dir, 'topic.json'), 'utf8'));
  const imp = async f => (await import(pathToFileURL(path.join(dir, f)).href)).default;
  const chapters = readdirSync(path.join(dir, 'lectures')).filter(f => f.endsWith('.md')).sort().map(f => {
    const text = readFileSync(path.join(dir, 'lectures', f), 'utf8');
    return { id: f.slice(0, 2), file: f, title: text.match(/^# (.+)$/m)[1], text: text.replace(/^# .+\n/, ''),
      minutes: Math.max(10, Math.round(text.length / 320)), ru: readRu(dir, f) };
  });
  const tasks = readdirSync(path.join(dir, 'tasks')).filter(f => f.endsWith('.task')).sort()
    .map(f => parseTask(readFileSync(path.join(dir, 'tasks', f), 'utf8'), f));
  for (const t of tasks) {
    const file = path.join(dir, 'tests', t.id + '.json');
    t.tests = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
  }
  const full = { ...meta, id, dir, chapters, tasks, bank: await imp('quiz.js'), templates: await imp('templates.js'),
    lab: existsSync(path.join(dir, 'lab.js')) ? await imp('lab.js') : [],
    explain: existsSync(path.join(dir, 'explain.js')) ? await imp('explain.js') : null };
  cache.set(id, full);
  return full;
}
