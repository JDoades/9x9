import test from 'node:test';
import assert from 'node:assert/strict';
import { merge, packScores, unpackScores } from '../js/merge.js';
import { generate } from '../js/engine.js';

const rec = (id, at, more = {}) => ({ id, d: 'easy', v: 'classic', t: 100, m: 0, h: 0, p: 0, b: '000000000', at, ...more });
const day = (t, on = true) => ({ t, on, m: 0, h: 0, p: 0, marks: new Array(9).fill(0) });
const none = () => ({ records: [], daily: {}, badges: {}, bosses: {}, ghosts: {}, coach: {}, replays: [], games: [], prefs: {} });
const z = () => new Array(81).fill(0);
const open = (p, more = {}) => ({ ...p, id: '1', kind: 'normal', values: [...p.given].map(Number), notes: z(), elim: z(), colors: z(), log: [], undo: [[1]], redo: [], t: 5, mistakes: 0, hints: 0, checks: 0, marks: z().slice(0, 9), updated: 5, ...more });
const puzzle = ({ variant, diff, given, solution, cages, lines }) => ({ variant, diff, given, solution, cages, lines });

test('results add up in order, once each', () => {
  const a = { ...none(), records: [rec('a', 1), rec('c', 3)] }, b = { ...none(), records: [rec('b', 2), rec('c', 3)] };
  const { data, added } = merge(a, b);
  assert.deepEqual(data.records.map((r) => r.id), ['a', 'b', 'c']); assert.equal(added.results, 1);
  assert.deepEqual(merge(data, b).data, data, 'again changes nothing'); assert.equal(merge(data, b).added.results, 0);
  assert.deepEqual(merge(b, a).data.records.map((r) => r.id), ['a', 'b', 'c'], 'either way round');
  assert.equal(a.records.length, 2, 'and what came in is left alone');
});
test('the same daily solved in both counts once, and solving it on the day wins', () => {
  const a = { ...none(), records: [rec('a', 1, { k: '2026-03-01' })], daily: { '2026-03-01': { 'classic:easy': day(100, false) } } }, b = { ...none(), records: [rec('b', 2, { k: '2026-03-01' })], daily: { '2026-03-01': { 'classic:easy': day(90), 'six:easy': { ...day(20), marks: [0, 0, 0, 0, 0, 0] } }, '2026-03-02': { 'classic:hard': day(50) } } };
  const { data } = merge(a, b);
  assert.equal(data.records.length, 1); assert.equal(data.daily['2026-03-01']['classic:easy'].on, true); assert.equal(Object.keys(data.daily['2026-03-01']).length, 2); assert.equal(data.daily['2026-03-02']['classic:hard'].t, 50);
  assert.equal(a.daily['2026-03-01']['classic:easy'].on, false);
});
test('bosses, badges and ghosts', () => {
  const pace = [1, 2, 3, 4, 5, 6, 7, 8, 9], a = { ...none(), bosses: { '2026-03-01': day(9) }, badges: { first: 50 }, ghosts: { 'classic:easy': { t: 50, pace } } }, b = { ...none(), bosses: { '2026-03-01': day(1), '2026-03-08': day(2) }, badges: { first: 20, ten: 30, made: 1 }, ghosts: { 'classic:easy': { t: 60, pace }, 'six:easy': { t: 5, pace } } };
  const { data } = merge(a, b);
  assert.equal(data.bosses['2026-03-01'].t, 9); assert.equal(data.bosses['2026-03-08'].t, 2); assert.deepEqual(data.badges, { first: 20, ten: 30 }); assert.equal(data.ghosts['classic:easy'].t, 50); assert.equal(data.ghosts['six:easy'].t, 5);
});
test('unfinished games come across whole, cages and lines too', () => {
  for (const [variant, diff] of [['classic', 'easy'], ['killer', 'easy'], ['thermo', 'easy'], ['arrow', 'easy'], ['six', 'easy']]) {
    const p = puzzle(generate({ variant, diff, seed: 'merge' })), x = open(p, { marks: new Array(variant === 'six' ? 6 : 9).fill(0) });
    const { data, added } = merge(none(), JSON.parse(JSON.stringify({ ...none(), games: [x] })));
    assert.equal(added.games, 1, variant); const y = data.games[0];
    for (const k of ['given', 'solution', 'values', 't', 'marks']) assert.deepEqual(y[k], x[k]);
    if (p.cages) assert.deepEqual(y.cages.map((c) => [[...c.cells].sort(), c.sum]), p.cages.map((c) => [[...c.cells].sort(), c.sum]));
    if (p.lines) assert.deepEqual(y.lines, p.lines);
  }
  const p = puzzle(generate({ variant: 'classic', diff: 'easy', seed: 'merge' })), i = p.given.indexOf('0'), more = open(p); more.values[i] = 5;
  assert.equal(merge({ ...none(), games: [open(p)] }, { ...none(), games: [more] }).data.games[0].values[i], 5, 'the one that got further'); assert.equal(merge({ ...none(), games: [more] }, { ...none(), games: [open(p)] }).data.games[0].values[i], 5);
  assert.equal(merge({ ...none(), games: [open(p)] }, { ...none(), records: [rec('1', 9)] }).data.games.length, 0, 'finished over there');
});
test('a tampered paste can’t get anything odd in', () => {
  const bad = '<img src=x onerror=alert(1)>', p = puzzle(generate({ variant: 'killer', diff: 'easy', seed: 'merge' }));
  const theirs = { records: [rec(bad, 1, { d: bad }), rec('x', 1, { v: bad }), rec('y', 1, { t: bad }), rec('z', 1, { b: bad, k: bad, q: bad, extra: bad }), null, 5, rec('later', Date.now() * 2)], daily: { [bad]: { 'classic:easy': day(1) }, '2026-02-31': { 'classic:easy': day(1) }, '2026-03-01': { [bad]: day(1), 'classic:easy': { t: bad }, 'classic:easy:x': day(1), 'classic:hard': { ...day(1), marks: [bad] } } },
    badges: { [bad]: 1, first: bad }, bosses: { [bad]: day(1) }, ghosts: { [bad]: { t: 1 }, 'classic:easy': { t: 1, pace: [bad] } }, coach: { [bad]: { n: 1, ok: 1 } }, replays: [{ ...p, id: 'r', t: 1, log: [[1, bad, 1]] }],
    games: [open(p, { id: bad }), open(p, { id: 'k', kind: bad }), open(p, { cages: [{ cells: [bad], sum: bad }] }), open(p, { values: [bad] }), open(p, { given: bad }), open(p, { kind: 'daily', date: bad }), open(p, { id: 'ok', extra: bad, told: bad })], prefs: { variant: bad, taught: bad } };
  const evil = JSON.parse(`{"daily":{"__proto__":{"classic:easy":{"t":1}}},"ghosts":{"__proto__":{"t":1}},"coach":{"__proto__":{"n":1,"ok":1}}}`);
  const { data } = merge(none(), JSON.parse(JSON.stringify(theirs)));
  assert.ok(!JSON.stringify(data).includes('<')); assert.deepEqual(data.records.map((r) => r.id).filter(Boolean), ['z']); assert.deepEqual(data.games.map((g) => g.id), ['ok']); assert.deepEqual(Object.keys(data.daily), ['2026-03-01']);
  assert.deepEqual(merge(none(), evil).data, none()); assert.equal({}.t, undefined);
  for (const junk of [{}, { records: 5, daily: [], games: 'x', badges: null, prefs: 3 }]) assert.deepEqual(merge(none(), junk).data, none());
});
test('it survives being copied, with words around it', () => {
  const all = { app: '9x9', v: 1, data: { ...none(), records: [rec('a', 1)] } };
  assert.deepEqual(unpackScores(`hello\n${packScores(all)}\n`), all.data);
  for (const x of ['', 'milk', '{', '{"app":"9x9"}', '{"app":"other","data":{}}', '[1]', 'null']) assert.equal(unpackScores(x), null);
});
