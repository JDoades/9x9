import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import { explain } from '../js/explain.js';

const parse = (s) => [...s].map((c) => +c || 0);

export const checkVariant = (variant) => { for (const L of E.LEVELS) {
  test(`${variant} ${L.id}: unique, correctly graded, and every logical step is sound`, () => {
    const topo = E.topology(variant);
    for (let k = 0; k < 4; k++) {
      const p = E.generate({ variant, diff: L.id, seed: `t${k}` });
      assert.ok(p, 'generated');
      assert.equal(p.level, L.level, 'level');
      const g = parse(p.given), sol = parse(p.solution);
      const r = E.solve(g, topo);
      assert.equal(r.count, 1);
      assert.deepEqual(r.solution, sol);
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
        if (s.key.startsWith('hiddenSingle')) assert.equal(end.blocked.length, topo.units[s.units[0]].cells.filter((c) => !st.vals[c]).length - 1);
        if (s.place) assert.ok(end.ghosts.some(([i, d]) => i === s.place.i && d === s.place.d));
        else for (const e of s.elim) assert.ok(end.struck[e.i] & E.bit(e.d));
        E.applyStep(st, topo, s);
      }
      assert.deepEqual([...st.vals], sol);
    }
  });
} };
