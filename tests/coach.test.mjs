import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { asked, found, weakest, boardAt, stuckMoments } from '../js/coach.js';
import { LESSONS, reason, shapeOf } from '../js/tour.js';
import EXAMPLES from '../js/examples.js';
import { unpackCages } from '../js/cages.js';
import { unpackLines } from '../js/lines.js';
import * as E from '../js/engine.js';
import { explain, explainWrong } from '../js/explain.js';
import { PACKS, sym, useSymbols, words } from '../js/symbols.js';
import { TIPS } from '../js/content.js';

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

test('the lessons are sound', () => {
  for (const v of E.VARIANTS.slice(1)) assert.equal(LESSONS[v.id].puzzle.variant, v.id);
  for (const [k, { puzzle, stops, simple }] of Object.entries(LESSONS)) {
    const topo = E.topology(puzzle.variant, puzzle.cages, puzzle.lines), vals = [...puzzle.given].map(Number), all = Array.from({ length: topo.n }, (_, d) => d + 1);
    assert.equal(E.inspect(vals.slice(), puzzle.variant, puzzle.cages, puzzle.lines).solution.join(''), puzzle.solution, k);
    for (const s of stops) {
      assert.ok(s.say.length < 175, s.say);
      if (s.scene) assert.ok(s.scene(vals));
      if (s.at == null) continue;
      // Exactly one number fits what's in view, and that's the answer.
      assert.deepEqual(all.filter((d) => !reason(d, s.at, s.only, vals, topo)), [+puzzle.solution[s.at]], s.say);
      if (s.from) assert.equal(all.filter((d) => !reason(d, s.at, s.only.filter((u) => u !== s.from.unit), vals, topo)).length, 2, 'the line drawn is what settles it');
      assert.ok(!vals[s.at] && s.yes);
      if (s.from) assert.ok(topo.units[s.from.unit].cells.includes(s.at) && vals[s.from.at]);
      vals[s.at] = +puzzle.solution[s.at];
    }
    assert.ok(stops[stops.length - 1].end);
    if (!simple) continue;
    // Left alone, the rest needs nothing harder than the first thing anyone learns.
    let left = 0;
    while (topo.cells.some((i) => !vals[i])) { const step = E.nextStep(E.makeState(vals, topo), topo, 1); assert.ok(step?.place, k); vals[step.place.i] = step.place.d; left++; }
    assert.ok(left <= 9, k);
  }
  // Every wrong number in a filled-in line or cage gets a reason.
  const { puzzle: arrow } = LESSONS.arrow, at = E.topology('classic', null, arrow.lines), full = [...arrow.solution].map(Number);
  for (const i of arrow.lines.flatMap((l) => l.cells)) for (let d = 1; d <= 9; d++) assert.equal(!!reason(d, i, [], full, at), d !== full[i]);
  assert.equal(shapeOf(0, E.topology('classic')), null);
  const topo = E.topology('classic');
  // What's left after the first lesson is always the only gap in a row, column or box.
  const { puzzle, stops } = LESSONS.rules, vals = [...puzzle.given].map(Number);
  for (const s of stops) if (s.at != null) vals[s.at] = +puzzle.solution[s.at];
  assert.equal(vals.filter((v) => !v).length, 8);
  while (vals.some((v) => !v)) { const step = E.nextStep(E.makeState(vals, topo), topo); assert.equal(step.key, 'fullHouse'); vals[step.place.i] = step.place.d; }
});

test('every technique has an example that shows it', () => {
  for (const tech of E.TECHNIQUES) {
    const x = EXAMPLES[tech.key], topo = E.topology('classic', x.cages && unpackCages(x.cages), x.lines && unpackLines(x.lines, x.variant)), removed = new Array(81).fill(0);
    x.elim.forEach(([i, m]) => (removed[i] = m));
    const step = E.stepFor(E.makeState([...x.values].map(Number), topo, removed), topo, tech);
    assert.ok(step, tech.key);
    if (step.place) assert.equal(+x.solution[step.place.i], step.place.d, tech.key);
    for (const e of step.elim) assert.notEqual(+x.solution[e.i], e.d, tech.key);
  }
});

test('with letters or emoji, no hint gives a number away', () => {
  // What may stay a digit: rows, columns, boxes, and how many of something.
  const strip = (s) => s.replace(/R\dC\d/g, '').replace(/\b(rows?|columns?|box|window) \d(, \d)*( and \d)?/gi, '').replace(/\b\d+ (more )?(letters?|cells?|emoji)\b/g, '').replace(/After \d+ of them/g, '');
  const none = new Uint16Array(81);
  try {
    for (const kind of ['letters', 'emoji']) {
      useSymbols(kind, 'food');
      const check = (s, what) => assert.ok(!/\d|number|undefined/i.test(strip(words(s))), `${what}: ${words(s)}`);
      for (const tech of E.TECHNIQUES) {
        const x = EXAMPLES[tech.key], removed = new Array(81).fill(0);
        if (x.cages || x.lines) continue; // Killer, Thermo and Arrow keep their numbers
        const topo = E.topology('classic'), vals = [...x.values].map(Number);
        x.elim.forEach(([i, m]) => (removed[i] = m));
        const st = E.makeState(vals, topo, removed), step = E.stepFor(st, topo, tech);
        check(step.text(), tech.key); check(TIPS[tech.key], tech.key);
        for (const s of explain(step, vals, st.cand, topo)) check(s.say, tech.key);
        const i = vals.indexOf(0);
        for (let d = 1; d <= 9; d++) if (d !== +x.solution[i]) for (const s of explainWrong(i, d, vals, none, topo)) check(s.say, 'why not');
      }
    }
    assert.equal(words('A number and two numbers. Numbers.'), 'An emoji and two emoji. Emoji.');
    for (const p of Object.values(PACKS)) assert.equal(new Set(p).size, 9);
  } finally { useSymbols('numbers'); }
  assert.equal(sym(5), 5); assert.equal(words('A number.'), 'A number.');
});

test('Letters and Emoji are classic sudoku with puzzles of their own', () => {
  const [classic, ...rest] = ['classic', 'letters', 'emoji'].map((variant) => E.generate({ variant, diff: 'medium', seed: `daily-2026-12-27-${variant}-medium` }));
  for (const p of rest) {
    assert.equal(E.topology(p.variant), E.topology('classic')); assert.equal(E.levelsFor(p.variant).length, 7); assert.equal(p.level, 2); assert.notEqual(p.given, classic.given);
    assert.equal(E.inspect([...p.given].map(Number), 'classic').solution.join(''), p.solution);
  }
  assert.deepEqual(rest.map((p) => p.variant), ['letters', 'emoji']);
});

// Results and streaks rely on a date always giving the same puzzle.
test('past dailies never change', () => {
  const kinds = [['evil', 'classic'], ['easy', 'classic'], ['medium', 'classic'], ['medium', 'diagonal'], ['hard', 'classic'], ['hard', 'hyper'], ['expert', 'classic']];
  const h = createHash('sha256');
  for (let d = 1; d <= 14; d++) { const k = `2026-12-${String(d).padStart(2, '0')}`, [diff, variant] = kinds[new Date(2026, 11, d).getDay()]; h.update(E.generate({ diff, variant, seed: `daily-${k}` }).given); }
  assert.equal(h.digest('hex').slice(0, 16), 'a3cfcfb7dd45de8a');
});
