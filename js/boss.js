// The weekly boss: one brutal puzzle that arrives every Sunday, the same for everyone.
import { generate, TECHNIQUES } from './engine.js';

const BOSSES = [['The Grid Ogre', '👹'], ['Count Nonet', '🧛'], ['The Digit Dragon', '🐲'], ['The Kraken', '🦑'],
  ['The Phantom Pair', '👻'], ['The Number Cruncher', '🤖'], ['The Unsolved', '🧟'], ['Tyrannosaurus Hex', '🦖']];
const TYPES = ['classic', 'killer', 'diagonal', 'hyper'];

/** The date of the Sunday that started this week, by the player's own clock. */
export function bossDay(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function bossOf(k) {
  const [y, m, d] = k.split('-').map(Number), week = Math.floor(Date.UTC(y, m - 1, d) / 6048e5);
  const [name, face] = BOSSES[week % BOSSES.length];
  return { k, name, face, variant: TYPES[week % TYPES.length] };
}
const LEVEL = Object.fromEntries(TECHNIQUES.map((t) => [t.key, t.level]));
const pain = (p) => Object.entries(p.techs).reduce((a, [k, n]) => a + n * ({ 4: 2, 5: 5, 6: 9 }[LEVEL[k]] || 0), 0);
/** The nastiest of a few. Always the same one for the same Sunday. */
export function generateBoss({ boss }) {
  const { variant } = bossOf(boss);
  let worst = null;
  for (let n = 0; n < (variant === 'killer' ? 2 : 5); n++) {
    const p = generate({ variant, diff: 'nightmare', seed: `boss-${boss}-${n}` });
    if (p && (!worst || pain(p) > pain(worst))) worst = p;
  }
  return worst;
}
export const make = (args) => (args.boss ? generateBoss(args) : generate(args));
