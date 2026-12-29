// Sudoku engine: solver, generator, and a human-style logical solver that both
// grades puzzles and powers hints. No DOM access, so it runs in the page, in a
// worker, and under Node for tests.

import { ALL, POP, bit, popcount, digitsOf, lowDigit, rowOf, colOf, cellName, list } from './bits.js';
import { sym } from './symbols.js';
import { CAGE_TECHNIQUES, makeCages, pruneCage } from './cages.js';
import { LINE_TECHNIQUES, lineTopology, makeLines, pruneLine, squeezeLine } from './lines.js';
export { ALL, bit, popcount, digitsOf, rowOf, colOf, cellName, list };

export const LEVELS = [
  { id: 'beginner', name: 'Beginner', level: 1, clues: 45, blurb: 'Lots filled in. A gentle warm-up.' },
  { id: 'easy', name: 'Easy', level: 1, clues: 36, blurb: 'Singles all the way.' },
  { id: 'medium', name: 'Medium', level: 2, clues: 28, blurb: 'Needs pairs and pointing.' },
  { id: 'hard', name: 'Hard', level: 3, clues: 25, blurb: 'Triples and hidden pairs.' },
  { id: 'expert', name: 'Expert', level: 4, clues: 22, blurb: 'Fish, wings and rectangles.' },
  { id: 'evil', name: 'Evil', level: 5, clues: 20, blurb: 'Long chains of logic.' },
  { id: 'nightmare', name: 'Nightmare', level: 6, clues: 20, blurb: 'Beyond every named trick.' },
];
export const levelById = (id) => LEVELS.find((l) => l.id === id);

/** Which difficulties a type of sudoku comes in. */
export const levelsFor = (variant) => LEVELS.filter((l) => VARIANTS.find((v) => v.id === variant)?.levels?.includes(l.id) ?? true);

const LINE_BLURBS = ['Plenty of numbers to start you off.', 'Fewer numbers, and more help from the lines.', 'Work out what fits along each line.', 'Lines, pairs and triples together.', 'Lines that get in each other’s way.'];
export const VARIANTS = [
  { id: 'classic', name: 'Classic', blurb: 'Rows, columns and boxes.' },
  { id: 'diagonal', name: 'Diagonal', blurb: 'Both long diagonals hold 1 to 9 too.' },
  { id: 'hyper', name: 'Hyper', blurb: 'Four extra shaded boxes hold 1 to 9 too.' },
  { id: 'killer', name: 'Killer', levels: ['beginner', 'easy', 'medium', 'hard', 'expert', 'nightmare'], blurb: 'Dotted cages add up to their total, with no repeats inside.',
    blurbs: ['Plenty of numbers to start you off.', 'Small cages and a few numbers.', 'Needs cage totals and the rule of 45.', 'Wider sums, pairs and triples.', 'Innies, outies and big cages.', '', 'Beyond every named trick.'] },
  { id: 'thermo', name: 'Thermo', lines: true, levels: ['beginner', 'easy', 'medium', 'hard', 'expert'], blurb: 'Numbers climb along each thermometer, starting from the bulb.',
    blurbs: LINE_BLURBS },
  { id: 'arrow', name: 'Arrow', lines: true, levels: ['beginner', 'easy', 'medium', 'hard', 'expert'], blurb: 'The numbers along each arrow add up to the one in its circle.',
    blurbs: LINE_BLURBS },
  { id: 'six', name: '6×6', blurb: '1 to 6 in boxes of six. Good for a spare minute.', levels: ['beginner', 'easy', 'medium'],
    clues: { beginner: 20, easy: 15, medium: 8 } },
  // The same rules as another type, but not played with numbers. See symbols.js.
  { id: 'letters', name: 'Letters', rules: 'classic', blurb: 'Classic rules, with A to I instead of numbers.' },
  { id: 'emoji', name: 'Emoji', rules: 'classic', blurb: 'Classic rules, with nine emoji instead of numbers.' },
];

// ---------------------------------------------------------------- topology

// A 6×6 sits in the top left of a 9×9 grid. The spare cells hold a 9 as if it
// were given and belong to no row, column or box, so the rest of the engine can
// treat every type of puzzle alike.
const topoCache = {};
export function topology(variant = 'classic', cages = null, lines = null) {
  if (lines) return lineTopology(topology('classic'), lines);
  if (cages) return cageTopology(cages);
  if (topoCache[variant]) return topoCache[variant];
  const { rules } = VARIANTS.find((v) => v.id === variant) || {};
  if (rules) return (topoCache[variant] = topology(rules));
  const n = variant === 'six' ? 6 : 9, bw = 3, bh = n / 3, seq = (f) => Array.from({ length: n }, (_, k) => f(k));
  const units = [];
  const add = (type, name, cells) => units.push({ type, name, cells });
  for (let r = 0; r < n; r++) add('row', `row ${r + 1}`, seq((c) => r * 9 + c));
  for (let c = 0; c < n; c++) add('col', `column ${c + 1}`, seq((r) => r * 9 + c));
  for (let b = 0; b < n; b++) {
    const across = n / bw, r0 = ((b / across) | 0) * bh, c0 = (b % across) * bw;
    add('box', `box ${b + 1}`, seq((k) => (r0 + ((k / bw) | 0)) * 9 + c0 + (k % bw)));
  }
  if (variant === 'diagonal') {
    add('diag', 'the falling diagonal', Array.from({ length: 9 }, (_, k) => k * 10));
    add('diag', 'the rising diagonal', Array.from({ length: 9 }, (_, k) => (8 - k) * 9 + k));
  }
  if (variant === 'hyper') {
    let w = 0;
    for (const r0 of [1, 5]) for (const c0 of [1, 5]) {
      add('window', `shaded box ${++w}`, Array.from({ length: 9 }, (_, k) => (r0 + ((k / 3) | 0)) * 9 + c0 + (k % 3)));
    }
  }
  const unitsOf = Array.from({ length: 81 }, () => []);
  units.forEach((u, ui) => u.cells.forEach((c) => unitsOf[c].push(ui)));
  const sees = new Uint8Array(81 * 81);
  const peers = unitsOf.map((us, i) => {
    const s = new Set();
    us.forEach((ui) => units[ui].cells.forEach((c) => c !== i && s.add(c)));
    s.forEach((c) => (sees[i * 81 + c] = 1));
    return [...s];
  });
  const cells = units.slice(0, n).flatMap((u) => u.cells), box = new Int8Array(81).fill(-1);
  for (let b = 0; b < n; b++) for (const c of units[2 * n + b].cells) box[c] = b;
  const blank = new Array(81).fill(9);
  cells.forEach((c) => (blank[c] = 0));
  return (topoCache[variant] = { variant, n, all: (1 << n) - 1, cells, box, across: n / bw, blank, units, unitsOf, peers, sees });
}
const cageCache = new WeakMap();
function cageTopology(cages) {
  if (cageCache.has(cages)) return cageCache.get(cages);
  const base = topology('classic'), sees = base.sees.slice(), cageOf = new Array(81);
  const peers = base.peers.map((p) => new Set(p));
  for (const cage of cages) for (const a of cage.cells) {
    cageOf[a] = cage;
    for (const b of cage.cells) if (a !== b) { peers[a].add(b); sees[a * 81 + b] = 1; }
  }
  const topo = { ...base, variant: 'killer', cages, cageOf, sees, peers: peers.map((p) => [...p]) };
  cageCache.set(cages, topo);
  return topo;
}

