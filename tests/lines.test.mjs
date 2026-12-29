import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as E from '../js/engine.js';
import { lineOff, lineText, lineSVG, makeLines, packLines, unpackLines } from '../js/lines.js';
import { explainWrong } from '../js/explain.js';

const blank = () => new Array(81).fill(0);
const board = (o) => { const v = blank(); for (const [i, d] of Object.entries(o)) v[i] = d; return v; };
const on = (type, ...cells) => { const lines = [{ type, cells }]; return E.topology(type, null, lines); };

test('links only carry lines the app could have drawn', () => {
  const ok = [{ type: 'thermo', cells: [0, 1, 2, 12] }, { type: 'thermo', cells: [80, 71, 62] }];
  assert.deepEqual(unpackLines(packLines(ok), 'thermo'), ok);
  assert.ok(unpackLines('4022', 'arrow'));
  for (const [text, why] of [['', 'empty'], [null, 'missing'], ['rubbish', 'rubbish'], ['40', 'too short'], ['4028', 'no such way'], ['8122', 'off the grid'], ['0822', 'past the edge'], ['4026', 'back on itself'], ['40246', 'doubling back'],
    ['4022.4122', 'sharing a cell'], ['003.015', 'crossing'], ['4022.', 'trailing'], ['40222222222', 'too long'], ['4022<script>', 'markup'], ['4022\n', 'a new line'], [Array(28).fill('4022').join('.'), 'too many']]) assert.equal(unpackLines(text, 'thermo'), null, why);
  assert.equal(unpackLines('402', 'arrow'), null, 'an arrow needs two cells'); assert.equal(unpackLines('4022', 'classic'), null); assert.equal(unpackLines('4022', 'constructor'), null);
});

test('possibles keep to the lines', () => {
  const t = on('thermo', 0, 1, 2, 3), none = E.candidates(blank(), t), five = E.candidates(board({ 1: 5 }), t);
  assert.deepEqual([0, 1, 2, 3].map((i) => E.digitsOf(none[i]).join('')), ['123456', '234567', '345678', '456789']);
  assert.deepEqual([0, 2, 3].map((i) => E.digitsOf(five[i]).join('')), ['1234', '678', '789']);
  const a = on('arrow', 0, 10, 20), top = E.candidates(board({ 0: 4 }), a);
  assert.deepEqual([10, 20].map((i) => E.digitsOf(top[i]).join('')), ['13', '13'], 'the shaft is all in one box, so no 2 + 2');
  const b = on('arrow', 1, 11, 21);
  assert.deepEqual([11, 21].map((i) => E.digitsOf(E.candidates(board({ 1: 4 }), b)[i]).join('')), ['123', '123'], 'but across boxes 2 + 2 is fine');
});

test('broken lines are spotted, and unfinished ones left alone', () => {
  const t = on('thermo', 0, 1, 2), a = on('arrow', 0, 1, 2), off = (o, topo) => [0, 1, 2].filter((i) => lineOff(i, board(o), topo));
  assert.deepEqual(off({ 0: 3, 2: 5 }, t), []); assert.deepEqual(off({ 0: 5, 2: 3 }, t), [0, 2]); assert.deepEqual(off({ 0: 1, 1: 7, 2: 6 }, t), [1, 2]);
  assert.deepEqual(off({ 0: 7, 1: 3 }, a), []); assert.deepEqual(off({ 0: 7, 1: 3, 2: 4 }, a), []); assert.deepEqual(off({ 0: 7, 1: 3, 2: 5 }, a), [0, 1, 2]); assert.deepEqual(off({ 0: 3, 1: 3 }, a), [0, 1]); assert.deepEqual(off({ 1: 9 }, a), [1]);
  assert.equal(lineOff(40, board({ 40: 1 }), t), false); assert.equal(lineOff(0, board({ 0: 1 }), E.topology()), false);
});

