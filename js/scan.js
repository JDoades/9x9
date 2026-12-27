// Reads a printed 9×9 sudoku from a photo, entirely on the device: find the
// grid, flatten it, then read each cell with a small neural network.
import WEIGHTS from './digits.js';
import { solve, topology } from './engine.js';

const CELL = 48, SIDE = CELL * 9;

let net = null;
function weights() {
  if (net) return net;
  net = {};
  for (const [k, { s, d }] of Object.entries(WEIGHTS)) net[k] = Float32Array.from(atob(d), (c) => ((c.charCodeAt(0) << 24) >> 24) * s);
  return net;
}

function conv(input, inC, size, w, b) {
  const outC = b.length, half = size >> 1, full = new Float32Array(size * size), out = new Float32Array(outC * half * half);
  for (let o = 0; o < outC; o++) {
    full.fill(b[o]);
    for (let c = 0; c < inC; c++) for (let ky = 0; ky < 3; ky++) for (let kx = 0; kx < 3; kx++) {
      const v = w[((o * inC + c) * 3 + ky) * 3 + kx];
      for (let y = Math.max(0, 1 - ky); y < Math.min(size, size + 1 - ky); y++) for (let x = Math.max(0, 1 - kx); x < Math.min(size, size + 1 - kx); x++) {
        full[y * size + x] += v * input[(c * size + y + ky - 1) * size + x + kx - 1];
      }
    }
    for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) {
      const p = 2 * y * size + 2 * x;
      out[(o * half + y) * half + x] = Math.max(0, full[p], full[p + 1], full[p + size], full[p + size + 1]);
    }
  }
  return out;
}
function dense(x, w, b) {
  const out = Float32Array.from(b);
  for (let i = 0; i < x.length; i++) if (x[i]) for (let j = 0; j < b.length; j++) out[j] += x[i] * w[i * b.length + j];
  return out;
}
/** Digit (0 for a smudge) and how sure we are, from a 24×24 picture. */
export function classify(img) {
  const p = weights();
  let x = conv(img, 1, 24, p.c1, p.b1);
  x = conv(x, 8, 12, p.c2, p.b2);
  x = dense(x, p.w1, p.b3).map((v) => Math.max(0, v));
  x = dense(x, p.w2, p.b4);
  const top = Math.max(...x), soft = [...x].map((v) => Math.exp(v - top)), sum = soft.reduce((a, v) => a + v);
  const digit = x.indexOf(top);
  return { digit, sure: 1 / sum };
}

/** How dark each pixel is against the paper around it, which cancels shadows. */
function inkMap({ data, width: w, height: h }) {
  const n = w * h, gray = new Float32Array(n);
  for (let i = 0; i < n; i++) gray[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114 + 1;
  const r = Math.max(8, Math.round(Math.min(w, h) / 22));
  const local = (keep) => {
    const sum = new Float64Array((w + 1) * (h + 1)), cnt = new Float64Array((w + 1) * (h + 1)), out = new Float32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0, s = 0, c = 0; x < w; x++) {
      const i = y * w + x;
      if (!keep || keep[i]) { s += gray[i]; c++; }
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + s; cnt[(y + 1) * (w + 1) + x + 1] = cnt[y * (w + 1) + x + 1] + c;
    }
    for (let y = 0; y < h; y++) {
      const a = Math.max(0, y - r) * (w + 1), b = Math.min(h, y + r + 1) * (w + 1);
      for (let x = 0; x < w; x++) {
        const l = Math.max(0, x - r), e = Math.min(w, x + r + 1), c = cnt[b + e] - cnt[a + e] - cnt[b + l] + cnt[a + l];
        out[y * w + x] = c > 0 ? (sum[b + e] - sum[a + e] - sum[b + l] + sum[a + l]) / c : 255;
      }
    }
    return out;
  };
  const rough = local(null), paper = new Uint8Array(n);
  for (let i = 0; i < n; i++) paper[i] = gray[i] >= rough[i] * 0.97 ? 1 : 0;
  const bg = local(paper), ink = new Float32Array(n);
  for (let i = 0; i < n; i++) ink[i] = Math.max(0, 1 - gray[i] / bg[i]);
  return ink;
}