// ------------------------------------------------------------------ random

export function makeRng(seed) {
  let h = 1779033703 ^ String(seed).length;
  for (const ch of String(seed)) {
    h = Math.imul(h ^ ch.codePointAt(0), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const shuffle = (arr, rng) => {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = (rng() * (i + 1)) | 0;
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

// ------------------------------------------------------- brute-force solver

/** Counts solutions up to `limit`. Returns { count, solution }. */
export function solve(grid, topo, limit = 2, rng = null) {
  const { units, unitsOf } = topo;
  const vals = Uint8Array.from(grid);
  const used = new Uint16Array(units.length);
  for (let i = 0; i < 81; i++) {
    if (!vals[i]) continue;
    const b = bit(vals[i]);
    for (const u of unitsOf[i]) {
      if (used[u] & b) return { count: 0, solution: null };
      used[u] |= b;
    }
  }
  let count = 0, solution = null;
  const candOf = (i) => {
    let m = 0;
    for (const u of unitsOf[i]) m |= used[u];
    return topo.all & ~m;
  };
  const rec = () => {
    let best = -1, bestMask = 0, bestN = 10;
    for (let i = 0; i < 81; i++) {
      if (vals[i]) continue;
      const m = candOf(i), n = POP[m];
      if (n === 0) return;
      if (n < bestN) { best = i; bestMask = m; bestN = n; if (n === 1) break; }
    }
    if (best < 0) {
      if (!count++) solution = Array.from(vals);
      return;
    }
    if (bestN > 1) {
      // No cell is forced, so look for a digit with one home in some unit.
      outer: for (let u = 0; u < units.length; u++) {
        let once = 0, twice = 0;
        for (const c of units[u].cells) {
          if (vals[c]) continue;
          const m = candOf(c);
          twice |= once & m;
          once |= m;
        }
        if ((once | used[u]) !== topo.all) return;
        const single = once & ~twice;
        if (single) {
          const b = single & -single;
          for (const c of units[u].cells) {
            if (!vals[c] && candOf(c) & b) { best = c; bestMask = b; break outer; }
          }
        }
      }
    }
    const ds = digitsOf(bestMask);
    if (rng) shuffle(ds, rng);
    for (const d of ds) {
      const b = bit(d);
      vals[best] = d;
      for (const u of unitsOf[best]) used[u] |= b;
      rec();
      for (const u of unitsOf[best]) used[u] &= ~b;
      vals[best] = 0;
      if (count >= limit) return;
    }
  };
  rec();
  return { count, solution };
}

/**
 * The same for a grid with lines on it, where every guess is followed through as
 * far as it goes. `gaveUp` is set if it took more than `budget` guesses.
 */
export function solveLines(grid, topo, limit = 2, budget = 3000) {
  let count = 0, solution = null;
  /** Fills in all that's forced. False if something can't be filled. */
  const settle = (st) => {
    for (;;) {
      if (!topo.lines.every((l) => squeezeLine(l, st, topo))) return false;
      const { bad, move } = pulse(st, topo);
      if (bad) return false;
      if (!move) return true;
      place(st, topo, ...move);
    }
  };
  const rec = (st) => {
    if (--budget < 0 || !settle(st)) return;
    let best = -1;
    for (const i of topo.cells) if (!st.vals[i] && (best < 0 || POP[st.cand[i]] < POP[st.cand[best]])) best = i;
    if (best < 0) { if (!count++) solution = Array.from(st.vals); return; }
    for (const d of digitsOf(st.cand[best])) {
      const next = { vals: st.vals.slice(), cand: st.cand.slice() };
      place(next, topo, best, d);
      rec(next);
      if (count >= limit || budget < 0) return;
    }
  };
  if (topo.cells.every((i) => !grid[i] || topo.peers[i].every((p) => grid[p] !== grid[i]))) rec(makeState(grid, topo));
  return { count, solution, gaveUp: budget < 0 };
}

// ---------------------------------------------------------- logical solver

export function candidates(vals, topo) {
  const cand = new Uint16Array(81);
  for (let i = 0; i < 81; i++) {
    if (vals[i]) continue;
    let m = topo.all;
    for (const p of topo.peers[i]) if (vals[p]) m &= ~bit(vals[p]);
    cand[i] = m;
  }
  if (topo.cages) for (const c of topo.cages) pruneCage(c, vals, cand);
  if (topo.lines) for (const l of topo.lines) pruneLine(l, vals, cand, topo);
  return cand;
}

export function makeState(vals, topo, removed = null) {
  const cand = candidates(vals, topo);
  if (removed) for (let i = 0; i < 81; i++) cand[i] &= ~removed[i];
  return { vals: Uint8Array.from(vals), cand };
}

function place(st, topo, i, d) {
  st.vals[i] = d;
  st.cand[i] = 0;
  const nb = ~bit(d);
  for (const p of topo.peers[i]) st.cand[p] &= nb;
  if (topo.cages) pruneCage(topo.cageOf[i], st.vals, st.cand);
  if (topo.lines && topo.lineOf[i]) pruneLine(topo.lineOf[i], st.vals, st.cand, topo);
}

export function applyStep(st, topo, step) {
  if (step.place) place(st, topo, step.place.i, step.place.d);
  for (const e of step.elim) st.cand[e.i] &= ~bit(e.d);
}

function* combos(arr, n, start = 0, acc = []) {
  if (acc.length === n) { yield acc; return; }
  for (let i = start; i <= arr.length - (n - acc.length); i++) {
    acc.push(arr[i]);
    yield* combos(arr, n, i + 1, acc);
    acc.pop();
  }
}

const names = (cells) => list(cells.map(cellName));

/** Every cell holding candidate d that sees all of `cells` (and isn't in `skip`). */
function seenByAll(st, topo, cells, d, skip = cells) {
  const out = [], b = bit(d);
  for (const p of topo.peers[cells[0]]) {
    if (!(st.cand[p] & b) || skip.includes(p)) continue;
    if (cells.every((c) => topo.sees[p * 81 + c])) out.push({ i: p, d });
  }
  return out;
}

function strongLinks(st, topo, d) {
  const b = bit(d), out = [], seen = new Set();
  topo.units.forEach((u, ui) => {
    const cs = u.cells.filter((c) => st.cand[c] & b);
    if (cs.length !== 2) return;
    const key = cs[0] * 81 + cs[1];
    if (seen.has(key) || seen.has(cs[1] * 81 + cs[0])) return;
    seen.add(key);
    out.push({ a: cs[0], b: cs[1], ui });
  });
  return out;
}

const bivalues = (st) => {
  const out = [];
  for (let i = 0; i < 81; i++) if (POP[st.cand[i]] === 2) out.push(i);
  return out;
};

function fullHouse(st, topo) {
  for (let ui = 0; ui < topo.units.length; ui++) {
    const e = topo.units[ui].cells.filter((c) => !st.vals[c]);
    if (e.length !== 1 || !st.cand[e[0]]) continue;
    const d = lowDigit(st.cand[e[0]]);
    return { place: { i: e[0], d }, elim: [], cells: e, units: [ui],
      text: () => `${cellName(e[0])} is the only gap left in ${topo.units[ui].name}, so it takes the missing ${sym(d)}.` };
  }
}

const hiddenSingle = (types) => (st, topo) => {
  for (let ui = 0; ui < topo.units.length; ui++) {
    const u = topo.units[ui];
    if ((u.type === 'box') !== (types === 'box')) continue;
    let once = 0, twice = 0;
    for (const c of u.cells) { twice |= once & st.cand[c]; once |= st.cand[c]; }
    const single = once & ~twice;
    if (!single) continue;
    const d = lowDigit(single), i = u.cells.find((c) => st.cand[c] & bit(d));
    return { place: { i, d }, elim: [], cells: [i], units: [ui],
      text: () => `Every other cell in ${u.name} is blocked for ${sym(d)}, so the ${sym(d)} has to go in ${cellName(i)}.` };
  }
};

function nakedSingle(st) {
  for (let i = 0; i < 81; i++) {
    if (POP[st.cand[i]] !== 1) continue;
    const d = lowDigit(st.cand[i]);
    return { place: { i, d }, elim: [], cells: [i], units: [],
      text: () => `Every number except ${sym(d)} is ruled out for ${cellName(i)}, so ${sym(d)} is the only one that fits.` };
  }
}

const locked = (fromBox) => (st, topo) => {
  const { units, unitsOf } = topo;
  for (let ui = 0; ui < units.length; ui++) {
    if ((units[ui].type === 'box') !== fromBox) continue;
    for (let d = 1; d <= 9; d++) {
      const b = bit(d), cs = units[ui].cells.filter((c) => st.cand[c] & b);
      if (cs.length < 2 || cs.length > 3) continue;
      for (const vi of unitsOf[cs[0]]) {
        if (vi === ui || !cs.every((c) => unitsOf[c].includes(vi))) continue;
        const elim = units[vi].cells.filter((c) => st.cand[c] & b && !cs.includes(c)).map((i) => ({ i, d }));
        if (!elim.length) continue;
        return { elim, cells: cs, digits: [d], units: [ui, vi],
          text: () => `In ${units[ui].name}, the ${sym(d)} can only go in ${names(cs)}. Those cells all sit in ${units[vi].name} as well, so no other cell in ${units[vi].name} can be ${sym(d)}.` };
      }
    }
  }
};

const nakedSubset = (n) => (st, topo) => {
  for (let ui = 0; ui < topo.units.length; ui++) {
    const pool = topo.units[ui].cells.filter((c) => st.cand[c] && POP[st.cand[c]] <= n);
    if (pool.length < n) continue;
    for (const combo of combos(pool, n)) {
      let m = 0;
      for (const c of combo) m |= st.cand[c];
      if (POP[m] !== n) continue;
      const cs = [...combo], ds = digitsOf(m), elim = [];
      for (const d of ds) elim.push(...seenByAll(st, topo, cs.filter((c) => st.cand[c] & bit(d)), d, cs));
      if (!elim.length) continue;
      return { elim, cells: cs, digits: ds, units: [ui],
        text: () => `${names(cs)} have only ${list(ds.map(sym))} between them. Those ${n} numbers must fill those ${n} cells, so they can come out of every other cell that sees them.` };
    }
  }
};

const hiddenSubset = (n) => (st, topo) => {
  for (let ui = 0; ui < topo.units.length; ui++) {
    const cells = topo.units[ui].cells, where = [], pool = [];
    for (let d = 1; d <= 9; d++) {
      let m = 0;
      for (let k = 0; k < cells.length; k++) if (st.cand[cells[k]] & bit(d)) m |= 1 << k;
      where[d] = m;
      if (m && POP[m] <= n) pool.push(d);
    }
    if (pool.length < n) continue;
    for (const combo of combos(pool, n)) {
      let m = 0;
      for (const d of combo) m |= where[d];
      if (POP[m] !== n) continue;
      const ds = [...combo], cs = cells.filter((_, k) => m & (1 << k)), elim = [];
      for (const i of cs) for (const d of digitsOf(st.cand[i])) if (!ds.includes(d)) elim.push({ i, d });
      if (!elim.length) continue;
      return { elim, cells: cs, digits: ds, units: [ui],
        text: () => `In ${topo.units[ui].name}, ${list(ds.map(sym))} can only go in ${names(cs)}. That uses those cells up, so nothing else can go in them.` };
    }
  }
};

const fish = (n) => (st, topo) => {
  for (let d = 1; d <= 9; d++) for (const byRow of [true, false]) {
    const at = (line, k) => (byRow ? line * 9 + k : k * 9 + line);
    const lines = [], masks = [];
    for (let l = 0; l < 9; l++) {
      let m = 0;
      for (let k = 0; k < 9; k++) if (st.cand[at(l, k)] & bit(d)) m |= 1 << k;
      masks[l] = m;
      if (POP[m] >= 2 && POP[m] <= n) lines.push(l);
    }
    for (const combo of combos(lines, n)) {
      let m = 0;
      for (const l of combo) m |= masks[l];
      if (POP[m] !== n) continue;
      const ls = [...combo], cells = [], elim = [];
      for (let k = 0; k < 9; k++) if (m & (1 << k)) for (let l = 0; l < 9; l++) {
        const i = at(l, k);
        if (!(st.cand[i] & bit(d))) continue;
        if (ls.includes(l)) cells.push(i); else elim.push({ i, d });
      }
      if (!elim.length) continue;
      const cross = digitsOf(m), A = byRow ? 'rows' : 'columns', B = byRow ? 'columns' : 'rows';
      return { elim, cells, digits: [d],
        units: [...ls.map((l) => (byRow ? l : topo.n + l)), ...cross.map((k) => (byRow ? topo.n + k - 1 : k - 1))],
        text: () => `In ${A} ${list(ls.map((l) => l + 1))}, ${sym(d)} only fits in ${B} ${list(cross)}. Those ${A} use up the ${sym(d)} in each of those ${B}, so ${sym(d)} can go from the rest of them.` };
    }
  }
};

function turbot(st, topo) {
  for (let d = 1; d <= 9; d++) {
    const links = strongLinks(st, topo, d);
    for (let x = 0; x < links.length; x++) for (let y = x + 1; y < links.length; y++) {
      const L = links[x], M = links[y];
      if (L.a === M.a || L.a === M.b || L.b === M.a || L.b === M.b) continue;
      for (const [e1, m1] of [[L.a, L.b], [L.b, L.a]]) for (const [e2, m2] of [[M.a, M.b], [M.b, M.a]]) {
        if (!topo.sees[m1 * 81 + m2]) continue;
        const elim = seenByAll(st, topo, [e1, e2], d, [e1, e2, m1, m2]);
        if (!elim.length) continue;
        const t1 = topo.units[L.ui].type, t2 = topo.units[M.ui].type;
        const name = t1 === t2 && t1 !== 'box' ? 'Skyscraper'
          : (t1 === 'row' && t2 === 'col') || (t1 === 'col' && t2 === 'row') ? 'Two-string kite' : 'Turbot fish';
        return { name, elim, cells: [e1, m1, m2, e2], digits: [d], units: [L.ui, M.ui],
          links: [[e1, d], [m1, d], [m2, d], [e2, d]],
          text: () => `${topo.units[L.ui].name} and ${topo.units[M.ui].name} each have two places for ${sym(d)}. ${cellName(m1)} and ${cellName(m2)} see each other, so they can't both be ${sym(d)}. That means at least one of ${names([e1, e2])} is ${sym(d)}, and any cell seeing both can't be.` };
      }
    }
  }
}

function xyWing(st, topo) {
  const bi = bivalues(st);
  for (const p of bi) {
    const near = bi.filter((c) => topo.sees[p * 81 + c] && POP[st.cand[c] & st.cand[p]] === 1);
    for (const [a, b] of combos(near, 2)) {
      const ma = st.cand[a], mb = st.cand[b], mp = st.cand[p], z = ma & mb & ~mp;
      if (POP[z] !== 1 || (ma & mp) === (mb & mp)) continue;
      const d = lowDigit(z), elim = seenByAll(st, topo, [a, b], d, [a, b, p]);
      if (!elim.length) continue;
      const da = lowDigit(ma & mp), db = lowDigit(mb & mp);
      return { elim, cells: [p, a, b], digits: [d], units: [],
        text: () => `${cellName(p)} is ${sym(da)} or ${sym(db)}. If it's ${sym(da)}, ${cellName(a)} becomes ${sym(d)}. If it's ${sym(db)}, ${cellName(b)} becomes ${sym(d)}. One of them is ${sym(d)} either way, so cells that see both can't be.` };
    }
  }
}

function xyzWing(st, topo) {
  const bi = bivalues(st);
  for (let p = 0; p < 81; p++) {
    const mp = st.cand[p];
    if (POP[mp] !== 3) continue;
    const near = bi.filter((c) => topo.sees[p * 81 + c] && (st.cand[c] & ~mp) === 0);
    for (const [a, b] of combos(near, 2)) {
      const z = st.cand[a] & st.cand[b];
      if (POP[z] !== 1) continue;
      const d = lowDigit(z), elim = seenByAll(st, topo, [p, a, b], d);
      if (!elim.length) continue;
      return { elim, cells: [p, a, b], digits: [d], units: [],
        text: () => `Whatever ${cellName(p)} turns out to be, one of ${names([p, a, b])} must be ${sym(d)}. Any cell that sees all three can't be ${sym(d)}.` };
    }
  }
}

function wWing(st, topo) {
  const bi = bivalues(st);
  const linkCache = {};
  for (let x = 0; x < bi.length; x++) for (let y = x + 1; y < bi.length; y++) {
    const a = bi[x], b = bi[y];
    if (st.cand[a] !== st.cand[b] || topo.sees[a * 81 + b]) continue;
    const ds = digitsOf(st.cand[a]);
    for (const [w, z] of [[ds[0], ds[1]], [ds[1], ds[0]]]) {
      const elim = seenByAll(st, topo, [a, b], z);
      if (!elim.length) continue;
      for (const L of (linkCache[w] ||= strongLinks(st, topo, w))) for (const [p, q] of [[L.a, L.b], [L.b, L.a]]) {
        if ([p, q].includes(a) || [p, q].includes(b)) continue;
        if (!topo.sees[a * 81 + p] || !topo.sees[b * 81 + q]) continue;
        const el = elim.filter((e) => e.i !== p && e.i !== q);
        if (!el.length) continue;
        return { elim: el, cells: [a, p, q, b], digits: [w, z], units: [L.ui],
          links: [[a, w], [p, w], [q, w], [b, w]],
          text: () => `${names([a, b])} are both ${sym(ds[0])} or ${sym(ds[1])}. In ${topo.units[L.ui].name}, ${sym(w)} goes in ${cellName(p)} or ${cellName(q)}, which stops one of the pair being ${sym(w)}. So at least one of them is ${sym(z)}, and cells seeing both can't be.` };
      }
    }
  }
}

function uniqueRectangle(st, topo) {
  if (topo.variant !== 'classic' && topo.variant !== 'six') return;
  const n = topo.n;
  for (let r1 = 0; r1 < n - 1; r1++) for (let r2 = r1 + 1; r2 < n; r2++) for (let c1 = 0; c1 < n - 1; c1++) for (let c2 = c1 + 1; c2 < n; c2++) {
    const cs = [r1 * 9 + c1, r1 * 9 + c2, r2 * 9 + c1, r2 * 9 + c2];
    if (new Set(cs.map((c) => topo.box[c])).size !== 2) continue;
    const two = cs.filter((c) => POP[st.cand[c]] === 2);
    if (two.length !== 3) continue;
    const m = st.cand[two[0]];
    if (!two.every((c) => st.cand[c] === m)) continue;
    const odd = cs.find((c) => !two.includes(c));
    if ((st.cand[odd] & m) !== m || st.cand[odd] === m) continue;
    const ds = digitsOf(m);
    return { elim: ds.map((d) => ({ i: odd, d })), cells: cs, digits: ds, units: [],
      text: () => `If ${cellName(odd)} were ${sym(ds[0])} or ${sym(ds[1])}, these four cells could be swapped around and the puzzle would have two answers. A proper sudoku has one, so ${cellName(odd)} is neither.` };
  }
}

function bugPlusOne(st, topo) {
  if (topo.variant !== 'classic' && topo.variant !== 'six') return;
  let odd = -1;
  for (let i = 0; i < 81; i++) {
    const n = POP[st.cand[i]];
    if (n === 0 || n === 2) continue;
    if (n !== 3 || odd >= 0) return;
    odd = i;
  }
  if (odd < 0) return;
  const extra = digitsOf(st.cand[odd]).filter((d) =>
    topo.unitsOf[odd].every((ui) => topo.units[ui].cells.filter((c) => st.cand[c] & bit(d)).length === 3));
  if (extra.length !== 1) return;
  const d = extra[0];
  return { place: { i: odd, d }, elim: [], cells: [odd], units: [],
    text: () => `Every unsolved cell has two options except ${cellName(odd)}, which has three. Without the ${sym(d)} there, the puzzle would have two answers, so ${cellName(odd)} must be ${sym(d)}.` };
}

function colouring(st, topo) {
  for (let d = 1; d <= 9; d++) {
    const adj = new Map();
    for (const { a, b } of strongLinks(st, topo, d)) {
      if (!adj.has(a)) adj.set(a, []);
      if (!adj.has(b)) adj.set(b, []);
      adj.get(a).push(b); adj.get(b).push(a);
    }
    const done = new Set();
    for (const s of adj.keys()) {
      if (done.has(s)) continue;
      const side = [[s], []], q = [[s, 0]];
      done.add(s);
      while (q.length) {
        const [c, k] = q.shift();
        for (const n of adj.get(c)) if (!done.has(n)) { done.add(n); side[1 - k].push(n); q.push([n, 1 - k]); }
      }
      if (side[0].length + side[1].length < 4) continue;
      const all = [...side[0], ...side[1]];
      const base = { cells: side[0], cells2: side[1], digits: [d], units: [] };
      for (const k of [0, 1]) for (const [a, b] of combos(side[k], 2)) {
        if (!topo.sees[a * 81 + b]) continue;
        return { ...base, elim: side[k].map((i) => ({ i, d })),
          text: () => `Linking the cells where ${sym(d)} has two homes splits them into two sets, and one whole set must be true. ${names([a, b])} are in the same set but see each other, so that set is false.` };
      }
      const elim = [];
      for (let i = 0; i < 81; i++) {
        if (!(st.cand[i] & bit(d)) || all.includes(i)) continue;
        if (side[0].some((c) => topo.sees[i * 81 + c]) && side[1].some((c) => topo.sees[i * 81 + c])) elim.push({ i, d });
      }
      if (elim.length) return { ...base, elim,
        text: () => `Linking the cells where ${sym(d)} has two homes splits them into two sets, and one whole set must be true. ${names(elim.map((e) => e.i))} ${elim.length > 1 ? 'each see' : 'sees'} a cell from both sets, so ${sym(d)} can't go there.` };
    }
  }
}

/** Alternating inference chains, covering X-chains and XY-chains. Shortest wins. */
function chain(st, topo) {
  const { units, unitsOf, peers, sees } = topo;
  const has = (i, d) => st.cand[i] & bit(d);
  const strong = new Map();
  const nodes = [];
  for (let i = 0; i < 81; i++) for (const d of digitsOf(st.cand[i])) nodes.push(i * 10 + d);
  for (const n of nodes) {
    const i = (n / 10) | 0, d = n % 10, s = new Set();
    if (POP[st.cand[i]] === 2) s.add(i * 10 + digitsOf(st.cand[i] & ~bit(d))[0]);
    for (const ui of unitsOf[i]) {
      let other = -1, cnt = 0;
      for (const c of units[ui].cells) if (c !== i && has(c, d)) { other = c; cnt++; }
      if (cnt === 1) s.add(other * 10 + d);
    }
    strong.set(n, [...s]);
  }
  let best = null, bestLen = 99;
  for (const A of nodes) {
    if (!strong.get(A).length) continue;
    const ai = (A / 10) | 0, ad = A % 10;
    const on = new Map(), off = new Map([[A, -1]]);
    let frontier = [A];
    for (let len = 2; frontier.length && len < bestLen; len += 2) {
      const lit = [], next = [];
      for (const x of frontier) for (const y of strong.get(x)) if (!on.has(y)) { on.set(y, x); lit.push(y); }
      for (const y of lit) {
        const yi = (y / 10) | 0, yd = y % 10;
        let elim = [], put = null;
        if (y === A) put = { i: ai, d: ad };
        else if (len >= 4) {
          if (yi === ai) elim = digitsOf(st.cand[ai]).filter((d) => d !== ad && d !== yd).map((d) => ({ i: ai, d }));
          else if (yd === ad) elim = seenByAll(st, topo, [ai, yi], ad);
          else if (sees[ai * 81 + yi]) {
            if (has(ai, yd)) elim.push({ i: ai, d: yd });
            if (has(yi, ad)) elim.push({ i: yi, d: ad });
          }
        }
        if ((put || elim.length) && len < bestLen) {
          const path = [y];
          let cur = y, isOn = true;
          while (!(cur === A && !isOn)) {
            cur = isOn ? on.get(cur) : off.get(cur);
            isOn = !isOn;
            path.unshift(cur);
          }
          best = { path, elim, put };
          bestLen = len;
        }
      }
      if (bestLen <= len) break;
      for (const y of lit) {
        const yi = (y / 10) | 0, yd = y % 10;
        const weak = (w) => { if (!off.has(w)) { off.set(w, y); next.push(w); } };
        for (const d of digitsOf(st.cand[yi])) if (d !== yd) weak(yi * 10 + d);
        for (const p of peers[yi]) if (has(p, yd)) weak(p * 10 + yd);
      }
      frontier = next;
    }
  }
  if (!best) return;
  const links = best.path.map((n) => [(n / 10) | 0, n % 10]);
  const oneDigit = links.every(([, d]) => d === links[0][1]);
  const xy = links.every(([i], k) => k % 2 === 0 || links[k - 1][0] === i);
  const say = ([i, d], k) => `${cellName(i)} ${k % 2 ? 'is' : 'is not'} ${sym(d)}`;
  const [first, last] = [links[0], links[links.length - 1]];
  return {
    name: oneDigit ? 'X-chain' : xy ? 'XY-chain' : 'Alternating chain',
    place: best.put, elim: best.elim, links, units: [],
    cells: [...new Set(links.map((l) => l[0]))], digits: [...new Set(links.map((l) => l[1]))],
    text: () => `Suppose ${say(first, 0)}. Then ${links.slice(1).map((l, k) => say(l, k + 1)).join(', so ')}. ` +
      (best.put ? `That contradicts where we started, so ${cellName(best.put.i)} must be ${sym(best.put.d)}.`
        : `So either ${cellName(first[0])} is ${sym(first[1])} or ${cellName(last[0])} is ${sym(last[1])}, and anything that clashes with both can go.`),
  };
}

/** The first cell or unit that can no longer be filled, and any forced move. */
function pulse(t, topo) {
  let move = null;
  for (let c = 0; c < 81; c++) {
    if (t.vals[c]) continue;
    if (!t.cand[c]) return { bad: `${cellName(c)} has nothing left that fits`, badCells: [c] };
    if (!move && POP[t.cand[c]] === 1) move = [c, lowDigit(t.cand[c])];
  }
  for (const u of topo.units) {
    let once = 0, twice = 0, placed = 0;
    for (const c of u.cells) {
      if (t.vals[c]) placed |= bit(t.vals[c]);
      twice |= once & t.cand[c];
      once |= t.cand[c];
    }
    const missing = topo.all & ~(once | placed);
    if (missing) return { bad: `${u.name} has nowhere for ${sym(lowDigit(missing))}`, badCells: u.cells };
    if (!move && once & ~twice) {
      const hd = lowDigit(once & ~twice);
      move = [u.cells.find((c) => t.cand[c] & bit(hd)), hd];
    }
  }
  return { move };
}

/**
 * Puts d in cell i and follows what it forces until something breaks. With a
 * `help` level it also uses logic up to that level when forced moves run out.
 */
export function follow(st, topo, i, d, max = 60, help = 0) {
  const t = { vals: st.vals.slice(), cand: st.cand.slice() }, moves = [];
  let helped = false;
  place(t, topo, i, d);
  for (let n = 1; n < max;) {
    const { bad, badCells, move } = pulse(t, topo);
    if (bad) return { i, d, n, bad, badCells, moves, helped };
    if (move) { place(t, topo, ...move); moves.push(move); n++; continue; }
    const s = help && nextStep(t, topo, help);
    if (!s) return null;
    helped = true;
    applyStep(t, topo, s);
    if (s.place) { moves.push([s.place.i, s.place.d]); n++; }
  }
  return null;
}

/** Assume a candidate, follow forced singles, and look for a contradiction. */
function contradiction(st, topo) {
  let best = null;
  for (let i = 0; i < 81; i++) for (const d of digitsOf(st.cand[i])) best = follow(st, topo, i, d, best ? best.n : 60) || best;
  if (!best) return;
  const { i, d, n, bad, badCells, moves } = best;
  return { elim: [{ i, d }], cells: [i], digits: [d], units: [], trail: { moves, bad, badCells },
    text: () => `Try ${sym(d)} in ${cellName(i)} and follow the forced moves. After ${n} of them, ${bad}. So ${cellName(i)} can't be ${sym(d)}.` };
}

// Ordered easiest first. `level` decides difficulty.
export const TECHNIQUES = [
  { key: 'fullHouse', name: 'Last gap', level: 1, find: fullHouse },
  { key: 'hiddenSingleBox', name: 'Hidden single', level: 1, find: hiddenSingle('box') },
  { key: 'hiddenSingle', name: 'Hidden single', level: 1, find: hiddenSingle('line') },
  CAGE_TECHNIQUES.last,
  ...LINE_TECHNIQUES.last,
  { key: 'nakedSingle', name: 'Naked single', level: 1, find: nakedSingle },
  ...CAGE_TECHNIQUES.pairs,
  ...LINE_TECHNIQUES.pairs,
  { key: 'pointing', name: 'Pointing', level: 2, find: locked(true) },
  { key: 'claiming', name: 'Claiming', level: 2, find: locked(false) },
  { key: 'nakedPair', name: 'Naked pair', level: 2, find: nakedSubset(2) },
  ...CAGE_TECHNIQUES.wide,
  ...LINE_TECHNIQUES.wide,
  { key: 'hiddenPair', name: 'Hidden pair', level: 3, find: hiddenSubset(2) },
  { key: 'nakedTriple', name: 'Naked triple', level: 3, find: nakedSubset(3) },
  { key: 'hiddenTriple', name: 'Hidden triple', level: 3, find: hiddenSubset(3) },
  { key: 'nakedQuad', name: 'Naked quad', level: 3, find: nakedSubset(4) },
  { key: 'hiddenQuad', name: 'Hidden quad', level: 3, find: hiddenSubset(4) },
  CAGE_TECHNIQUES.far,
  ...LINE_TECHNIQUES.far,
  { key: 'xWing', name: 'X-wing', level: 4, find: fish(2) },
  { key: 'turbot', name: 'Skyscraper and kite', level: 4, find: turbot },
  { key: 'xyWing', name: 'XY-wing', level: 4, find: xyWing },
  { key: 'uniqueRectangle', name: 'Unique rectangle', level: 4, find: uniqueRectangle },
  { key: 'xyzWing', name: 'XYZ-wing', level: 4, find: xyzWing },
  { key: 'wWing', name: 'W-wing', level: 4, find: wWing },
  { key: 'swordfish', name: 'Swordfish', level: 4, find: fish(3) },
  { key: 'colouring', name: 'Simple colouring', level: 4, find: colouring },
  { key: 'bug', name: 'BUG+1', level: 4, find: bugPlusOne },
  { key: 'jellyfish', name: 'Jellyfish', level: 5, find: fish(4) },
  { key: 'chain', name: 'Chain', level: 5, find: chain },
  { key: 'contradiction', name: 'Contradiction', level: 6, find: contradiction },
];

/** Tries one technique. */
export function stepFor(st, topo, t) {
  const s = t.find(st, topo);
  return s ? { place: null, digits: [], text: s.say && (() => s.say.join(' ')), ...s, key: t.key, name: s.name || t.name, level: t.level } : null;
}

/** The easiest logical move available, or null if none of the techniques bite. */
export function nextStep(st, topo, maxLevel = 6) {
  for (const t of TECHNIQUES) {
    if (t.level > maxLevel) break;
    const s = stepFor(st, topo, t);
    if (s) return s;
  }
  return null;
}

/** Solves by logic alone. Returns null if it gets stuck at or below maxLevel. */
export function grade(grid, topo, maxLevel = 6) {
  const st = makeState(grid, topo), techs = {};
  let left = 0, level = 1;
  // The solution comes along too: logic that finishes proves it's the only one.

  for (let i = 0; i < 81; i++) if (!st.vals[i]) left++;
  while (left) {
    const s = nextStep(st, topo, maxLevel);
    if (!s) return null;
    applyStep(st, topo, s);
    if (s.place) left--;
    techs[s.key] = (techs[s.key] || 0) + 1;
    level = Math.max(level, s.level);
  }
  return { level, techs, solution: Array.from(st.vals) };
}

// --------------------------------------------------------------- generator

function dig(solution, topo, minClues, rng) {
  const g = solution.slice(), size = topo.cells.length, half = size >> 1;
  let clues = size;
  // Rotationally symmetric, like printed puzzles.
  for (const k of shuffle(Array.from({ length: half + (size & 1) }, (_, x) => x), rng)) {
    const pair = [...new Set([topo.cells[k], topo.cells[size - 1 - k]])];
    if (clues - pair.length < minClues) continue;
    const keep = pair.map((c) => g[c]);
    pair.forEach((c) => (g[c] = 0));
    if (solve(g, topo, 2).count === 1) clues -= pair.length;
    else pair.forEach((c, x) => (g[c] = keep[x]));
  }
  return g;
}

/** Deterministic for a given seed, so a daily puzzle is the same everywhere. */
export function generate({ variant = 'classic', diff = 'easy', seed = `${Date.now()}${Math.random()}`, attempts = 3000 }) {
  if (variant === 'killer') return generateKiller({ diff, seed });
  if (LINED[variant]) return generateLines({ variant, diff, seed });
  const topo = topology(variant), rng = makeRng(seed), want = levelById(diff), clues = VARIANTS.find((v) => v.id === variant).clues?.[diff] ?? want.clues;
  let fallback = null;
  for (let n = 1; n <= attempts; n++) {
    const { solution } = solve(topo.blank, topo, 1, rng);
    const given = dig(solution, topo, clues, rng);
    const g = grade(given, topo, want.level);
    if (!g) continue;
    const out = { variant, diff, given: given.join(''), solution: solution.join(''), techs: g.techs, level: g.level, attempts: n };
    if (g.level === want.level) return out;
    if (!fallback || g.level > fallback.level) fallback = out;
  }
  return fallback;
}

// Cage sizes to draw from, numbers shown at the start, and spares for when the
// logic runs dry. No uniqueness search is needed, because grading proves it.
const KILLER = {
  beginner: { sizes: [2, 2, 3], show: 26, spare: 10 }, easy: { sizes: [2, 2, 3, 3], show: 14, spare: 12 },
  medium: { sizes: [2, 2, 3, 3], show: 0, spare: 8 }, hard: { sizes: [2, 3, 3, 4], show: 0, spare: 4 },
  expert: { sizes: [2, 3, 3, 4], show: 0, spare: 3 }, nightmare: { sizes: [3, 3, 4, 4], show: 0, spare: 2 },
};
export function generateKiller({ diff = 'easy', seed = `${Date.now()}${Math.random()}`, attempts = 600 }) {
  const plain = topology('classic'), rng = makeRng(seed), want = levelById(diff), cfg = KILLER[diff];
  let fallback = null;
  for (let n = 1; n <= attempts; n++) {
    const { solution } = solve(plain.blank, plain, 1, rng), cages = makeCages(solution, rng, cfg.sizes), topo = topology('killer', cages);
    const given = new Array(81).fill(0), hidden = shuffle([...plain.cells], rng);
    for (let k = 0; k < cfg.show; k++) { const i = hidden.pop(); given[i] = solution[i]; }
    const st = makeState(given, topo);
    let spare = cfg.spare, ok = true;
    while (st.vals.includes(0)) {
      const s = nextStep(st, topo, want.level);
      if (s) { applyStep(st, topo, s); continue; }
      const i = spare-- > 0 ? hidden.find((c) => !st.vals[c]) : null;
      if (i == null) { ok = false; break; }
      given[i] = solution[i];
      place(st, topo, i, solution[i]);
    }
    const g = ok && grade(given, topo, want.level);
    if (!g) continue;
    const out = { variant: 'killer', diff, given: given.join(''), solution: solution.join(''), cages, techs: g.techs, level: g.level, attempts: n };
    if (g.level === want.level) return out;
    if (!fallback || g.level > fallback.level) fallback = out;
  }
  return fallback;
}

// How many lines, how long, the numbers shown at the start, and spares for when
// the logic runs dry. From Medium up, numbers that turn out not to be needed go.
const LINED = {
  thermo: {
    beginner: { count: 6, sizes: [3, 4, 5], show: 26, spare: 12 }, easy: { count: 8, sizes: [3, 4, 5], show: 16, spare: 12 },
    medium: { count: 9, sizes: [3, 4, 5], show: 6, spare: 14, trim: true }, hard: { count: 9, sizes: [3, 4, 5, 6], show: 4, spare: 12, trim: true }, expert: { count: 9, sizes: [3, 4, 5, 6], show: 4, spare: 12, trim: true },
  },
  arrow: {
    beginner: { count: 7, sizes: [2, 2, 3], show: 26, spare: 12 }, easy: { count: 9, sizes: [2, 2, 3], show: 16, spare: 12 },
    medium: { count: 10, sizes: [2, 2, 3], show: 6, spare: 14, trim: true }, hard: { count: 10, sizes: [2, 3, 3], show: 4, spare: 12, trim: true }, expert: { count: 10, sizes: [2, 3, 3], show: 4, spare: 12, trim: true },
  },
};
/** Thermo and Arrow. Grading proves there's one answer, and a plain solve proves the lines are needed. */
export function generateLines({ variant = 'thermo', diff = 'easy', seed = `${Date.now()}${Math.random()}`, attempts = 2000 }) {
  const plain = topology('classic'), rng = makeRng(seed), want = levelById(diff), cfg = LINED[variant][diff];
  let fallback = null;
  for (let n = 1; n <= attempts; n++) {
    const { solution } = solve(plain.blank, plain, 1, rng), lines = makeLines(variant, solution, rng, cfg.count, cfg.sizes), topo = topology(variant, null, lines);
    const given = new Array(81).fill(0), hidden = shuffle([...plain.cells], rng);
    for (let k = 0; k < cfg.show; k++) { const i = hidden.pop(); given[i] = solution[i]; }
    const st = makeState(given, topo);
    let spare = cfg.spare, ok = true;
    while (st.vals.includes(0)) {
      const s = nextStep(st, topo, want.level);
      if (s) { applyStep(st, topo, s); continue; }
      const i = spare-- > 0 ? hidden.find((c) => !st.vals[c]) : null;
      if (i == null) { ok = false; break; }
      given[i] = solution[i];
      place(st, topo, i, solution[i]);
    }
    let g = ok && grade(given, topo, want.level);
    if (!g) continue;
    if (cfg.trim) for (const i of shuffle(plain.cells.filter((c) => given[c]), rng)) {
      given[i] = 0;
      const less = grade(given, topo, want.level);
      if (less) g = less; else given[i] = solution[i];
    }
    const helped = TECHNIQUES.some((t) => t.line && g.techs[t.key]);
    if (!helped || solve(given, plain, 2).count < 2) continue;
    const out = { variant, diff, given: given.join(''), solution: solution.join(''), lines, techs: g.techs, level: g.level, attempts: n };
    if (g.level === want.level) return out;
    if (!fallback || g.level > fallback.level) fallback = out;
  }
  return fallback;
}

/** Finds a puzzle that needs one technique and winds it forward to that moment. */
export function generatePractice({ key, seed = `${Date.now()}${Math.random()}`, attempts = 1500 }) {
  const rng = makeRng(seed), want = TECHNIQUES.find((t) => t.key === key), diff = want.line && want.level === 1 ? 'easy' : want.killer && want.level === 1 ? 'medium' : LEVELS.find((l) => l.level === want.level).id, cap = levelById(diff).level;
  for (let n = 1; n <= attempts; n++) {
    let topo = topology('classic'), given, solution, cages, lines;
    if (want.line) {
      const p = generateLines({ variant: want.line, diff, seed: rng() });
      lines = p.lines; topo = topology(want.line, null, lines);
      given = [...p.given].map(Number); solution = [...p.solution].map(Number);
    } else if (want.killer) {
      const p = generateKiller({ diff, seed: rng() });
      cages = p.cages; topo = topology('killer', cages);
      given = [...p.given].map(Number); solution = [...p.solution].map(Number);
    } else {
      ({ solution } = solve(topo.blank, topo, 1, rng));
      given = dig(solution, topo, want.level === 1 ? 34 : 22, rng);
    }
    const st = makeState(given, topo), removed = new Uint16Array(81);
    for (;;) {
      const s = nextStep(st, topo, cap);
      if (!s) break;
      if (s.key === key) {
        return { variant: topo.variant, diff, given: given.join(''), solution: solution.join(''), cages, lines,
          values: Array.from(st.vals), removed: Array.from(removed), practice: key };
      }
      applyStep(st, topo, s);
      for (const e of s.elim) removed[e.i] |= bit(e.d);
    }
  }
  return null;
}

/** Checks a puzzle someone typed in or was sent. */
export function inspect(grid, variant = 'classic', cages = null, lines = null) {
  const topo = topology(variant, cages, lines);
  const name = (level, clues) => (level === 1 ? (clues >= 42 ? 'beginner' : 'easy') : LEVELS.find((l) => l.level === level).id);
  if (cages) {
    const g = grade(grid, topo);
    return g ? { ok: true, solution: g.solution, diff: name(g.level, 0), level: g.level } : { ok: false, why: 'none' };
  }
  if (lines) {
    // A link can say anything, so there's a limit to how long this looks.
    const { count, solution, gaveUp } = solveLines(grid, topo);
    if (count !== 1 || gaveUp) return { ok: false, why: count > 1 ? 'many' : 'none' };
    const g = grade(grid, topo), level = g ? g.level : 6;
    return { ok: true, solution, diff: name(level, topo.cells.filter((c) => grid[c]).length + 16), level };
  }
  const clues = topo.cells.filter((c) => grid[c]).length;
  if (clues < (topo.n === 6 ? 6 : 12)) return { ok: false, why: 'few' };
  const { count, solution } = solve(grid, topo, 2);
  if (count !== 1) return { ok: false, why: count ? 'many' : 'none' };
  const g = grade(grid, topo), level = g ? g.level : 6;
  return { ok: true, solution, diff: name(level, topo.n === 6 && clues >= 19 ? 42 : clues), level };
}
