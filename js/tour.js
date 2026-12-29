// The guided lessons. `rules` is for someone who has never seen a sudoku:
// one row, one column, one box, with everything else faded out and no tools.
// `tools` comes after it, for notes, possibles and hints.
import { topology, makeState, bit } from './engine.js';
import { explain } from './explain.js';
import { unpackCages } from './cages.js';
import { unpackLines } from './lines.js';
import { an } from './symbols.js';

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
// `cell` lights up the cage, thermometer or arrow it's in, and so does `at`.
// `only` lists the rows, columns and boxes to keep in view, and `from` a number to draw a line from.
export const LESSONS = {
  rules: {
    name: 'Learn to play', simple: true,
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
      { say: 'Here’s a handy trick. Think of a number and see where it can go. The 8s around this box block every gap but one. Tap that gap, then 8.', scene: eight, done: (g) => g.values[HOME] === 8 },
      { say: 'Sometimes you can’t tell yet. This row needs a 2 and a 4, and the marked gap could be either. Tap Notes to jot them both down.', pick: NOTED, point: 'notes', done: (g, { mode }) => mode === 'notes' },
      { say: 'Now tap 2, then 4. They go in small, as a reminder for later.', pick: NOTED, done: (g) => (g.notes[NOTED] & (bit(2) | bit(4))) === (bit(2) | bit(4)) },
      { say: 'Tap Notes again to turn it off, so your next number goes in full size.', point: 'notes', done: (g, { mode }) => mode !== 'notes' },
      { say: 'Possibles does that for you. Turn it on, then tap any gap to see every number that could go there.', point: 'poss', done: (g, { sel }) => g.poss && [...sel].some((i) => !g.values[i]) },
      { say: 'Stuck? Tap Hint. The first tap is only a nudge, and it won’t give the answer away unless you keep going.', point: 'hint', done: (g, { hint }) => !!hint },
      { say: 'That’s everything. Finish this one off, and take as long as you like.', end: true, go: 'Got it' },
    ],
  },
  // One for each type. They only cover what's different from an ordinary sudoku.
  diagonal: {
    name: 'Learn Diagonal', simple: true,
    puzzle: { variant: 'diagonal', diff: 'beginner',
      given: '056712038139804276728630054297186345514397862063245719975423601041078523382561497',
      solution: '456712938139854276728639154297186345514397862863245719975423681641978523382561497' },
    stops: [
      { say: 'This is normal sudoku with one extra rule. See the two lit-up lines, from corner to corner? Each of those needs 1 to 9 as well.', only: [27, 28] },
      { say: 'This diagonal has one gap. Which number from 1 to 9 is missing?', at: 0, only: [27], yes: 'That’s it. A diagonal works just like a row, only on a slant.' },
      { say: 'Now put it to use. This row needs a 1 and a 9, but the diagonal through ? already has a 9. So what must ? be?', at: 24, only: [row(2), 28], from: { at: 40, unit: 28 }, yes: 'Exactly! The diagonal ruled out the 9. That’s all there is to it.' },
      { say: 'The rest is normal sudoku. Tap a gap, then a number. If you get stuck, tap Hint.', point: 'hint', end: true, go: 'Finish it myself' },
    ],
  },
  hyper: {
    name: 'Learn Hyper', simple: true,
    puzzle: { variant: 'hyper', diff: 'beginner',
      given: '456712038109600274728493156317589642984236715065174890843967521572040369691320487',
      solution: '456712938139658274728493156317589642984236715265174893843967521572841369691325487' },
    stops: [
      { say: 'This is normal sudoku with one extra rule. See the four extra boxes inside the grid? Each of those needs 1 to 9 as well.', only: [27, 28, 29, 30] },
      { say: 'This extra box has one gap. Which number from 1 to 9 is missing?', at: 10, only: [27], yes: 'That’s it. It works just like any other box.' },
      { say: 'Now put it to use. This row needs a 1 and an 8, but the extra box around ? already has an 8. So what must ? be?', at: 68, only: [row(7), 30], from: { at: 51, unit: 30 }, yes: 'Exactly! The extra box ruled out the 8. That’s all there is to it.' },
      { say: 'The rest is normal sudoku. Tap a gap, then a number. If you get stuck, tap Hint.', point: 'hint', end: true, go: 'Finish it myself' },
    ],
  },
  killer: {
    name: 'Learn Killer', simple: true,
    puzzle: { variant: 'killer', diff: 'beginner', cages: unpackCages('ATTTVDDBBAUTVVFDBCUUWVXFGCCZWWYXFGEEZZWYYMGHEbZaSMMJHIbaaSNNJKIRRPPPNOKLRQQQOOOKL.10.12.20.11.13.14.14.13.3.16.17.12.16.16.18.12.12.18.10.24.16.24.16.16.10.23.10.9'),
      given: '359621874084953216261074359148597623073142598592068740435716980807039465926085137',
      solution: '359621874784953216261874359148597623673142598592368741435716982817239465926485137' },
    stops: [
      { say: 'This is normal sudoku, plus some adding up. The dotted shapes are cages. The numbers in a cage add up to the little number in its corner.', only: [], cell: 75 },
      { say: 'This cage has to make 10, and there’s a 7 in it. What goes with 7 to make 10?', at: 48, only: [], yes: 'That’s it. 7 and 3 make 10.' },
      { say: 'This one has to make 12. It already has a 2 and a 6, so what’s left?', at: 75, only: [], yes: 'Yes! 2, 6 and 4 make 12. A cage never has the same number in it twice.' },
      { say: 'A cage of 3 can only be 1 and 2, but which way round? This row already has a 1, so what must ? be?', at: 62, only: [row(6)], from: { at: 58, unit: row(6) }, yes: 'Exactly! Small totals like that are the best place to start.' },
      { say: 'Rows, columns and boxes work as normal. Tap a gap, then a number. If you get stuck, tap Hint.', point: 'hint', end: true, go: 'Finish it myself' },
    ],
  },
  thermo: {
    name: 'Learn Thermo', simple: true,
    puzzle: { variant: 'thermo', diff: 'beginner', lines: unpackLines('281076.43601.55532.67124', 'thermo'),
      given: '805904136196080472324617985531492768289761043647058291913875624060130857758246319',
      solution: '875924136196583472324617985531492768289761543647358291913875624462139857758246319' },
    stops: [
      { say: 'This is normal sudoku with thermometers on it. Start at the round end and the numbers get bigger all the way along. Here it goes 3, 4, 6, then a gap, then 8.', only: [], cell: 1 },
      { say: 'So this gap has to be bigger than 6 and smaller than 8. What is it?', at: 1, only: [], yes: 'That’s it! Each number is bigger than the one before.' },
      { say: 'They can skip numbers. This gap is between 4 and 7, so it’s 5 or 6. The row already has a 6, so what must it be?', at: 42, only: [row(4)], from: { at: 40, unit: row(4) }, yes: 'Exactly! The thermometer narrowed it down, and the row did the rest.' },
      { say: 'Rows, columns and boxes work as normal. Tap a gap, then a number. If you get stuck, tap Hint.', point: 'hint', end: true, go: 'Finish it myself' },
    ],
  },
  arrow: {
    name: 'Learn Arrow', simple: true,
    puzzle: { variant: 'arrow', diff: 'beginner', lines: unpackLines('2606.0921.6023.4517', 'arrow'),
      given: '697235184803476952542918630178503269930621748426709513789154306204367890301892475',
      solution: '697235184813476952542918637178543269935621748426789513789154326254367891361892475' },
    stops: [
      { say: 'This is normal sudoku with arrows on it. Add up the numbers along an arrow and you get the number in its circle.', only: [], cell: 26 },
      { say: 'This arrow has a 2 and a 5 on it. What do they add up to? That goes in the circle.', at: 26, only: [], yes: 'That’s it. 2 and 5 make 7.' },
      { say: 'It works backwards too. The circle is 8 and there’s a 7 on the arrow. What’s missing?', at: 10, only: [], yes: 'Yes! 1 and 7 make 8.' },
      { say: 'The circle here is 3, so the arrow has to be 1 and 2. This row already has a 1, so what must ? be?', at: 61, only: [row(6)], from: { at: 57, unit: row(6) }, yes: 'Exactly! Small circles are the best place to start.' },
      { say: 'Rows, columns and boxes work as normal. Tap a gap, then a number. If you get stuck, tap Hint.', point: 'hint', end: true, go: 'Finish it myself' },
    ],
  },
  six: {
    name: 'Learn 6×6', simple: true,
    puzzle: { variant: 'six', diff: 'beginner',
      given: '341650999526041999263514999415200999000125999152430999999999999999999999999999999',
      solution: '341652999526341999263514999415263999634125999152436999999999999999999999999999999' },
    stops: [
      { say: 'This is sudoku, only smaller. You just need the numbers 1 to 6. Which one is missing from this row?', at: 12, only: [1], yes: 'That’s it. Every row and every column needs 1 to 6.' },
      { say: 'The boxes are three across and two down, and they need 1 to 6 as well. What’s missing from this one?', at: 50, only: [17], yes: 'Yes! That’s all the rules.' },
      { say: 'Most of these take a couple of minutes. Tap a gap, then a number. If you get stuck, tap Hint.', point: 'hint', end: true, go: 'Finish it myself' },
    ],
  },
  letters: {
    name: 'Learn Letters', simple: true,
    puzzle: { variant: 'letters', diff: 'beginner',
      given: '835471029926835014741920083419658370683247951572193408358719246194562837267380190',
      solution: '835471629926835714741926583419658372683247951572193468358719246194562837267384195' },
    stops: [
      { say: 'This is normal sudoku with A to I instead of 1 to 9. There aren’t any words to spell. Which letter is missing from this row?', at: 15, only: [row(1)], yes: 'That’s it. Every row and every column needs A to I.' },
      { say: 'Boxes need A to I too. Which letter is missing from this one?', at: 80, only: [box(8)], yes: 'Yes! Saying the alphabet in your head is a good way to spot what’s missing.' },
      { say: 'That’s all there is to it. Tap a gap, then a letter. If you get stuck, tap Hint.', point: 'hint', end: true, go: 'Finish it myself' },
    ],
  },
  emoji: {
    name: 'Learn Emoji', simple: true,
    puzzle: { variant: 'emoji', diff: 'beginner',
      given: '930845720607931485405276091254607938869324157173589264502763840346198572798452613',
      solution: '931845726627931485485276391254617938869324157173589264512763849346198572798452613' },
    stops: [
      { say: 'This is normal sudoku with nine emoji instead of 1 to 9. Every row needs one of each. Which one is missing here?', at: 10, only: [row(1)], yes: 'That’s it. Every column needs one of each as well.' },
      { say: 'So does every box. Which one is missing from this one?', at: 62, only: [box(8)], yes: 'Yes! Nine emoji, one of each, never the same one twice.' },
      { say: 'That’s all there is to it. Tap a gap, then an emoji. If you get stuck, tap Hint.', point: 'hint', end: true, go: 'Finish it myself' },
    ],
  },
};

