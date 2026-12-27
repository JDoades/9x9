// Small helpers shared by the engine and the Killer rules. A set of digits is a
// bitmask: bit 0 is 1, bit 8 is 9.
export const ALL = 0x1ff;
export const bit = (d) => 1 << (d - 1);
export const POP = new Uint8Array(512);
for (let i = 1; i < 512; i++) POP[i] = POP[i >> 1] + (i & 1);
export const popcount = (m) => POP[m];
export const digitsOf = (m) => {
  const out = [];
  for (let d = 1; d <= 9; d++) if (m & bit(d)) out.push(d);
  return out;
};
export const lowDigit = (m) => 32 - Math.clz32(m & -m);
export const rowOf = (i) => (i / 9) | 0;
export const colOf = (i) => i % 9;
export const cellName = (i) => `R${rowOf(i) + 1}C${colOf(i) + 1}`;
export const list = (a, and = 'and') => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} ${and} ${a[a.length - 1]}`);
