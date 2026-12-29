// Puts scores copied from another copy of the app together with this one's. On
// an iPhone the installed app and the browser can't see each other's, so the
// clipboard carries them. Nothing here is ever lost or counted twice, however
// often it's done. What's pasted could come from anywhere, so each piece is
// rebuilt from parts the app could have made, and anything else is left out.
import { VARIANTS, levelsFor, TECHNIQUES } from './engine.js';
import { packCages, unpackCages } from './cages.js';
import { packLines, unpackLines } from './lines.js';
import { BADGES } from './content.js';

const LINE = '9×9 scores. In 9×9, open Settings and tap Paste my scores.';
export const packScores = (all) => `${LINE}\n${JSON.stringify(all)}`;
export function unpackScores(text) {
  const from = text.indexOf('{');
  if (from < 0 || text.length > 2e7) return null;
  try { const x = JSON.parse(text.slice(from, text.lastIndexOf('}') + 1)); return x?.app === '9x9' && x.data && typeof x.data === 'object' ? x.data : null; } catch { return null; }
}

const whole = (n, max = 1e9) => Number.isInteger(n) && n >= 0 && n <= max;
const real = (n, max = 1e9) => typeof n === 'number' && n >= 0 && n <= max;
const row = (a, n, max) => Array.isArray(a) && a.length === n && a.every((x) => whole(x, max));
const list = (x) => (Array.isArray(x) ? x : []);
const each = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.entries(x) : []);
const isId = (x) => typeof x === 'string' && /^\w{1,60}$/.test(x);
const isDay = (k) => { if (!/^\d{4}-\d\d-\d\d$/.test(k)) return false; const d = new Date(`${k}T00:00:00Z`); return !isNaN(d) && d.toISOString().slice(0, 10) === k; };
const isKind = (v, d) => VARIANTS.some((x) => x.id === v) && levelsFor(v).some((l) => l.id === d);
const isSlot = (s) => { const [v, d, more] = s.split(':'); return more === undefined && isKind(v, d); };
const boxes = (v) => (v === 'six' ? 6 : 9);
const attempt = (fn) => { try { return fn(); } catch { return null; } };

function result(r, n) {
  if (!r || !real(r.t)) return null;
  return { t: r.t, on: r.on === true, m: whole(r.m) ? r.m : 0, h: whole(r.h) ? r.h : 0, p: r.p ? 1 : 0, ...(row(r.marks, n, 7) ? { marks: r.marks.slice() } : {}) };
}
function record(r) {
  if (!r || !isKind(r.v, r.d) || !real(r.t) || !real(r.at, Date.now() + 1728e5)) return null;
  const out = { ...(isId(r.id) ? { id: r.id } : {}), d: r.d, v: r.v, t: r.t, m: whole(r.m) ? r.m : 0, h: whole(r.h) ? r.h : 0, p: r.p ? 1 : 0, at: r.at };
  if (/^[0-7]{6,9}$/.test(r.b)) out.b = r.b;
  if (isDay(r.k)) out.k = r.k; else if (isDay(r.boss)) out.boss = r.boss;
  if (typeof r.q === 'string' && /^p=\d{36,81}&v=\w+(&[kl]=[\w.~!$-]+)?$/.test(r.q)) out.q = r.q;
  return out;
}
/** The puzzle itself, with its cages or lines, or null. */
function puzzle(x) {
  if (!x || !isId(x.id) || !isKind(x.variant, x.diff) || !/^\d{81}$/.test(x.given) || !/^\d{81}$/.test(x.solution)) return null;
  const out = { id: x.id, variant: x.variant, diff: x.diff, given: x.given, solution: x.solution };
  if (x.variant === 'killer' && !(out.cages = attempt(() => unpackCages(packCages(x.cages))))) return null;
  if (VARIANTS.find((v) => v.id === x.variant).lines && !(out.lines = attempt(() => unpackLines(packLines(x.lines), x.variant)))) return null;
  return out;
}
const moves = (log) => (Array.isArray(log) && log.length < 5000 && log.every((m) => Array.isArray(m) && m.length >= 3 && m.length <= 4 && real(m[0]) && whole(m[1], 80) && whole(m[2], 9) && whole(m[3] ?? 0, 9)) ? log.map((m) => m.slice()) : null);
const pace = (p) => (row(p, 9, 99) ? p.slice() : null);
function openGame(x) {
  const p = puzzle(x), dated = x?.kind === 'daily' || x?.kind === 'boss';
  if (!p || x.done || !(dated ? isDay(x.date) : ['normal', 'custom', 'challenge'].includes(x.kind))) return null;
  if (!row(x.values, 81, 9) || !['notes', 'elim', 'colors'].every((k) => row(x[k], 81, 1023)) || !real(x.t)) return null;
  const out = { ...p, kind: x.kind, ...(dated ? { date: x.date } : {}), values: x.values.slice(), notes: x.notes.slice(), elim: x.elim.slice(), colors: x.colors.slice(), log: moves(x.log) || [], undo: [], redo: [], t: x.t,
    mistakes: 0, hints: 0, checks: 0, marks: row(x.marks, boxes(x.variant), 7) ? x.marks.slice() : new Array(boxes(x.variant)).fill(0), updated: real(x.updated, Date.now()) ? x.updated : 0 };
  for (const k of ['mistakes', 'hints', 'checks']) if (whole(x[k])) out[k] = x[k];
  for (const k of ['poss', 'possAll', 'usedPoss', 'replay', 'noLimit', 'offered', 'revealed']) out[k] = x[k] === true;
  const rival = (r) => ({ t: r.t, pace: pace(r.pace) });
  if (x.kind === 'challenge') { if (!real(x.beat?.t) || !x.beat.t) return null; out.beat = { ...rival(x.beat), h: whole(x.beat.h) ? x.beat.h : 0 }; }
  out.ghost = real(x.ghost?.t) && x.ghost.t ? { ...rival(x.ghost), ...(x.ghost.friend === true ? { friend: true } : {}) } : null;
  return out;
}

