// Thermo and Arrow: lines drawn across a classic grid. A line is { type, cells },
// starting from its bulb or circle. Numbers climb along a thermometer. An arrow's
// shaft adds up to the number in its circle.
import { bit, digitsOf, list, rowOf, colOf } from './bits.js';

const NAMES = { thermo: 'thermometer', arrow: 'arrow' };
export const lineName = (line) => NAMES[line.type];

/** Every way to fill a line, before anything else on the board is known. There are never more than 126. */
function allFills({ type, cells }, sees) {
  const out = [], pick = [], n = cells.length;
  const rec = (k, sum) => {
    if (k === n) { out.push(type === 'arrow' ? [sum, ...pick.slice(1)] : [...pick]); return; }
    const from = type === 'thermo' && k ? pick[k - 1] + 1 : 1, to = type === 'thermo' ? 9 - (n - 1 - k) : 9 - sum - (n - 1 - k);
    for (let d = from; d <= to; d++) {
      if (type === 'arrow' && cells.some((c, j) => j > 0 && j < k && pick[j] === d && sees[c * 81 + cells[k]])) continue;
      pick[k] = d; rec(k + 1, sum + d);
    }
  };
  if (type === 'arrow') { pick[0] = 0; rec(1, 0); } else rec(0, 0);
  return out;
}

const cache = new WeakMap();
/** The classic grid with lines on it. `lineOf` gives a cell's line, if it has one. */
export function lineTopology(base, lines) {
  if (cache.has(lines)) return cache.get(lines);
  const lineOf = new Array(81).fill(null), fills = new Map();
  for (const l of lines) { fills.set(l, allFills(l, base.sees)); for (const c of l.cells) lineOf[c] = l; }
  const topo = { ...base, variant: lines[0]?.type || 'thermo', lines, lineOf, fills };
  cache.set(lines, topo);
  return topo;
}

/** Limits a line's open cells to what fits with every cell's possibles. Says whether it can be filled at all. */
export function squeezeLine(line, st, topo) {
  const ways = live(line, topo, st.vals, st.cand), m = spread(line, ways);
  line.cells.forEach((c, k) => { st.cand[c] &= m[k]; });
  return ways.length > 0;
}
/** The ways to fill a line that agree with what's placed and, with `cand`, with what's still possible. */
const live = (line, topo, vals, cand) => topo.fills.get(line).filter((f) => f.every((d, k) => { const c = line.cells[k]; return vals[c] ? vals[c] === d : !cand || cand[c] & bit(d); }));
/** What each cell of the line can be across some ways of filling it. */
const spread = (line, ways) => line.cells.map((_, k) => ways.reduce((m, f) => m | bit(f[k]), 0));

/** Limits a line's open cells to what fits with the numbers already on it. */
export function pruneLine(line, vals, cand, topo) {
  const m = spread(line, live(line, topo, vals));
  line.cells.forEach((c, k) => { if (!vals[c]) cand[c] &= m[k]; });
}
/** What a cell can be, going only by the numbers on its line. */
export const lineRoom = (c, vals, topo) => { const line = topo.lineOf[c]; return line ? spread(line, live(line, topo, vals))[line.cells.indexOf(c)] : topo.all; };

/** Is this number part of a line that's already broken? */
export function lineOff(i, vals, topo) {
  const line = topo.lines && topo.lineOf[i];
  if (!line || !vals[i]) return false;
  const { cells } = line, at = cells.indexOf(i);
  if (line.type === 'thermo') return cells.some((c, k) => vals[c] && (k < at ? vals[c] >= vals[i] : k > at && vals[c] <= vals[i]));
  const shaft = cells.slice(1), sum = shaft.reduce((a, c) => a + vals[c], 0), open = shaft.filter((c) => !vals[c]).length, top = vals[cells[0]];
  return top ? (open ? sum + open > top : sum !== top) : sum + open > 9;
}

