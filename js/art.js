// A little picture of each type, for the page where you choose one. It shows
// the thing that makes that type different, and nothing else.

const text = (rows, size = 17) => rows.map((row, r) => [...row].map((c, q) => (c === ' ' ? '' : `<text x="${q * 30 + 15}" y="${r * 30 + 15.5}" font-size="${size}">${c}</text>`)).join('')).join('');
const grid = (n, step) => { let d = ''; for (let k = 1; k < n; k++) d += `M${k * step} 0v90M0 ${k * step}h90`; return `<path class="thin" d="${d}"/>`; };
const box = grid(3, 30), whole = `${grid(9, 10)}<path class="thick" d="M30 0v90M60 0v90M0 30h90M0 60h90"/>`;
const tint = (x, y, w) => `<rect class="tint" x="${x}" y="${y}" width="${w}" height="${w}"/>`;
const ART = {
  classic: () => box + text(['5 8', ' 3 ', '1 6']),
  six: () => `<path class="thin" d="M30 0v90M60 0v90M0 45h90"/>${[[15, 1], [75, 3], [45, 5]].map(([x, n]) => `<text x="${x}" y="${n === 5 ? 68 : 23}" font-size="24">${n}</text>`).join('')}`,
  letters: () => box + text(['A C', ' F ', 'G I']),
  emoji: () => box + text(['🐸 🦊', ' 🐼 ', '🐷 🐥'], 19),
  diagonal: () => Array.from({ length: 9 }, (_, k) => tint(k * 10, k * 10, 10) + (k === 4 ? '' : tint(80 - k * 10, k * 10, 10))).join('') + whole,
  hyper: () => [[10, 10], [50, 10], [10, 50], [50, 50]].map(([x, y]) => tint(x, y, 30)).join('') + whole,
  killer: () => `${box}<path class="cage" d="M4 4h52v22h-52zM64 4h22v52h-22zM4 34h52v22h-52zM4 64h82v22h-82z"/>${[[6, 12, 9], [66, 12, 11], [6, 42, 7], [6, 72, 18]].map(([x, y, n]) => `<text class="sum" x="${x}" y="${y}">${n}</text>`).join('')}`,
  thermo: () => `<g class="line"><path d="M15 75V45L45 15H75" stroke-width="13"/><circle cx="15" cy="75" r="12"/></g>${box}${text([' 78', '4  ', '2  '])}`,
  arrow: () => `<g class="shaft"><circle cx="15" cy="15" r="12.5"/><path d="M27 15H45L75 45V80M69 73l6 8 6-8"/></g>${box}${text(['92 ', '  3', '  4'])}`,
};
export const art = (v) => `<svg class="art" viewBox="-1.5 -1.5 93 93" aria-hidden="true"><rect class="paper" width="90" height="90" rx="7"/>${ART[v]()}<rect class="edge" width="90" height="90" rx="7"/></svg>`;
