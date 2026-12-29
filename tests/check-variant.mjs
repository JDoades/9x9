import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import { packCages, unpackCages } from '../js/cages.js';
import { packLines, unpackLines } from '../js/lines.js';
import { explain, explainWrong } from '../js/explain.js';

const parse = (s) => [...s].map((c) => +c || 0);

// Counts answers by brute force, cages included, to check the logic's claim that
// a puzzle has only one. Shares no deduction code with the engine: it branches on
// whichever is tighter, a cell's options, a digit's homes or a cage's fillings.
export function countAnswers(given, topo) {
  const full = topo.all, vals = given.slice(), cand = new Uint16Array(81).fill(0);
  topo.cells.forEach((c) => (cand[c] = full));
  let count = 0;
  const pop = E.popcount, trail = [];
  const cut = (c, m) => { if (vals[c] || !(cand[c] & m)) return true; trail.push(c, cand[c]); cand[c] &= ~m; return cand[c] !== 0; };
  const fillings = (cage) => {
    let sum = cage.sum, used = 0; const open = [];
    for (const c of cage.cells) if (vals[c]) { sum -= vals[c]; used |= 1 << (vals[c] - 1); } else open.push(c);
    const reach = open.map(() => 0), pick = [];
    const rec = (k, left, taken) => {
      if (k === open.length) { if (!left) { pick.forEach((b, n) => (reach[n] |= b)); return true; } return false; }
      let any = false;
      for (let d = 1; d <= 9 && d <= left; d++) { const b = 1 << (d - 1); if (cand[open[k]] & b && !(taken & b)) { pick[k] = b; if (rec(k + 1, left - d, taken | b)) any = true; } }
      return any;
    };
    if (!open.length) return sum === 0;
    return rec(0, sum, used) && open.every((c, n) => cut(c, cand[c] & ~reach[n]));
  };
  // Lines, worked out from the rules rather than from the engine's list of ways.
  const follows = ({ type, cells }) => {
    const reach = cells.map(() => 0), pick = [];
    const rec = (k) => {
      if (k === cells.length) {
        if (type === 'arrow' && pick.slice(1).reduce((a, d) => a + d, 0) !== pick[0]) return false;
        pick.forEach((d, n) => (reach[n] |= 1 << (d - 1)));
        return true;
      }
      let any = false;
      for (let d = 1; d <= 9; d++) {
        if (vals[cells[k]] ? vals[cells[k]] !== d : !(cand[cells[k]] & (1 << (d - 1)))) continue;
        if (type === 'thermo' && k && d <= pick[k - 1]) continue;
        if (cells.some((c, n) => n < k && pick[n] === d && topo.sees[c * 81 + cells[k]])) continue;
        pick[k] = d; if (rec(k + 1)) any = true;
      }
      return any;
    };
    return rec(0) && cells.every((c, n) => vals[c] || cut(c, cand[c] & ~reach[n]));
  };
  const put = (c, d) => {
    vals[c] = d; trail.push(-c - 1, 0);
    return topo.peers[c].every((p) => cut(p, 1 << (d - 1))) && (!topo.cages || topo.peers[c].concat(c).every((p) => vals[p] || cand[p]));
  };
  const settle = () => {
    for (let again = true; again;) {
      again = false;
      const at = trail.length;
      for (const c of topo.cells) if (!vals[c]) { const n = pop(cand[c]); if (!n) return false; if (n === 1) { if (!put(c, 32 - Math.clz32(cand[c]))) return false; again = true; } }
      for (const u of topo.units) for (let b = 1, d = 1; b <= full; b <<= 1, d++) {
        if (u.cells.some((c) => vals[c] === d)) continue;
        const homes = u.cells.filter((c) => !vals[c] && cand[c] & b);
        if (!homes.length) return false;
        if (homes.length === 1) { if (!put(homes[0], d)) return false; again = true; }
      }
      if (topo.cages) for (const cage of topo.cages) if (!fillings(cage)) return false;
      if (topo.lines) for (const line of topo.lines) if (!follows(line)) return false;
      if (trail.length > at) again = true;
    }
    return true;
  };
  const undo = (to) => { while (trail.length > to) { const m = trail.pop(), c = trail.pop(); if (c < 0) vals[-c - 1] = 0; else cand[c] = m; } };
  const rec = () => {
    const mark = trail.length;
    if (settle()) {
      let best = null, n = 10;
      for (const c of topo.cells) if (!vals[c] && pop(cand[c]) < n) { n = pop(cand[c]); best = E.digitsOf(cand[c]).map((d) => [c, d]); }
      if (!best) count++;
      else {
        for (const u of topo.units) for (let d = 1; d <= topo.n; d++) {
          const homes = u.cells.filter((c) => !vals[c] && cand[c] & (1 << (d - 1)));
          if (homes.length > 1 && homes.length < n) { n = homes.length; best = homes.map((c) => [c, d]); }
        }
        for (const [c, d] of best) { const m = trail.length; if (put(c, d)) rec(); undo(m); if (count > 1) break; }
      }
    }
    undo(mark);
  };
  for (const c of topo.cells) if (given[c]) { vals[c] = 0; if (!put(c, given[c])) return 0; }
  trail.length = 0;
  rec();
  return count;
}