// ------------------------------------------------------------------ wording

const cellsAway = (n) => (n === 1 ? 'next to it' : `${['two', 'three', 'four', 'five', 'six', 'seven', 'eight'][n - 2]} cells along`);
/** Why a thermometer cell can't be any lower or higher, from the numbers placed on it. */
function limits(line, k, vals) {
  const { cells } = line, n = cells.length;
  let lo = k + 1, hi = 9 - (n - 1 - k), low = k ? `there ${k === 1 ? 'is a cell' : `are ${k} cells`} below it` : '', high = k < n - 1 ? `there ${n - 1 - k === 1 ? 'is a cell' : `are ${n - 1 - k} cells`} above it` : '';
  for (let j = k - 1; j >= 0; j--) if (vals[cells[j]]) { const v = vals[cells[j]]; if (v + k - j >= lo) { lo = v + k - j; low = `the ${v} ${cellsAway(k - j)} is lower`; } break; }
  for (let j = k + 1; j < n; j++) if (vals[cells[j]]) { const v = vals[cells[j]]; if (v - (j - k) <= hi) { hi = v - (j - k); high = `the ${v} ${cellsAway(j - k)} is higher`; } break; }
  return { lo, hi, low, high };
}
/** Says why the numbers in `mask` don't fit in cell c, going by its line. */
export function whyNot(c, mask, vals, topo) {
  const line = topo.lineOf[c], k = line.cells.indexOf(c), ds = digitsOf(mask), gone = list(ds, 'or');
  if (line.type === 'thermo') {
    const { lo, hi, low, high } = limits(line, k, vals), under = ds.some((d) => d < lo), over = ds.some((d) => d > hi);
    return `On this thermometer, ${under && over ? `${low} and ${high}, so this is ${lo === hi ? lo : `${lo} to ${hi}`}` : under ? `${low}, so this is at least ${lo}` : `${high}, so this is at most ${hi}`}.`;
  }
  const [circle, ...shaft] = line.cells, have = shaft.reduce((a, x) => a + vals[x], 0), left = shaft.filter((x) => !vals[x]).length, top = vals[circle];
  const parts = [have && `${have} on it so far`, left > 1 && `${left} cells to fill`].filter(Boolean);
  if (c === circle) return `This circle is the total of its arrow${parts.length ? `, which has ${parts.join(' and ')}` : ''}. It can’t be ${gone}.`;
  return top ? `This arrow has to add up to ${top}${have ? `, and ${have} of that is filled in` : ''}. There’s no way to do it with ${gone} here.`
    : `This arrow can’t add up to more than 9${have ? `, and it already has ${have}` : ''}. That leaves no room for ${gone} here.`;
}
/** The bar at the top, when a cell on a line is selected. */
export function lineText(i, vals, topo) {
  const line = topo.lineOf[i];
  if (!line || line.cells.every((c) => vals[c])) return '';
  const ways = live(line, topo, vals);
  if (!ways.length) return line.type === 'thermo' ? 'Thermo: nothing fits' : 'Arrow: no way to add it up';
  if (line.type === 'thermo') {
    if (vals[i]) return `Thermo of ${line.cells.length} cells`;
    const ds = digitsOf(lineRoom(i, vals, topo));
    return ds.length === 1 ? `Thermo: only ${ds[0]}` : `Thermo: ${ds[0]} to ${ds[ds.length - 1]}`;
  }
  const [circle, ...shaft] = line.cells, top = vals[circle], open = shaft.filter((c) => !vals[c]), have = shaft.reduce((a, c) => a + vals[c], 0);
  if (!top) return open.length ? `Circle is ${list(digitsOf(spread(line, ways)[0]), 'or')}`.replace(/((?:\d, ){3,}).* or/, (m) => (m.split(',').length > 4 ? `${m[0]} to` : m)) : `Arrow: adds up to ${have}`;
  const sums = [...new Set(ways.map((f) => shaft.map((c, k) => (vals[c] ? 0 : f[k + 1])).filter(Boolean).sort().join('+')))];
  return `Arrow of ${top}${have ? `, ${top - have} to go` : ''}: ${sums.length > 4 ? `${sums.length} ways` : list(sums, 'or')}`;
}

