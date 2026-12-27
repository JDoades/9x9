// What stands in for 1 to 9 on the board. Puzzles, saves and links always use
// numbers. This only changes how they look, and how hints talk about them.
const LETTERS = [...'ABCDEFGHI'];
/** Nine that are easy to tell apart, by colour as well as shape. */
export const PACKS = {
  animals: ['🐸', '🦊', '🐼', '🐷', '🐥', '🐳', '🦄', '🐙', '🐵'],
  food: ['🍓', '🍋', '🥦', '🍇', '🥕', '🍩', '🍟', '🍙', '🍕'],
  silly: ['💩', '👽', '🎃', '😈', '🤡', '🌵', '💎', '⭐', '🚨'],
};
export let symbols = 'numbers';
let set = null;
export function useSymbols(kind, pack) {
  symbols = kind;
  set = kind === 'letters' ? LETTERS : kind === 'emoji' ? PACKS[pack] || PACKS.animals : null;
}
export const sym = (d) => (set && d ? set[d - 1] : d);
/** "an 8", "a B" */
export const an = (d) => `${/^[8AEFHI]$/.test(sym(d)) ? 'an' : 'a'} ${sym(d)}`;
/** Swaps "number" for "letter" or "emoji" in anything said during a game. */
export const words = (text) => (!set ? text : symbols === 'letters' ? text.replace(/number/g, 'letter').replace(/Number/g, 'Letter')
  : text.replace(/\b([Aa]) number\b/g, '$1n emoji').replace(/numbers?/g, 'emoji').replace(/Numbers?/g, 'Emoji'));
