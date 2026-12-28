import test from 'node:test';
import assert from 'node:assert/strict';
import { streaks, trophies, hats, hatOn, standing, paceOf, ghostAt, packPace, unpackPace, UNLOCKS } from '../js/rewards.js';
import { bossDay, bossOf, generateBoss } from '../js/boss.js';
import { solve, topology } from '../js/engine.js';

const on = { 'classic:easy': { on: true, t: 1 } }, days = (month, list) => Object.fromEntries(list.map((d) => [`${month}-${String(d).padStart(2, '0')}`, on])), to = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);
test('streak savers cover missed days, two at most', () => {
  assert.deepEqual({ ...streaks({}, '2026-03-10') }, { now: 0, best: 0, savers: 0, saved: [], toSaver: 7 });
  let s = streaks(days('2026-03', to(1, 6)), '2026-03-08'); assert.equal(s.now, 0, 'no saver yet'); assert.equal(s.best, 6);
  s = streaks(days('2026-03', to(1, 6)), '2026-03-07'); assert.equal(s.now, 6, 'today isn’t missed until it’s over');
  s = streaks(days('2026-03', to(1, 7)), '2026-03-09'); assert.equal(s.now, 7); assert.equal(s.savers, 0); assert.deepEqual(s.saved, ['2026-03-08']);
  s = streaks(days('2026-03', [...to(1, 7), ...to(9, 12)]), '2026-03-12'); assert.equal(s.now, 11);
  s = streaks(days('2026-03', to(1, 28)), '2026-03-28'); assert.equal(s.savers, 2); assert.equal(s.toSaver, 0);
  s = streaks(days('2026-03', to(1, 21)), '2026-03-24'); assert.equal(s.now, 21); assert.equal(s.savers, 0);
  s = streaks(days('2026-03', to(1, 21)), '2026-03-25'); assert.equal(s.now, 0); assert.equal(s.savers, 2, 'not wasted on a streak they can’t save');
  s = streaks({ ...days('2026-03', to(26, 31)), ...days('2026-04', [1]) }, '2026-04-01'); assert.equal(s.now, 7, 'across a month and the clocks changing');
  assert.equal(streaks({ '2026-03-01': { 'classic:easy': { on: false } } }, '2026-03-01').now, 0, 'late ones don’t count');
});
test('trophies', () => {
  const t = trophies({ ...days('2026-02', to(1, 28)), ...days('2026-03', to(1, 28)), ...days('2026-04', to(1, 10)), ...days('2026-05', [4]) });
  assert.deepEqual(t.map((x) => x.cup), ['gold', 'silver', 'bronze', '']); assert.deepEqual(t.map((x) => x.next), [0, 3, 10, 9]);
});
test('hat-tricks need all three in one type, on the day', () => {
  const day = (o) => ({ '2026-01-01': Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { on: v }])) });
  assert.equal(hats(day({ 'classic:easy': true, 'classic:medium': true, 'classic:hard': true })), 1);
  assert.equal(hats(day({ 'classic:easy': true, 'classic:medium': true, 'classic:hard': false })), 0);
  assert.equal(hats(day({ 'classic:easy': true, 'hyper:medium': true, 'classic:hard': true })), 0);
  assert.equal(hatOn(day({ 'hyper:easy': true, 'hyper:hard': true }), '2026-01-01', 'hyper').length, 2);
  assert.equal(new Set(UNLOCKS.map((u) => u.id)).size, UNLOCKS.length);
  assert.deepEqual(standing({}, {}, '2026-01-01').open, []);
  assert.ok(standing({}, { a: 1 }, '2026-01-01').open.includes('confetti:ghosts'));
});
test('the ghost keeps the pace of the game it came from', () => {
  const given = '0'.repeat(10) + '1'.repeat(71), log = Array.from({ length: 10 }, (_, k) => [k < 5 ? k + 1 : 50 + k * 5, k, 5]);
  const pace = paceOf({ given, log, t: 100 }); assert.deepEqual(pace, [1, 2, 3, 4, 5, 75, 80, 85, 90]);
  assert.equal(ghostAt({ t: 100, pace }, 0), 0); assert.equal(ghostAt({ t: 100, pace }, 100), 1); assert.equal(ghostAt({ t: 100, pace }, 5), 0.5); assert.ok(Math.abs(ghostAt({ t: 200, pace }, 80) - 0.55) < 0.01);
  assert.equal(ghostAt({ t: 60, pace: null }, 30), 0.5); assert.equal(ghostAt({ t: 9, pace: new Array(9).fill(0) }, 0), 0.9);
  assert.deepEqual(unpackPace(packPace(pace)), pace); for (const bad of ['', undefined, '12', 'x'.repeat(18), '99'.repeat(8) + '01']) assert.equal(unpackPace(bad), null);
});
test('a boss is the same for everyone, and has one answer', () => {
  assert.equal(bossDay(new Date(2026, 11, 28)), '2026-12-27'); assert.equal(bossDay(new Date(2026, 11, 27)), '2026-12-27'); assert.equal(bossDay(new Date(2027, 0, 2, 23, 59)), '2026-12-27');
  assert.notEqual(bossOf('2026-12-27').name, bossOf('2027-01-03').name);
  const k = '2027-01-10', p = generateBoss({ boss: k }); assert.equal(p.given, generateBoss({ boss: k }).given); assert.equal(p.level, 6); assert.equal(p.variant, bossOf(k).variant);
  assert.equal(solve([...p.given].map(Number), topology(p.variant)).count, 1);
});