const NAMES = { col: 'column', diag: 'diagonal', window: 'extra box' };
/** The cage or line a stop is about, if it has one. */
export const shapeOf = (i, topo) => (i == null ? null : topo.cages ? topo.cageOf[i] : topo.lines ? topo.lineOf[i] : null);
/** Why `d` can't go in `i`, going by some rows, columns and boxes and by its cage or line. Null if it could. */
export function reason(d, i, units, vals, topo) {
  const shape = shapeOf(i, topo), others = shape?.cells.filter((c) => c !== i) || [];
  if (shape?.type === 'thermo') {
    const k = shape.cells.indexOf(i), below = shape.cells.slice(0, k).reverse().find((c) => vals[c]), above = shape.cells.slice(k + 1).find((c) => vals[c]);
    if (below != null && vals[below] >= d) return { at: below, say: `It has to be bigger than the ${vals[below]} before it.` };
    if (above != null && vals[above] <= d) return { at: above, say: `It has to be smaller than the ${vals[above]} after it.` };
  } else if (shape) {
    const circle = shape.type === 'arrow' ? shape.cells[0] : null, adding = others.filter((c) => c !== circle), open = adding.filter((c) => !vals[c]).length;
    const placed = adding.map((c) => vals[c]).filter(Boolean), sum = placed.reduce((a, v) => a + v, 0);
    if (i === circle) { if (!open && sum !== d) return { say: `${placed.join(' + ')} makes ${sum}, not ${d}.` }; } else {
      const total = circle == null ? shape.sum : vals[circle], all = sum + d;
      if (total && open && all + open > total) return { say: `It all has to add up to ${total}, so ${d} is too big.` };
      if (total && !open && all !== total) return { say: `${[...placed, d].join(' + ')} makes ${all}, not ${total}.` };
    }
  }
  for (const u of units) {
    const { type, cells } = topo.units[u], at = cells.find((c) => c !== i && vals[c] === d);
    if (at != null) return { at, say: `There’s already ${an(d)} in this ${NAMES[type] || type}.` };
  }
  const twin = topo.cages && others.find((c) => vals[c] === d);
  return twin != null && twin !== false ? { at: twin, say: `There’s already ${an(d)} in this cage.` } : null;
}
