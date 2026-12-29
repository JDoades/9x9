// Finds a clear worked example of every technique and writes js/examples.js.
// Takes about a minute: node scripts/examples.mjs
// To redo only the Thermo and Arrow ones, and leave the rest alone: node scripts/examples.mjs lines
import { writeFileSync } from 'node:fs';
import * as E from '../js/engine.js';
import { packCages } from '../js/cages.js';
import { packLines } from '../js/lines.js';
import { explain } from '../js/explain.js';

const RARE = ['hiddenQuad', 'jellyfish', 'nakedQuad', 'hiddenTriple', 'swordfish', 'bug', 'colouring'];
const onlyLines = process.argv[2] === 'lines', LINED = ['thermo', 'arrow'], own = (variant) => (x) => (variant === 'killer' ? x.killer : LINED.includes(variant) ? x.line === variant : !x.killer && !x.line);
const found = {}, start = Date.now(), diffs = ['easy', 'medium', 'hard', 'expert', 'evil', 'nightmare'];
/** Lower is clearer: fewer steps, fuller board, less to cross off. */
const cost = (s, st, topo, scenes) => scenes.length * 3 + (s.inside?.length || 0) * 4 + scenes.reduce((a, x) => a + x.say.length, 0) / 15 + topo.cells.filter((c) => !st.vals[c]).length * 0.4 + s.cells.length * 2 + Math.max(0, s.elim.length - 4) + (scenes.length < 3 && s.level === 1 ? 20 : 0);
for (let n = 0; Date.now() - start < (onlyLines ? 20000 : 75000); n++) {
  const variant = onlyLines ? LINED[n % 2] : n % 4 === 3 ? 'killer' : n % 4 === 1 ? LINED[(n >> 2) % 2] : 'classic', levels = variant !== 'classic' ? ['easy', 'medium', 'hard', 'expert'] : diffs;
  const p = E.generate({ variant, diff: levels[(n >> 2) % levels.length], seed: `example${n}`, attempts: 40 });
  if (!p) continue;
  const topo = E.topology(variant, p.cages, p.lines), st = E.makeState([...p.given].map(Number), topo), removed = new Array(81).fill(0);
  for (let s; (s = E.nextStep(st, topo)); ) {
    const tries = [s, ...(variant === 'classic' && s.level > 1 ? RARE.map((k) => E.stepFor(st, topo, E.TECHNIQUES.find((t) => t.key === k))) : [])].filter(Boolean);
    for (const t of tries) {
      if (variant !== 'classic' && !own(variant)(E.TECHNIQUES.find((x) => x.key === t.key))) continue;
      const c = cost(t, st, topo, explain(t, st.vals, st.cand, topo));
      if (!found[t.key] || c < found[t.key].c) found[t.key] = { c, given: p.given, solution: p.solution, values: Array.from(st.vals).join(''), elim: removed.map((m, i) => [i, m]).filter(([i, m]) => m && !st.vals[i]), ...(p.cages ? { cages: packCages(p.cages) } : {}), ...(p.lines ? { variant, lines: packLines(p.lines) } : {}) };
    }
    E.applyStep(st, topo, s);
    for (const e of s.elim) removed[e.i] |= E.bit(e.d);
  }
}
if (onlyLines) { const old = (await import('../js/examples.js')).default; for (const t of E.TECHNIQUES) if (!t.line) found[t.key] = { c: 0, ...old[t.key] }; }
const out = Object.fromEntries(E.TECHNIQUES.map(({ key }) => { const { c, ...x } = found[key] || {}; return [key, x]; }));
const missing = E.TECHNIQUES.filter((t) => !found[t.key]).map((t) => t.key);
writeFileSync(new URL('../js/examples.js', import.meta.url), `// A position for each technique, for the Learn page. Made by scripts/examples.mjs.\nexport default ${JSON.stringify(out).replace(/},"/g, '},\n"')};\n`);
console.log(Object.entries(found).map(([k, v]) => `${k}:${v.c.toFixed(0)}`).join(' '), missing.length ? `\nMISSING ${missing}` : '\nall found');
