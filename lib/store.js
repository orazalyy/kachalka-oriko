// All progress is in one file, data/state.json. Writes are atomic: a temporary file first, then rename.
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import path from 'node:path';

const DIR = process.env.KACHALKA_DATA || path.join(import.meta.dirname, '..', 'data');
const FILE = path.join(DIR, 'state.json');
mkdirSync(DIR, { recursive: true });

function load() {
  if (!existsSync(FILE)) return { topics: {} };
  try { return JSON.parse(readFileSync(FILE, 'utf8')); }
  catch (e) {
    const copy = FILE + '.broken-' + Date.now();
    copyFileSync(FILE, copy);
    console.error(`Cannot read the progress file (${e.message}). Copy: ${copy}`);
    return { topics: {} };
  }
}
export const state = load();

export function save() {
  const tmp = FILE + '.tmp';
  writeFileSync(tmp, JSON.stringify(state, null, 1));
  renameSync(tmp, FILE);
}

export function topicState(id) {
  return state.topics[id] ??= {
    notes: {},        // chapter -> { text, paper, done }
    quiz: { seen: [], active: null, history: [], passed: false, extra: [] },
    tasks: {},        // problem -> { solved, draft, lang, subs: [] }
  };
}
