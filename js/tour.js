// The two guided lessons. `rules` is for someone who has never seen a sudoku:
// one row, one column, one box, with everything else faded out and no tools.
// `tools` comes after it, for notes, possibles and hints.
import { topology, makeState, bit } from './engine.js';
import { explain } from './explain.js';

const topo = topology('classic'), row = (n) => n, col = (n) => 9 + n, box = (n) => 18 + n;
const solution = '958743216231965847764128359523416978187239465649857132895374621372691584416582793';
const HOME = 70, NOTED = 61;

/** The board part-way through showing why the 8 has only one home. */
const eight = (vals) => {
  const step = { key: 'hiddenSingleBox', place: { i: HOME, d: 8 }, elim: [], units: [box(8)] };
  const scenes = explain(step, vals, makeState(vals, topo).cand, topo);
  return { ...scenes[scenes.length - 2], fresh: 0 };
};

// Every stop has something to `say`. The rest says how it ends:
//   at     asks what goes in that cell, then shows `yes`. Wrong numbers are explained, not entered
//   done   waits for something to be tried. `point` is the button to use and `pick` the cell to start on
//   end    is the last one, and `go` is what its button says
//   none of those: waits for Next
// `only` lists the rows, columns and boxes to keep in view, and `from` a number to draw a line from.
export const LESSONS = {
  rules: {
    name: 'Learn to play',
    puzzle: { variant: 'classic', diff: 'beginner', solution,
      given: '950703216231965047764028309523406978187209465640857130895074621302690580416582703' },
    stops: [
      { say: 'This is a sudoku. Fill in all the gaps and you’ve solved it. There’s no maths, you just work out which number is missing.', scene: (vals) => ({ tint: topo.cells.filter((i) => !vals[i]) }) },
      { say: 'Start with one row. A finished row has every number from 1 to 9. Which one is missing here? Tap it below.', at: 40, only: [row(4)], yes: 'Yes! Now the row has all nine numbers.' },
      { say: 'Columns work the same way. This one needs 1 to 9 too. Which number is missing?', at: 15, only: [col(6)], yes: 'That’s it. Every row and every column needs all nine.' },
      { say: 'The thick lines split the grid into nine boxes, and each box needs 1 to 9 as well. What’s missing from this one?', at: 64, only: [box(6)], yes: 'Right again. Rows, columns and boxes. That’s all of them.' },
      { say: 'So here’s the only rule: every row, every column and every box has 1 to 9, and never the same number twice.', only: [row(4), col(4), box(4)] },
      { say: 'This box has two gaps, for a 1 and a 4. Look along the top row. It already has a 1, so the gap marked ? can’t be 1. What must it be?', at: 4, only: [row(0), box(1)], from: { at: 7, unit: row(0) }, yes: 'Exactly! It couldn’t be 1, so it had to be 4. That’s how you solve a sudoku.' },
      { say: 'That leaves one gap in the box. What goes there?', at: 21, only: [box(1)], yes: 'Yes. Each number you fill in makes the next one easier.' },
      { say: 'Now try one with less help. This row needs a 2 and a 9. Look up and down the column to see which one ? can’t be.', at: 47, only: [row(5), col(2)], yes: 'You worked that out yourself. The column already had a 2, so this had to be 9.' },
      { say: 'You can play sudoku! There are eight gaps left, and they all work the same way. Tap a gap, then a number. If you get stuck, tap Hint.', point: 'hint', end: true, go: 'Finish it myself' },
    ],
  },
  tools: {
    name: 'Tricks and tools',
    puzzle: { variant: 'classic', diff: 'beginner', solution,
      given: '058043000000005807704028359500016078187209465640850002895370601302600000000580790' },
    stops: [
      { say: 'Here’s a handy trick. Pick a number and see where it can go. The 8s around this box block every gap but one. Tap that gap, then 8.', scene: eight, done: (g) => g.values[HOME] === 8 },
      { say: 'Sometimes you can’t tell yet. This row needs a 2 and a 4, and the marked gap could be either. Tap Notes to jot them both down.', pick: NOTED, point: 'notes', done: (g, { mode }) => mode === 'notes' },
      { say: 'Now tap 2, then 4. They go in small, as a reminder for later.', pick: NOTED, done: (g) => (g.notes[NOTED] & (bit(2) | bit(4))) === (bit(2) | bit(4)) },
      { say: 'Tap Notes again to turn it off, so your next number goes in full size.', point: 'notes', done: (g, { mode }) => mode !== 'notes' },
      { say: 'Possibles does that for you. Turn it on, then tap any gap to see every number that could go there.', point: 'poss', done: (g, { sel }) => g.poss && [...sel].some((i) => !g.values[i]) },
      { say: 'Stuck? Tap Hint. The first tap is only a nudge, and it won’t give the answer away unless you keep going.', point: 'hint', done: (g, { hint }) => !!hint },
      { say: 'That’s everything. Finish this one off, and take as long as you like.', end: true, go: 'Got it' },
    ],
  },
};
