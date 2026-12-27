// Turns a logical step into scenes that show, one idea at a time, how it works.
// Pure data: app.js draws the scenes, and tests can check them without a page.
import { ALL, bit, digitsOf } from './engine.js';

const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const upper = (s) => s[0].toUpperCase() + s.slice(1);
const sentences = (s) => s.match(/[^.]+\./g).map((x) => upper(x.trim()));

/**
 * Scene fields, all optional except `say`:
 *   tint     cells of the unit in question     focus, focus2  cells in the pattern
 *   src      numbers doing the blocking         blocked        cells they rule out
 *   beams    [{ unit, at } | { from, to }]      fresh          how many beams are new
 *   notes    { cell: mask } to show             key, struck    { cell: mask } within them
 *   links    how many chain nodes to draw       now            cell being talked about
 *   ghosts   [[cell, digit]]                    bad            cells that break
 */
export function explain(step, vals, cand, topo) {
  const { units, unitsOf, sees } = topo;
  const scenes = [];
  let cur = {};
  const scene = (say, patch = {}) => {
    const old = patch.beams ? cur.beams || [] : [];
    cur = { ...cur, fresh: 0, now: null, ...patch };
    if (patch.beams) cur.fresh = patch.beams.filter((b) => !old.includes(b)).length;
    scenes.push({ ...cur, say });
  };
  const masks = (cells, f) => Object.fromEntries(cells.map((c) => [c, f(c)]));
  const { key, place } = step;

  if (key === 'fullHouse') {
    const u = units[step.units[0]];
    scene(`Look at ${u.name}. It has one gap left.`, { tint: u.cells, beams: [{ unit: step.units[0], at: place.i }] });
    scene(`The only number missing is ${place.d}.`, { ghosts: [[place.i, place.d]], focus: [place.i] });
    return scenes;
  }

  if (key === 'hiddenSingleBox' || key === 'hiddenSingle') {
    const { i: target, d } = place, u = units[step.units[0]];
    let left = u.cells.filter((c) => !vals[c] && c !== target);
    scene(`Where can ${d} go in ${u.name}?`, { tint: u.cells });
    let beams = [], src = [], blocked = [];
    // Fewest lines that explain every blocked cell, biggest first.
    while (left.length) {
      let best = null;
      for (let s = 0; s < 81; s++) if (vals[s] === d) for (const ui of unitsOf[s]) {
        const hit = left.filter((c) => units[ui].cells.includes(c));
        if (hit.length && (!best || hit.length > best.hit.length)) best = { s, ui, hit };
      }
      if (!best) break;
      const { s, ui, hit } = best;
      const lead = beams.length ? 'There’s another' : 'There’s already a';
      beams = [...beams, { unit: ui, at: s }]; src = [...src, s]; blocked = [...blocked, ...hit];
      left = left.filter((c) => !hit.includes(c));
      scene(`${beams.length > 1 ? lead : d === 8 ? 'There’s already an' : lead} ${d} in ${units[ui].name}. That rules out ${hit.length === 1 ? 'one cell' : `${hit.length} cells`}.`, { beams, src, blocked });
    }
    if (left.length) scene(`${d} was crossed off ${left.length === 1 ? 'this cell' : 'these cells'} earlier.`, { blocked: [...blocked, ...left] });
    scene(`One cell is left, so that’s where the ${d} goes.`, { focus: [target], ghosts: [[target, d]] });
    return scenes;
  }

  if (key === 'nakedSingle') {
    const { i, d } = place;
    let gone = 0;
    scene('What can go in this cell? Start with all nine.', { focus: [i], notes: { [i]: ALL } });
    const pool = [...unitsOf[i]];
    while (pool.length) {
      const fresh = (ui) => units[ui].cells.filter((c) => vals[c] && !(gone & bit(vals[c])));
      pool.sort((a, b) => fresh(b).length - fresh(a).length);
      const ui = pool.shift(), src = fresh(ui);
      if (!src.length) break;
      src.forEach((c) => (gone |= bit(vals[c])));
      scene(`${upper(units[ui].name)} already has ${list(src.map((c) => vals[c]).sort())}.`, { beams: [{ unit: ui, at: i }], src, struck: { [i]: gone } });
    }
    const rest = ALL & ~gone & ~bit(d);
    if (rest) scene(`${list(digitsOf(rest))} ${digitsOf(rest).length === 1 ? 'was' : 'were'} crossed off earlier.`, { beams: [], src: [], struck: { [i]: gone | rest } });
    scene(`Only ${d} is left.`, { beams: [], src: [], notes: {}, struck: {}, ghosts: [[i, d]] });
    return scenes;
  }

  if (!key) {
    scene(step.text(), { focus: step.cells, ghosts: place ? [[place.i, place.d]] : [] });
    return scenes;
  }

  // Everything below works with possibles rather than placed numbers.
  const cut = {};
  for (const e of step.elim) cut[e.i] = (cut[e.i] || 0) | bit(e.d);
  const cutCells = Object.keys(cut).map(Number);
  const all = [...step.cells, ...(step.cells2 || [])];
  const notes = masks([...new Set([...all, ...cutCells])], (c) => cand[c]);
  const digits = step.digits.reduce((m, d) => m | bit(d), 0);
  const own = masks(all, () => digits);
  const say = sentences(step.text());
  const end = { struck: cut, ...(place ? { ghosts: [[place.i, place.d]] } : {}) };
  const beam = (ui, at) => ({ unit: ui, at: at ?? step.cells.find((c) => units[ui].cells.includes(c)) });
  const rays = (from) => step.elim.flatMap((e) => from.filter((c) => c !== e.i && sees[c * 81 + e.i]).map((c) => ({ from: c, to: e.i })));

  if (key === 'chain') {
    const L = step.links, name = (i) => `R${((i / 9) | 0) + 1}C${(i % 9) + 1}`;
    L.forEach(([i, d], k) => scene(k ? `Then ${name(i)} ${k % 2 ? 'must be' : 'can’t be'} ${d}.` : `Suppose ${name(i)} isn’t ${d}.`,
      { links: k + 1, focus: [...new Set(L.slice(0, k + 1).map((l) => l[0]))], notes: masks(L.slice(0, k + 1).map((l) => l[0]), (c) => cand[c]), now: i }));
    scene(say[say.length - 1], { ...end, notes });
    return scenes;
  }

  if (key === 'contradiction') {
    const { i, d } = step.elim[0], { moves, badCells, bad } = step.trail;
    scene(`Suppose this cell is ${d}.`, { focus: [i], ghosts: [[i, d]] });
    if (moves.length) scene(moves.length === 1 ? 'That forces one more number.' : `That forces ${moves.length} more numbers, one after another.`, { ghosts: [[i, d], ...moves] });
    scene(`Now ${bad}.`, { bad: badCells });
    scene(`It can’t work, so ${d} comes out of this cell.`, { bad: [], ghosts: [], notes, struck: cut });
    return scenes;
  }

  const show = { focus: step.cells, focus2: step.cells2, notes, key: own };
  const plans = {
    locked: () => [{ ...show, tint: units[step.units[0]].cells }, { ...end, beams: [beam(step.units[1])] }],
    naked: () => {
      const shared = units.map((_, ui) => ui).filter((ui) => step.cells.filter((c) => units[ui].cells.includes(c)).length > 1 && cutCells.some((c) => units[ui].cells.includes(c)));
      return [{ ...show, tint: units[step.units[0]].cells }, { ...end, beams: shared.map((ui) => beam(ui)) }];
    },
    hidden: () => [{ ...show, tint: units[step.units[0]].cells }, end],
    fish: () => {
      const n = step.units.length / 2, base = step.units.slice(0, n).map((ui) => beam(ui));
      return [{ ...show, beams: base }, { ...end, beams: step.units.slice(n).map((ui) => beam(ui)) }];
    },
    turbot: () => [{ ...show, links: 2, pair: true }, { links: 4 }, { ...end, beams: rays([step.cells[0], step.cells[3]]) }],
    wWing: () => [{ ...show, focus: [step.cells[0], step.cells[3]] }, { focus: step.cells, links: 4 }, { ...end, beams: rays([step.cells[0], step.cells[3]]) }],
    xyWing: () => {
      const [p, a, b] = step.cells, one = { from: p, to: a }, two = { from: p, to: b };
      return [{ ...show, focus: [p], now: p, notes: { [p]: cand[p] } }, { focus: [p, a], now: a, notes: masks([p, a], (c) => cand[c]), beams: [one] },
        { focus: [p, a, b], now: b, notes: masks([p, a, b], (c) => cand[c]), beams: [one, two] }, { ...end, notes, beams: rays([a, b]) }];
    },
    xyzWing: () => [show, { ...end, beams: rays(step.cells) }],
    plain: () => [show, end],
  };
  const plan = { pointing: 'locked', claiming: 'locked', nakedPair: 'naked', nakedTriple: 'naked', nakedQuad: 'naked', hiddenPair: 'hidden', hiddenTriple: 'hidden', hiddenQuad: 'hidden',
    xWing: 'fish', swordfish: 'fish', jellyfish: 'fish', turbot: 'turbot', wWing: 'wWing', xyWing: 'xyWing', xyzWing: 'xyzWing' }[key] || 'plain';
  const parts = plans[plan]();
  parts.forEach((p, k) => scene(k === parts.length - 1 ? say.slice(k).join(' ') : say[k], p));
  return scenes;
}
