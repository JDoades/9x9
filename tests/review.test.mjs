import test from 'node:test';
import assert from 'node:assert/strict';
import { yearIn, yearsPlayed, facts } from '../js/review.js';

const at = (y, m, d) => +new Date(y, m - 1, d, 12), r = (o) => ({ d: 'easy', v: 'classic', t: 100, m: 0, h: 0, ...o });
test('a year counts only its own games', () => {
  const rs = [r({ at: at(2025, 12, 31) }), r({ at: at(2026, 1, 1), t: 80, k: '2026-01-01' }), r({ at: at(2026, 3, 2), m: 1 }), r({ at: at(2026, 3, 3), d: 'hard', v: 'killer', t: 900 })];
  const on = { x: { on: true } }, y = yearIn(2026, rs, { '2025-12-31': on, '2026-01-01': on, '2026-03-28': on, '2026-03-29': on, '2026-03-30': on, '2026-04-02': { x: { on: false } } });
  assert.deepEqual(yearsPlayed(rs), [2026, 2025]);
  assert.deepEqual([y.n, y.clean, y.dailies, y.streak, y.type, y.hardest, y.usual, y.best], [3, 2, 1, 3, 'Classic', 'Hard', 'Easy', 80]);
  assert.equal(y.months[0], 1); assert.equal(y.months[2], 2);
  assert.ok(facts(y, String).every(([a, b]) => a && b));
});
