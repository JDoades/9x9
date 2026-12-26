import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';

const parse = (s) => [...s].map((c) => +c || 0);

test('solves a known puzzle', () => {
  const g = parse('530070000600195000098000060800060003400803001700020006060000280000419005000080079');
  const { count, solution } = E.solve(g, E.topology());
  assert.equal(count, 1);
  assert.equal(solution.join(''), '534678912672195348198342567859761423426853791713924856961537284287419635345286179');
});

test('spots clashing and ambiguous grids', () => {
  const clash = new Array(81).fill(0); clash[0] = clash[1] = 5;
  assert.equal(E.solve(clash, E.topology()).count, 0);
  assert.equal(E.solve(new Array(81).fill(0), E.topology()).count, 2);
});

test('the daily seed always gives the same puzzle', () => {
  const a = E.generate({ diff: 'hard', seed: 'daily-2026-01-01' }), b = E.generate({ diff: 'hard', seed: 'daily-2026-01-01' });
  assert.equal(a.given, b.given);
});
