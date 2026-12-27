// Killer sudoku: cages that add up to a total, with no number repeated inside.
import { ALL, POP, bit, digitsOf, lowDigit, list, rowOf, colOf } from './bits.js';

// COMBOS[k][sum] holds every set of k different digits with that sum.
export const COMBOS = Array.from({ length: 10 }, () => Array.from({ length: 46 }, () => []));
for (let m = 0; m < 512; m++) COMBOS[POP[m]][digitsOf(m).reduce((a, d) => a + d, 0)].push(m);

const memo = new Int16Array(512 * 10 * 46).fill(-1);
/** Digits that appear in some way of making `sum` from `k` digits outside `used`. */
export function fits(k, sum, used = 0) {
  if (k < 1 || sum < 1 || sum > 45) return 0;
  const at = (used * 10 + k) * 46 + sum;
  if (memo[at] >= 0) return memo[at];
  let m = 0;
  for (const c of COMBOS[k][sum]) if (!(c & used)) m |= c;
  return (memo[at] = m);
}

/** What a cage still needs, given the numbers already in it. */
export function cageState(cage, vals) {
  let sum = cage.sum, used = 0;
  const open = [];
  for (const c of cage.cells) if (vals[c]) { sum -= vals[c]; used |= bit(vals[c]); } else open.push(c);
  return { sum, used, open };
}
export const comboText = (k, sum, used = 0) => COMBOS[k][sum]?.filter((c) => !(c & used)).map((c) => digitsOf(c).join(k > 1 ? '+' : '')) || [];

/** Limits a cage's open cells to digits that can still make the total. */
export function pruneCage(cage, vals, cand) {
  const { sum, used, open } = cageState(cage, vals);
  if (!open.length) return;
  const m = fits(open.length, sum, used);
  for (const c of open) cand[c] &= m;
}

// -------------------------------------------------------------- techniques

function cageLast(st, topo) {
  for (const cage of topo.cages || []) {
    const { sum, open, used } = cageState(cage, st.vals);
    if (open.length !== 1 || sum < 1 || sum > 9 || !(st.cand[open[0]] & bit(sum))) continue;
    const i = open[0], inside = digitsOf(used);
    return { place: { i, d: sum }, elim: [], cells: [i], units: [], cage,
      say: cage.cells.length === 1 ? [`This cage is a single cell, so its total is the answer.`]
        : [`This cage adds up to ${cage.sum}.`, `It already has ${list(inside)}, which makes ${cage.sum - sum}.`, `The last cell has to be ${sum}.`] };
  }
}

/** Every digit each open cell can take across all ways of filling the cage. */
function reach(cells, sum, used, cand) {
  const got = new Map(cells.map((c) => [c, 0])), sets = [];
  const order = [...cells].sort((a, b) => POP[cand[a]] - POP[cand[b]]), pick = [];
  for (const combo of COMBOS[cells.length]?.[sum] || []) {
    if (combo & used) continue;
    let any = false;
    const rec = (k, left) => {
      if (k === order.length) { any = true; order.forEach((c, n) => got.set(c, got.get(c) | pick[n])); return; }
      for (let m = left & cand[order[k]]; m; m &= m - 1) { pick[k] = m & -m; rec(k + 1, left & ~pick[k]); }
    };
    rec(0, combo);
    if (any) sets.push(combo);
  }
  return { got, sets };
}
const setText = (sets) => (sets.length > 4 ? '' : list(sets.map((m) => digitsOf(m).join('+')), 'or'));

function cageCombo(st, topo) {
  for (const cage of topo.cages || []) {
    const { sum, used, open } = cageState(cage, st.vals);
    if (open.length < 2) continue;
    const { got, sets } = reach(open, sum, used, st.cand), elim = [];
    for (const c of open) for (const d of digitsOf(st.cand[c] & ~got.get(c))) elim.push({ i: c, d });
    if (!elim.length || !sets.length) continue;
    const gone = [...new Set(elim.map((e) => e.d))].sort(), ways = setText(sets);
    return { elim, cells: open, digits: [], units: [], cage,
      say: [`${open.length === cage.cells.length ? 'This cage has to make' : 'The rest of this cage has to make'} ${sum} from ${open.length} cells.`,
        ways ? `With what’s still possible in them, only ${ways} works. So ${list(gone)} can come out where marked.` : `Try each number and see if the others can make up the rest. ${list(gone)} can’t work where marked.`] };
  }
}