// --------------------------------------------------------------- techniques

const ofType = (topo, type) => (topo.lines || []).filter((l) => l.type === type);
const cuts = (cells, st, masks) => cells.flatMap((c, k) => (st.vals[c] ? [] : digitsOf(st.cand[c] & ~masks[k]).map((d) => ({ i: c, d }))));
const uniq = (a) => [...new Set(a)].sort((x, y) => x - y);

/** The numbers already on a thermometer leave one choice for a cell. */
function thermoNext(st, topo) {
  for (const line of ofType(topo, 'thermo')) {
    const m = spread(line, live(line, topo, st.vals));
    for (let k = 0; k < line.cells.length; k++) {
      const i = line.cells[k], d = digitsOf(m[k]);
      if (st.vals[i] || d.length !== 1 || !(st.cand[i] & m[k])) continue;
      const { low, high } = limits(line, k, st.vals), why = [low, high].filter(Boolean).join(', and ');
      return { place: { i, d: d[0] }, elim: [], cells: [i], units: [], line,
        say: ['Numbers climb along a thermometer, starting from the bulb.', `Look at this cell. ${why[0].toUpperCase()}${why.slice(1)}.`, `Only ${d[0]} fits.`] };
    }
  }
}

/** Works along a thermometer with the lowest, or the highest, each cell can still be. */
function thermoLimits(st, topo) {
  for (const line of ofType(topo, 'thermo')) for (const up of [true, false]) {
    const cells = up ? line.cells : [...line.cells].reverse(), seen = [], elim = [];
    let edge = up ? 0 : 10;
    for (const c of cells) {
      const ds = st.vals[c] ? [st.vals[c]] : digitsOf(st.cand[c]), ok = ds.filter((d) => (up ? d > edge : d < edge));
      if (!ok.length) break; // already broken
      for (const d of ds) if (!ok.includes(d)) elim.push({ i: c, d });
      edge = up ? ok[0] : ok[ok.length - 1];
      seen.push(edge);
    }
    if (!elim.length || seen.length < cells.length) continue;
    return { elim, cells: line.cells.filter((c) => !st.vals[c]), digits: [], units: [], line,
      say: [up ? 'Start at the bulb and give each cell the lowest number it can take. Each has to beat the one before.' : 'Start at the tip and give each cell the highest number it can take. Each has to be lower than the one before.',
        `That makes ${list(seen)}. Anything ${up ? 'lower' : 'higher'} than that can come out.`] };
  }
}

/** One gap on an arrow, so it's a sum. */
function arrowLast(st, topo) {
  for (const line of ofType(topo, 'arrow')) {
    const open = line.cells.filter((c) => !st.vals[c]), [circle, ...shaft] = line.cells;
    if (open.length !== 1) continue;
    const i = open[0], sum = shaft.reduce((a, c) => a + st.vals[c], 0), d = i === circle ? sum : st.vals[circle] - sum;
    if (d < 1 || d > 9 || !(st.cand[i] & bit(d))) continue;
    const parts = shaft.filter((c) => st.vals[c]).map((c) => st.vals[c]);
    return { place: { i, d }, elim: [], cells: [i], units: [], line,
      say: i === circle ? ['The numbers along an arrow add up to the one in its circle.', `Here that’s ${parts.join(' + ')}, so the circle is ${d}.`]
        : ['The numbers along an arrow add up to the one in its circle.', `The circle is ${st.vals[circle]}, and ${parts.length > 1 ? `${parts.join(' + ')} makes ${sum}` : `there’s ${sum} on the arrow already`}.`, `The last cell has to be ${d}.`] };
  }
}

