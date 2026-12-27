import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { asked, found, weakest, boardAt, stuckMoments } from '../js/coach.js';
import { PUZZLE, STOPS } from '../js/tour.js';
import EXAMPLES from '../js/examples.js';
import { unpackCages } from '../js/cages.js';
import * as E from '../js/engine.js';

test('the coach remembers what needs hints and forgives what is found', () => {
  const c = {};
  asked(c, 'xWing');
  assert.deepEqual(weakest(c), [], 'once could be a slip');
  asked(c, 'xWing'); asked(c, 'xWing'); asked(c, 'pointing'); asked(c, 'pointing'); c.gone = { n: 9, ok: 0 };
  assert.deepEqual(weakest(c), [{ key: 'xWing', n: 3 }, { key: 'pointing', n: 2 }]);
  found(c, 'xWing');
  assert.deepEqual(weakest(c).map((w) => w.key), ['pointing']);
});

test('long pauses are found, and each names a move that was really there', () => {
  const p = E.generate({ variant: 'classic', diff: 'hard', seed: 'stuck' }), order = [...p.given].map((d, i) => (d === '0' ? i : -1)).filter((i) => i >= 0);
  let t = 0;
  const log = order.map((i, k) => [(t += k === 9 ? 90 : k === 20 ? 45 : 3), i, +p.solution[i], k === 20 ? 1 : 0]), game = { ...p, log, t };
  assert.equal(boardAt(game, log.length).join(''), p.solution);
  const s = stuckMoments(game);
  assert.deepEqual(s.map((x) => [x.at, x.wait, x.hinted]), [[9, 90, false], [20, 45, true]]);
  for (const x of s) if (x.step.place) assert.equal(x.step.place.d, +p.solution[x.step.place.i]); else for (const e of x.step.elim) assert.notEqual(e.d, +p.solution[e.i]);
  assert.deepEqual(stuckMoments({ ...game, log: log.map((l, k) => [k * 3, ...l.slice(1)]) }), []);
});

test('the guided game is sound', () => {
  const vals = [...PUZZLE.given].map(Number);
  assert.equal(E.inspect(vals).solution.join(''), PUZZLE.solution);
  vals[40] = 3;
  for (const s of STOPS) if (s.scene) assert.ok(s.scene(vals));
  assert.ok(STOPS[STOPS.length - 1].end);
});

test('every technique has an example that shows it', () => {
  for (const tech of E.TECHNIQUES) {
    const x = EXAMPLES[tech.key], topo = E.topology('classic', x.cages && unpackCages(x.cages)), removed = new Array(81).fill(0);
    x.elim.forEach(([i, m]) => (removed[i] = m));
    const step = E.stepFor(E.makeState([...x.values].map(Number), topo, removed), topo, tech);
    assert.ok(step, tech.key);
    if (step.place) assert.equal(+x.solution[step.place.i], step.place.d, tech.key);
    for (const e of step.elim) assert.notEqual(+x.solution[e.i], e.d, tech.key);
  }
});

// Results and streaks rely on a date always giving the same puzzle.
test('past dailies never change', () => {
  const kinds = [['evil', 'classic'], ['easy', 'classic'], ['medium', 'classic'], ['medium', 'diagonal'], ['hard', 'classic'], ['hard', 'hyper'], ['expert', 'classic']];
  const h = createHash('sha256');
  for (let d = 1; d <= 14; d++) { const k = `2026-12-${String(d).padStart(2, '0')}`, [diff, variant] = kinds[new Date(2026, 11, d).getDay()]; h.update(E.generate({ diff, variant, seed: `daily-${k}` }).given); }
  assert.equal(h.digest('hex').slice(0, 16), 'a3cfcfb7dd45de8a');
});