test('a number that breaks a line gets its reason', () => {
  const none = new Uint16Array(81), say = (i, d, o, t) => explainWrong(i, d, board(o), none, t).map((s) => s.say).join(' ');
  assert.match(say(2, 4, { 0: 5 }, on('thermo', 0, 1, 2)), /the 5 two cells along is lower, so this is at least 7/i);
  assert.match(say(0, 9, {}, on('thermo', 0, 1, 2)), /there are 2 cells above it, so this is at most 7/i);
  assert.match(say(1, 8, { 0: 6 }, on('arrow', 0, 1, 2)), /has to add up to 6/);
});

test('inspect turns down line puzzles with no answer or several', () => {
  const p = E.generate({ variant: 'arrow', diff: 'medium', seed: 'vet' }), g = [...p.given].map(Number);
  assert.equal(E.inspect(g, 'arrow', null, p.lines).ok, true);
  assert.equal(E.inspect(blank(), 'arrow', null, p.lines).why, 'many');
  const broken = [...p.solution].map(Number), l = p.lines[0].cells; [broken[l[0]], broken[l[1]]] = [broken[l[1]], broken[l[0]]];
  assert.equal(E.inspect(broken, 'arrow', null, p.lines).why, 'none');
  // A full, proper grid whose numbers don't suit the lines.
  const swap = [...p.solution].map((d) => 10 - d);
  assert.equal(E.inspect(swap, 'arrow', null, p.lines).why, 'none');
});

test('the bar at the top sums up a line', () => {
  assert.equal(lineText(1, board({ 0: 3, 3: 8 }), on('thermo', 0, 1, 2, 3)), 'Thermo: 4 to 6');
  assert.equal(lineText(1, board({ 0: 5 }), on('arrow', 0, 1, 2)), 'Arrow of 5: 1+4 or 2+3');
  assert.equal(lineText(1, board({ 0: 8, 1: 3 }), on('arrow', 0, 1, 2, 3)), 'Arrow of 8, 5 to go: 1+4');
  assert.equal(lineText(1, blank(), on('arrow', 0, 1, 2)), 'Circle is 3 to 9');
  assert.equal(lineText(1, board({ 1: 6 }), on('arrow', 0, 1, 2)), 'Circle is 7, 8 or 9');
  assert.equal(lineText(40, blank(), on('arrow', 0, 1, 2)), '');
  assert.doesNotMatch(lineSVG({ type: 'arrow', cells: [0, 10, 11] }) + lineSVG({ type: 'thermo', cells: [0, 10, 11] }), /NaN|undefined/);
});

test('lines never cross or double back', () => {
  const { solution } = E.solve(blank(), E.topology(), 1, E.makeRng('draw'));
  for (const type of ['thermo', 'arrow']) for (let k = 0; k < 40; k++) { const lines = makeLines(type, solution, E.makeRng(`d${k}`), 10, [2, 3, 4]); assert.deepEqual(unpackLines(packLines(lines), type), lines); }
});

test('practice reaches each of the line techniques', () => {
  for (const t of E.TECHNIQUES.filter((x) => x.line)) {
    const p = E.generatePractice({ key: t.key, seed: 'drill' }); assert.ok(p, t.key); assert.equal(p.variant, t.line); assert.ok(p.lines.length);
    assert.equal(E.nextStep(E.makeState(p.values, E.topology(p.variant, null, p.lines), p.removed), E.topology(p.variant, null, p.lines)).key, t.key);
  }
});

// Results and streaks rely on a date always giving the same puzzle.
test('past Thermo and Arrow dailies never change', () => {
  const h = createHash('sha256');
  for (const variant of ['thermo', 'arrow']) for (const { id } of E.levelsFor(variant)) { const p = E.generate({ variant, diff: id, seed: `daily-2027-01-01-${variant}-${id}` }); h.update(p.given + packLines(p.lines)); }
  assert.equal(h.digest('hex').slice(0, 16), '1dcf9e53dab16b51');
});
