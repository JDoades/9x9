// What a player finds hard: the coach's memory, and the pauses in a finished
// game. No page access, so tests can check it directly.
import { topology, makeState, nextStep, TECHNIQUES } from './engine.js';

/** A hint was needed for this technique. */
export const asked = (coach, key) => { const c = (coach[key] ||= { n: 0, ok: 0 }); c.n++; c.at = Date.now(); };
/** Found it unaided in practice, so it matters half as much from now on. */
export const found = (coach, key) => { const c = (coach[key] ||= { n: 0, ok: 0 }); c.ok++; c.n = Math.floor(c.n / 2); };
/** Techniques worth practising, neediest first. Once can be a slip, twice is a habit. */
export const weakest = (coach, count = 3) => Object.entries(coach)
  .filter(([key, c]) => c.n >= 2 && TECHNIQUES.some((t) => t.key === key))
  .sort((a, b) => b[1].n - a[1].n || b[1].at - a[1].at).slice(0, count).map(([key, c]) => ({ key, n: c.n }));

/** The board after the first `n` logged moves. A move is [seconds, cell, value, source]. */
export function boardAt(game, n) {
  const vals = [...game.given].map(Number);
  for (let k = 0; k < n; k++) vals[game.log[k][1]] = game.log[k][2];
  return vals;
}

/** The longest pauses, each with the easiest move that was there to be found. */
export function stuckMoments(game, count = 3) {
  const { log } = game, topo = topology(game.variant, game.cages, game.lines), gaps = [];
  for (let k = 1; k < log.length; k++) if (log[k][3] !== 2) gaps.push({ at: k, wait: log[k][0] - log[k - 1][0] });
  if (gaps.length < 5) return [];
  const usual = gaps.map((x) => x.wait).sort((a, b) => a - b)[gaps.length >> 1];
  return gaps.filter((x) => x.wait >= 20 && x.wait >= usual * 3).sort((a, b) => b.wait - a.wait).slice(0, count).sort((a, b) => a.at - b.at)
    .map(({ at, wait }) => {
      const right = boardAt(game, at).map((v, i) => (v === +game.solution[i] ? v : 0));
      const step = nextStep(makeState(right, topo), topo);
      return { at, wait: Math.floor(wait), from: log[at - 1][0], step, vals: right, hinted: log[at][3] === 1 };
    }).filter((x) => x.step);
}