/** Connected dark shapes: bounds, size and extreme corners of each. */
function shapes(dark, w, h) {
  const seen = new Uint8Array(w * h), stack = new Int32Array(w * h), out = [];
  for (let s = 0; s < w * h; s++) {
    if (!dark[s] || seen[s]) continue;
    let top = 0, n = 0;
    const b = { x0: w, y0: h, x1: 0, y1: 0, tl: null, tr: null, br: null, bl: null };
    let a1 = Infinity, a2 = -Infinity, a3 = -Infinity, a4 = Infinity;
    stack[top++] = s; seen[s] = 1;
    while (top) {
      const i = stack[--top], x = i % w, y = (i / w) | 0;
      n++;
      if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
      if (x + y < a1) { a1 = x + y; b.tl = [x, y]; } if (x + y > a2) { a2 = x + y; b.br = [x, y]; }
      if (x - y > a3) { a3 = x - y; b.tr = [x, y]; } if (x - y < a4) { a4 = x - y; b.bl = [x, y]; }
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, j = Y * w + X;
        if (X >= 0 && Y >= 0 && X < w && Y < h && dark[j] && !seen[j]) { seen[j] = 1; stack[top++] = j; }
      }
    }
    out.push({ ...b, n });
  }
  return out;
}

/** Maps the unit square onto four corners, given clockwise from top left. */
function projector([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det;
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
  return (u, v) => { const z = g * u + h * v + 1; return [(a * u + b * v + x0) / z, (d * u + e * v + y0) / z]; };
}
function flatten(ink, w, h, corners) {
  const map = projector(corners), out = new Float32Array(SIDE * SIDE);
  const at = (x, y) => {
    const X = Math.floor(x), Y = Math.floor(y), fx = x - X, fy = y - Y;
    if (X < 0 || Y < 0 || X >= w - 1 || Y >= h - 1) return 0;
    const i = Y * w + X;
    return (ink[i] * (1 - fx) + ink[i + 1] * fx) * (1 - fy) + (ink[i + w] * (1 - fx) + ink[i + w + 1] * fx) * fy;
  };
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    let s = 0;
    for (const oy of [0.25, 0.75]) for (const ox of [0.25, 0.75]) s += at(...map((x + ox) / SIDE, (y + oy) / SIDE));
    out[y * SIDE + x] = s / 4;
  }
  return out;
}
/** Share of the twenty expected grid lines that are really there. */
function gridness(flat, dark) {
  let hit = 0;
  for (let k = 0; k <= 9; k++) for (const down of [true, false]) for (let c = 0; c < 9; c++) {
    let on = 0;
    for (let t = 6; t < CELL - 6; t += 3) {
      let m = 0;
      for (let o = -5; o <= 5; o++) {
        const a = Math.min(SIDE - 1, Math.max(0, k * CELL + o)), b = c * CELL + t;
        m = Math.max(m, flat[down ? b * SIDE + a : a * SIDE + b]);
      }
      if (m > dark) on++;
    }
    if (on >= 9) hit++;
  }
  return hit / 180;
}