function cageLocked(st, topo) {
  for (const cage of topo.cages || []) {
    const { sum, used, open } = cageState(cage, st.vals);
    if (open.length < 2) continue;
    const { sets } = reach(open, sum, used, st.cand);
    if (!sets.length) continue;
    for (const d of digitsOf(sets.reduce((a, b) => a & b))) {
      const homes = open.filter((c) => st.cand[c] & bit(d)), elim = [];
      if (!homes.length) continue;
      for (const p of topo.peers[homes[0]]) {
        if (st.cand[p] & bit(d) && !cage.cells.includes(p) && homes.every((c) => topo.sees[p * 81 + c])) elim.push({ i: p, d });
      }
      if (elim.length) return { elim, cells: homes, digits: [d], units: [], cage,
        say: [`Every way of making ${sum} in the rest of this cage uses ${d}.`, `So one of these cells is ${d}, and any cell that sees all of them can’t be.`] };
    }
  }
}

function houseGroups(topo, size) {
  const at = `_g${size}`;
  if (topo[at]) return topo[at];
  const out = [], n = topo.n;
  for (const base of size === 1 ? [0, n, 2 * n] : [0, n]) for (let k = 0; k + size <= n; k++) {
    out.push(Array.from({ length: size }, (_, j) => base + k + j));
  }
  return (topo[at] = out.map((units) => ({ units, cells: new Set(units.flatMap((u) => topo.units[u].cells)) })));
}

const groupName = (topo, units) => (units.length === 1 ? topo.units[units[0]].name.replace(/^./, (c) => c.toUpperCase())
  : `${topo.units[units[0]].type === 'row' ? 'Rows' : 'Columns'} ${units[0] % topo.n + 1} ${units.length === 2 ? 'and' : 'to'} ${units[units.length - 1] % topo.n + 1}`);

/** A row, column or box adds up to 45, so what the cages don't cover is known. */
const rule45 = (sizes, cellsLeft) => (st, topo) => {
  if (!topo.cages) return;
  for (const size of sizes) for (const { units, cells } of houseGroups(topo, size)) {
    const total = 45 * size, inside = [], across = [];
    for (const c of topo.cages) {
      const n = c.cells.filter((x) => cells.has(x)).length;
      if (n === c.cells.length) inside.push(c); else if (n) across.push(c);
    }
    const covered = new Set(inside.flatMap((c) => c.cells)), sumIn = inside.reduce((a, c) => a + c.sum, 0);
    const upper = groupName(topo, units), adds = size === 1 ? 'adds' : 'add';
    // Innies: cells of the house whose cage pokes out.
    const innies = [...cells].filter((c) => !covered.has(c)), openIn = innies.filter((c) => !st.vals[c]);
    const knownIn = innies.reduce((a, c) => a + st.vals[c], 0), needIn = total - sumIn - knownIn;
    if (openIn.length === cellsLeft && inside.length) {
      const say = [`${upper} ${adds} up to ${total}.`, `The cages that sit completely inside add up to ${sumIn}${knownIn ? `, and the filled cells outside them add ${knownIn}` : ''}.`];
      if (cellsLeft === 1) {
        if (needIn >= 1 && needIn <= 9 && st.cand[openIn[0]] & bit(needIn)) return { place: { i: openIn[0], d: needIn }, elim: [], cells: openIn, units, inside,
          say: [...say, `That leaves ${needIn} for this cell.`] };
      } else {
        const { got, sets } = reach(openIn, needIn, 0, st.cand), elim = [];
        for (const c of openIn) for (const d of digitsOf(st.cand[c] & ~got.get(c))) elim.push({ i: c, d });
        const ways = setText(sets);
        if (elim.length && sets.length) return { elim, cells: openIn, digits: [], units, inside,
          say: [...say, `That leaves ${needIn} for these ${openIn.length} cells${ways ? `, which has to be ${ways}` : ''}. Anything that can’t make it comes out.`] };
      }
    }
    // Outies: cells of poking-out cages that lie beyond the house.
    if (cellsLeft === 1 && across.length) {
      const out = across.flatMap((c) => c.cells.filter((x) => !cells.has(x))), open = out.filter((c) => !st.vals[c]);
      const sumAll = sumIn + across.reduce((a, c) => a + c.sum, 0), known = out.reduce((a, c) => a + st.vals[c], 0), need = sumAll - total - known;
      if (open.length === 1 && need >= 1 && need <= 9 && st.cand[open[0]] & bit(need)) return { place: { i: open[0], d: need }, elim: [], cells: open, units, inside: [...inside, ...across],
        say: [`${upper} ${adds} up to ${total}.`, `All the cages touching ${size === 1 ? 'it' : 'them'} add up to ${sumAll}.`,
          `The extra ${sumAll - total} is what spills outside${known ? `. ${known} of it is filled in` : ''}, so this cell is ${need}.`] };
    }
  }
};

