// The guided first game. Each stop says one thing and waits for it to be tried.
import { topology, makeState } from './engine.js';
import { explain } from './explain.js';

export const PUZZLE = { variant: 'classic', diff: 'beginner',
  given: '058043000000005807704028359500016078187209465640850002895370601302600000000580790',
  solution: '958743216231965847764128359523416978187239465649857132895374621372691584416582793' };
const GAP = 40, HOME = 70, topo = topology('classic'), cross = [4, 13, 22].flatMap((u) => topo.units[u].cells);

/** The board part-way through showing why the 8 has only one home. */
const eight = (vals) => {
  const step = { key: 'hiddenSingleBox', place: { i: HOME, d: 8 }, elim: [], units: [26] };
  const scenes = explain(step, vals, makeState(vals, topo).cand, topo);
  return { ...scenes[scenes.length - 2], fresh: 0 };
};

// text, what to light up, which button to point at, and when it's done.
// A stop with no `done` waits for Next.
export const STOPS = [
  { say: 'Every row, every column and every box of nine holds 1 to 9, once each. That’s the only rule.', scene: () => ({ tint: cross }) },
  { say: 'This row has one gap. Tap it, then tap the only number the row is missing.', scene: () => ({ tint: topo.units[4].cells }), done: (g) => g.values[GAP] === 3 },
  { say: 'Where does 8 go in the bottom right box? The other 8s block every cell but one. Put it in.', scene: eight, done: (g) => g.values[HOME] === 8 },
  { say: 'Not sure about a cell? Tap Notes, then jot down the numbers it might be.', point: 'notes', done: (g) => g.notes.some(Boolean) },
  { say: 'Possibles works that out for you. Turn it on, then tap an empty cell.', point: 'poss', done: (g, { sel }) => g.poss && [...sel].some((i) => !g.values[i]) },
  { say: 'Stuck? The first tap on Hint only points you to the right area. Try it.', point: 'hint', done: (g, { hint }) => !!hint },
  { say: 'That’s everything you need. Finish this one off, and take as long as you like.', end: true },
];
