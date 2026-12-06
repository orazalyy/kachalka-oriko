# Oriko's Personal Gym

A personal site for learning C and C++. It runs locally: solutions are compiled and judged on this machine.

## How a topic works

1. **Lectures and notes.** A full treatment of the topic, about a day of study. In a topic with rubrics (Big O) a chapter can be finished without notes: the Explain tab next to the lecture asks you to explain the chapter so a 10-year-old would understand. Gemini reads it against the chapter's key ideas, every idea counts only if Gemini quotes it and the server finds that quote in your text, a known misconception fails it, and then a curious kid asks one question you must answer.
2. **Quiz.** 80% to pass. After a failure, a new attempt with questions that have not appeared before.
3. **Practice.** Problems from medium to hard, checked against tests.

A topic can also have a **lab** (Big O has one): 10 pieces of code, you pick each one's time complexity, then the server compiles the code and times it for growing n and draws the measurement against every option's prediction. 8 of 10 right open the practice, the same as the quiz, and the lab needs no notes.

Ready topics: pointers; structures, unions and bit-fields; preprocessor, compilation and linking; Big O, functions and recursion (Algorithms & data structures).

## What the machine needs

gcc/g++, clang, node (20+), gdb, bwrap. Optional: Antigravity CLI (`agy`). No npm packages.

## Running

As a desktop app (its own window, no browser). Add it to the application menu once:

    npm run install-app  # or: sh app/install.sh; --remove takes it out

Then start "Oriko's Personal Gym" from the menu, or run `npm run app`. The window starts the server and stops it on close. It needs `webkit2gtk-4.1` and `python-gobject`. Keys: Ctrl+plus and Ctrl+minus zoom, F5 reloads, Alt+Left goes back. Server log: `~/.local/state/oriko-gym/server.log`.

In a browser instead:

    npm start            # http://localhost:4747

If problem tests are missing (for example after cloning), build them: `npm run tests`.

## Layout

- Progress, notes and study time: `data/state.json` (not in git). Time counts only while the page is visible and there was input in the last 5 minutes.
- Content: `content/<topic>/`. Lectures in `lectures/*.md`, question bank in `quiz.js`, generators in `templates.js`, problems in `tasks/*.task`.
- `npm run check-explain` sends every rubric's good and bad sample explanation to Gemini: the good one must pass, the bad one must fail on its misconception (uses quota, several minutes).
- `npm run tests` rebuilds problem tests from the reference solutions into `content/<topic>/tests/`.
- `npm run check` times every lab item and checks the growth matches its stated class; it also verifies lecture examples, "what does it print" answers, references, and deliberately broken solutions.

## Gemini

Used only by "Ask Gemini", "Write more questions with Gemini" and Russian lectures. Gemini CLI no longer serves personal accounts, so the site calls the Antigravity CLI:

    curl -fsSL https://antigravity.google/cli/install.sh | bash
    agy                  # sign in with your Google account once

## Russian lectures

The flags above a lecture switch between English and Russian. Russian versions live in `content/<topic>/lectures-ru/` with the same file names. A missing one is translated by Gemini on first open and saved; `npm run translate` translates every missing chapter at once (it stops at the quota and continues on the next run). Code blocks are never sent for translation, and `npm run check` verifies they match the English original byte for byte.
