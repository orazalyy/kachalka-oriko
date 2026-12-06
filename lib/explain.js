// "Explain it to a child": a chapter is done when the student explains it in their own words.
// Gemini only reads the text against a rubric written by hand; the server makes the decision.
// Every idea Gemini says is covered must come with a quote, and the quote must really be in the
// student's text, so Gemini cannot pass an explanation by imagining what it says.
import { ask } from './gemini.js';

export const MIN = 250, MAX = 6000, MIN_ANSWER = 40, MIN_QUOTE_WORDS = 3, COPY_LIMIT = 0.3;

const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/ё/g, 'е');
export const words = s => norm(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// A quote counts when its words appear in the text in the same order, as one run
// (or several runs, if Gemini cut it with "..."). Punctuation and case are ignored, words are not.
export function found(quote, text) {
  const parts = String(quote ?? '').split(/\.{3}|…/).map(words).filter(p => p.length);
  if (parts.reduce((s, p) => s + p.length, 0) < MIN_QUOTE_WORDS) return false;
  const hay = ' ' + words(text).join(' ') + ' ';
  let from = 0;
  for (const p of parts) {
    const at = hay.indexOf(' ' + p.join(' ') + ' ', from);
    if (at < 0) return false;
    from = at + p.join(' ').length + 1;
  }
  return true;
}

// Share of the text's 6-word runs that also occur in the lecture: a pasted lecture is not an explanation.
export function copied(text, sources) {
  const shingles = ws => { const r = []; for (let i = 0; i + 6 <= ws.length; i++) r.push(ws.slice(i, i + 6).join(' ')); return r; };
  const mine = shingles(words(text));
  if (!mine.length) return 0;
  const theirs = new Set(sources.flatMap(s => shingles(words(s))));
  return mine.filter(x => theirs.has(x)).length / mine.length;
}

// Checks that need no Gemini. Returns an error message or null.
export function precheck(text, sources) {
  const n = String(text).trim().length;
  if (n < MIN) return `Too short: ${n} of at least ${MIN} characters. Explain every main idea, with an example.`;
  if (n > MAX) return `Too long: ${n} characters, at most ${MAX}. A child will not read more; keep only what matters.`;
  const c = copied(text, sources);
  if (c > COPY_LIMIT) return `About ${Math.round(c * 100)}% of the text repeats the lecture word for word. Say it in your own words.`;
  return null;
}

const STR = { type: 'string' }, BOOL = { type: 'boolean' };
const SCHEMA = { type: 'object', required: ['points', 'traps', 'child_question', 'feedback'], properties: {
  points: { type: 'array', items: { type: 'object', required: ['id', 'covered', 'quote'], properties: { id: STR, covered: BOOL, quote: STR } } },
  traps: { type: 'array', items: { type: 'object', required: ['id', 'present', 'quote'], properties: { id: STR, present: BOOL, quote: STR } } },
  child_question: STR, feedback: STR } };
const ANSWER_SCHEMA = { type: 'object', required: ['ok', 'quote', 'reason'], properties: { ok: BOOL, quote: STR, reason: STR } };

const language = ru => ru ? 'Russian' : 'English';
export const looksRussian = s => (String(s).match(/[а-яё]/gi) || []).length > String(s).length / 4;

// Gemini's raw judgement, before the server's own checks. A text with a misconception can take Gemini
// five minutes to judge, hence the long timeout.
export function judge(topicTitle, chapterTitle, rubric, text, { model } = {}) {
  const ru = looksRussian(text);
  return ask(`You check a student's explanation of the chapter "${chapterTitle}" (topic "${topicTitle}", C and C++ course).
The student was asked to explain the chapter so simply that a curious 10-year-old would understand it. Simple words, analogies and examples are good, as long as the idea stays correct. The explanation may be in any language.

Key ideas. For each one decide whether the explanation states it correctly, in any words:
${rubric.points.map(p => `- ${p.id}: ${p.idea}`).join('\n')}

Misconceptions. For each one decide whether the explanation states or clearly implies this wrong belief:
${rubric.traps.map(t => `- ${t.id}: ${t.wrong}`).join('\n')}

Rules:
- An idea is covered only if the text itself says it. Do not give credit for what the student probably meant. A vague or wrong version is not covered.
- quote: when covered (or present, for a misconception), copy one fragment of the explanation exactly as written, character for character, 3 to 30 words, that shows it. Do not translate, fix or shorten words inside it. Otherwise an empty string.
- Return every key idea and every misconception id exactly once.
- child_question: one short naive question that a curious 10-year-old would ask after reading this, about the idea that is explained least clearly. Write it in ${language(ru)}.
- feedback: one or two friendly sentences for the student in ${language(ru)}: what is good and what to explain better. Do not list the key ideas.

The explanation:
<<<
${text}
>>>`, { schema: SCHEMA, timeoutMs: 480000, ...(model ? { model } : {}) });
}

// The server's decision from Gemini's judgement: quotes are checked against the text.
export function decide(rubric, text, raw) {
  const got = new Map((raw?.points || []).map(p => [p.id, p]));
  const trapped = new Map((raw?.traps || []).map(t => [t.id, t]));
  const points = rubric.points.map(p => {
    const g = got.get(p.id), ok = !!g?.covered && found(g.quote, text);
    return { id: p.id, ok, idea: ok ? p.idea : undefined, quote: ok ? g.quote : undefined, hint: ok ? undefined : p.hint, unverified: !!g?.covered && !ok };
  });
  const traps = rubric.traps.filter(t => trapped.get(t.id)?.present && found(trapped.get(t.id).quote, text))
    .map(t => ({ id: t.id, quote: trapped.get(t.id).quote, right: t.right }));
  return { points, traps, covered: points.filter(p => p.ok).length, total: points.length,
    ok: points.every(p => p.ok) && !traps.length, question: String(raw?.child_question || '').trim(), feedback: String(raw?.feedback || '').trim() };
}

// The child's follow-up question: the answer must be right, answer the question, and be quoted.
export async function judgeAnswer(chapterTitle, rubric, question, answer) {
  const ru = looksRussian(answer);
  const raw = await ask(`A student explained the chapter "${chapterTitle}" of a C and C++ course to a curious 10-year-old. The child asked a question and the student answered.
The answer is ok only if it is correct, actually answers this question, and is understandable for a child. It must not contain any of these wrong beliefs:
${rubric.traps.map(t => `- ${t.wrong}`).join('\n')}

Question: ${question}
Answer:
<<<
${answer}
>>>

quote: one fragment copied exactly from the answer, 3 to 30 words, that carries the main point; an empty string if there is none.
reason: one or two sentences for the student in ${language(ru)}: why the answer works, or what is missing or wrong.`, { schema: ANSWER_SCHEMA, timeoutMs: 480000 });
  return { ok: !!raw?.ok && found(raw.quote, answer), reason: String(raw?.reason || '').trim() };
}
