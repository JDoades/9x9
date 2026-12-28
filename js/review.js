// A year of sudoku: the numbers, and the picture of them to share. The sums
// don't touch the page, so tests can check them directly.
import { LEVELS, VARIANTS } from './engine.js';

const most = (list) => {
  const n = {};
  for (const x of list) n[x] = (n[x] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0];
};
/** Years with something to show, newest first. */
export const yearsPlayed = (records) => [...new Set(records.map((r) => new Date(r.at).getFullYear()))].sort((a, b) => b - a);

/** `daily` is { date: { slot: result } }, where `on` marks one solved on the day. */
export function yearIn(year, records, daily) {
  const rs = records.filter((r) => new Date(r.at).getFullYear() === year), months = new Array(12).fill(0);
  for (const r of rs) months[new Date(r.at).getMonth()]++;
  let streak = 0, run = 0, prev = null;
  const days = Object.keys(daily).filter((k) => k.startsWith(`${year}-`) && Object.values(daily[k]).some((x) => x.on)).sort();
  for (const k of days) {
    const [y, m, d] = k.split('-').map(Number), at = Date.UTC(y, m - 1, d) / 864e5;
    run = prev === at - 1 ? run + 1 : 1;
    streak = Math.max(streak, run); prev = at;
  }
  const top = Math.max(-1, ...rs.map((r) => LEVELS.findIndex((l) => l.id === r.d)));
  const diff = most(rs.map((r) => r.d)), times = rs.filter((r) => r.d === diff).map((r) => r.t);
  return { year, n: rs.length, time: rs.reduce((a, r) => a + r.t, 0), clean: rs.filter((r) => !r.m && !r.h).length, months, streak,
    dailies: rs.filter((r) => r.k).length, days: days.length, type: VARIANTS.find((v) => v.id === most(rs.map((r) => r.v)))?.name,
    hardest: LEVELS[top]?.name, usual: LEVELS.find((l) => l.id === diff)?.name, best: times.length ? Math.min(...times) : 0 };
}

const spell = (s) => (s >= 36000 ? `${Math.round(s / 3600)} hours` : s >= 3600 ? `${(s / 3600).toFixed(1)} hours` : `${Math.max(1, Math.round(s / 60))} min`);
/** What goes on the picture: a big number, then six more. */
export const facts = (y, fmt) => [
  ['Time played', spell(y.time)], ['No mistakes or hints', `${y.clean}`], ['Dailies solved', `${y.dailies}`],
  ['Longest streak', `${y.streak} ${y.streak === 1 ? 'day' : 'days'}`], ['Favourite type', y.type], [`Best ${y.usual}`, fmt(y.best)],
];
export const spoken = (y, fmt) => `${y.year} in sudoku. ${y.n} ${y.n === 1 ? 'puzzle' : 'puzzles'} solved. ${facts(y, fmt).map(([a, b]) => `${a}: ${b}`).join('. ')}.`;

/** Draws it, 1080 by 1350, which suits both messages and social posts. */
export async function picture(y, { hue, site, fmt, soFar }) {
  const c = document.createElement('canvas'), x = c.getContext('2d'), W = (c.width = 1080), H = (c.height = 1350), pad = 84;
  const font = (size, weight = 700) => (x.font = `${weight} ${size}px 'Atkinson Next', system-ui, sans-serif`);
  try { await Promise.all([400, 700, 800].map((w) => document.fonts.load(`${w} 40px 'Atkinson Next'`))); } catch {}
  /** Shrinks to fit, so long names and big numbers stay inside. */
  const write = (text, px, py, size, weight, room = W - pad * 2) => { font(size, weight); while (x.measureText(text).width > room && size > 20) font((size -= 2), weight); x.fillText(text, px, py); };
  x.fillStyle = `oklch(34% .13 ${hue})`; x.fillRect(0, 0, W, H);
  // A sudoku grid runs off the corner, with a few cells lit.
  x.save(); x.translate(610, -70); x.rotate(0.12);
  for (let r = 0; r < 9; r++) for (let q = 0; q < 9; q++) {
    const lit = (r * 5 + q * 7 + y.n) % 11 === 0;
    x.fillStyle = lit ? `oklch(76% .16 ${(hue + r * 40) % 360})` : '#ffffff12';
    x.beginPath(); x.roundRect(q * 66 + (q / 3 | 0) * 10, r * 66 + (r / 3 | 0) * 10, 58, 58, 10); x.fill();
  }
  x.restore();
  x.fillStyle = '#fff'; x.textBaseline = 'alphabetic';
  write(`My ${y.year} in sudoku`, pad, 150, 58, 700, 620);
  if (soFar) { x.fillStyle = '#ffffffb8'; write('So far', pad, 204, 38, 400); }
  x.fillStyle = '#fff';
  write(y.n.toLocaleString(), pad - 8, 480, 290, 800, 760);
  write(y.n === 1 ? 'puzzle solved' : 'puzzles solved', pad, 552, 54, 700);
  // One bar a month.
  const max = Math.max(1, ...y.months), bw = (W - pad * 2) / 12, base = 790;
  y.months.forEach((n, k) => {
    const h = n ? Math.max(14, (n / max) * 150) : 6, bx = pad + k * bw;
    x.fillStyle = n ? `oklch(78% .15 ${(hue + k * 30) % 360})` : '#ffffff30';
    x.beginPath(); x.roundRect(bx + 8, base - h, bw - 16, h, Math.min(10, h / 2)); x.fill();
    x.fillStyle = '#ffffffb8'; font(28, 400); x.textAlign = 'center'; x.fillText('JFMAMJJASOND'[k], bx + bw / 2, base + 40);
  });
  x.textAlign = 'left';
  facts(y, fmt).forEach(([name, value], k) => {
    const px = pad + (k % 2) * ((W - pad * 2) / 2 + 12), py = 935 + (k >> 1) * 122;
    x.fillStyle = '#fff'; write(value, px, py, 58, 750, (W - pad * 2) / 2 - 24);
    x.fillStyle = '#ffffffb8'; write(name, px, py + 42, 32, 400, (W - pad * 2) / 2 - 24);
  });
  x.fillStyle = '#fff'; write('9×9', pad, 1300, 44, 800);
  x.fillStyle = '#ffffffb8'; font(34, 400); x.textAlign = 'right'; x.fillText(site, W - pad, 1300);
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}