/** Cuts the digit out of a flattened cell, scaled the way the network expects. */
function cutout(flat, r, c, floor) {
  const m = 4, size = CELL - 2 * m, cell = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) cell[y * size + x] = flat[(r * CELL + m + y) * SIDE + c * CELL + m + x];
  const hi = Float32Array.from(cell).sort()[Math.floor(cell.length * 0.985)];
  if (hi < floor) return null;
  for (let i = 0; i < cell.length; i++) cell[i] = Math.min(1, cell[i] / hi);
  const found = shapes(cell.map((v) => (v > 0.42 ? 1 : 0)), size, size).filter((b) => {
    const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1, mx = (b.x0 + b.x1 + 1) / 2 / size, my = (b.y0 + b.y1 + 1) / 2 / size;
    return bh > size * 0.28 && bh < size * 0.97 && bw < size * 0.9 && mx > 0.2 && mx < 0.8 && my > 0.2 && my < 0.8 && b.n > 18;
  }).sort((a, b) => b.n - a.n)[0];
  if (!found) return null;
  const { x0, y0 } = found, x1 = found.x1 + 1, y1 = found.y1 + 1, s = 20 / Math.max(x1 - x0, y1 - y0), out = new Float32Array(576);
  const at = (x, y) => (x < 0 || y < 0 || x >= size || y >= size ? 0 : cell[y * size + x]);
  for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
    const sy = (y + 0.5 - 12) / s + (y0 + y1) / 2 - 0.5, sx = (x + 0.5 - 12) / s + (x0 + x1) / 2 - 0.5;
    if (sy < y0 - 1.5 || sy > y1 + 0.5 || sx < x0 - 1.5 || sx > x1 + 0.5) continue;
    const X = Math.floor(sx), Y = Math.floor(sy), fx = sx - X, fy = sy - Y;
    out[y * 24 + x] = (at(X, Y) * (1 - fx) + at(X + 1, Y) * fx) * (1 - fy) + (at(X, Y + 1) * (1 - fx) + at(X + 1, Y + 1) * fx) * fy;
  }
  return out;
}

/** Finds the shape most like a sudoku grid and flattens it to a square. */
function findGrid(ink, w, h) {
  const least = Math.min(w, h) * 0.3, dark = new Uint8Array(w * h);
  let best = null;
  // Faint lines need a low bar and blurry ones a high one, so try each in turn.
  for (const bar of [0.16, 0.1, 0.25]) {
    for (let i = 0; i < ink.length; i++) dark[i] = ink[i] > bar ? 1 : 0;
    for (const s of shapes(dark, w, h).filter((b) => b.x1 - b.x0 > least && b.y1 - b.y0 > least).sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0)).slice(0, 6)) {
      const flat = flatten(ink, w, h, [s.tl, s.tr, s.br, s.bl]), score = gridness(flat, bar * 0.75);
      if (!best || score > best.score) best = { flat, score };
    }
    if (best?.score > 0.85) break;
  }
  return best;
}
function readCells(flat) {
  const strong = Float32Array.from(flat).sort()[Math.floor(flat.length * 0.97)], vals = new Array(81).fill(0), sureness = [];
  for (let i = 0; i < 81; i++) {
    const img = cutout(flat, (i / 9) | 0, i % 9, strong * 0.35);
    if (!img) continue;
    const { digit, sure } = classify(img);
    vals[i] = digit;
    sureness.push([i, sure]);
  }
  // Turned digits can look like other digits, but they won't make a sound puzzle.
  const topo = topology('classic'), clashes = vals.filter((v, i) => v && topo.peers[i].some((p) => vals[p] === v)).length;
  return { vals, unsure: sureness.filter(([, s]) => s < 0.97).map(([i]) => i), clashes, sound: !clashes && sureness.length > 16 && solve(vals, topo, 2).count === 1 };
}
const quarterTurn = (flat) => { const out = new Float32Array(flat.length); for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) out[y * SIDE + x] = flat[(SIDE - 1 - x) * SIDE + y]; return out; };

/**
 * Takes RGBA pixels, ideally about 1000 across. Returns null if there's no grid,
 * or { vals, unsure }: 81 digits (0 for blank) and the cells worth checking.
 */
export function scan(image) {
  const { width: w, height: h } = image, grid = findGrid(inkMap(image), w, h);
  if (!grid || grid.score < 0.6) return null;
  let best = readCells(grid.flat), { flat } = grid;
  // If it doesn't make sense this way up, see whether turning it does.
  for (let turn = 1; turn < 4 && !best.sound; turn++) {
    flat = quarterTurn(flat);
    const r = readCells(flat);
    if (r.sound || r.clashes * 2 < best.clashes) best = r;
  }
  return { vals: best.vals, unsure: best.unsure, score: grid.score };
}