const wayText = (f, line) => `${f.slice(1).join('+')}=${f[0]}`;
/** Tries every sum an arrow could make with what's still possible. */
function arrowTotals(st, topo) {
  for (const line of ofType(topo, 'arrow')) {
    const open = line.cells.filter((c) => !st.vals[c]);
    if (open.length < 2) continue;
    const ways = live(line, topo, st.vals, st.cand), elim = cuts(line.cells, st, spread(line, ways));
    if (!elim.length || !ways.length) continue;
    const gone = list(uniq(elim.map((e) => e.d)));
    return { elim, cells: open, digits: [], units: [], line,
      say: [`The numbers along this arrow have to add up to ${st.vals[line.cells[0]] || 'the one in its circle'}.`,
        ways.length < 4 ? `With what’s still possible, only ${list(ways.map((f) => wayText(f, line)), 'or')} works. So ${gone} can come out where marked.`
          : `Try each number and see if the others can make the sum work. ${gone} can’t work where marked.`] };
  }
}

/** However a line is filled, a number lands somewhere this cell can see. */
const lineLocked = (type) => (st, topo) => {
  for (const line of ofType(topo, type)) {
    if (line.cells.every((c) => st.vals[c])) continue;
    const ways = live(line, topo, st.vals, st.cand);
    if (!ways.length) continue;
    // Only the empty cells count. A number can be on an arrow twice, so one that's filled in proves nothing about the rest.
    for (const d of digitsOf(ways.reduce((m, f) => m & f.reduce((a, x, k) => (st.vals[line.cells[k]] ? a : a | bit(x)), 0), 511))) {
      const homes = line.cells.filter((c, k) => !st.vals[c] && ways.some((f) => f[k] === d));
      if (!homes.length) continue;
      const elim = topo.cells.filter((p) => st.cand[p] & bit(d) && !homes.includes(p) && homes.every((c) => topo.sees[p * 81 + c])).map((i) => ({ i, d }));
      if (elim.length) return { elim, cells: homes, digits: [d], units: [], line,
        say: [`However this ${NAMES[type]} is filled, ${d} is on it somewhere.`, homes.length === 1 ? `This is the only cell that can hold it, so no cell that sees it can be ${d}.` : `One of these cells is ${d}, and any cell that sees all of them can’t be.`] };
    }
  }
};

/** A row, column or box where a number's only homes are on one line. The line has to make room for it. */
const lineHome = (type) => (st, topo) => {
  for (const line of ofType(topo, type)) {
    const ways = live(line, topo, st.vals, st.cand);
    if (ways.length < 2) continue;
    for (const ui of new Set(line.cells.flatMap((c) => topo.unitsOf[c]))) for (let d = 1; d <= 9; d++) {
      const homes = topo.units[ui].cells.filter((c) => st.cand[c] & bit(d));
      if (homes.length < 2 || !homes.every((c) => topo.lineOf[c] === line)) continue;
      const at = homes.map((c) => line.cells.indexOf(c)), kept = ways.filter((f) => at.some((k) => f[k] === d));
      if (!kept.length || kept.length === ways.length) continue;
      const elim = cuts(line.cells, st, spread(line, kept));
      if (!elim.length) continue;
      return { elim, cells: homes, digits: [d], units: [ui], line,
        say: [`In ${topo.units[ui].name}, ${d} can only go on this ${NAMES[type]}.`, `So one of these cells is ${d}, and the rest of the ${NAMES[type]} has to fit around it. ${list(uniq(elim.map((e) => e.d)))} can come out where marked.`] };
    }
  }
};

