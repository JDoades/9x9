import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';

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
        E.applyStep(st, topo, s);
      }
      assert.deepEqual([...st.vals], sol);
    }
  });
} };