/**
 * Everything in `mine`, plus whatever `theirs` adds. Both are what a backup
 * holds. `added` counts the results and unfinished games that weren't here.
 */
export function merge(mine, theirs) {
  const out = { ...mine }, added = { results: 0, games: 0 };
  // Results. One of each daily and boss, because only the first solve counts.
  const same = (r) => (r.k ? `${r.k}:${r.v}:${r.d}` : r.boss ? `boss:${r.boss}` : r.id || `${r.at}:${r.t}`);
  const records = list(mine.records).slice(), seen = new Set(records.flatMap((r) => [same(r), r.id].filter(Boolean)));
  for (const r of list(theirs.records).map(record)) if (r && !seen.has(same(r)) && !seen.has(r.id)) { seen.add(same(r)); records.push(r); added.results++; }
  records.sort((a, b) => a.at - b.at);
  out.records = records.slice(-2000).map((r, i, all) => { if (i >= all.length - 20 || !r.q) return r; const { q, ...rest } = r; return rest; });

  out.daily = Object.fromEntries(Object.entries(mine.daily || {}).map(([k, x]) => [k, { ...x }]));
  for (const [k, day] of each(theirs.daily)) if (isDay(k)) for (const [s, x] of each(day)) {
    const r = isSlot(s) && result(x, boxes(s.split(':')[0])), was = out.daily[k]?.[s];
    if (r && (!was || (r.on && !was.on))) (out.daily[k] ||= {})[s] = r; // solved on the day is what streaks need
  }
  out.bosses = { ...mine.bosses };
  for (const [k, x] of each(theirs.bosses)) { const r = isDay(k) && !out.bosses[k] && result(x, 9); if (r) { delete r.on; out.bosses[k] = r; } }
  out.badges = { ...mine.badges };
  for (const [k, at] of each(theirs.badges)) if (BADGES.some((b) => b.id === k) && real(at, Date.now()) && at) out.badges[k] = Math.min(at, out.badges[k] ?? Infinity);
  out.ghosts = { ...mine.ghosts };
  for (const [s, x] of each(theirs.ghosts)) if (isSlot(s) && real(x?.t) && x.t && pace(x.pace) && !(out.ghosts[s]?.t <= x.t)) out.ghosts[s] = { t: x.t, pace: pace(x.pace) };
  out.coach = { ...mine.coach };
  for (const [k, c] of each(theirs.coach)) if (TECHNIQUES.some((t) => t.key === k) && whole(c?.n) && whole(c.ok) && !(out.coach[k]?.at >= (c.at || 0))) out.coach[k] = { n: c.n, ok: c.ok, at: real(c.at, Date.now()) ? c.at : 0 };

  const films = list(mine.replays), have = new Set(films.map((x) => x.id));
  out.replays = [...films, ...list(theirs.replays).map((x) => { const p = puzzle(x), log = p && moves(x.log); return log?.length && real(x.t) && !have.has(p.id) ? { ...p, log, t: x.t } : null; }).filter(Boolean)];
  if (out.replays.length > 15) { const at = new Map(out.records.map((r) => [r.id, r.at])); out.replays = out.replays.sort((a, b) => (at.get(b.id) || 0) - (at.get(a.id) || 0)).slice(0, 15); }

  // Unfinished games. Of two goes at the same one, the one that got further.
  const over = new Set(out.records.map((r) => r.id)), done = (x) => over.has(x.id) || (x.kind === 'daily' && !x.replay && out.daily[x.date]?.[`${x.variant}:${x.diff}`]) || (x.kind === 'boss' && !x.replay && out.bosses[x.date]);
  const name = (x) => (x.kind === 'daily' ? `${x.date}:${x.variant}:${x.diff}` : x.kind === 'boss' ? `boss:${x.date}` : x.id), full = (x) => x.values.filter(Boolean).length;
  const games = new Map(list(mine.games).map((x) => [name(x), x]));
  for (const x of list(theirs.games).map(openGame)) if (x && !done(x)) { const was = games.get(name(x)); if (!was) added.games++; if (!was || full(x) > full(was)) games.set(name(x), x); }
  out.games = [...games.values()].filter((x) => !done(x) || (list(mine.games).includes(x) && !over.has(x.id))).sort((a, b) => (b.updated || 0) - (a.updated || 0)).slice(0, 30);

  out.prefs = { ...mine.prefs, ...(theirs.prefs?.taught === true ? { taught: true } : {}) };
  return { data: out, added };
}