/** Two lines whose cells see each other, tried together. */
const linePair = (type) => (st, topo) => {
  const all = ofType(topo, type).map((line) => ({ line, ways: live(line, topo, st.vals, st.cand) })).filter((x) => x.ways.length > 1);
  for (const one of all) for (const two of all) {
    if (one === two) continue;
    const meet = [];
    one.line.cells.forEach((a, j) => two.line.cells.forEach((b, k) => { if (!st.vals[a] && !st.vals[b] && topo.sees[a * 81 + b]) meet.push([j, k]); }));
    if (meet.length < 2) continue;
    const kept = one.ways.filter((f) => two.ways.some((h) => meet.every(([j, k]) => f[j] !== h[k])));
    if (!kept.length || kept.length === one.ways.length) continue;
    const elim = cuts(one.line.cells, st, spread(one.line, kept));
    if (!elim.length) continue;
    const gone = list(uniq(elim.map((e) => e.d)), 'or');
    return { elim, cells: one.line.cells.filter((c) => !st.vals[c]), digits: [], units: [], line: one.line, line2: two.line,
      say: [`These two ${NAMES[type]}s get in each other’s way, because some of their cells see each other.`,
        `Try each number on one and see what’s left for the other. With ${gone} where marked, the other can’t be filled.`] };
  }
};

export const LINE_TECHNIQUES = {
  last: [
    { key: 'thermoNext', name: 'Squeezed on a thermometer', level: 1, line: 'thermo', find: thermoNext },
    { key: 'arrowLast', name: 'Last on the arrow', level: 1, line: 'arrow', find: arrowLast },
  ],
  pairs: [
    { key: 'thermoLimits', name: 'Lowest and highest', level: 2, line: 'thermo', find: thermoLimits },
    { key: 'arrowTotals', name: 'Arrow sums', level: 2, line: 'arrow', find: arrowTotals },
  ],
  wide: [
    { key: 'thermoHome', name: 'Room on the thermometer', level: 3, line: 'thermo', find: lineHome('thermo') },
    { key: 'arrowHome', name: 'Room on the arrow', level: 3, line: 'arrow', find: lineHome('arrow') },
    { key: 'arrowLocked', name: 'Locked on an arrow', level: 3, line: 'arrow', find: lineLocked('arrow') },
  ],
  far: [
    { key: 'thermoPair', name: 'Two thermometers', level: 4, line: 'thermo', find: linePair('thermo') },
    { key: 'arrowPair', name: 'Two arrows', level: 4, line: 'arrow', find: linePair('arrow') },
  ],
};

// ----------------------------------------------------------------- building

// The eight ways a line can step, clockwise from up. Links use these numbers too.
const STEPS = [[-1, 0], [-1, 1], [0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1]];
const step = (i, k) => { const r = rowOf(i) + STEPS[k][0], c = colOf(i) + STEPS[k][1]; return r < 0 || c < 0 || r > 8 || c > 8 ? -1 : r * 9 + c; };
const beside = (a, b) => Math.abs(rowOf(a) - rowOf(b)) + Math.abs(colOf(a) - colOf(b)) === 1;
/** A slanting step is known by the corner it passes through, which no other can share. */
const corner = (a, b) => (rowOf(a) !== rowOf(b) && colOf(a) !== colOf(b) ? Math.max(rowOf(a), rowOf(b)) * 9 + Math.max(colOf(a), colOf(b)) : -1);

/** Can a line move on to x without touching another line, crossing one, or doubling back on itself? */
const clear = (path, x, taken, corners) => x >= 0 && !taken.has(x) && !path.includes(x) && !corners.has(corner(path[path.length - 1], x)) && !path.slice(0, -1).some((p) => beside(p, x));

