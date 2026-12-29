# 9×9

A sudoku app for phones that installs to the home screen and works offline. Plain HTML, CSS and JavaScript, with no dependencies, no build step and no server. It's live at https://9x9.doad.es.

## What's in it

- Classic, Diagonal, Hyper, Killer, Thermo, Arrow, 6×6, Letters and Emoji, with a daily puzzle at every difficulty of each. The first game of a kind each day is its daily.
- Hints that start with a free nudge and end with the move played out on the board. "Why?" does the same for a wrong number.
- Letters and Emoji follow the classic rules, with A to I or one of three emoji sets instead of numbers.
- Possibles for the selected cell or the whole board, notes, colours, and a choice of when mistakes show.
- A replay of each finished game that stops where you got stuck.
- A worked example of all 40 techniques, practice for most of them, and suggestions based on the hints you've needed.
- A new boss every Sunday, monthly trophies, streak savers, hat-tricks, and looks to unlock with them.
- A ghost of your best game to race, or of a friend's when they challenge you.
- Your year in sudoku, as a picture to share.
- Links that challenge a friend to beat your time, and emoji results for the dailies.
- Scores that copy and paste between the installed app and the browser, which iPhones keep apart. Links do too.
- Puzzles from paper, typed in or read from a photo.

## Run it

`npm start`, then open http://localhost:8080. To put it on a phone, host the folder anywhere that serves static files over HTTPS (GitHub Pages, Cloudflare Pages). HTTPS is what makes installing and offline play work.

## Before you release a change

Raise the number in `js/version.js`, say what's new, then run `npm run stamp`. Players see that number by tapping 9×9 on the home page. The stamp goes in `sw.js`, and is how installed copies notice there's something new. They fetch it in the background and switch over by themselves the next time nobody's in the middle of anything. `npm test` fails if you forget.

## Layout

| File | What it does |
| --- | --- |
| `js/engine.js` | Solver, generator, technique-based grading and hints |
| `js/cages.js` | Killer cages: making them, their totals, their techniques |
| `js/lines.js` | Thermometers and arrows: making them, drawing them, their techniques |
| `js/bits.js` | Small helpers the engine files share |
| `js/symbols.js` | Letters and emoji: how 1 to 9 look, and what hints call them |
| `js/explain.js` | Breaks a hint, or a wrong number, into animated steps |
| `js/examples.js` | A position for each technique. Made by `scripts/examples.mjs`, not by hand |
| `js/coach.js` | What to practise, and where a finished game got stuck |
| `js/tour.js` | The guided lessons: the rules, the tools, and one for each type |
| `js/effects.js` | Animations for dealing, playing and winning. Dailies get the big ones, other games stay quiet |
| `js/scan.js` | Finds a grid in a photo and reads it |
| `js/digits.js` | The digit reader's weights |
| `js/app.js` | Screens, input, game state |
| `js/merge.js` | Adds scores copied from another copy of the app to this one's |
| `js/store.js` | Saving, backups, puzzle pool, web worker |
| `js/content.js` | Icons, technique descriptions, badges |
| `js/rewards.js` | Streaks, savers, trophies, hat-tricks, unlocks and ghosts, all worked out from saved results |
| `js/boss.js` | The weekly boss: who it is, and its puzzle |
| `js/review.js` | The year in review, and its picture |
| `js/version.js` | Version number and what's new |
| `sw.js` | Offline cache |

Difficulty comes from the hardest technique a puzzle needs, not from how many numbers are filled in. Changing the generator or the technique order changes which puzzle each daily date produces, and a test fails if that happens.

If you change a technique or how it's explained, run `node scripts/examples.mjs` to pick the worked examples again. It takes about a minute. If only Thermo or Arrow changed, add `lines` to the end and the other examples stay as they are.

The digit reader is a small neural network trained on printed digits drawn from free fonts, then blurred, tilted and shaded. It runs on the phone, and photos never leave it. It expects printed numbers, not handwriting.

## Tests

`npm test` checks the engine: one solution per puzzle, correct grading, and no logical step that contradicts the answer. `npm run test:ui` plays the app in a phone-sized Chromium and needs Playwright. To run only some of its groups, name them: `node tests/ui.mjs "" killer,scan`. `npm run test:offline` loads the app once, stops the server, then plays. `npm run test:update` releases new versions under a running app.

The font is Atkinson Hyperlegible Next, under the licence in `fonts/LICENSE.txt`.
