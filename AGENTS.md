# Writing a topic

This site is data-driven: a topic is a folder in `content/`. Add one without touching the code. `content/pointers/` is the model for depth, tone and format. Everything is in English.

## Files

    content/<id>/topic.json        {"title": "...", "lead": "..."}
    content/<id>/lectures/NN-name.md
    content/<id>/quiz.js           question bank, default export is an array
    content/<id>/templates.js      question generators, default export is an array
    content/<id>/tasks/NNN-name.task

`<id>` must match an entry in `content/roadmap.json`. The topic appears on the site when `topic.json` exists.

## Lectures

12 to 16 chapters, about a day of study in total. Cover the topic completely, for both C and C++. First line is `# Title`, sections are `##`. The last section is always `## What to put in your notes`.

- ` ```c run ` / ` ```cpp run `: a full program. Mark expected output with `//> text` comments; all of them in order must equal stdout.
- ` ```c run ub `: must fail under ASan/UBSan. ` ```c bad `: must not compile. A plain ` ```c ` is not executed.
- ` ```mem `: a memory sketch, lines `address | name | value | comment`.
- Callouts: `> [ub] ...`, `> [note] ...`, `> [c] ...`, `> [cpp] ...`.

## Quiz

At least 100 questions, spread over every chapter. Copy the helpers `one`, `many`, `out` from `content/pointers/quiz.js`. "What does it print" questions (`out`) are full programs with no UB; the answer is verified by running. Wrong options must be plausible. Every question explains why.

## Problems

15 to 18 files, tiers of 10, 15, 20 and 25 kg, medium to very hard, no trivial ones. Statements are original. Sections, separated by `=== name` lines: `meta` (JSON), `text`, `starter c|cpp`, optional `header file.h`, optional `grader` (a `main` that includes `solution.c` or `solution.cpp`), `solution c|cpp`, `wrong VERDICT c|cpp` (one or more), optional `mutants` (JSON pairs [from, to] applied to the reference, each must be rejected), `hints` separated by `---`, `editorial`, `gen` (a JS function body using `r.int`, `r.ints`, `r.pick`, `r.str`, returning an array of inputs).

Tests must include the minimum, empty and extreme cases.

Topics of the group "Algorithms & data structures" are practice-heavy: 25 to 30 problems instead of 15 to 18, spread over the same four tiers. Their limits must separate the intended complexity from the naive one (a wrong solution with verdict TL shows it). Their lectures and quiz programs are C++ only (set `"lang": "cpp"` in the outline for tools/draft.js); problems still accept C and C++. The judge builds with ASan and UBSan, so leaks and UB fail.

## Done means

    npm run tests
    npm run check

Both exit with 0. Do not weaken a check to make it pass: fix the content.
