# 9×9

A sudoku app for phones that installs to the home screen and works offline. Plain HTML, CSS and JavaScript, with no dependencies, no build step and no server.

## Run it

`npm start`, then open http://localhost:8080. To put it on a phone, host the folder anywhere that serves static files over HTTPS (GitHub Pages, Cloudflare Pages). HTTPS is what makes installing and offline play work.

## Before you release a change

Run `npm run stamp`. It updates the version in `sw.js`, which is how installed copies notice there's something new. `npm test` fails if you forget.

## Layout

| File | What it does |
| --- | --- |
| `js/engine.js` | Solver, generator, technique-based grading and hints |
| `js/explain.js` | Breaks a hint into animated steps |
| `js/app.js` | Screens, input, game state |
| `js/store.js` | Saving, backups, puzzle pool, web worker |
| `js/content.js` | Icons, technique descriptions, badges |
| `sw.js` | Offline cache |

Difficulty comes from the hardest technique a puzzle needs, not from how many numbers are filled in. Changing the generator or the technique order changes which puzzle each daily date produces.

## Tests

`npm test` checks the engine: one solution per puzzle, correct grading, and no logical step that contradicts the answer. `npm run test:ui` plays the app in a phone-sized Chromium and needs Playwright. `npm run test:offline` loads the app once, stops the server, then plays.

The font is Atkinson Hyperlegible Next, under the licence in `fonts/LICENSE.txt`.
