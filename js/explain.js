// Turns a logical step into scenes that show, one idea at a time, how it works.
// Pure data: app.js draws the scenes, and tests can check them without a page.
import { bit, digitsOf, follow, makeState } from './engine.js';
import { cageState, fits } from './cages.js';
import { lineName, lineRoom, whyNot } from './lines.js';
import { sym, an } from './symbols.js';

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
 *   cages    [cage] to outline and shade       lines          [line] likewise, for Thermo and Arrow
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
  const cageRoom = (c) => { const { sum, used, open } = cageState(topo.cageOf[c], vals); return fits(open.length, sum, used); };

  if (key === 'fullHouse') {
    const u = units[step.units[0]];
    scene(`Look at ${u.name}. It has one gap left.`, { tint: u.cells, beams: [{ unit: step.units[0], at: place.i }] });
    scene(`The only number missing is ${sym(place.d)}.`, { ghosts: [[place.i, place.d]], focus: [place.i] });
    return scenes;
  }

  if (key === 'hiddenSingleBox' || key === 'hiddenSingle') {
    const { i: target, d } = place, u = units[step.units[0]];
    let left = u.cells.filter((c) => !vals[c] && c !== target);
    scene(`Where can ${sym(d)} go in ${u.name}?`, { tint: u.cells });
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
      beams = [...beams, { unit: ui, at: s }]; src = [...src, s]; blocked = [...blocked, ...hit];
      left = left.filter((c) => !hit.includes(c));
      scene(`${beams.length > 1 ? `There’s another ${sym(d)}` : `There’s already ${an(d)}`} in ${units[ui].name}. That rules out ${hit.length === 1 ? 'one cell' : `${hit.length} cells`}.`, { beams, src, blocked });
    }
    const caged = left.filter((c) => topo.cages && !(cageRoom(c) & bit(d)));
    if (caged.length) {
      blocked = [...blocked, ...caged]; left = left.filter((c) => !caged.includes(c));
      scene(`${sym(d)} doesn’t fit in ${caged.length === 1 ? 'this cage' : 'these cages'}, going by ${caged.length === 1 ? 'its total' : 'their totals'} and what’s inside.`, { blocked, cages: [...new Set(caged.map((c) => topo.cageOf[c]))] });
    }
    const lined = left.filter((c) => topo.lines && !(lineRoom(c, vals, topo) & bit(d)));
    if (lined.length) {
      const lines = [...new Set(lined.map((c) => topo.lineOf[c]))], name = lineName(lines[0]);
      blocked = [...blocked, ...lined]; left = left.filter((c) => !lined.includes(c));
      scene(lined.length === 1 ? whyNot(lined[0], bit(d), vals, topo) : `${sym(d)} doesn’t fit in these cells, going by ${lines.length === 1 ? `the ${name} they’re on` : `the ${name}s they’re on`}.`, { blocked, cages: [], lines, now: lined.length === 1 ? lined[0] : null });
    }
    if (left.length) scene(`${sym(d)} was crossed off ${left.length === 1 ? 'this cell' : 'these cells'} earlier.`, { blocked: [...blocked, ...left] });
    scene(`One cell is left, so that’s where the ${sym(d)} goes.`, { cages: [], lines: [], focus: [target], ghosts: [[target, d]] });
    return scenes;
  }

  if (key === 'nakedSingle') {
    const { i, d } = place;
    let gone = 0;
    scene(`What can go in this cell? Start with all ${topo.n === 6 ? 'six' : 'nine'}.`, { focus: [i], notes: { [i]: topo.all } });
    const pool = [...unitsOf[i]];
    while (pool.length) {
      const fresh = (ui) => units[ui].cells.filter((c) => vals[c] && !(gone & bit(vals[c])));
      pool.sort((a, b) => fresh(b).length - fresh(a).length);
      const ui = pool.shift(), src = fresh(ui);
      if (!src.length) break;
      src.forEach((c) => (gone |= bit(vals[c])));
      scene(`${upper(units[ui].name)} already has ${list(src.map((c) => vals[c]).sort().map(sym))}.`, { beams: [{ unit: ui, at: i }], src, struck: { [i]: gone } });
    }
    const tight = topo.cages ? topo.all & ~gone & ~cageRoom(i) : 0;
    if (tight) {
      const { sum, used, open } = cageState(topo.cageOf[i], vals);
      gone |= tight;
      scene(`${used ? 'The rest of this cage' : 'This cage'} has to make ${sum} from ${open.length} cells, so ${list(digitsOf(tight).map(sym))} can’t fit.`, { beams: [], src: [], cages: [topo.cageOf[i]], struck: { [i]: gone } });
    }
    const offLine = topo.lines ? topo.all & ~gone & ~lineRoom(i, vals, topo) : 0;
    if (offLine) {
      scene(whyNot(i, offLine, vals, topo), { beams: [], src: topo.lineOf[i].cells.filter((c) => vals[c]), lines: [topo.lineOf[i]], struck: { [i]: gone |= offLine } });
    }
    const rest = topo.all & ~gone & ~bit(d);
    if (rest) scene(`${list(digitsOf(rest).map(sym))} ${digitsOf(rest).length === 1 ? 'was' : 'were'} crossed off earlier.`, { lines: [], beams: [], src: [], struck: { [i]: gone | rest } });
    scene(`Only ${sym(d)} is left.`, { cages: [], lines: [], beams: [], src: [], notes: {}, struck: {}, ghosts: [[i, d]] });
    return scenes;
  }

  if (step.say) { // Killer, Thermo and Arrow rules bring their own words
    const [first, ...more] = step.say, cut = {}, notes = {};
    for (const e of step.elim) cut[e.i] = (cut[e.i] || 0) | bit(e.d);
    for (const c of [...step.cells, ...(step.line2?.cells || []).filter((x) => !vals[x]), ...Object.keys(cut).map(Number)]) notes[c] = cand[c];
    const finish = place ? { ghosts: [[place.i, place.d]], focus: [place.i], src: [] } : { notes, struck: cut, focus: step.cells };
    const shape = step.cage || step.line;
    if (shape) {
      const show = step.cage ? { cages: [step.cage] } : { lines: [step.line, step.line2].filter(Boolean), tint: step.units.flatMap((u) => units[u].cells) };
      if (!more.length) scene('Look at this cage.', show);
      scene(first, { ...show, ...(place ? {} : { notes, focus: step.cells }), ...(more.length ? {} : finish) });
      more.forEach((say, k) => scene(say, k === more.length - 1 ? finish : { src: shape.cells.filter((c) => vals[c]), ...(step.line ? { focus: [place.i] } : {}) }));
    } else {
      scene(first, { tint: step.units.flatMap((u) => units[u].cells) });
      more.forEach((say, k) => scene(say, k === more.length - 1 ? finish : { cages: step.inside }));
    }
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
    L.forEach(([i, d], k) => scene(k ? `Then ${name(i)} ${k % 2 ? 'must be' : 'can’t be'} ${sym(d)}.` : `Suppose ${name(i)} isn’t ${sym(d)}.`,
      { links: k + 1, focus: [...new Set(L.slice(0, k + 1).map((l) => l[0]))], notes: masks(L.slice(0, k + 1).map((l) => l[0]), (c) => cand[c]), now: i }));
    scene(say[say.length - 1], { ...end, notes });
    return scenes;
  }

  if (key === 'contradiction') {
    const { i, d } = step.elim[0], { moves, badCells, bad } = step.trail;
    scene(`Suppose this cell is ${sym(d)}.`, { focus: [i], ghosts: [[i, d]] });
    if (moves.length) scene(moves.length === 1 ? 'That forces one more number.' : `That forces ${moves.length} more numbers, one after another.`, { ghosts: [[i, d], ...moves] });
    scene(`Now ${bad}.`, { bad: badCells });
    scene(`It can’t work, so ${sym(d)} comes out of this cell.`, { bad: [], ghosts: [], notes, struck: cut });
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

/** Shows why d can't go in cell i. `vals` should hold only right answers. */
export function explainWrong(i, d, vals, removed, topo) {
  const { units, unitsOf, peers } = topo, scenes = [];
  let cur = {};
  const scene = (say, patch = {}) => { cur = { ...cur, fresh: 0, ...patch }; if (patch.beams) cur.fresh = patch.beams.length; scenes.push({ ...cur, say }); };
  const twin = peers[i].find((p) => vals[p] === d);
  if (twin != null) {
    const ui = unitsOf[i].find((u) => units[u].cells.includes(twin));
    if (ui == null) scene(`This cage already has ${an(d)}, and numbers can’t repeat in a cage.`, { cages: [topo.cageOf[i]], src: [twin] });
    else scene(`${upper(units[ui].name)} already has ${an(d)}, and it can only have one.`, { beams: [{ unit: ui, at: twin }], src: [twin] });
    return scenes;
  }
  const cage = topo.cageOf?.[i];
  if (cage) {
    const { sum, used, open } = cageState(cage, vals), others = open.length - 1;
    if (!(fits(open.length, sum, used) & bit(d))) {
      scene(`This cage has to add up to ${cage.sum}.`, { cages: [cage], src: cage.cells.filter((c) => vals[c]) });
      scene(!others ? `With ${sym(d)} here it would make ${cage.sum - sum + d}.` : sum - d < 1 ? `With ${sym(d)} here there’s nothing left for the other ${others === 1 ? 'cell' : `${others} cells`}.`
        : `With ${sym(d)} here, the other ${others === 1 ? 'cell' : `${others} cells`} would have to make ${sum - d}, and there’s no way to do that.`);
      return scenes;
    }
  }
  if (topo.lines && !(lineRoom(i, vals, topo) & bit(d))) {
    const line = topo.lineOf[i];
    scene(line.type === 'thermo' ? 'Numbers climb along a thermometer, starting from the bulb.' : 'The numbers along an arrow add up to the one in its circle.', { lines: [line], src: line.cells.filter((c) => vals[c]) });
    scene(whyNot(i, bit(d), vals, topo));
    return scenes;
  }
  const st = makeState(vals, topo, removed);
  const t = follow(st, topo, i, d) || follow(st, topo, i, d, 90, 3) || follow(st, topo, i, d, 90, 5);
  if (!t) {
    scene(`${sym(d)} doesn’t break a rule yet, but it leads to a dead end further on. This puzzle has one answer, and it isn’t ${sym(d)} here.`);
    return scenes;
  }
  scene(`Nothing clashes with this ${sym(d)} yet. Suppose it’s right and see what follows.`, { now: i });
  if (t.moves.length) scene(`${t.helped ? 'After some crossing off, that' : 'That'} forces ${t.moves.length === 1 ? 'one more number' : `${t.moves.length} more numbers, one after another`}.`, { ghosts: t.moves });
  scene(`Now ${t.bad}.`, { bad: t.badCells });
  scene(`So this can’t be ${sym(d)}.`, { ghosts: [], bad: [], now: i });
  return scenes;
}