/** Draws lines that suit a solved grid. `sizes` are lengths to pick from, without the circle. */
export function makeLines(type, solution, rng, count, sizes) {
  const lines = [], taken = new Set(), corners = new Set();
  const mixed = (n) => { const a = Array.from({ length: n }, (_, k) => k); for (let k = n - 1; k > 0; k--) { const j = (rng() * (k + 1)) | 0; [a[k], a[j]] = [a[j], a[k]]; } return a; };
  for (let tries = 0; lines.length < count && tries < 200; tries++) {
    const start = (rng() * 81) | 0, want = sizes[(rng() * sizes.length) | 0] + (type === 'arrow' ? 1 : 0);
    if (taken.has(start)) continue;
    let room = 60; // enough to find one if it's there, without searching for ever
    const path = [start];
    const grow = (sum) => {
      if (path.length === want) return type === 'thermo' || sum === solution[start];
      if (--room < 0) return false;
      for (const k of mixed(8)) {
        const x = step(path[path.length - 1], k);
        if (!clear(path, x, taken, corners)) continue;
        if (type === 'thermo' ? solution[x] <= solution[path[path.length - 1]] : sum + solution[x] > solution[start]) continue;
        path.push(x);
        if (grow(sum + solution[x])) return true;
        path.pop();
      }
      return false;
    };
    if (!grow(0)) continue;
    path.forEach((c, k) => { taken.add(c); if (k && corner(path[k - 1], c) >= 0) corners.add(corner(path[k - 1], c)); });
    lines.push({ type, cells: path });
  }
  return lines;
}

/** Packs lines into a link: where each starts, then which way it turns. */
export const packLines = (lines) => lines.map(({ cells }) => `${String(cells[0]).padStart(2, '0')}${cells.slice(1).map((c, k) => STEPS.findIndex((_, s) => step(cells[k], s) === c)).join('')}`).join('.');
/** Links come from anywhere, so this only accepts lines the app could have drawn. */
export function unpackLines(text, type) {
  const parts = String(text || '').split('.'), lines = [], taken = new Set(), corners = new Set();
  if (!Object.hasOwn(NAMES, type) || parts.length > 27) return null;
  for (const p of parts) {
    if (!(type === 'thermo' ? /^[0-8]\d[0-7]{1,8}$/ : /^[0-8]\d[0-7]{2,5}$/).test(p) || +p.slice(0, 2) > 80) return null;
    const cells = [+p.slice(0, 2)];
    if (taken.has(cells[0])) return null;
    for (const k of p.slice(2)) { const x = step(cells[cells.length - 1], +k); if (!clear(cells, x, taken, corners)) return null; cells.push(x); }
    cells.forEach((c, k) => { taken.add(c); if (k && corner(cells[k - 1], c) >= 0) corners.add(corner(cells[k - 1], c)); });
    lines.push({ type, cells });
  }
  return lines;
}

// ------------------------------------------------------------------ drawing

const mid = (c) => [colOf(c) + 0.5, rowOf(c) + 0.5];
const toward = ([x1, y1], [x2, y2], by) => { const L = Math.hypot(x2 - x1, y2 - y1); return [+(x1 + ((x2 - x1) / L) * by).toFixed(3), +(y1 + ((y2 - y1) / L) * by).toFixed(3)]; };
/** A line as SVG, one unit to a cell. */
export function lineSVG({ type, cells }) {
  const pts = cells.map(mid), [x, y] = pts[0];
  if (type === 'thermo') return `<g class="line thermo"><circle cx="${x}" cy="${y}" r=".37"/><path d="M${pts.join('L')}"/></g>`;
  const end = pts[pts.length - 1], back = pts[pts.length - 2], tip = toward(back, end, Math.hypot(end[0] - back[0], end[1] - back[1]) + 0.2), from = toward(pts[0], pts[1], 0.45);
  const a = Math.atan2(end[1] - back[1], end[0] - back[0]), wing = (t) => `${(tip[0] - 0.24 * Math.cos(a + t)).toFixed(3)} ${(tip[1] - 0.24 * Math.sin(a + t)).toFixed(3)}`;
  return `<g class="line arrow"><circle cx="${x}" cy="${y}" r=".45"/><path d="M${[from, ...pts.slice(1, -1), tip].join('L')}M${wing(0.62)}L${tip}L${wing(-0.62)}"/></g>`;
}