/** The answer keeps to the lines, they're drawn clear of each other, and the puzzle needs them. */
export function checkLines(p, g, sol) {
  assert.ok(p.lines.length >= 5, 'enough lines');
  const at = p.lines.flatMap((l) => l.cells);
  assert.equal(new Set(at).size, at.length, 'no cell is on two lines');
  for (const { type, cells } of p.lines) {
    assert.equal(type, p.variant);
    const v = cells.map((c) => sol[c]);
    if (type === 'thermo') v.slice(1).forEach((d, k) => assert.ok(d > v[k], 'climbs')); else assert.equal(v.slice(1).reduce((a, d) => a + d, 0), v[0], 'adds up');
    cells.slice(1).forEach((c, k) => assert.ok(Math.abs((c % 9) - (cells[k] % 9)) <= 1 && Math.abs(((c / 9) | 0) - ((cells[k] / 9) | 0)) <= 1, 'joined up'));
  }
  assert.deepEqual(unpackLines(packLines(p.lines), p.variant), p.lines, 'lines survive a link');
  assert.equal(E.solve(g, E.topology('classic'), 2).count, 2, 'without its lines it has more than one answer');
  const r = E.inspect(g, p.variant, null, p.lines);
  assert.ok(r.ok); assert.deepEqual(r.solution, sol); assert.equal(r.level, p.level);
}

export const checkVariant = (variant, only, from = 0, to = 4) => { for (const L of E.levelsFor(variant)) {
  if (only && !only.includes(L.id)) continue;
  test(`${variant} ${L.id}: unique, correctly graded, and every logical step is sound`, () => {
    for (let k = from; k < to; k++) {
      const p = E.generate({ variant, diff: L.id, seed: `t${k}` });
      assert.ok(p, 'generated');
      assert.equal(p.level, L.level, 'level');
      const g = parse(p.given), sol = parse(p.solution), topo = E.topology(variant, p.cages, p.lines);
      assert.equal(countAnswers(g, topo), 1, 'one answer');
      if (p.cages) {
        assert.equal(p.cages.flatMap((c) => c.cells).length, 81);
        for (const c of p.cages) { assert.equal(c.cells.reduce((a, i) => a + sol[i], 0), c.sum); assert.equal(new Set(c.cells.map((i) => sol[i])).size, c.cells.length); }
        assert.deepEqual(unpackCages(packCages(p.cages)), p.cages, 'cages survive a link');
      } else if (!p.lines) assert.deepEqual(E.solve(g, topo).solution, sol);
      if (p.lines) checkLines(p, g, sol);
      // Every wrong number has an explanation.
      const gap = topo.cells.filter((c) => !g[c])[k * 3], none = new Uint16Array(81);
      for (const d of E.digitsOf(topo.all)) if (d !== sol[gap]) { const s = explainWrong(gap, d, g, none, topo); assert.ok(s.length && s.every((x) => x.say && !/undefined|NaN/.test(x.say))); }
      const st = E.makeState(g, topo);
      for (let s; (s = E.nextStep(st, topo)); ) {
        if (s.place) assert.equal(s.place.d, sol[s.place.i], s.key);
        for (const e of s.elim) assert.notEqual(e.d, sol[e.i], `${s.key} removed a right answer`);
        assert.ok(s.place || s.elim.length);
        assert.ok(s.text().length > 20);
        const scenes = explain(s, st.vals, st.cand, topo), end = scenes.at(-1);
        assert.ok(scenes.length >= 2, `${s.key} has scenes`);
        for (const x of scenes) {
          assert.ok(x.say && !/undefined|NaN/.test(x.say), `${s.key}: ${x.say}`);
          for (const c of x.blocked || []) assert.ok(!st.vals[c] && !(st.cand[c] & E.bit(s.place.d)), 'only blocks cells that are blocked');
          for (const b of x.beams || []) assert.ok(b.unit == null ? topo.sees[b.from * 81 + b.to] : topo.units[b.unit].cells.includes(b.at), `${s.key} beam`);
        }
        if (s.key.startsWith('hiddenSingle')) assert.equal((end.blocked || []).length, topo.units[s.units[0]].cells.filter((c) => !st.vals[c]).length - 1);
        if (s.place) assert.ok(end.ghosts.some(([i, d]) => i === s.place.i && d === s.place.d));
        else for (const e of s.elim) assert.ok(end.struck[e.i] & E.bit(e.d));
        E.applyStep(st, topo, s);
      }
      assert.deepEqual([...st.vals], sol);
    }
  });
} };