/** Like reach(), but numbers may repeat in cells that don't see each other. */
function reachApart(cells, sum, st, topo) {
  const got = new Map(cells.map((c) => [c, 0])), pick = [];
  const rec = (k, left) => {
    if (k === cells.length) { if (!left) cells.forEach((c, n) => got.set(c, got.get(c) | bit(pick[n]))); return; }
    for (const d of digitsOf(st.cand[cells[k]])) {
      if (d > left || cells.some((c, n) => n < k && pick[n] === d && topo.sees[c * 81 + cells[k]])) continue;
      pick[k] = d; rec(k + 1, left - d);
    }
  };
  rec(0, sum);
  return got;
}

/** The rule of 45 when it leaves two or three cells with a known total. */
function rule45Far(st, topo) {
  if (!topo.cages) return;
  for (const count of [2, 3]) for (const size of [1, 2, 3, 4]) for (const { units, cells } of houseGroups(topo, size)) {
    const total = 45 * size, inside = [], across = [];
    for (const c of topo.cages) {
      const n = c.cells.filter((x) => cells.has(x)).length;
      if (n === c.cells.length) inside.push(c); else if (n) across.push(c);
    }
    const sum = (cs) => cs.reduce((a, c) => a + c.sum, 0), name = groupName(topo, units), adds = size === 1 ? 'adds' : 'add';
    const spill = across.flatMap((c) => c.cells.filter((x) => !cells.has(x))), poke = across.flatMap((c) => c.cells.filter((x) => cells.has(x)));
    for (const [side, need, say] of [
      [poke, total - sum(inside), `The cages completely inside add up to ${sum(inside)}.`],
      [spill, sum(inside) + sum(across) - total, `All the cages touching ${size === 1 ? 'it' : 'them'} add up to ${sum(inside) + sum(across)}, and the extra spills outside.`],
    ]) {
      const open = side.filter((c) => !st.vals[c]), known = side.reduce((a, c) => a + st.vals[c], 0);
      if (open.length !== count || (side === poke && !inside.length)) continue;
      const got = reachApart(open, need - known, st, topo), elim = [];
      if (![...got.values()].every(Boolean)) continue;
      for (const c of open) for (const d of digitsOf(st.cand[c] & ~got.get(c))) elim.push({ i: c, d });
      if (elim.length) return { elim, cells: open, digits: [], units, inside: side === poke ? inside : [...inside, ...across],
        say: [`${name} ${adds} up to ${total}.`, say, `So these ${count} cells must make ${need - known} between them. Anything that can’t comes out.`] };
    }
  }
}

export const CAGE_TECHNIQUES = {
  last: { key: 'cageLast', name: 'Last in the cage', level: 1, killer: true, find: cageLast },
  pairs: [
    { key: 'rule45', name: 'Rule of 45', level: 2, killer: true, find: rule45([1], 1) },
    { key: 'cageCombo', name: 'Cage totals', level: 2, killer: true, find: cageCombo },
  ],
  wide: [
    { key: 'rule45Wide', name: 'Rule of 45, wider', level: 3, killer: true, find: rule45([2, 3], 1) },
    { key: 'innies', name: 'Innies', level: 3, killer: true, find: (st, topo) => rule45([1], 2)(st, topo) || rule45([1], 3)(st, topo) },
    { key: 'cageLocked', name: 'Locked in a cage', level: 3, killer: true, find: cageLocked },
  ],
  far: { key: 'rule45Far', name: 'Innies and outies', level: 4, killer: true, find: rule45Far },
};

// ---------------------------------------------------------------- building

/** Splits a solved grid into connected cages with no repeated digit. */
export function makeCages(solution, rng, sizes) {
  const cageOf = new Int8Array(81).fill(-1), cages = [];
  const near = (i) => [i >= 9 ? i - 9 : -1, i < 72 ? i + 9 : -1, i % 9 ? i - 1 : -1, i % 9 < 8 ? i + 1 : -1].filter((x) => x >= 0);
  const has = (k, d) => cages[k].some((c) => solution[c] === d);
  const order = Array.from({ length: 81 }, (_, i) => i);
  for (let i = 80; i > 0; i--) { const j = (rng() * (i + 1)) | 0; [order[i], order[j]] = [order[j], order[i]]; }
  // Tightest spots first, so few cells end up stranded.
  for (let n = 0; n < 81; n++) {
    let start = -1, room = 9;
    for (const i of order) if (cageOf[i] < 0) { const f = near(i).filter((x) => cageOf[x] < 0).length; if (f < room) { room = f; start = i; } }
    if (start < 0) break;
    const k = cages.length, want = sizes[(rng() * sizes.length) | 0];
    cages.push([start]); cageOf[start] = k;
    while (cages[k].length < want) {
      const edge = [...new Set(cages[k].flatMap(near))].filter((x) => cageOf[x] < 0 && !has(k, solution[x]));
      if (!edge.length) break;
      const x = edge[(rng() * edge.length) | 0];
      cages[k].push(x); cageOf[x] = k;
    }
  }
  // A lone cell gives its number away, so join it to a neighbour if one will have it.
  for (let k = 0; k < cages.length; k++) {
    if (cages[k].length !== 1) continue;
    const i = cages[k][0], host = near(i).map((x) => cageOf[x]).filter((h) => h !== k && cages[h].length < 5 && !has(h, solution[i])).sort((a, b) => cages[a].length - cages[b].length)[0];
    if (host == null) continue;
    cages[host].push(i); cageOf[i] = host; cages[k] = [];
  }
  return cages.filter((c) => c.length).map((cells) => ({ cells: cells.sort((a, b) => a - b), sum: cells.reduce((a, c) => a + solution[c], 0) }));
}

const CODE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_~!$';
/** Packs cages into a link: one letter per cell, then the totals. */
export function packCages(cages) {
  const map = new Array(81);
  cages.forEach((c, k) => c.cells.forEach((i) => (map[i] = CODE[k])));
  return `${map.join('')}.${cages.map((c) => c.sum).join('.')}`;
}
export function unpackCages(text) {
  const [map, ...sums] = String(text || '').split('.');
  if (map.length !== 81 || sums.length > CODE.length) return null;
  const cages = sums.map((s) => ({ cells: [], sum: +s }));
  for (let i = 0; i < 81; i++) { const c = cages[CODE.indexOf(map[i])]; if (!c) return null; c.cells.push(i); }
  return cages.every((c) => c.cells.length && c.cells.length <= 9 && Number.isInteger(c.sum) && fits(c.cells.length, c.sum)) ? cages : null;
}
export { ALL, rowOf, colOf, lowDigit };
