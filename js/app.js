import { LEVELS, VARIANTS, TECHNIQUES, levelById, levelsFor, topology, candidates, makeState, nextStep, stepFor, inspect,
  bit, popcount, digitsOf, rowOf, colOf, cellName, list } from './engine.js';
import { cageState, comboText, packCages, unpackCages } from './cages.js';
import { lineName, lineOff, lineSVG, lineText, packLines, unpackLines } from './lines.js';
import { load, save, exportAll, importAll, wipe, DEFAULTS, run, fillPool, takePuzzle } from './store.js';
import { explain, explainWrong } from './explain.js';
import { asked, found, weakest, boardAt, stuckMoments } from './coach.js';
import * as fx from './effects.js';
import { art } from './art.js';
import { merge, packScores, unpackScores } from './merge.js';
import { LESSONS, reason, shapeOf } from './tour.js';
import EXAMPLES from './examples.js';
import { ICONS, TIPS, NO_PRACTICE, BADGES } from './content.js';
import { RELEASE } from './version.js';
import * as rewards from './rewards.js';
import { bossDay, bossOf } from './boss.js';
import { yearsPlayed, yearIn, spoken, picture, play, WIDTH, HEIGHT } from './review.js';
import { sym, an, words, symbols, useSymbols, PACKS } from './symbols.js';

const $ = (s, el = document) => el.querySelector(s);
const app = $('#app'), tabs = $('#tabs'), sheetWrap = $('#sheet-wrap'), sheet = $('#sheet'), toastEl = $('#toast');
const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
const setPossAll = (on) => { if (!g || view !== 'game' || g.done) return; g.possAll = on; g.poss = true; paint(); saveGame(); };
const plural = (n, w, p = `${w}s`) => `${n} ${n === 1 ? w : p}`;
const variantOf = (id) => VARIANTS.find((v) => v.id === id), variantName = (id) => variantOf(id).name;
const techName = (key) => TECHNIQUES.find((t) => t.key === key).name, inText = (key) => techName(key).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
const upper = (s) => s[0].toUpperCase() + s.slice(1);

// ------------------------------------------------------------------ dailies

const fromKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
// There used to be one daily, whose type and difficulty went by the day of the
// week. That one keeps its original seed, so past results still match.
const ONCE = [ // Sunday first
  ['evil', 'classic'], ['easy', 'classic'], ['medium', 'classic'], ['medium', 'diagonal'],
  ['hard', 'classic'], ['hard', 'hyper'], ['expert', 'classic'],
];
const slot = (variant, diff) => `${variant}:${diff}`;
const onceSlot = (k) => { const [diff, variant] = ONCE[fromKey(k).getDay()]; return slot(variant, diff); };
const dailyArgs = (k, variant, diff) => ({ variant, diff, seed: slot(variant, diff) === onceSlot(k) ? `daily-${k}` : `daily-${k}-${variant}-${diff}` });
/** Results are kept as { date: { 'classic:hard': result } }. Older saves had one result per date. */
function sortDailies(all) {
  return Object.fromEntries(Object.entries(all).map(([k, r]) => [k, typeof r?.t === 'number' ? { [onceSlot(k)]: r } : r]));
}

// ------------------------------------------------------------------- state

let S = { ...DEFAULTS, ...load('settings', {}) };
// This was `pad`, and one row unless changed. The new name lets everyone start with bigger keys.
if (S.pad) { if (S.pad === 'grid') S.keys = 'grid'; delete S.pad; }
let games = load('games', []);
// The first guided game was one lesson with different steps. Any still open carry on as ordinary games.
games.forEach((x) => { if (x.kind === 'tour' && !LESSONS[x.lesson]) x.tour = null; });
let records = load('records', []);
let daily = sortDailies(load('daily', {}));
let badges = load('badges', {});
let prefs = { variant: 'classic', ...load('prefs', {}) };
let replays = load('replays', []);   // the last few finished games, move by move
let coach = load('coach', {});
let bosses = load('bosses', {});     // { Sunday's date: result }
let ghosts = load('ghosts', {});     // the pace of each best game

let view = 'home';
let g = null;                 // game on screen
let sel = new Set(), cursor = -1;
let mode = 'digit';           // digit | notes | colour
let hint = null;
let paused = false, busy = false;
let flagged = new Set();      // cells marked wrong by "Check my answers"
let draft = null;             // puzzle being typed in
let month = null;             // calendar month on show
let day = null;               // day whose puzzles are on show
let film = null;              // replay being watched
let won = null;               // the last result shown, so it can be opened again
let statVariant = 'all';
let installEvent = null;

const zeros = () => new Array(81).fill(0);
const saveSettings = () => save('settings', S);
const savePrefs = () => save('prefs', prefs);
function saveGame() {
  if (!g || g.done) return;
  g.updated = Date.now();
  games = [g, ...games.filter((x) => x.id !== g.id)].slice(0, 30);
  if (!save('games', games) && !saveGame.warned) {
    saveGame.warned = true;
    toast('Your browser is blocking storage, so this game won’t be saved.');
  }
}

const fmt = (s) => {
  s = Math.floor(s);
  const h = (s / 3600) | 0, m = ((s % 3600) / 60) | 0, x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const niceDay = (k) => fromKey(k).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const resultsOn = (k) => Object.values(daily[k] || {});
const solvedOn = (k, variant, diff) => daily[k]?.[slot(variant, diff)];
const openDaily = (k, variant, diff) => games.find((x) => x.kind === 'daily' && x.date === k && x.variant === variant && x.diff === diff);

const streaks = () => rewards.streaks(daily, dayKey());
/** Rewards are worked out from results, so look again whenever there's a new one. */
const standingNow = () => rewards.standing(daily, bosses, dayKey());
let standing = standingNow();
const owned = (kind, v) => !rewards.UNLOCKS.some((u) => u.id === `${kind}:${v}`) || standing.open.includes(`${kind}:${v}`);
const bestTime = (diff, variant) => records.reduce((b, r) => (r.d === diff && (!variant || r.v === variant) && r.t < b ? r.t : b), Infinity);

// ---------------------------------------------------------------- feedback

const stillMotion = matchMedia('(prefers-reduced-motion: reduce)');
const animated = () => S.motion && !stillMotion.matches;
const buzz = (p) => { if (S.haptics) try { navigator.vibrate?.(p); } catch {} };
let audio = null;
function tone(freqs, len = 0.09, gap = 0.07, wait = 0) {
  if (!S.sounds) return;
  try {
    // On iPhones: obey the silent switch, and play over music instead of stopping it.
    if (!audio && navigator.audioSession) navigator.audioSession.type = 'ambient';
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
    freqs.forEach((f, k) => {
      const o = audio.createOscillator(), a = audio.createGain(), t = audio.currentTime + wait + k * gap;
      o.type = 'triangle'; o.frequency.value = f;
      a.gain.setValueAtTime(0.0001, t);
      a.gain.exponentialRampToValueAtTime(0.14, t + 0.01);
      a.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(a).connect(audio.destination);
      o.start(t); o.stop(t + len + 0.02);
    });
  } catch {}
}

let toastTimer;
function toast(msg, action, ms = action ? 9000 : 3200) {
  clearTimeout(toastTimer);
  toastEl.innerHTML = `<span></span>${action ? `<button>${action.label}</button>` : ''}`;
  toastEl.firstChild.textContent = words(msg);
  if (action) toastEl.lastChild.onclick = () => { hideToast(); action.run(); };
  toastEl.classList.add('on');
  toastTimer = setTimeout(hideToast, ms);
}
const hideToast = () => { toastEl.classList.remove('on'); clearTimeout(toastTimer); };

let sheetClosed = null, returnFocus = null;
function openSheet(html, onClose = null) {
  if (sheetWrap.hidden) returnFocus = document.activeElement;
  sheet.innerHTML = html;
  sheet.scrollTop = 0;
  sheetWrap.hidden = false;
  sheetClosed = onClose;
  sheet.focus({ preventScroll: true });
  guard();
}
function closeSheet() {
  if (sheetWrap.hidden) return;
  sheetWrap.hidden = true;
  sheet.innerHTML = '';
  const cb = sheetClosed; sheetClosed = null;
  returnFocus?.isConnected && returnFocus.focus({ preventScroll: true });
  cb?.();
}
const sheetOpen = () => !sheetWrap.hidden;
const sheetHead = (t) => `<div class="sheet-head"><h2>${t}</h2><button class="icon-btn" data-act="closeSheet" aria-label="Close">${icon('close')}</button></div>`;
function confirmSheet(title, body, yes, fn, danger = true) {
  openSheet(`<h2>${title}</h2><p>${body}</p><div class="stack"><button class="btn ${danger ? 'danger' : 'primary'}" id="yes">${yes}</button><button class="btn" data-act="closeSheet">Cancel</button></div>`);
  $('#yes').onclick = () => { closeSheet(); fn(); };
}

// One spare history entry makes the phone's back gesture step back inside the
// app rather than closing it.
function guard() { try { if (!history.state?.in) history.pushState({ in: 1 }, ''); } catch {} }
addEventListener('popstate', () => {
  if (sheetOpen()) closeSheet();
  else if (hint && view !== 'watch') { hint = null; paint(); }
  else if (film?.won) backToResult();
  else if (view !== 'home') go(above());
  if (view !== 'home') guard();
});

// ----------------------------------------------------------------- theming

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const root = document.documentElement;
  root.dataset.theme = S.theme === 'auto' ? (darkQuery.matches ? 'night' : 'day') : S.theme;
  root.dataset.accent = S.accent;
  root.dataset.digits = S.digits;
  fx.confetti(S.confetti);
  root.classList.toggle('still', !S.motion);
  $('meta[name=theme-color]').content = getComputedStyle(root).getPropertyValue('--bg').trim();
}
darkQuery.addEventListener('change', applyTheme);

// ------------------------------------------------------------------- views

const above = () => (view === 'watch' ? 'learn' : view === 'replay' ? film.from : view === 'level' || view === 'create' ? 'choose' : view !== 'game' ? 'home' : g.kind === 'practice' ? 'learn' : ['daily', 'boss'].includes(g.kind) ? cameFrom : 'home');
const onBoard = () => view === 'game' || view === 'replay' || view === 'watch';
function go(v) {
  if (view === 'game' && v !== 'game') { saveGame(); releaseWake(); hideToast(); }
  if (film) { clearTimeout(film.timer); if (v !== 'replay') film = null; }
  fx.stop();
  view = v; hint = null;
  if (v !== 'home') guard();
  render();
  scrollTo(0, 0);
}
function render() {
  useSymbols(onBoard() ? g.variant : '', S.pack);
  document.body.dataset.view = view;
  const full = onBoard() || view === 'create';
  tabs.hidden = full;
  if (!full) tabs.innerHTML = [['home', 'Play', 'tabPlay'], ['daily', 'Daily', 'tabDaily'], ['stats', 'Stats', 'tabStats'], ['learn', 'Learn', 'tabLearn']]
    .map(([v, n, i]) => `<button data-act="go" data-v="${v}" ${(['choose', 'level'].includes(view) ? 'home' : view) === v ? 'aria-current="page"' : ''}>${icon(i)}<span>${n}</span></button>`).join('');
  ({ home: viewHome, choose: viewChoose, level: viewLevel, daily: viewDaily, stats: viewStats, learn: viewLearn, game: viewGame, create: viewCreate, watch: viewWatch, replay: viewReplay })[view]();
}
const pageHead = (t) => `<header class="page-head"><h1>${t}</h1><button class="icon-btn" data-act="settings" aria-label="Settings">${icon('gear')}</button></header>`;
const dots = (n) => `<span class="dots" aria-hidden="true">${Array.from({ length: 9 }, (_, k) => `<i class="${k < n ? 'on' : ''}"></i>`).join('')}</span>`;
const filled = (x) => { let e = 0, t = 0; for (const i of topology(x.variant).cells) if (x.given[i] === '0') { t++; if (x.values[i]) e++; } return Math.round((e / t) * 100); };
const gameTitle = (x) => x.kind === 'boss' ? bossOf(x.date).name : x.kind === 'custom' ? 'Your puzzle' : x.kind === 'practice' ? 'Practice' : x.kind === 'tour' ? LESSONS[x.lesson]?.name || 'First game' : levelById(x.diff).name;
function mini(x) {
  const t = topology(x.variant), w = t.n * 10, bh = w / 3;
  const s = t.cells.filter((i) => x.values[i]).map((i) => `<rect x="${colOf(i) * 10 + 1.5}" y="${rowOf(i) * 10 + 1.5}" width="7" height="7" rx="1.5" class="${x.given[i] !== '0' ? 'gv' : 'us'}"/>`).join('');
  return `<svg class="mini" viewBox="0 0 ${w} ${w}" aria-hidden="true">${s}<path d="M30 0v${w}${t.n > 6 ? `M60 0v${w}` : ''}M0 ${bh}h${w}M0 ${bh * 2}h${w}"/></svg>`;
}
const kinds = (act, now, opts = VARIANTS) => `<div class="seg many ${opts.length % 3 ? '' : 'by3'}" role="group" aria-label="Type of sudoku">${opts.map((v) => `<button data-act="${act}" data-v="${v.id}" aria-pressed="${now === v.id}">${v.name}</button>`).join('')}</div>`;
const lockedBtn = (id, name) => `<button data-act="locked" data-id="${id}" aria-label="${name}, locked">${icon('lock')}${name}</button>`;
/** Emoji sudoku comes in a few sets. The choice covers every Emoji game. */
const packs = (variant) => (variant !== 'emoji' ? '' : `<div class="seg packs" role="group" aria-label="Which emoji">${Object.entries(PACKS).map(([k, p]) => (owned('pack', k) ? `<button data-act="pack" data-v="${k}" aria-pressed="${S.pack === k}">${p[0]} ${upper(k)}</button>` : lockedBtn(`pack:${k}`, upper(k)))).join('')}</div><p class="hintline">${PACKS[S.pack].join(' ')}</p>`);
/** A box for each difficulty, showing how that day's puzzle went. */
function dailyBoxes(k, variant) {
  const levels = levelsFor(variant);
  return `<div class="boxes ${levels.length % 3 && levels.length !== 5 ? '' : 'by3'}" role="group" aria-label="Difficulty">${levels.map((l) => {
    const r = solvedOn(k, variant, l.id), open = openDaily(k, variant, l.id);
    return `<button data-act="playDaily" data-k="${k}" data-d="${l.id}" class="${r ? (r.on ? 'done' : 'late') : open ? 'open' : ''}"
      aria-label="${l.name}, ${r ? `solved in ${fmt(r.t)}` : open ? `${filled(open)}% filled` : 'not started'}">${r ? icon('tick') : dots(LEVELS.indexOf(l) + 1)}<strong>${l.name}</strong><span class="num">${r ? fmt(r.t) : open ? `${filled(open)}%` : 'Play'}</span></button>`;
  }).join('')}</div>`;
}
/** Shares everything solved that day, once there's something to share. */
function shareDayButton(k) {
  const n = resultsOn(k).length;
  return n ? `<button class="btn wide" data-act="shareDay" data-k="${k}">Share ${k === dayKey() ? 'today’s' : 'that day’s'} ${n > 1 ? 'results' : 'result'}</button>` : '';
}
/** The day's Easy, Medium and Hard in one type, on the day itself. */
function hatLine(k, variant) {
  const got = rewards.hatOn(daily, k, variant);
  if (got.length === 3) return `<button class="btn wide" data-act="shareHat" data-k="${k}" data-t="${variant}">🎩 Share your hat-trick</button>`;
  return k === dayKey() && levelsFor(variant).some((l) => l.id === 'hard') ? `<p class="hintline">🎩 Solve Easy, Medium and Hard today for a hat-trick.${got.length ? ` ${got.length} of 3 so far.` : ''}</p>` : '';
}
const isNew = () => !records.length && !prefs.taught;
/** The way into a type's own lesson. It stands out until they've solved one. */
function lessonLink(v) {
  const card = (k, title, say) => `<button class="row card learn" data-act="tour" data-k="${k}">${icon('tabLearn')}<span class="grow"><strong>${title}</strong><span>${say}</span></span><span class="end">Show me</span></button>`;
  if (v === 'classic') return isNew() ? card('rules', 'Never played?', 'We’ll start from the very beginning.') : '';
  return records.some((r) => r.v === v) ? `<button class="text-btn" data-act="tour" data-k="${v}">How ${variantName(v)} works</button>` : card(v, `New to ${variantName(v)}?`, 'Learn it on a very easy one.');
}
/** Kept to what anyone needs: carry on, or play. This week's boss waits here until it's beaten, but not for someone brand new. */
function viewHome() {
  const cur = games[0], st = streaks().now, fresh = isNew() && (!cur || (cur.kind === 'tour' && !cur.lesson));
  app.innerHTML = `<div class="home">${pageHead('<button data-act="about" aria-label="9×9. Version and what’s new">9×9</button>')}
  <div class="middle">${cur ? `<button class="continue" data-act="resume" data-id="${cur.id}">${mini(cur)}
    <span class="grow"><strong>Continue</strong><span>${cur.kind === 'daily' ? `${cur.date === dayKey() ? 'Today’s' : 'Daily'} ${gameTitle(cur)}` : gameTitle(cur)}${cur.variant !== 'classic' && cur.kind !== 'tour' ? `, ${variantName(cur.variant)}` : ''}</span><span class="num">${fmt(cur.t)}, ${filled(cur)}% filled</span></span></button>` : art('classic')}
  <button class="btn primary play" data-act="play">${icon('play')}Play now</button>
  ${fresh ? `<button class="btn big" data-act="tour">Never played? Learn how</button>` : ''}
  ${st ? `<p class="streak">${icon('flame')}${plural(st, 'day')} in a row</p>` : ''}${isNew() || bosses[bossDay()] || (cur && cur === openBoss(bossDay())) ? '' : bossCard()}${reviewCard()}</div>
  ${standalone() ? `${isNew() ? '<button class="text-btn" data-act="bring">Bring my scores from the browser</button>' : ''}<button class="text-btn" data-act="openCopied">Open a copied link</button>` : '<button class="text-btn" data-act="install">Install 9×9 on this device</button>'}</div>`;
}
const stepHead = (t, back) => `<header class="page-head step"><button class="icon-btn" data-act="go" data-v="${back}" aria-label="Back">${icon('back')}</button><h1>${t}</h1></header>`;
const EASY_TYPES = ['classic', 'six', 'letters', 'emoji'];
/** First, which type. */
function viewChoose() {
  const last = records.length > 1 && records[records.length - 1].v;
  const list = (vs) => `<div class="types">${vs.map((v) => `<button class="row card" data-act="type" data-v="${v.id}">${art(v.id)}<span class="grow"><strong>${v.name}${v.id === last ? ' <small class="tag">Last played</small>' : ''}</strong><span>${v.blurb}</span></span></button>`).join('')}</div>`;
  app.innerHTML = stepHead('Choose a game', 'home') + `
  ${games.length > 1 ? `<button class="text-btn" data-act="saved">${plural(games.length, 'unfinished game')}</button>` : ''}
  ${list(EASY_TYPES.map(variantOf))}
  <h2 class="section">With an extra rule</h2>${list(VARIANTS.filter((v) => !EASY_TYPES.includes(v.id)))}
  <h2 class="section">Got one on paper?</h2>
  <div class="duo"><button class="btn" data-act="scan">${icon('camera')}Scan it</button><button class="btn" data-act="create">${icon('notes')}Enter it</button></div>`;
}
/** Then how hard. */
function viewLevel() {
  const kind = variantOf(prefs.variant);
  app.innerHTML = stepHead('How hard?', 'choose') + `
  <div class="chosen">${art(kind.id)}<span class="grow"><strong>${kind.name}</strong><span>${kind.blurb}</span></span></div>${packs(kind.id)}${lessonLink(kind.id)}
  <div class="list levels">${levelsFor(kind.id).map((l) => { const b = bestTime(l.id, kind.id); return `<button class="row" data-act="newGame" data-d="${l.id}">${dots(LEVELS.indexOf(l) + 1)}
    <span class="grow"><strong>${l.name}</strong><span>${l.blurb}</span></span><span class="end num">${b < Infinity ? `<small>Best</small> ${fmt(b)}` : ''}</span></button>`; }).join('')}</div>`;
}

// ---- the weekly boss

const openBoss = (k) => games.find((x) => x.kind === 'boss' && x.date === k);
function bossCard() {
  const b = bossOf(bossDay()), r = bosses[b.k], open = openBoss(b.k), type = `Nightmare ${variantName(b.variant)}`;
  return `<button class="row card boss" data-act="boss"><span class="face" aria-hidden="true">${b.face}</span><span class="grow"><strong>${b.name}</strong><span>${r ? `Beaten in ${fmt(r.t)}. A new boss comes on Sunday.` : open ? `${100 - filled(open)}% health left` : `This week’s boss. ${type}.`}</span></span>${r ? `<span class="end">${icon('tick')}</span>` : icon('next')}</button>`;
}
async function playBoss(k = bossDay(), again) {
  const b = bossOf(k), open = openBoss(b.k);
  cameFrom = view === 'daily' ? 'daily' : 'home';
  if (!again && bosses[b.k]) return bossResult(b.k);
  if (open) { g = open; return enterGame(); }
  await loading(`Waking ${b.name.replace(/^The/, 'the')}`, () => takePuzzle(`boss:${b.k}`, { boss: b.k }), (p) => openGame(p, { kind: 'boss', date: b.k }));
}
function bossResult(k) {
  const b = bossOf(k), r = bosses[k];
  openSheet(`<div class="result"><p class="face big" aria-hidden="true">${b.face}</p><h2>${b.name}, beaten</h2><p class="time num">${fmt(r.t)}</p><p>${howItWent(r.m, r.h, r.p)}</p>${gridHTML(r.marks)}
    <div class="stack"><button class="btn primary" data-act="shareBoss" data-k="${k}">Share result</button><div class="duo"><button class="btn" data-act="bossAgain" data-k="${k}">Fight again</button><button class="btn" data-act="closeSheet">Done</button></div></div></div>`);
  if (animated()) fx.rain(sheet);
}
function shareBoss(k) {
  const b = bossOf(k), r = bosses[k];
  if (r) share([`9×9 Weekly Boss, ${shortDay(k)}`, `${b.face} ${b.name} beaten in ${fmt(r.t)}`, scoreLine(r), '', emojiGrid(r.marks), '', `${baseURL()}#boss=${k}`].join('\n'));
}

// ---- trophies

const CUP = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold' };
const monthName = (m, how = { month: 'long' }) => fromKey(`${m}-01`).toLocaleDateString(undefined, how);
const cup = (c) => `<span class="cup ${c || 'none'}">${icon('cup')}</span>`;
function shelf() {
  const now = dayKey().slice(0, 7), cur = standing.trophies.find((t) => t.month === now) || { month: now, days: 0, next: 10, nextCup: 'bronze', cup: '' }, won = standing.trophies.filter((t) => t.cup && t.month !== now).reverse();
  return `<h2 class="section">Trophies <small>${standing.cups}</small></h2>
  <div class="row card">${cup(cur.cup)}<span class="grow"><strong>${monthName(cur.month)}</strong><span>${plural(cur.days, 'day')} played. ${cur.next ? `${cur.next} more for ${CUP[cur.nextCup].toLowerCase()}.` : 'That’s every single day.'}</span></span></div>
  ${won.length ? `<ul class="shelf">${won.map((t) => `<li>${cup(t.cup)}<strong>${monthName(t.month, { month: 'short', year: '2-digit' })}</strong><span>${t.days} days</span></li>`).join('')}</ul>` : ''}
  <p class="hintline">Solve a daily on 10 days of a month for bronze, 20 for silver, and every day for gold.</p>
  <h2 class="section">Unlocked <small>${standing.open.length} of ${rewards.UNLOCKS.length}</small></h2>
  <ul class="badges">${rewards.UNLOCKS.map((u) => `<li class="${standing.open.includes(u.id) ? 'got' : ''}">${icon(standing.open.includes(u.id) ? 'tick' : 'lock')}<span><strong>${u.name}</strong><span>${u.how}</span></span></li>`).join('')}</ul>`;
}
/** Everything a win has just earned, for the result page. */
function earned(before, after) {
  const out = [], month = dayKey().slice(0, 7), was = before.trophies.find((t) => t.month === month)?.cup, now = after.trophies.find((t) => t.month === month);
  if (now?.cup && now.cup !== was) out.push({ art: cup(now.cup), name: `${CUP[now.cup]} trophy`, how: `${plural(now.days, 'day')} played in ${monthName(month)}` });
  if (after.streak.savers > before.streak.savers) out.push({ art: icon('shield'), name: 'Streak saver', how: 'If you miss a day, this keeps your streak going' });
  for (const u of rewards.UNLOCKS) if (after.open.includes(u.id) && !before.open.includes(u.id)) out.push({ art: icon('tick'), name: `${u.name} unlocked`, how: u.id.startsWith('pack') ? 'Pick it when you play Emoji' : 'Pick it in Settings, under Appearance' });
  return out;
}

// ---- year in review

/** From Boxing Day until 7 January, the home page and Stats offer the year that's ending. */
function reviewCard() {
  const now = new Date(), m = now.getMonth(), d = now.getDate(), year = m === 0 && d <= 7 ? now.getFullYear() - 1 : m === 11 && d >= 26 ? now.getFullYear() : 0;
  return year && yearsPlayed(records).includes(year)
    ? `<button class="row card review" data-act="review" data-y="${year}">${icon('tabStats')}<span class="grow"><strong>Your ${year} in sudoku</strong><span>See your year, and share it.</span></span>${icon('next')}</button>` : '';
}
let playPoster = null;
let poster = null; // the picture on show, ready to share the moment it's tapped
async function reviewSheet(year) {
  const all = yearsPlayed(records), y = yearIn(year, records, daily), now = new Date();
  poster = null;
  openSheet(sheetHead(`Your ${year}`) + `${all.length > 1 ? `<div class="seg" role="group" aria-label="Year">${all.slice(0, 4).map((v) => `<button data-act="review" data-y="${v}" aria-pressed="${v === year}">${v}</button>`).join('')}</div>` : ''}
    <div class="poster" id="poster"><canvas width="${WIDTH}" height="${HEIGHT}" role="img" aria-label="${spoken(y, fmt)}"></canvas></div>
    <div class="stack"><button class="btn primary" data-act="sharePoster" disabled>Share picture</button>${animated() ? '<button class="btn" data-act="replayPoster">Play it again</button>' : ''}</div>
    <p class="hintline">Counts what’s saved on this device.</p>`, () => { if (poster) URL.revokeObjectURL(poster.url); poster = null; });
  const box = $('#poster'), hue = +getComputedStyle(document.documentElement).getPropertyValue('--hue') || 258;
  const opts = { hue, fmt, site: location.host, soFar: year === now.getFullYear() && (now.getMonth() < 11 || now.getDate() < 26) };
  playPoster = () => { const old = $('canvas', box), fresh = old.cloneNode(); old.replaceWith(fresh); play(fresh, y, opts, animated()); };
  playPoster();
  const blob = await picture(y, opts);
  if (!box.isConnected) return;
  if (!blob) return;
  poster = { file: new File([blob], `9x9-${year}.png`, { type: 'image/png' }), url: URL.createObjectURL(blob) };
  $('[data-act=sharePoster]').disabled = false;
}
async function sharePoster() {
  const { file, url } = poster;
  if (navigator.canShare?.({ files: [file] })) { try { return await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = url; a.download = file.name; a.click();
  toast('Picture saved.');
}

function viewDaily() {
  const now = new Date(), today = dayKey();
  day = day && day <= today ? day : today;
  month ||= new Date(now.getFullYear(), now.getMonth(), 1);
  const y = month.getFullYear(), m = month.getMonth(), lead = (new Date(y, m, 1).getDay() + 6) % 7;
  const days = new Date(y, m + 1, 0).getDate(), s = streaks(), saved = new Set(s.saved);
  let cells = '<i></i>'.repeat(lead);
  for (let d = 1; d <= days; d++) {
    const k = dayKey(new Date(y, m, d)), rs = resultsOn(k), open = games.some((x) => x.kind === 'daily' && x.date === k);
    cells += `<button data-act="pickDay" data-k="${k}" class="${rs.some((r) => r.on) ? 'done' : rs.length ? 'late' : open ? 'open' : ''} ${saved.has(k) ? 'saved' : ''} ${k === today ? 'today' : ''}" aria-pressed="${k === day}" ${k > today ? 'disabled' : ''}
      aria-label="${niceDay(k)}${rs.length ? `, ${rs.length} solved` : open ? ', in progress' : ''}${saved.has(k) ? ', streak saved' : ''}">${d}</button>`;
  }
  const nextOff = y === now.getFullYear() && m === now.getMonth();
  app.innerHTML = pageHead('Daily') + `
  <div class="day-head"><p>${day === today ? 'Today' : 'Looking back at'}</p><h2>${niceDay(day)}</h2></div>
  ${kinds('variant', prefs.variant)}<div class="gap"></div>${packs(prefs.variant)}${dailyBoxes(day, prefs.variant)}
  ${shareDayButton(day)}${hatLine(day, prefs.variant)}
  ${lessonLink(prefs.variant)}<h2 class="section">Weekly boss</h2>${bossCard()}
  <dl class="figures"><div><dt>Current streak</dt><dd>${s.now}</dd></div><div><dt>Longest streak</dt><dd>${s.best}</dd></div><div><dt>Dailies solved</dt><dd>${Object.keys(daily).reduce((a, k) => a + resultsOn(k).length, 0)}</dd></div></dl>
  <div class="row card savers">${icon('shield')}<span class="grow"><strong>${plural(s.savers, 'streak saver')}</strong><span>${s.savers ? 'Used by itself if you miss a day.' : 'Keeps your streak going if you miss a day.'} ${s.toSaver ? `${plural(s.toSaver, 'more day')} in a row earns ${s.savers ? 'another' : 'one'}.` : 'That’s the most you can hold.'}</span></span></div>
  <div class="cal-head"><button class="icon-btn" data-act="month" data-n="-1" aria-label="Previous month">${icon('back')}</button><h2>${month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
    <button class="icon-btn flip" data-act="month" data-n="1" aria-label="Next month" ${nextOff ? 'disabled' : ''}>${icon('back')}</button></div>
  <div class="cal"><b>M</b><b>T</b><b>W</b><b>T</b><b>F</b><b>S</b><b>S</b>${cells}</div>
  <p class="hintline">Everyone gets the same puzzles each day. Solve any one of them on the day to keep your streak going. Tap a date to play one you missed.</p>`;
}

function viewStats() {
  const rs = records.filter((r) => statVariant === 'all' || r.v === statVariant);
  const total = rs.reduce((a, r) => a + r.t, 0), clean = rs.filter((r) => !r.m && !r.h).length;
  app.innerHTML = pageHead('Stats') + `${reviewCard()}
  ${kinds('statVariant', statVariant, [{ id: 'all', name: 'All' }, ...VARIANTS])}
  ${rs.length ? `<dl class="figures"><div><dt>Solved</dt><dd>${rs.length}</dd></div><div><dt>No mistakes or hints</dt><dd>${clean}</dd></div><div><dt>Time played</dt><dd>${total >= 3600 ? `${(total / 3600).toFixed(1)}h` : `${Math.round(total / 60)}m`}</dd></div></dl>
  <table><thead><tr><th>Difficulty</th><th>Solved</th><th>Best</th><th>Average</th></tr></thead><tbody>${(statVariant === 'all' ? LEVELS : levelsFor(statVariant)).map((l) => {
    const a = rs.filter((r) => r.d === l.id);
    return `<tr class="${a.length ? '' : 'none'}"><td>${l.name}</td><td>${a.length}</td><td>${a.length ? fmt(Math.min(...a.map((r) => r.t))) : '–'}</td><td>${a.length ? fmt(a.reduce((x, r) => x + r.t, 0) / a.length) : '–'}</td></tr>`;
  }).join('')}</tbody></table>
  <h2 class="section">Recent</h2><ul class="recent">${rs.slice(-8).reverse().map((r) => `<li><span class="grow"><strong>${levelById(r.d).name}${r.v !== 'classic' ? `, ${variantName(r.v)}` : ''}</strong><span>${new Date(r.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}${r.k ? ', daily' : ''}${r.m ? `, ${plural(r.m, 'mistake')}` : ''}${r.h ? `, ${plural(r.h, 'hint')}` : ''}</span></span><span class="num">${fmt(r.t)}</span>${r.id && replays.some((x) => x.id === r.id) ? `<button class="icon-btn" data-act="replay" data-id="${r.id}" data-from="stats" aria-label="Watch this ${levelById(r.d).name} back">${icon('play')}</button>` : ''}<button class="icon-btn" data-act="shareRecord" data-n="${records.indexOf(r)}" aria-label="Share this ${levelById(r.d).name}">${icon('share')}</button></li>`).join('')}</ul>`
    : '<p class="empty">Nothing here yet. Finish a puzzle and your times will show up.</p>'}
  ${records.length && !reviewCard() ? `<button class="btn wide" data-act="review">Your ${yearsPlayed(records)[0]} in sudoku</button>` : ''}
  ${shelf()}
  <h2 class="section">Badges <small>${Object.keys(badges).length} of ${BADGES.length}</small></h2>
  <ul class="badges">${BADGES.map((b) => `<li class="${badges[b.id] ? 'got' : ''}">${dots(badges[b.id] ? 9 : 0)}<span><strong>${b.name}</strong><span>${b.how}</span></span></li>`).join('')}</ul>`;
}

const shown = (key) => (key === 'hiddenSingleBox' ? 'Hidden single in a box' : key === 'hiddenSingle' ? 'Hidden single on a line' : techName(key));
function viewLearn() {
  const groups = [[1, 'Beginner and Easy'], [2, 'Medium'], [3, 'Hard'], [4, 'Expert'], [5, 'Evil'], [6, 'Nightmare']];
  const row = ({ key }) => `<div class="tech"><button class="grow" data-act="watch" data-k="${key}"><strong>${shown(key)}${icon('play')}</strong><span>${TIPS[key]}</span></button>
    ${NO_PRACTICE.includes(key) ? '' : `<button class="btn small" data-act="practise" data-k="${key}" aria-label="Practise ${shown(key)}">Practise</button>`}</div>`;
  const weak = weakest(coach).filter((w) => !NO_PRACTICE.includes(w.key));
  app.innerHTML = pageHead('Learn') + `
  ${weak.length ? `<h2 class="section first">Worth practising</h2><p class="hintline">These are the ones you’ve needed hints for. Find one on your own in practice and it counts for less.</p>
  <div class="techs coach">${weak.map((w) => `<div class="tech"><button class="grow" data-act="watch" data-k="${w.key}"><strong>${shown(w.key)}${icon('play')}</strong><span>${plural(w.n, 'hint')} so far</span></button><button class="btn small primary" data-act="practise" data-k="${w.key}" aria-label="Practise ${shown(w.key)}">Practise</button></div>`).join('')}</div>` : ''}
  <h2 class="section ${weak.length ? '' : 'first'}">How to play</h2>
  <p>Fill the grid so every row, column and box holds 1 to 9 once each. Every puzzle here has one answer, and you can reach it by logic alone.</p>
  <div class="stack"><button class="btn" data-act="tour">Learn to play from scratch</button><button class="btn" data-act="tour" data-k="tools">Learn tricks, notes and hints</button></div>
  <details><summary>Getting around the board</summary><ul class="tips">
    <li>Tap a cell, then a number. Tap the same number again to clear it.</li>
    <li>Drag across cells to select several, then tap a number to note it in all of them.</li>
    <li>Turn on <strong>Possibles</strong> to see what still fits in the cell you select. The game menu can show them in every cell at once, and then Notes mode lets you cross numbers off.</li>
    <li>The first tap on <strong>Hint</strong> only points to an area, and doesn’t count. <strong>Name it</strong> gives the technique, and <strong>Show me how</strong> plays it on the board.</li>
    <li>When a number is marked wrong, select it and <strong>Hint</strong> turns into <strong>Why?</strong></li>
    <li>With a keyboard: arrows to move, 1–9 to enter, N for notes, P for possibles, C for colours, H for a hint, Z to undo.</li></ul></details>
  <h2 class="section">The other types</h2><p class="hintline">Each one has a very easy puzzle that shows you how it works.</p><div class="techs types">${VARIANTS.slice(1).map((v) => `<div class="tech"><span class="grow"><strong>${v.name}</strong><span>${{ killer: 'Each dotted cage adds up to the small number in its corner, and no number repeats inside it. Select a cell to see what its cage could still be, in the bar at the top.', thermo: 'Start at the round bulb and every number has to be higher than the one before it, all the way to the tip. They can skip, so 2, 5, 6 is fine.', arrow: 'Add up the numbers along the arrow and you get the one in its circle. A number can appear twice on an arrow, as long as it’s not twice in a row, column or box.', six: 'A quick one: 1 to 6 in every row, column and box of six.' }[v.id] || v.blurb}</span></span><button class="btn small" data-act="tour" data-k="${v.id}" aria-label="Learn ${v.name}">Show me</button></div>`).join('')}</div>
  <h2 class="section">Techniques</h2>
  <p class="hintline">Tap a name to watch it worked through. Practise drops you into a real puzzle at the exact moment you need it.</p>
  ${groups.map(([lv, n]) => `<h3>${n}</h3><div class="techs">${TECHNIQUES.filter((t) => t.level === lv && !t.killer && !t.line).map(row).join('')}</div>`).join('')}
  <h3>Killer sudoku</h3><div class="techs">${TECHNIQUES.filter((t) => t.killer).map(row).join('')}</div>
  ${['thermo', 'arrow'].map((v) => `<h3>${variantName(v)} sudoku</h3><div class="techs">${TECHNIQUES.filter((t) => t.line === v).map(row).join('')}</div>`).join('')}`;
}

// ------------------------------------------------------------------- board

let cellEls = [], cellKeys = [], overlay = null;
function boardHTML(variant, cages, lines) {
  const t = topology(variant, cages, lines), { n } = t, bh = n / 3, every = (f) => Array.from({ length: n - 1 }, (_, k) => f(k + 1)).join('');
  const special = new Set(t.units.filter((u) => u.type === 'window').flatMap((u) => u.cells));
  const down = (k) => `M${k} 0v${n}`, across = (k) => `M0 ${k}h${n}`;
  return `<div class="board" id="board" role="grid" aria-label="Sudoku board" data-v="${variant}" style="--n:${n}">${Array.from({ length: n }, (_, r) => `<div role="row">${Array.from({ length: n }, (_, c) =>
    `<div role="gridcell" class="cell" data-i="${r * 9 + c}" ${special.has(r * 9 + c) ? 'data-win' : ''}></div>`).join('')}</div>`).join('')}
    ${lines ? `<svg class="under" viewBox="0 0 9 9" aria-hidden="true">${lines.map(lineSVG).join('')}</svg>` : ''}<svg class="lines" viewBox="0 0 ${n} ${n}" aria-hidden="true">${variant === 'diagonal' ? '<path class="diag" d="M0 0L9 9M9 0L0 9"/>' : ''}<path d="${every((k) => (k % 3 ? down(k) : '') + (k % bh ? across(k) : ''))}"/><path class="thick" d="${every((k) => (k % 3 ? '' : down(k)) + (k % bh ? '' : across(k)))}"/>
    ${(cages || []).map((c) => `<path class="cage" d="${cagePath(c)}"/><text class="sum" x="${colOf(c.cells[0]) + 0.06}" y="${rowOf(c.cells[0]) + 0.225}">${c.sum}</text>`).join('')}<g id="overlay"></g></svg></div>`;
}
/** The dotted outline just inside a cage, leaving room for its total. */
function cagePath({ cells, sum }, whole = false) {
  const e = 0.07, has = (r, c) => c >= 0 && c < 9 && cells.includes(r * 9 + c);
  return cells.map((i, k) => {
    const r = rowOf(i), c = colOf(i), first = !k && !whole;
    // Along each open side, run on into a neighbour and round inside corners.
    const end = (next, corner) => (next ? (corner ? -e : 0) : e);
    let d = '';
    if (!has(r - 1, c)) d += `M${first ? c + 0.12 + 0.13 * String(sum).length : c + end(has(r, c - 1), has(r - 1, c - 1))} ${r + e}H${c + 1 - end(has(r, c + 1), has(r - 1, c + 1))}`;
    if (!has(r + 1, c)) d += `M${c + end(has(r, c - 1), has(r + 1, c - 1))} ${r + 1 - e}H${c + 1 - end(has(r, c + 1), has(r + 1, c + 1))}`;
    if (!has(r, c - 1)) d += `M${c + e} ${first ? r + 0.28 : r + end(has(r - 1, c), has(r - 1, c - 1))}V${r + 1 - end(has(r + 1, c), has(r + 1, c - 1))}`;
    if (!has(r, c + 1)) d += `M${c + 1 - e} ${r + end(has(r - 1, c), has(r - 1, c + 1))}V${r + 1 - end(has(r + 1, c), has(r + 1, c + 1))}`;
    return d;
  }).join('');
}
function bindBoard() {
  const b = $('#board'), n = b.children[0].children.length;
  cellEls = []; cellKeys = []; overlay = $('#overlay');
  for (const el of b.querySelectorAll('.cell')) cellEls[el.dataset.i] = el;
  let dragging = false, last = -1;
  const at = (e) => {
    const r = b.getBoundingClientRect(), x = Math.floor(((e.clientX - r.left) / r.width) * n), y = Math.floor(((e.clientY - r.top) / r.height) * n);
    return x < 0 || y < 0 || x >= n || y >= n ? -1 : y * 9 + x;
  };
  b.onpointerdown = (e) => {
    if (e.button || !e.isPrimary) return;
    const i = at(e);
    if (i < 0) return;
    e.preventDefault();
    dragging = true; last = i;
    try { b.setPointerCapture(e.pointerId); } catch {}
    tapCell(i, e.shiftKey || e.metaKey || e.ctrlKey);
  };
  b.onpointermove = (e) => {
    if (!dragging || view !== 'game' || led()) return;
    const i = at(e);
    if (i < 0 || i === last) return;
    last = i; sel.add(i); cursor = i;
    paint();
  };
  b.onpointerup = b.onpointercancel = () => { dragging = false; };
  // Screen readers send a click with no pointer behind it.
  b.onclick = (e) => { const c = e.target.closest('.cell'); if (c && e.detail === 0) tapCell(+c.dataset.i); };
}
const notesHTML = (mask, cls) => digitsOf(mask).map((d) => `<i class="n${d} ${cls ? cls(d) : ''}">${sym(d)}</i>`).join('');
function setCell(i, cls, inner, label) {
  const key = `${cls}|${inner}`;
  if (cellKeys[i] === key) return;
  cellKeys[i] = key;
  const el = cellEls[i];
  el.className = `cell ${cls}`;
  if (el._in !== inner) { el.innerHTML = inner; el._in = inner; }
  el.setAttribute('aria-label', label);
  el.setAttribute('aria-selected', cls.includes('sel'));
}

// -------------------------------------------------------------------- game

// Possibles show in the selected cell only, unless the player asks for them all.
const possEverywhere = () => g.poss && (g.possAll ?? g.kind === 'practice');
const isGiven = (i) => g.given[i] !== '0';
const topo = () => topology(g.variant, g.cages, g.lines);
/** A full cage that doesn't come to its total. */
const cageOff = (i, t) => t.cages && t.cageOf[i].cells.every((c) => g.values[c]) && t.cageOf[i].cells.reduce((a, c) => a + g.values[c], 0) !== t.cageOf[i].sum;
const clashes = (vals, i, t) => vals[i] && t.peers[i].some((p) => vals[p] === vals[i]);
const isBad = (i) => {
  const v = g.values[i];
  if (!v) return false;
  if (g.demo) return v !== +g.solution[i];
  if (flagged.has(i)) return true;
  if (S.errors === 'answers') return v !== +g.solution[i];
  return S.errors === 'rules' && (clashes(g.values, i, topo()) || cageOff(i, topo()) || lineOff(i, g.values, topo()));
};
const countOf = (d) => g.values.reduce((n, v) => n + (v === d), 0);

let clockFrom = 0; // the timer waits for the numbers to land
function openGame(p, extra = {}) {
  g = {
    id: `${Date.now()}${Math.floor(Math.random() * 1e4)}`, kind: 'normal', variant: p.variant, diff: p.diff,
    given: p.given, solution: p.solution, cages: p.cages, lines: p.lines, values: [...p.given].map(Number),
    notes: zeros(), elim: zeros(), colors: zeros(), log: [],
    undo: [], redo: [], t: 0, mistakes: 0, hints: 0, checks: 0, poss: S.possDefault, possAll: S.possAll, usedPoss: false, marks: new Array(topology(p.variant).n).fill(0),
    ...extra,
  };
  g.ghost = g.beat ? { t: g.beat.t, pace: g.beat.pace || null, friend: true } : ranked() && g.kind !== 'boss' ? myGhost(g.variant, g.diff) : null;
  enterGame();
  if (animated() && g.kind !== 'tour') clockFrom = performance.now() + fx.deal($('#board'), cellEls, topo().cells, g.values, big());
}
/** Dailies and bosses get the big animations. */
const big = () => g.kind === 'daily' || g.kind === 'boss';
/** The best game so far of this kind, to race against. */
function myGhost(variant, diff) {
  const t = bestTime(diff, variant), kept = ghosts[slot(variant, diff)];
  if (t === Infinity || t < 1) return null;
  if (kept?.t === t) return kept;
  const best = records.find((r) => r.v === variant && r.d === diff && r.t === t), film = best?.id && replays.find((x) => x.id === best.id);
  return { t, pace: film ? rewards.paceOf(film) : null };
}
function enterGame() {
  sel = new Set(); cursor = -1; mode = 'digit'; hint = null; paused = false; busy = false; flagged = new Set();
  go('game');
  saveGame();
  keepAwake();
}
async function loading(msg, job, then) {
  openSheet(`<div class="loading">${dots(9)}<p>${msg}</p></div>`);
  const mine = sheet.firstChild;
  let p = null;
  try { p = await job(); } catch (e) { console.error(e); }
  if (sheet.firstChild !== mine) return; // they backed out
  closeSheet();
  if (p) then(p); else toast('That one didn’t turn up. Please try again.');
}
/** Today's daily, if they haven't touched it yet. */
const dailyWaiting = (variant, diff) => !solvedOn(dayKey(), variant, diff) && !openDaily(dayKey(), variant, diff);
/** The first game of a kind each day is its daily. After that they're ordinary ones. */
async function newGame(diff, variant = prefs.variant) {
  if (dailyWaiting(variant, diff)) return playDaily(dayKey(), variant, diff);
  await loading('Making a puzzle', () => takePuzzle(slot(variant, diff), { variant, diff }), (p) => openGame(p));
  topUp();
}
const poolKey = (k, variant, diff) => `daily:${k}:${slot(variant, diff)}`;
/** Gets the next puzzles ready while nobody's waiting. */
const topUp = (kind = prefs.variant) => setTimeout(() => {
  const k = dayKey(), fresh = (v) => levelsFor(v).map((l) => ({ key: slot(v, l.id), args: { variant: v, diff: l.id } }));
  fillPool([...levelsFor(kind).filter((l) => dailyWaiting(kind, l.id)).map((l) => ({ key: poolKey(k, kind, l.id), args: dailyArgs(k, kind, l.id) })), ...fresh(kind),
    ...(bosses[bossDay()] || openBoss(bossDay()) ? [] : [{ key: `boss:${bossDay()}`, args: { boss: bossDay() } }]),
    ...(kind === 'classic' ? [] : fresh('classic'))], (key) => (key.startsWith('daily:') && !key.startsWith(`daily:${k}:`)) || (key.startsWith('boss:') && key !== `boss:${bossDay()}`));
}, 1200);

let cameFrom = 'home';
/** A daily that's already solved shows how it went. From there it can be played `again`. */
function playDaily(k, variant, diff, again) {
  if (!again && solvedOn(k, variant, diff)) return dailyResult(k, variant, diff);
  cameFrom = view === 'daily' ? 'daily' : 'home';
  const open = openDaily(k, variant, diff);
  if (open) { g = open; return enterGame(); }
  loading('Fetching the day’s puzzle', () => takePuzzle(poolKey(k, variant, diff), dailyArgs(k, variant, diff)), (p) => { openGame(p, { kind: 'daily', date: k, replay: !!solvedOn(k, variant, diff) }); topUp(); });
}
/** A position to look at rather than play. */
const demo = (p, extra) => ({ variant: p.variant, diff: p.diff, given: p.given, solution: p.solution, cages: p.cages, lines: p.lines, values: [...p.given].map(Number), notes: zeros(), elim: zeros(), colors: zeros(), undo: [], redo: [], t: 0, done: true, demo: true, ...extra });
const backBar = (title, right = '') => `<header class="bar"><button class="icon-btn" data-act="leave" aria-label="Back">${icon('back')}</button><div class="title"><strong>${title}</strong><span id="sub"></span></div>${right}</header>`;

function viewGame() {
  app.innerHTML = `<div class="game" data-sym="${symbols}" data-pad="${S.keys}" ${stopNow() ? 'data-guide' : ''} ${LESSONS[g.lesson]?.simple ? 'data-simple' : ''}>
  <header class="bar"><button class="icon-btn" data-act="leave" aria-label="Back">${icon('back')}</button>
    <div class="title"><strong>${gameTitle(g)}</strong><span id="sub"></span></div>
    <button class="clock num" id="clock" data-act="pause" ${S.timer ? '' : 'hidden'}></button>
    <button class="icon-btn" data-act="menu" aria-label="Game menu">${icon('more')}</button><div class="race ${g.kind === 'boss' ? 'health' : ''}" id="race" role="img" hidden><i></i><b aria-hidden="true">${g.kind === 'boss' ? bossOf(g.date).face : '👻'}</b></div></header>
  <div class="board-wrap">${boardHTML(g.variant, g.cages, g.lines)}<button id="cover" data-act="pause" hidden>${icon('play')}<strong>Paused</strong><span>Tap to carry on</span></button></div>
  <div class="controls" id="controls"></div></div>`;
  bindBoard();
  controls();
  paint();
}
function controls() {
  const tool = (act, ic, name, extra = '') => `<button class="tool" data-act="${act}" id="t-${act}" ${extra}>${icon(ic)}<span>${name}</span></button>`;
  $('#controls').innerHTML = `<div class="guide" id="guide" hidden></div><div class="tools">${tool('undo', 'undo', 'Undo')}${tool('redo', 'redo', 'Redo')}${tool('erase', 'erase', 'Erase')}
    ${tool('notes', 'notes', 'Notes', 'aria-pressed="false"')}${tool('poss', 'possibles', 'Possibles', 'aria-pressed="false"')}${tool('colour', 'colour', 'Colour', 'aria-pressed="false"')}${tool('hint', 'hint', 'Hint')}</div>
     <div class="pad" id="pad" data-n="${topo().n}" style="--n:${topo().n}">${Array.from({ length: topo().n }, (_, k) => `<button class="key" data-act="key" data-d="${k + 1}"></button>`).join('')}</div>
    <button class="btn primary wide" id="to-result" data-act="result" hidden>See your result</button>
    <div class="hintbox" id="hintbox" hidden></div>`;
}

function drawScene(step, sc, t) {
  const mid = (c) => [colOf(c) + 0.5, rowOf(c) + 0.5];
  const beams = sc.beams || [], old = beams.length - sc.fresh, far = t.n - 0.2;
  let out = (sc.cages || []).map((c) => `<path class="cage hot" d="${cagePath(c)}"/>`).join('') + beams.map((b, k) => {
    const cls = k >= old ? 'fresh' : '', wait = `style="animation-delay:${Math.max(0, k - old) * 160}ms"`;
    const line = (x1, y1, x2, y2, w = '') => `<path class="beam ${w} ${cls}" ${wait} pathLength="1" d="M${x1} ${y1}L${x2} ${y2}"/>`;
    if (b.unit == null) return line(...mid(b.from), ...mid(b.to), 'ray');
    const u = t.units[b.unit], [x, y] = mid(b.at);
    // Sweep outwards from the number doing the work.
    if (u.type === 'row') return line(x, y, 0.2, y) + line(x, y, far, y);
    if (u.type === 'col') return line(x, y, x, 0.2) + line(x, y, x, far);
    if (u.type === 'diag') { const s = u.cells[0] === 0 ? 1 : -1; return line(x, y, 0.3, s > 0 ? 0.3 : 8.7) + line(x, y, 8.7, s > 0 ? 8.7 : 0.3); }
    return `<rect class="patch ${cls}" ${wait} x="${colOf(u.cells[0]) + 0.12}" y="${rowOf(u.cells[0]) + 0.12}" width="2.76" height="${u.type === 'box' ? t.n / 3 - 0.24 : 2.76}" rx=".25"/>`;
  }).join('');
  const n = sc.links || 0;
  if (step?.links) step.links.slice(1).forEach(([i, d], k) => {
    if (!(k + 1 < n || (sc.pair && n === 2 && k === 2))) return;
    const [pi, pd] = step.links[k], tight = t.variant === 'arrow' ? 0.13 : 0.06, top = t.cages ? 0.27 : tight, side = t.cages ? 0.09 : tight, tall = t.n / 3, xy = (c, m) => [colOf(c) + side + (1 - 2 * side) * (((m - 1) % 3) + 0.5) / 3, rowOf(c) + top + ((t.cages ? 0.95 : 1 - tight) - top) * (((m - 1) / 3 | 0) + 0.5) / tall];
    const [x1, y1] = xy(pi, pd), [x2, y2] = xy(i, d), L = Math.hypot(x2 - x1, y2 - y1) || 1, s = Math.min(0.16, L / 3);
    const ux = ((x2 - x1) / L) * s, uy = ((y2 - y1) / L) * s;
    out += `<path class="link ${k % 2 ? 'weak' : ''} ${k === n - 2 ? 'fresh' : ''}" d="M${x1 + ux} ${y1 + uy}L${x2 - ux} ${y2 - uy}"/>`;
  });
  return out;
}
function paint() {
  if (view === 'create') return paintDraft();
  if (!onBoard()) return;
  const stop = view === 'game' ? stopNow(true) : null, lit = stop?.only && !hint ? new Set([...stop.only.flatMap((u) => topo().units[u].cells), ...(stopShape(stop)?.cells || [])]) : null;
  const t = topo(), vals = hint?.vals || g.values, one = sel.size === 1 ? cursor : -1;
  const active = one >= 0 ? vals[one] : 0;
  const all = possEverywhere(), cands = g.poss || hint ? candidates(vals, t) : null;
  if (g.poss && !hint && !paused && !g.done) sawPoss(all ? t.cells : [...sel].filter((i) => !vals[i]));
  const step = hint?.scenes ? hint.step : null, sc = hint?.scenes ? hint.scenes[hint.at] : !hint && stop ? stopScene(stop, lit) : null;
  const units = new Set(sc ? [...(sc.tint || []), ...[...(sc.cages || []), ...(sc.lines || [])].flatMap((c) => c.cells)] : hint?.area || []);
  const ghosts = new Map((sc?.ghosts || []).map(([i, d], k) => [i, [d, k]]));
  // In a chain, solid dots are true and hollow ones false.
  const linkAt = {};
  step?.links?.slice(0, sc.links || 0).forEach(([i, d], k) => (linkAt[`${i}:${d}`] = step.key === 'chain' && k % 2 === 0 ? 'koff' : 'k'));
  if (sc?.links === 2 && sc.pair) step.links.slice(2).forEach(([i, d]) => (linkAt[`${i}:${d}`] = 'k'));

  for (const i of t.cells) {
    const v = vals[i], cls = [];
    if (isGiven(i)) cls.push('given');
    if (g.colors[i]) cls.push(`c${g.colors[i]}`);
    if (units.has(i)) cls.push('unit');
    if (sc?.src?.includes(i)) cls.push('src');
    if (lit && !lit.has(i)) cls.push('off');
    if (sc?.blocked?.includes(i)) cls.push('blocked');
    if (hint) {
      if (hint.cells?.includes(i) || sc?.focus?.includes(i)) cls.push('focus');
      if (sc?.focus2?.includes(i)) cls.push('focus2');
      if (sc?.struck?.[i] && sc.struck[i] !== true) cls.push('cut');
      if (sc?.now === i) cls.push('now');
      if ((step?.key === 'contradiction' || hint.why != null) && ghosts.has(i)) cls.push('trial');
    } else {
      if (sel.has(i)) cls.push('sel');
      else if (sc || view === 'replay') {} // keep to the point
      else if (active && v === active && S.hlSame) cls.push('same');
      else if (one >= 0 && S.hlPeers && t.sees[one * 81 + i]) cls.push('peer');
    }
    if ((v === g.values[i] && hint?.why == null && isBad(i)) || hint?.bad?.includes(i) || sc?.bad?.includes(i)) cls.push('bad');
    let inner = '';
    if (v) inner = `<b>${sym(v)}</b>`;
    else if (stop?.at === i && !hint) inner = '<b class="ask">?</b>';
    else if (ghosts.has(i)) inner = `<b class="ghost" style="animation-delay:${ghosts.get(i)[1] * 220}ms">${sym(ghosts.get(i)[0])}</b>`;
    else {
      const peek = g.poss && !all && !hint && sel.has(i);
      const mask = sc?.notes?.[i] || all ? sc?.notes?.[i] || cands[i] & ~g.elim[i] : peek ? (cands[i] & ~g.elim[i]) | g.notes[i] : g.notes[i];
      if (mask) inner = notesHTML(mask, (d) => (hint
        ? (sc?.struck?.[i] & bit(d) ? 'x' : linkAt[`${i}:${d}`] || (sc?.key?.[i] & bit(d) && !sc.links ? 'k' : ''))
        : d === active && S.hlNotes ? 'k' : peek && g.notes[i] & bit(d) ? 'own' : ''));
    }
    setCell(i, cls.join(' '), inner, `Row ${rowOf(i) + 1}, column ${colOf(i) + 1}, ${sym(v) || 'empty'}${isGiven(i) ? ', given' : ''}${isBad(i) ? ', wrong' : ''}${t.cages ? `, cage of ${t.cageOf[i].sum}` : ''}${t.lines && t.lineOf[i] ? `, ${lineSpot(i, t)}` : ''}`);
  }
  if (t.lines) document.querySelectorAll('.under .line').forEach((el, k) => el.classList.toggle('hot', sc ? !!sc.lines?.includes(t.lines[k]) : !hint && one >= 0 && t.lineOf[one] === t.lines[k]));
  overlay.innerHTML = sc ? drawScene(step, sc, t) : t.cages && one >= 0 && !hint ? `<path class="cage hot" d="${cagePath(t.cageOf[one])}"/>` : '';
  if (view === 'replay') paintFilm();
  if (view !== 'game') { $('#hintbox').hidden = !hint; return hint && paintHint(); }

  // Header and controls
  const bits = [];
  if (g.kind === 'daily') bits.push(fromKey(g.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }));
  if (g.kind === 'practice') bits.push(techName(g.practice));
  if (g.kind === 'boss') bits.push(levelById(g.diff).name);
  if (g.beat) bits.push(`Beat ${fmt(g.beat.t)}`);
  if (g.variant !== 'classic') bits.push(variantName(g.variant));
  if (S.errors === 'answers' && (g.mistakes || S.limit)) bits.push(S.limit && !g.noLimit ? `${g.mistakes} of ${S.limit} mistakes` : plural(g.mistakes, 'mistake'));
  $('#sub').textContent = t.cages && one >= 0 && !hint && cageText(t.cageOf[one]) || t.lines && one >= 0 && !hint && lineText(one, g.values, t) || bits.join(', ');
  $('#cover').hidden = !paused;
  $('#board').classList.toggle('hide', paused);
  $('#board').classList.toggle('noting', mode === 'notes');
  tickLabel();

  const showHint = !!hint;
  $('.tools').hidden = $('#pad').hidden = showHint || g.done;
  $('#to-result').hidden = !g.done || won?.game !== g;
  $('#hintbox').hidden = !showHint;
  $('#guide').hidden = showHint || !stop;
  $('.game').toggleAttribute('data-led', led());
  if (showHint) return paintHint();
  const why = whyCell() >= 0, h = $('#t-hint');
  if (h._why !== why) { h._why = why; h.innerHTML = `${icon(why ? 'why' : 'hint')}<span>${why ? 'Why?' : 'Hint'}</span>`; }
  for (const b of $('.tools').children) b.classList.toggle('point', !!stop && b.dataset.act === stop.point);
  $('#t-undo').disabled = !g.undo.length || g.done; $('#t-redo').disabled = !g.redo.length || g.done;
  $('#t-notes').setAttribute('aria-pressed', mode === 'notes');
  $('#t-poss').setAttribute('aria-pressed', g.poss);
  $('#t-colour').setAttribute('aria-pressed', mode === 'colour');
  $('#pad').dataset.mode = mode;
  for (const k of $('#pad').children) {
    const d = +k.dataset.d, left = t.n - countOf(d), colour = mode === 'colour', clear = d === t.n;
    k.className = `key${colour ? clear ? ' clear' : ` c${d}` : ''}${!colour && (led() ? slip && !!whyNotHere(stop, d) : left <= 0) ? ' spent' : ''}`;
    k.innerHTML = colour ? (clear ? icon('close') : '') : `<b>${sym(d)}</b>${S.counts && left > 0 ? `<small>${left}</small>` : ''}`;
    k.setAttribute('aria-label', colour ? (clear ? 'Remove colour' : `Colour ${d}`) : `${sym(d)}, ${Math.max(0, left)} left`);
  }
}

/** Which part of its line a cell is, for screen readers. */
const lineSpot = (i, t) => { const { type, cells } = t.lineOf[i], k = cells.indexOf(i); return `${k ? `${k + 1} of ${cells.length} on ${type === 'arrow' ? 'an arrow' : 'a thermometer'}` : type === 'arrow' ? 'circle of an arrow' : 'bulb of a thermometer'}`; };
/** What the selected cage could still be. */
function cageText(cage) {
  const { sum, used, open } = cageState(cage, g.values), ways = comboText(open.length, sum, used);
  if (!open.length) return '';
  const have = used ? `${cage.sum}, ${sum} to go` : `${cage.sum}`;
  return `Cage of ${have}: ${!ways.length ? 'no way to make it' : ways.length > 4 ? `${ways.length} ways from ${open.length} cells` : list(ways, 'or')}`;
}

// ---- edits, all undoable

/** Notes each number going in or out: 0 by hand, 1 from a hint, 2 finished automatically. */
const jot = (i, src) => g.log?.push([Math.round(g.t * 10) / 10, i, g.values[i], src]);
function edit(fn, src = 0) {
  const before = ['values', 'notes', 'elim', 'colors'].map((k) => g[k].slice());
  fn();
  const diff = [];
  for (let i = 0; i < 81; i++) {
    if (g.values[i] !== before[0][i]) { flagged.delete(i); jot(i, src); }
    if (g.values[i] !== before[0][i] || g.notes[i] !== before[1][i] || g.elim[i] !== before[2][i] || g.colors[i] !== before[3][i]) diff.push([i, ...before.map((b) => b[i])]);
  }
  if (!diff.length) return false;
  g.undo.push(diff);
  if (g.undo.length > 400) g.undo.shift();
  g.redo = [];
  return true;
}
function timeTravel(from, to) {
  if (!g[from].length || g.done || busy) return;
  const diff = g[from].pop();
  g[to].push(diff.map(([i]) => [i, g.values[i], g.notes[i], g.elim[i], g.colors[i]]));
  for (const [i, v, n, e, c] of diff) { const was = g.values[i]; g.values[i] = v; if (was !== v) jot(i, 0); g.notes[i] = n; g.elim[i] = e; g.colors[i] = c; flagged.delete(i); }
  if (diff.length < 12) { sel = new Set([diff[0][0]]); cursor = diff[0][0]; }
  buzz(8); saveGame(); paint();
}

function tapCell(i, add = false) {
  if (view === 'create') { cursor = i; return paintDraft(); }
  if (hint || paused || busy || g.done || view !== 'game') return;
  if (led()) return stopNow().at != null && nudge(stopNow().at);
  if (add) sel.has(i) && sel.size > 1 ? sel.delete(i) : sel.add(i); else sel = new Set([i]);
  cursor = i;
  paint();
}
function pressKey(d) {
  if (d > (view === 'create' ? topology(draft.variant) : topo()).n) return;
  if (view === 'create') return draftKey(d);
  if (hint || paused || busy || g.done) return;
  if (led()) return answer(d);
  if (mode === 'colour') {
    if (!sel.size) return toast('Select some cells first, then pick a colour.');
    if (edit(() => sel.forEach((i) => (g.colors[i] = d === topo().n ? 0 : d)))) { buzz(8); saveGame(); }
    return paint();
  }
  if (!sel.size) return toast('Tap a square first, then its number.');
  apply(d, [...sel]);
}
/** Remembers which boxes needed a hint (1) or had a mistake (2). */
function mark(cells, flag) {
  const { n, box } = topo();
  g.marks ||= new Array(n).fill(0);
  for (const i of cells) g.marks[box[i]] |= flag;
}
/** Possibles have been on screen in these cells, which turns their boxes blue in the result. */
function sawPoss(cells) { if (cells.length) { g.usedPoss = true; mark(cells, 4); } }
function nudge(i) {
  buzz([15, 40, 15]);
  if (animated()) cellEls[i].animate([{ transform: 'none' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'none' }], 180);
}
function apply(d, cells) {
  const mine = cells.filter((i) => !isGiven(i));
  if (!mine.length) { paint(); return nudge(cells[0]); }
  if (mode === 'notes' || cells.length > 1) return note(d, mine.filter((i) => !g.values[i]));
  setValue(mine[0], d);
}
function note(d, cells) {
  if (!cells.length) return paint();
  const b = bit(d);
  if (possEverywhere()) {
    const c = candidates(g.values, topo()), live = cells.filter((i) => c[i] & b);
    if (!live.length) { toast(`${sym(d)} is already ruled out there.`); nudge(cells[0]); return paint(); }
    const restore = live.some((i) => g.elim[i] & b);
    edit(() => live.forEach((i) => { g.elim[i] = restore ? g.elim[i] & ~b : g.elim[i] | b; }));
    if (!restore) live.forEach((i) => goalCheck(i, d));
  } else {
    const add = cells.some((i) => !(g.notes[i] & b));
    edit(() => cells.forEach((i) => { g.notes[i] = add ? g.notes[i] | b : g.notes[i] & ~b; }));
  }
  buzz(6); saveGame(); paint();
}
const tidyPeers = (i, d) => topo().peers[i].forEach((p) => (g.notes[p] &= ~bit(d)));

function setValue(i, d) {
  if (g.values[i] === d) {
    edit(() => (g.values[i] = 0));
    buzz(8); saveGame(); return paint();
  }
  const wrong = d !== +g.solution[i];
  edit(() => {
    g.values[i] = d;
    if (S.tidy && !(wrong && S.errors === 'answers')) tidyPeers(i, d);
  });
  if (wrong) { g.mistakes++; mark([i], 2); }
  const told = wrong && isBad(i);
  if (told) { buzz([30, 50, 30]); tone([196, 156]); } else { buzz(10); tone([440 + d * 30]); }
  saveGame(); paint();
  if (told) nudge(i);
  // Still learning, so say what's wrong instead of leaving them to ask.
  if (told && LESSONS[g.lesson]?.simple) { const c = reason(d, i, topo().unitsOf[i], g.values, topo()); if (c) toast(`${c.say} ${words('Tap another number to swap it.')}`); }
  if (wrong && S.errors === 'answers' && S.limit && !g.noLimit && g.mistakes >= S.limit) return limitReached();
  if (!wrong) goalCheck(i);
  afterMove(i, wrong);
}
/** In practice, notices when they've found what they came for. */
function goalCheck(i, crossed = 0) {
  const t = g.goal;
  if (!t || t.met || (t.elim.length ? !crossed || !t.elim.some((e) => e.i === i && e.d === crossed) : crossed)) return;
  t.met = true;
  if (!g.helped) { found(coach, g.practice); save('coach', coach); }
  tone([523, 659, 784]); buzz([20, 40, 20]);
  toast(g.helped ? 'That’s the one. Try the next without a hint.' : 'That’s it, and you found it yourself.', { label: 'Another', run: () => actions.practise({ k: g.practice }) }, 9000);
}
/** How far apart two cells are. */
const far = (a, b) => Math.hypot(rowOf(a) - rowOf(b), colOf(a) - colOf(b));
/** The start of the winning tune, for a row, column or box in a daily. Two or three at once climb higher. */
const FINISHED = [[523, 659, 784], [659, 784, 1047], [784, 1047, 1319]];
function celebrateLines(i, full, right) {
  const t = topo(), same = t.cells.filter((c) => g.values[c] === g.values[i]);
  for (const cells of full) fx.ripple(cellEls, cells, i, far, big());
  if (big() && same.length === t.n && same.every(right)) fx.hop(cellEls, same);
}
function afterMove(i, wrong) {
  if (animated() && !isBad(i)) fx.land(cellEls[i], big());
  if (g.values.every(Boolean)) {
    if (g.values.every((v, k) => v === +g.solution[k])) return win();
    if (S.errors !== 'answers') toast('The board’s full, but something isn’t right.', { label: 'Show me', run: check });
    return;
  }
  if (!wrong) {
    const t = topo(), right = (c) => g.values[c] === +g.solution[c], full = t.unitsOf[i].map((ui) => t.units[ui].cells).filter((cells) => cells.every(right));
    if (big() && full.length) tone(FINISHED[Math.min(full.length, FINISHED.length) - 1], 0.16, 0.08, 0.1);
    if (animated()) celebrateLines(i, full, right);
  }
  if (S.autoFinish && !g.offered && g.kind !== 'tour' && g.values.every((v, k) => !v || v === +g.solution[k])) {
    const c = candidates(g.values, topo()), left = c.filter(Boolean);
    if (left.length >= 4 && left.length <= 20 && left.every((m) => popcount(m) === 1)) {
      g.offered = true;
      toast('Only easy ones left.', { label: 'Fill them in', run: finish });
    }
  }
}
async function finish() {
  const mine = g;
  if (!g || g.done || view !== 'game') return;
  busy = true; sel = new Set(); cursor = -1;
  const left = g.values.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);
  for (const i of left) {
    if (g !== mine || view !== 'game') { busy = false; return; }
    edit(() => (g.values[i] = +g.solution[i]), 2);
    paint();
    if (animated()) { fx.land(cellEls[i], big()); await new Promise((r) => setTimeout(r, 70)); }
  }
  busy = false;
  if (g.values.every((v, k) => v === +g.solution[k])) win(); else { saveGame(); paint(); }
}
function erase() {
  if (view === 'create') return draftKey(0);
  if (busy || paused || g.done) return;
  if (!sel.size) return toast('Select a cell to erase.');
  const cells = [...sel].filter((i) => !isGiven(i));
  // The first press clears numbers, the next clears notes underneath.
  const withValue = cells.some((i) => g.values[i]);
  const ok = edit(() => cells.forEach((i) => {
    if (withValue) g.values[i] = 0;
    else if (possEverywhere()) g.elim[i] = 0;
    else g.notes[i] = 0;
  }));
  if (ok) { buzz(8); saveGame(); }
  paint();
}

function limitReached() {
  g.noLimit = true; saveGame();
  openSheet(`<h2>That’s ${S.limit} mistakes</h2><p>You’ve hit your limit for this puzzle.</p><div class="stack">
    <button class="btn primary" data-act="doRestart">Start it again</button><button class="btn" data-act="closeSheet">Keep going without a limit</button><button class="btn" data-act="quit">Leave</button></div>`);
}
function restart() {
  g.replay ||= g.done;
  if (g.done) g.id = `${g.id}r`; // the finished game keeps its own replay
  Object.assign(g, { values: g.start ? g.start.slice() : [...g.given].map(Number), notes: zeros(), elim: g.startElim ? g.startElim.slice() : zeros(), colors: zeros(), log: [], asked: null, told: null, helped: false, goal: g.goal && { ...g.goal, met: false },
    undo: [], redo: [], t: 0, mistakes: 0, hints: 0, checks: 0, marks: new Array(topo().n).fill(0), usedPoss: false, noLimit: false, offered: false, revealed: false, done: false, tour: g.lesson ? 0 : null });
  enterGame();
}
function check() {
  const bad = g.values.map((v, i) => (v && v !== +g.solution[i] ? i : -1)).filter((i) => i >= 0);
  g.checks++;
  mark(bad, 1);
  flagged = new Set(bad);
  saveGame(); paint();
  toast(bad.length ? `${plural(bad.length, 'number')} ${bad.length === 1 ? 'isn’t' : 'aren’t'} right.` : 'All good so far.');
}

// Practice, typed-in, revealed and repeated puzzles stay out of the stats.
const ranked = () => !g.revealed && !g.replay && (g.kind === 'normal' || g.kind === 'daily' || g.kind === 'boss');
function win() {
  g.done = true; g.tour = null; hint = null; won = null;
  games = games.filter((x) => x.id !== g.id);
  save('games', games);
  sel = new Set(); cursor = -1; hideToast(); render();
  const grand = big() && !g.revealed && animated(), cheer = () => { buzz([20, 60, 20, 60, 60]); tone([523, 659, 784, 1047], 0.22, 0.11); };
  if (!grand) cheer();
  let note = '', fresh = [], hat = false;
  const before = standing;
  const t = Math.floor(g.t), help = g.hints + g.checks;
  if (!g.revealed && g.log?.length > 5 && g.kind !== 'practice' && g.kind !== 'tour') {
    const { id, variant, diff, given, solution, cages, lines, log } = g;
    replays = [{ id, variant, diff, given, solution, cages, lines, log, t }, ...replays.filter((x) => x.id !== id)].slice(0, 15);
    save('replays', replays);
  }
  if (g.beat) note = t < g.beat.t ? `You beat ${fmt(g.beat.t)} by ${fmt(g.beat.t - t)}.` : t === g.beat.t ? `A dead heat with ${fmt(g.beat.t)}.` : `${fmt(g.beat.t)} still stands. You were ${fmt(t - g.beat.t)} behind.`;
  if (ranked()) {
    const prev = bestTime(g.diff, g.variant);
    const rec = { id: g.id, d: g.diff, v: g.variant, t, m: g.mistakes, h: help, p: g.usedPoss ? 1 : 0, b: g.marks?.join(''), at: Date.now(), ...(g.kind === 'daily' ? { k: g.date } : g.kind === 'boss' ? { boss: g.date } : { q: packPuzzle(g) }) };
    records.push(rec);
    records.slice(0, -20).forEach((x) => delete x.q); // only recent ones can be shared
    records = records.slice(-2000);
    save('records', records);
    if (g.kind === 'daily' && !solvedOn(g.date, g.variant, g.diff)) {
      (daily[g.date] ||= {})[slot(g.variant, g.diff)] = { t, on: g.date === dayKey(), m: rec.m, h: rec.h, p: rec.p, marks: g.marks };
      save('daily', daily);
      hat = g.date === dayKey() && rewards.HAT.includes(g.diff) && rewards.hatOn(daily, g.date, g.variant).length === 3;
    }
    if (g.kind === 'boss' && !bosses[g.date]) { bosses[g.date] = { t, m: rec.m, h: rec.h, p: rec.p, marks: g.marks }; save('bosses', bosses); }
    if (t > 0 && t <= bestTime(g.diff, g.variant)) { const pace = rewards.paceOf({ given: g.given, log: g.log, t }); if (pace) { ghosts[slot(g.variant, g.diff)] = { t, pace }; save('ghosts', ghosts); } }
    standing = standingNow();
    note = prev === Infinity ? `Your first ${levelById(g.diff).name}${g.variant !== 'classic' ? ` ${variantName(g.variant)}` : ''}.` : t < prev ? `A new best, ${fmt(prev - t)} quicker than before.` : `Your best is ${fmt(prev)}.`;
    const sum = { n: records.length, last: { ...rec, clean: !rec.m && !rec.h }, rank: LEVELS.findIndex((l) => l.id === g.diff), streak: streaks().now, small: topo().n < 9, hat, bosses: standing.bosses,
      variants: new Set(records.map((x) => x.v)).size, diffs: new Set(records.map((x) => x.d)).size,
      sweep: g.kind === 'daily' && levelsFor(g.variant).every((l) => solvedOn(g.date, g.variant, l.id)) };
    fresh = BADGES.filter((b) => !badges[b.id] && b.ok(sum));
    fresh.forEach((b) => (badges[b.id] = Date.now()));
    if (fresh.length) save('badges', badges);
    fresh = [...earned(before, standing), ...fresh];
    if (hat) fresh.unshift({ art: '<span class="face">🎩</span>', name: 'Hat-trick!', how: 'Easy, Medium and Hard, all in one day' });
  }
  const mine = g, from = g.log?.at(-1)?.[1] ?? 40;
  const result = () => { if (g !== mine || view !== 'game') return; won = { game: g, note, fresh, hat, stuck: ['tour', 'practice'].includes(g.kind) || g.revealed || !g.log?.length ? null : stuckMoments(g, 1)[0] }; paint(); resultSheet(note, fresh, grand); };
  const show = {
    hats: hat, ready: result, burst: cheer, step: (k) => { buzz(12); tone([[262, 294, 330, 349, 392, 440, 494, 523, 587][k]], 0.16); },
  };
  if (grand) return g.kind === 'boss' ? fx.slay($('#board'), cellEls, topo().cells, g.values, bossOf(g.date).face, show) : fx.celebrate($('#board'), cellEls, topo().cells, g.values, from, far, show);
  if (animated()) fx.wave(cellEls, topo().cells, from, far);
  setTimeout(result, animated() ? 750 : 100);
}
const howItWent = (m, h, p) => `${m ? upper(plural(m, 'mistake')) : 'No mistakes'}, ${h ? plural(h, 'hint') : 'no hints'}${p ? ', with possibles' : ''}.`;
const gridHTML = (marks) => `<pre class="emoji" aria-label="How each box went">${emojiGrid(marks)}</pre><p class="hintline">🟩 clean, 🟦 possibles, 🟨 help, 🟥 mistake</p>`;
/** The result page for a daily solved earlier, from what was saved at the time. */
function dailyResult(k, variant, diff) {
  const r = solvedOn(k, variant, diff), id = records.find((x) => x.k === k && x.v === variant && x.d === diff)?.id;
  const btn = (act, text, more = '') => `<button class="btn" data-act="${act}" data-k="${k}" data-t="${variant}" data-d="${diff}" ${more}>${text}</button>`;
  const again = btn('againDaily', openDaily(k, variant, diff) ? 'Carry on' : 'Play again'), done = btn('closeSheet', 'Done');
  openSheet(`<div class="result"><h2>${levelById(diff).name}${variant === 'classic' ? '' : ` ${variantName(variant)}`}</h2><p>${niceDay(k)}</p>
    <p class="time num">${fmt(r.t)}</p><p>${howItWent(r.m, r.h, r.p)}</p>${r.marks ? gridHTML(r.marks) : ''}
    <div class="stack">${btn('shareDaily', 'Share result').replace('"btn"', '"btn primary"')}
    ${id && replays.some((x) => x.id === id) ? `<div class="duo">${btn('replayDaily', 'Watch it back', `data-id="${id}"`)}${again}</div>${done}` : `<div class="duo">${again}${done}</div>`}</div></div>`);
  if (animated()) fx.rain(sheet);
}
/** Where they stopped for longest, what would have got them moving, and a way to practise it. */
function stuckCard({ at, wait, step }) {
  const can = !NO_PRACTICE.includes(step.key), left = topo().cells.filter((i) => !boardAt(g, at)[i]).length;
  return `<div class="won stuck"><span><strong>Your sticking point</strong><span>You paused for ${fmt(wait)} with ${left} to go. The move to find was ${inText(step.key)}.</span>
    <span class="duo">${replays.some((x) => x.id === g.id) ? `<button class="btn small" data-act="seeStuck" data-n="${at}">See the moment</button>` : ''}<button class="btn small" data-act="${can ? 'practise' : 'watch'}" data-k="${step.key}">${can ? 'Practise it' : 'Watch how'}</button></span></span></div>`;
}
function resultSheet(note, fresh, grand) {
  const stuck = won?.game === g && won.stuck, { kind } = g, name = levelById(g.diff).name, tip = weakest(coach, 99).find((w) => g.asked?.[w.key] && !NO_PRACTICE.includes(w.key));
  const btn = (act, text, main, data = '') => `<button class="btn ${main ? 'primary' : ''}" data-act="${act}" ${data}>${text}</button>`;
  const buttons = kind === 'boss' ? [btn('shareResult', 'Share result', 1)] : kind === 'practice' ? [btn('practise', 'Practise another', 1, `data-k="${g.practice}"`)]
    : kind === 'daily' ? [solvedOn(g.date, g.variant, g.diff) ? btn('shareResult', ranked() ? 'Share result' : 'Share your first result', ranked()) : '', won?.hat ? btn('shareHat', '🎩 Share your hat-trick', 0, `data-k="${g.date}" data-t="${g.variant}"`) : '', btn('moreDaily', g.date === dayKey() ? 'Today’s other puzzles' : 'More from that day')]
      : g.beat && !g.revealed ? [btn('shareResult', 'Share result', 1), btn('again', `New ${name}`)]
        : kind === 'tour' ? [btn('again', LESSONS[g.variant] ? `Play a Beginner ${variantName(g.variant)}` : 'Play a Beginner puzzle', 1), g.lesson !== 'rules' ? '' : btn('tour', 'Learn tricks, notes and hints', 0, 'data-k="tools"')]
        : [btn('again', `${kind === 'normal' ? 'Another' : 'New'} ${name}`, 1), g.revealed ? '' : btn('shareResult', 'Share result')];
  openSheet(`<div class="result ${grand ? 'grand' : ''}"><h2>${g.revealed ? 'Here’s the answer' : kind === 'boss' ? `${bossOf(g.date).name}, beaten` : kind === 'tour' ? 'You did it!' : 'Solved'}</h2>
    ${g.revealed ? '<p>This one won’t count in your stats.</p>' : kind === 'tour' ? `<p>${g.lesson === 'tools' ? 'You know every tool there is. Now for a puzzle of your own.' : LESSONS[g.variant] ? `That’s how ${variantName(g.variant)} works. The rest are the same, just with more gaps.` : 'That’s a whole sudoku solved. Every other one works the same way, just with more gaps.'}</p>` : `<p class="time num">${fmt(g.t)}</p><p>${note ? `${note} ` : ''}${howItWent(g.mistakes, g.hints, g.usedPoss)}</p>`}
    ${kind === 'daily' && ranked() && streaks().now > 1 ? `<p class="streak">${icon('flame')}${streaks().now} days in a row</p>` : ''}
    ${!g.revealed && g.marks && (ranked() || ['normal', 'custom', 'challenge'].includes(kind)) ? gridHTML(g.marks) : ''}
    ${fresh.map((b) => `<div class="won">${b.art || dots(9)}<span><strong>${b.name}</strong><span>${b.how}</span></span></div>`).join('')}
    ${stuck ? stuckCard(stuck) : tip ? `<button class="row card" data-act="practise" data-k="${tip.key}">${icon('tabLearn')}<span class="grow"><strong>Practise ${inText(tip.key)}</strong><span>It’s needed ${tip.n} hints so far</span></span><span class="end">Go</span></button>` : ''}
    <div class="stack">${buttons.join('')}<div class="duo">${replays.some((x) => x.id === g.id) ? btn('replay', 'Watch it back', 0, `data-id="${g.id}" data-from="result"`) : ''}${kind === 'tour' && g.lesson === 'rules' && !g.revealed ? btn('shareFirst', 'Share') : ''}${btn('quit', 'Done')}</div></div></div>`);
  if (grand) fx.countUp($('.time'), g.t, fmt);
  if (big() && !g.revealed && animated()) fx.rain(sheet);
}

// ---- hints

/** The selected number, if it's marked wrong and really is. */
function whyCell() {
  if (sel.size !== 1 || g.done) return -1;
  const v = g.values[cursor];
  return v && !isGiven(cursor) && v !== +g.solution[cursor] && isBad(cursor) ? cursor : -1;
}
/** Shows what goes wrong with a number, on a board with only right answers. */
function openWhy(i) {
  const d = g.values[i], vals = g.values.map((v, k) => (v === +g.solution[k] ? v : 0)), t = topo();
  const scenes = explainWrong(i, d, vals, g.elim.map((m, k) => m & ~bit(+g.solution[k])), t);
  vals[i] = d;
  hint = { stage: 2, why: i, vals, bad: [i], scenes, at: 0, auto: animated(), title: `Why not ${sym(d)}?`, act: 'Clear it', run: () => edit(() => (g.values[i] = 0)) };
  guard(); paint();
}
/** Where to look, without saying what for. */
function nudgeTo(step, t) {
  const at = step.place?.i ?? step.elim[0].i, u = t.units[step.units[0]];
  const spot = step.cage ? { name: 'this cage', cells: step.cage.cells } : step.line ? { name: `this ${lineName(step.line)}`, on: 'on', cells: step.line.cells } : step.place && u?.cells.includes(at) ? u : t.units[2 * t.n + t.box[at]];
  return { area: spot.cells, title: 'Look here', text: step.place ? `There’s ${step.level === 1 ? 'an easy one' : 'a number to find'} ${spot.on || 'in'} ${spot.name}.` : `Nothing can go in just yet, but there’s something to cross off around ${spot.name}.` };
}
function openHint() {
  if (paused || busy || g.done) return;
  hideToast();
  if (whyCell() >= 0) return openWhy(cursor);
  sel = new Set(); cursor = -1;
  const t = topo(), bad = t.cells.filter((i) => g.values[i] && g.values[i] !== +g.solution[i]);
  const slips = t.cells.filter((i) => !g.values[i] && g.elim[i] & bit(+g.solution[i])), fix = () => slips.forEach((i) => (g.elim[i] &= ~bit(+g.solution[i])));
  const charge = (cells) => { g.hints++; mark(cells, 1); };
  if (bad.length) {
    hint = { stage: 1, bad, title: bad.length === 1 ? 'Something’s wrong' : 'Some of these are wrong', text: `${bad.map(cellName).join(', ')} ${bad.length === 1 ? 'doesn’t' : 'don’t'} match the answer. Clear ${bad.length === 1 ? 'it' : 'them'} before going further.`,
      act: 'Clear', run: () => edit(() => bad.forEach((i) => (g.values[i] = 0))) };
    charge(bad);
  } else if (slips.length && possEverywhere()) {
    hint = { stage: 1, cells: slips, title: 'You’ve crossed off too much', text: `A number that belongs in ${slips.map(cellName).join(', ')} has been ruled out.`, act: 'Put it back', run: () => edit(fix) };
    charge(slips);
  } else {
    fix();
    const step = nextStep(makeState(g.values, t, g.elim), t);
    if (step) {
      hint = { stage: 0, step, sig: JSON.stringify([step.key, step.place, step.elim]), ...nudgeTo(step, t) };
      // Asked again about the same move: carry on from where they got to.
      if (g.told?.sig === hint.sig) (g.told.stage === 2 ? showSteps : nameIt)();
    } else {
      const i = g.values.findIndex((v) => !v), d = +g.solution[i];
      hint = { step: { place: { i, d }, elim: [], cells: [i], digits: [], units: [], text: () => `No named technique helps here. ${cellName(i)} is ${sym(d)}.` }, title: 'Just the answer' };
      charge([i]); showSteps();
    }
  }
  guard(); saveGame(); paint();
}
/** The first look is free. Naming the technique or showing it counts, once per move. */
function spend(stage) {
  hint.stage = stage;
  const { step, sig } = hint;
  if (!sig) return;
  if (g.told?.sig === sig) { g.told.stage = Math.max(g.told.stage, stage); return; }
  g.told = { sig, stage };
  g.hints++;
  mark([step.place?.i ?? step.elim[0].i], 1);
  if (g.kind === 'practice') g.helped = true;
  else if (g.kind !== 'tour') { asked(coach, step.key); save('coach', coach); (g.asked ||= {})[step.key] = 1; }
  saveGame();
}
function nameIt() {
  spend(1);
  const { step } = hint, t = topo(), units = step.units.length ? step.units : step.key === 'nakedSingle' ? [2 * t.n + t.box[step.place.i]] : [];
  Object.assign(hint, { area: step.cage || step.line ? (step.cage || step.line).cells : units.slice(0, step.level === 1 ? 1 : 4).flatMap((u) => t.units[u].cells), title: step.name, text: TIPS[step.key] });
}
/** Plays the explanation scene by scene. Buttons take over from the timer. */
function showSteps() {
  spend(2);
  hint.title = hint.step.name || hint.title;
  hint.at = 0;
  hint.scenes = explain(hint.step, g.values, makeState(g.values, topo(), g.elim).cand, topo());
  hint.auto = animated();
}
function queueScene() {
  clearTimeout(hint.timer);
  if (!hint.auto || hint.at >= hint.scenes.length - 1) return;
  const mine = hint, s = hint.scenes[hint.at];
  mine.timer = setTimeout(() => {
    if (hint !== mine || !mine.auto) return;
    if (!document.hidden && !paused) mine.at++;
    paint();
  }, 1100 + s.say.length * 30 + (s.ghosts?.length || 0) * 220);
}
function moveScene(to) {
  hint.auto = false;
  hint.at = Math.max(0, Math.min(hint.scenes.length - 1, to));
  paint();
}
function paintHint() {
  const s = hint.step, two = !!hint.scenes;
  const box = $('#hintbox'), last = two && hint.at === hint.scenes.length - 1, focused = box.contains(document.activeElement) ? document.activeElement.dataset.act : null;
  const btn = (act, text, main = true) => `<button class="btn ${main ? 'primary' : ''}" data-act="${act}" ${hint.k ? `data-k="${hint.k}"` : ''}>${text}</button>`;
  box.innerHTML = `<div class="hint-text">${view === 'watch' ? '' : `<div class="hint-head"><h2>${hint.title}</h2><button class="icon-btn" data-act="hintClose" aria-label="Close">${icon('close')}</button></div>`}<p aria-live="polite">${words(two ? hint.scenes[hint.at].say : hint.text)}</p></div>
    ${two && hint.scenes.length > 1 ? `<div class="player"><button class="icon-btn" data-act="sceneBack" aria-label="Previous step" ${hint.at ? '' : 'disabled'}>${icon('back')}</button>
      <span class="num">Step ${hint.at + 1} of ${hint.scenes.length}</span>
      ${last ? `<button class="icon-btn" data-act="sceneReplay" aria-label="Play again">${icon('undo')}</button>` : `<button class="icon-btn flip" data-act="sceneNext" aria-label="Next step">${icon('back')}</button>`}</div>` : ''}
    ${s && hint.stage === 0 ? `<div class="duo">${btn('hintName', 'Name it', false)}${btn('hintMore', 'Show me how')}</div>` : s && !two ? btn('hintMore', 'Show me how')
      : btn(hint.go || 'hintApply', hint.act || (s.place ? `Place the ${sym(s.place.d)}` : `Cross ${s.elim.length === 1 ? 'it' : 'them'} off`))}`;
  if (focused) (box.querySelector(`[data-act="${focused}"]:not(:disabled)`) || box.querySelector('.player button:not(:disabled)'))?.focus({ preventScroll: true });
  if (two) queueScene();
}
function applyHint() {
  const h = hint, s = h.step;
  hint = null;
  if (h.run) { h.run(); if (h.why != null) { sel = new Set([h.why]); cursor = h.why; } saveGame(); return paint(); }
  edit(() => {
    if (s.place) { g.values[s.place.i] = s.place.d; if (S.tidy) tidyPeers(s.place.i, s.place.d); }
    for (const e of s.elim) { g.elim[e.i] |= bit(e.d); g.notes[e.i] &= ~bit(e.d); }
  }, 1);
  buzz(12);
  if (s.place) { sel = new Set([s.place.i]); cursor = s.place.i; }
  saveGame(); paint();
  if (s.place) afterMove(s.place.i, false);
  else if (!g.poss) toast('Crossed off. Turn on Possibles to see it.');
}

// ---- the guided lessons

let slip = 0; // a wrong number just tried in a lesson

/** Where the lesson has got to, if there is one. `move` takes it on if they've done what it asked. */
function stopNow(move) {
  if (g?.tour == null) return null;
  const { stops } = LESSONS[g.lesson];
  if (move) guideOn(stops);
  return stops[g.tour];
}
/** Is the lesson asking a question or explaining something? Then the board isn't theirs yet. */
const led = () => { const s = view === 'game' && !g.done && stopNow(); return !!s && !s.done && !s.end; };
const stopShape = (s) => shapeOf(s.at ?? s.cell, topo());
const whyNotHere = (s, d) => reason(d, s.at, s.only, g.values, topo());
function stopScene(s, lit) {
  if (s.scene) return s.scene(g.values);
  if (!lit) return null;
  const asking = s.at != null && !g.values[s.at], line = asking && s.from;
  return { tint: [...lit], bad: asking && slip ? [whyNotHere(s, slip)?.at] : [], src: line ? [line.at] : [], beams: line ? [line] : [], fresh: slip ? 0 : 1, [topo().cages ? 'cages' : 'lines']: [stopShape(s)].filter(Boolean) };
}
function guideOn(stops) {
  while (stops[g.tour].done?.(g, { sel, hint, mode })) { g.tour++; saveGame(); }
  const s = stops[g.tour], box = $('#guide');
  if (box._stop !== g.tour) {
    box._stop = g.tour; slip = 0;
    const i = s.at ?? s.pick;
    if (i != null) { sel = new Set([i]); cursor = i; } else if (!s.done) { sel = new Set(); cursor = -1; }
  }
  const right = s.at != null && g.values[s.at] > 0;
  const say = right ? s.yes : slip ? `${whyNotHere(s, slip).say} ${words('The faded numbers won’t fit, so try another.')}` : s.say;
  if (box._say === say) return;
  box._say = say;
  // The words stay put and only change, so that screen readers read each one out.
  box.firstChild || (box.innerHTML = '<p aria-live="polite"></p><div class="player"><button class="text-btn" data-act="tourEnd">Skip</button><span class="num"></span><button class="btn small primary"></button></div>');
  $('p', box).textContent = say;
  $('.num', box).textContent = `${g.tour + 1} of ${stops.length}`;
  $('.text-btn', box).style.visibility = s.end ? 'hidden' : '';
  const next = $('.primary', box);
  next.dataset.act = s.end ? 'tourEnd' : 'tourNext'; next.textContent = s.end ? s.go : 'Next';
  next.style.visibility = s.end || right || (s.at == null && !s.done) ? '' : 'hidden';
  box.classList.toggle('yes', right);
}
/** A number tapped in answer to a question. Wrong ones get a reason instead of going in. */
function answer(d) {
  const { at } = stopNow();
  if (at == null || g.values[at]) return;
  if (d === +g.solution[at]) { slip = 0; return setValue(at, d); }
  slip = d;
  buzz([30, 50, 30]); tone([196, 156]);
  paint(); nudge(at);
}

// ---- watching a technique, from the Learn page

function openWatch(key) {
  const x = EXAMPLES[key], cages = x.cages && unpackCages(x.cages), lines = x.lines && unpackLines(x.lines, x.variant), elim = zeros();
  x.elim.forEach(([i, m]) => (elim[i] = m));
  g = demo({ ...x, cages, lines, variant: cages ? 'killer' : x.variant || 'classic' }, { watch: key, values: [...x.values].map(Number), elim });
  go('watch');
}
function viewWatch() {
  app.innerHTML = `<div class="game" data-sym="${symbols}" data-pad="row">${backBar(shown(g.watch))}<div class="board-wrap">${boardHTML(g.variant, g.cages, g.lines)}</div><div class="controls" id="controls"><div class="hintbox" id="hintbox"></div></div></div>`;
  bindBoard();
  $('#sub').textContent = 'A worked example';
  const t = topo(), st = makeState(g.values, t, g.elim), step = stepFor(st, t, TECHNIQUES.find((x) => x.key === g.watch)), drill = !NO_PRACTICE.includes(g.watch);
  hint = { stage: 2, step, scenes: explain(step, g.values, st.cand, t), at: 0, auto: animated(), act: drill ? 'Practise this' : 'Back to Learn', go: drill ? 'practise' : 'leave', k: g.watch };
  sel = new Set(); cursor = -1;
  paint();
}

// ---- watching a finished game back

function openReplay(id, from = 'home', back = from === 'result' && won) {
  const game = replays.find((x) => x.id === id);
  if (!game) return;
  closeSheet();
  film = { game, from, won: back, at: 0, playing: animated(), stops: stuckMoments(game), seen: new Set(), pace: Math.max(130, Math.min(450, 18000 / game.log.length)) };
  g = demo(game);
  go('replay');
}
/** From a replay that was opened on the winning page, back to that page. */
function backToResult() {
  const { from, won: back } = film;
  if (back.daily) { go(from); return dailyResult(...back.daily); }
  won = back; g = won.game; sel = new Set(); cursor = -1;
  go('game');
  resultSheet(won.note, won.fresh);
}
function viewReplay() {
  const { game, stops } = film, pc = (x) => `${Math.min(100, (x / Math.max(1, game.t)) * 100).toFixed(2)}%`;
  app.innerHTML = `<div class="game" data-sym="${symbols}" data-pad="row">${backBar(`${levelById(game.diff).name}${game.variant !== 'classic' ? ` ${variantName(game.variant)}` : ''}`, '<span class="clock num" id="film-clock"></span>')}
  <div class="board-wrap">${boardHTML(g.variant, g.cages, g.lines)}</div>
  <div class="controls" id="controls"><div class="film" id="film"><div class="say" id="film-say" aria-live="polite"></div>
    <div class="track" id="track" role="slider" tabindex="0" aria-label="Point in the game" aria-valuemin="0" aria-valuemax="${game.log.length}"><i class="rail"></i>${stops.map((x) => `<i class="slow" style="left:${pc(x.from)};width:${pc(x.wait)}"></i>`).join('')}<i class="fill"></i><i class="knob"></i></div>
    <div class="player"><button class="icon-btn" data-act="filmBack" aria-label="Previous move">${icon('back')}</button><button class="icon-btn big" data-act="filmPlay" id="film-play"></button><button class="icon-btn flip" data-act="filmNext" aria-label="Next move">${icon('back')}</button></div>
    ${stops.length ? `<div class="chips">${stops.map((x) => `<button class="btn small" data-act="filmStop" data-n="${x.at}" aria-label="Stuck at ${fmt(x.from)} for ${fmt(x.wait)}">Stuck ${fmt(x.wait)}</button>`).join('')}</div>` : ''}</div>
    <div class="hintbox" id="hintbox" hidden></div></div></div>`;
  bindBoard();
  $('#sub').textContent = `Solved in ${fmt(game.t)}`;
  const track = $('#track'), to = (e) => { const b = track.getBoundingClientRect(), x = (e.clientX - b.left) / b.width; film.playing = false; seek(x > 0.98 ? game.log.length : game.log.filter((l) => l[0] <= x * game.t).length); };
  track.onpointerdown = (e) => { try { track.setPointerCapture(e.pointerId); } catch {} to(e); track.onpointermove = to; };
  track.onpointerup = track.onpointercancel = () => { track.onpointermove = null; };
  seek(0);
}
function seek(n) {
  const { game } = film, { log } = game;
  film.at = n = Math.max(0, Math.min(log.length, n));
  g.values = boardAt(game, n);
  g.t = n === log.length ? game.t : n ? log[n - 1][0] : 0;
  cursor = n ? log[n - 1][1] : -1; sel = new Set(n && n < log.length ? [cursor] : []);
  // Playing stops at each sticking point, so there's time to look.
  if (film.playing && film.stops.some((x) => x.at === n) && !film.seen.has(n)) { film.playing = false; film.seen.add(n); }
  if (n === log.length) film.playing = false;
  paint(); roll();
}
function roll() {
  const mine = film;
  clearTimeout(mine.timer);
  if (mine.playing) mine.timer = setTimeout(() => { if (film !== mine) return; if (document.hidden || hint) roll(); else seek(mine.at + 1); }, mine.pace);
}
function paintFilm() {
  const { game, at, stops, playing } = film, n = game.log.length, stop = stops.find((x) => x.at === at), pc = `${(g.t / Math.max(1, game.t)) * 100}%`;
  $('#film').hidden = !!hint;
  $('#film-clock').textContent = fmt(g.t);
  const [, i, v, src] = game.log[at - 1] || [];
  $('#film-say').innerHTML = stop ? `<p>You were stuck here for ${fmt(stop.wait)}${stop.hinted ? ', then took a hint' : ''}. The move to find: <strong>${inText(stop.step.key)}</strong>.</p><button class="btn small primary" data-act="filmShow">Show me</button>`
    : `<p>${!at ? stops.length ? 'The shaded parts of the bar are where you got stuck.' : 'No long pauses in this one.' : at === n ? `Finished in ${fmt(game.t)}.`
      : !v ? `Cleared ${cellName(i)}.` : `${sym(v)} in ${cellName(i)}${src === 1 ? ', from a hint' : src === 2 ? ', filled in for you' : v !== +game.solution[i] ? ', which was wrong' : ''}.`}</p>${at === n && film.won ? '<button class="btn small primary" data-act="leave">See your result</button>' : ''}`;
  const play = $('#film-play'), again = at === n;
  if (play._s !== `${playing}${again}`) { play._s = `${playing}${again}`; play.innerHTML = icon(playing ? 'pause' : again ? 'undo' : 'play'); play.setAttribute('aria-label', playing ? 'Pause' : again ? 'Play again' : 'Play'); }
  $('#track').setAttribute('aria-valuenow', at); $('#track').setAttribute('aria-valuetext', fmt(g.t));
  $('#track .fill').style.width = $('#track .knob').style.left = pc;
}
function showStuck() {
  const { step, vals } = film.stops.find((x) => x.at === film.at), t = topo();
  film.playing = false;
  hint = { stage: 2, step, vals, scenes: explain(step, vals, makeState(vals, t).cand, t), at: 0, auto: animated(), title: step.name, act: 'Back to the replay', go: 'hintClose' };
  guard(); paint();
}

// ---- timer, pause, wake lock

const running = () => view === 'game' && g && !g.done && !paused && !document.hidden && !sheetOpen() && performance.now() > clockFrom;
let lastTick = performance.now(), ticks = 0;
setInterval(() => {
  const now = performance.now(), dt = (now - lastTick) / 1000;
  lastTick = now;
  if (!running()) return;
  g.t += Math.min(dt, 2);
  tickLabel();
  if (++ticks % 20 === 0) saveGame();
}, 500);
/** The line under the title: how far you are, and how far the ghost was by now. For a boss, its health. */
function race() {
  const el = $('#race'), boss = g.kind === 'boss';
  if (!el) return;
  el.hidden = g.done || !(boss || (g.ghost && S.ghost && S.timer));
  if (el.hidden) return;
  const me = filled(g), them = boss ? 100 - me : Math.round(rewards.ghostAt(g.ghost, g.t) * 1000) / 10, key = `${me} ${them}`;
  if (el._s === key) return;
  el._s = key;
  el.style.setProperty('--me', `${boss ? them : me}%`); el.style.setProperty('--them', `${them}%`);
  el.setAttribute('aria-label', boss ? `${them}% health left` : `You’ve filled ${me}%. ${g.ghost.friend ? 'Your friend' : 'Your best game'} was at ${Math.round(them)}% by now.`);
}
function tickLabel() {
  race();
  const c = $('#clock');
  if (!c || c.hidden) return;
  const s = fmt(g.t);
  if (c._s === s + paused) return;
  c._s = s + paused;
  c.innerHTML = `${s}${icon(paused ? 'play' : 'pause')}`;
  c.setAttribute('aria-label', `${paused ? 'Resume' : 'Pause'}, ${s} played`);
}
function togglePause() { if (g.done || busy) return; paused = !paused; if (paused) hint = null; saveGame(); paint(); }
let wake = null;
async function keepAwake() { if (S.awake && view === 'game' && !document.hidden) try { wake = await navigator.wakeLock?.request('screen'); } catch {} }
function releaseWake() { wake?.release?.().catch(() => {}); wake = null; }
document.addEventListener('visibilitychange', () => {
  if (view === 'game' && g) {
    if (document.hidden) { saveGame(); if (!g.done) { paused = true; paint(); } } else keepAwake();
  }
  if (!document.hidden && view === 'home') render();
});
addEventListener('pagehide', () => view === 'game' && saveGame());

// ------------------------------------------------------- typing in a puzzle

/** The types you can enter by hand. */
const TYPED = VARIANTS.filter((v) => v.id !== 'killer' && !v.lines && !v.rules);
function startDraft(from = {}) {
  const variant = from.variant || (TYPED.some((v) => v.id === prefs.variant) ? prefs.variant : 'classic'), vals = from.vals || topology(variant).blank.slice();
  draft = { variant, vals, unsure: new Set(from.unsure) };
  cursor = from.unsure?.[0] ?? 0;
  go('create');
}
let picker = null;
function pickPhoto() {
  picker = document.createElement('input');
  picker.type = 'file'; picker.accept = 'image/*';
  picker.onchange = () => { const [file] = picker.files; picker = null; if (file) readPhoto(file); };
  picker.oncancel = () => { picker = null; };
  picker.click();
}
/** Reads a printed puzzle. The picture is only ever looked at here, on the device. */
function readPhoto(file) {
  loading('Reading the puzzle', async () => {
    const src = URL.createObjectURL(file), img = new Image();
    try {
      img.src = src;
      await img.decode();
      const k = Math.min(1, 1300 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0, c.width, c.height);
      const { data, width, height } = x.getImageData(0, 0, c.width, c.height);
      return { got: await run('scan', { data, width, height }) };
    } catch (e) { console.warn(e); return {}; } finally { URL.revokeObjectURL(src); }
  }, ({ got }) => {
    const n = got ? got.vals.filter(Boolean).length : 0;
    if (n < 8) return openSheet(`<h2>Couldn’t read that one</h2><p>It works best with a printed 9×9 puzzle that hasn’t been written on.</p><ul class="tips"><li>Lay the page flat, in even light.</li><li>Fill the picture with the puzzle, with all four edges showing.</li><li>Hold still until it’s in focus.</li></ul><div class="stack"><button class="btn primary" data-act="scan">Try another photo</button><button class="btn" data-act="create">Enter it by hand</button></div>`);
    startDraft({ variant: 'classic', vals: got.vals, unsure: got.unsure });
    toast(`Read ${n} numbers. Check them against the page${got.unsure.length ? ', starting with the outlined ones' : ''}.`, null, 6000);
  });
}
function viewCreate() {
  app.innerHTML = `<div class="game" data-pad="${S.keys}"><header class="bar"><button class="icon-btn" data-act="go" data-v="choose" aria-label="Back">${icon('back')}</button>
    <div class="title"><strong>Your puzzle</strong><span id="sub"></span></div><button class="icon-btn" data-act="scan" aria-label="Scan from a photo">${icon('camera')}</button><button class="text-btn" data-act="draftPaste">Paste</button><button class="text-btn" data-act="draftClear">Clear</button></header>
  <div class="board-wrap">${boardHTML(draft.variant)}</div>
  <div class="controls">${kinds('draftVariant', draft.variant, TYPED)}
    <div class="pad" id="pad" data-n="${topology(draft.variant).n}" style="--n:${topology(draft.variant).n}">${Array.from({ length: topology(draft.variant).n }, (_, k) => `<button class="key" data-act="key" data-d="${k + 1}"><b>${k + 1}</b></button>`).join('')}</div>
    <div class="pair"><button class="btn" data-act="erase">Blank, next cell</button><button class="btn primary" data-act="draftPlay">Check and play</button></div></div></div>`;
  bindBoard(); paintDraft();
}
function paintDraft() {
  const t = topology(draft.variant);
  for (const i of t.cells) {
    const v = draft.vals[i];
    setCell(i, `given ${i === cursor ? 'sel' : ''} ${clashes(draft.vals, i, t) ? 'bad' : ''} ${draft.unsure.has(i) ? 'unsure' : ''}`, v ? `<b>${v}</b>` : '', `Row ${rowOf(i) + 1}, column ${colOf(i) + 1}, ${v || 'empty'}${draft.unsure.has(i) ? ', check this one' : ''}`);
  }
  $('#sub').textContent = draft.unsure.size ? `${draft.unsure.size} to check` : `${plural(t.cells.filter((i) => draft.vals[i]).length, 'number')} in`;
}
function draftKey(d) {
  const { cells } = topology(draft.variant);
  draft.vals[cursor] = d; draft.unsure.delete(cursor);
  cursor = cells[(cells.indexOf(cursor) + 1) % cells.length];
  buzz(8); paintDraft();
}
/** Reads digits in reading order, with 0 or a dot for blanks. */
function readGrid(text, variant = 'classic') {
  const t = topology(variant), c = String(text || '').replace(/[^0-9.*_]/g, '').replace(/[.*_]/g, '0');
  if (c.length !== t.cells.length || [...c].some((d) => +d > t.n)) return null;
  const vals = t.blank.slice();
  t.cells.forEach((i, k) => (vals[i] = +c[k]));
  return vals;
}
/** Checks a puzzle from outside and hands it over if it's sound. */
function vet(vals, variant, { cages, lines }, then) {
  const r = inspect(vals, variant, cages, lines);
  if (!r.ok) return toast({ few: 'That’s too few numbers for a single answer. Add the rest first.', many: 'This has more than one answer. Check for a missing number.', none: 'This can’t be solved. Check for a wrong number.' }[r.why], null, 5000);
  then({ variant, cages, lines, diff: r.diff, given: vals.join(''), solution: r.solution.join('') });
}
const playCustom = (vals, variant, shapes = {}) => vet(vals, variant, shapes, (p) => { openGame(p, { kind: 'custom' }); toast(`One answer. We’d call it ${levelById(p.diff).name}.`); });

// ------------------------------------------------------------------ sharing

// Everything shared ends with a link to the very same game, whoever opens it and whenever they do.
const baseURL = () => location.origin + location.pathname.replace(/index\.html$/, '');
const dailyLink = (k, variant, diff) => `${baseURL()}#daily=${k}.${diff}${variant === 'classic' ? '' : `.${variant}`}`;
/** Several from one day: each type, then a digit for each of its levels. `#daily=2027-01-05.all.emoji123-six1` */
const dayLink = (k, games) => `${baseURL()}#daily=${k}.all.${VARIANTS.map((v) => [v.id, games.filter((x) => x.variant === v.id).map((x) => LEVELS.findIndex((l) => l.id === x.diff)).join('')]).filter((x) => x[1]).map((x) => x.join('')).join('-')}`;
const readDay = (text = '') => text.split('-').flatMap((part) => { const [, variant, ns] = /^([a-z]+)(\d+)$/.exec(part) || []; return VARIANTS.some((v) => v.id === variant) ? [...new Set(ns)].filter((n) => levelsFor(variant).includes(LEVELS[n])).map((n) => ({ variant, diff: LEVELS[n].id })) : []; });
async function share(text, url = '') {
  if (navigator.share) { try { await navigator.share(url ? { text, url } : { text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(`${text} ${url}`.trim()); toast('Copied. Paste it anywhere.'); } catch { toast('Sharing isn’t available in this browser.'); }
}
const emojiGrid = (marks) => (marks.length === 6 ? [0, 2, 4] : [0, 3, 6]).map((r, _, a) => marks.slice(r, r + a[1]).map((m) => (m & 2 ? '🟥' : m & 1 ? '🟨' : m & 4 ? '🟦' : '🟩')).join('')).join('\n');
const scoreLine = ({ m, h, p, streak = 0 }) => [m ? `❌ ${m}` : '', h ? `💡 ${h}` : '', p ? `🟦 Possibles${m || h ? '' : ', no mistakes, no hints'}` : !m && !h ? '✨ No mistakes, no hints' : '', streak > 1 ? `🔥 ${streak}` : ''].filter(Boolean).join('  ');
/** Spoiler-free: one square per 3×3 box, and no numbers from the grid. */
function resultText({ title, diff, variant, t, m, h, p, marks, streak = 0, dare = '' }, url) {
  return [title, `${levelById(diff).name}${variant !== 'classic' ? ` ${variantName(variant)}` : ''} in ${fmt(t)}`,
    scoreLine({ m, h, p, streak }),
    ...(marks ? ['', emojiGrid(marks), ''] : ['']), ...(dare ? [dare] : []), url].join('\n');
}
const shortDay = (k) => fromKey(k).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const dayTitle = (k) => `9×9 Daily, ${shortDay(k)}`;
function shareDaily(k, variant, diff) {
  const r = solvedOn(k, variant, diff);
  if (r) share(resultText({ title: dayTitle(k), diff, variant, t: r.t, m: r.m || 0, h: r.h || 0, p: r.p, marks: r.marks, streak: r.on ? streaks().now : 0 }, dailyLink(k, variant, diff)));
}
/** Three results, with their grids side by side. */
function shareHat(k, variant) {
  const rs = rewards.HAT.map((d) => ({ d, r: solvedOn(k, variant, d) })), st = streaks().now, rows = rs.map(({ r }) => (r.marks ? emojiGrid(r.marks).split('\n') : null));
  share([`9×9 Hat-trick 🎩 ${shortDay(k)}`, ...(variant === 'classic' ? [] : [variantName(variant)]), rs.map(({ d, r }) => `${levelById(d).name} ${fmt(r.t)}`).join(', '), ...(st > 1 && k === dayKey() ? [`🔥 ${st}`] : []), ...(rows.every(Boolean) ? ['', ...rows[0].map((_, n) => rows.map((r) => r[n]).join(' ')), ''] : []), dayLink(k, rewards.HAT.map((diff) => ({ variant, diff })))].join('\n'));
}
/** One result shares in full. Several share as a list. */
function shareDay(k) {
  const all = VARIANTS.flatMap((v) => levelsFor(v.id).map((l) => ({ v, l, r: solvedOn(k, v.id, l.id) }))).filter((x) => x.r);
  if (all.length < 2) return all[0] && shareDaily(k, all[0].v.id, all[0].l.id);
  const st = all.some((x) => x.r.on) ? streaks().now : 0;
  share([dayTitle(k), ...all.map(({ v, l, r }) => `${l.name}${v.id === 'classic' ? '' : ` ${v.name}`} ${fmt(r.t)} ${[r.m ? `❌ ${r.m}` : '', r.h ? `💡 ${r.h}` : '', r.p ? '🟦' : ''].filter(Boolean).join(' ') || '✨'}`), ...(st > 1 ? [`🔥 ${st}`] : []), dayLink(k, all.map(({ v, l }) => ({ variant: v.id, diff: l.id })))].join('\n'));
}
const packPuzzle = (x) => `p=${topology(x.variant).cells.map((i) => x.given[i]).join('')}&v=${x.variant}${x.cages ? `&k=${packCages(x.cages)}` : ''}${x.lines ? `&l=${packLines(x.lines)}` : ''}`;
/** The game that's open, as itself: a daily stays a daily, and a boss a boss. */
const gameLink = (x) => (x.kind === 'daily' ? dailyLink(x.date, x.variant, x.diff) : x.kind === 'boss' ? `${baseURL()}#boss=${x.date}` : x.kind === 'tour' && x.lesson ? `${baseURL()}#learn=${x.lesson}` : `${baseURL()}#${packPuzzle(x)}`);
/** A puzzle with a time to beat, and how it was going along the way if that's known. */
function dareLink(r, puzzle) {
  const t = Math.max(1, r.t), pace = puzzle.log ? rewards.packPace(rewards.paceOf({ ...puzzle, t })) : '';
  return `${baseURL()}#${puzzle.q || packPuzzle(puzzle)}&c=${t}.${r.h}${pace ? `.${pace}` : ''}`;
}
function shareResult() {
  if (g.kind === 'daily') return shareDaily(g.date, g.variant, g.diff);
  if (g.kind === 'boss') return shareBoss(g.date);
  const t = Math.floor(g.t), h = g.hints + g.checks;
  const mine = { diff: g.diff, variant: g.variant, t, m: g.mistakes, h, p: g.usedPoss, marks: g.marks };
  if (g.beat) return share(resultText({ ...mine, title: t < g.beat.t ? `I beat your ${fmt(g.beat.t)}! 🏆` : t === g.beat.t ? 'Dead heat! 🤝' : `Your ${fmt(g.beat.t)} still wins 👏` }, dareLink(mine, g)));
  dare(mine, g);
}
/** A result with the puzzle to try, if there's still a copy of it. */
const dare = (r, puzzle) => share(resultText({ ...r, title: '9×9 Sudoku', dare: puzzle && 'Can you beat that?' }, puzzle ? dareLink(r, puzzle) : baseURL()));
/** One of the recent games on the Stats page. */
function shareRecord(r) {
  if (r.k && solvedOn(r.k, r.v, r.d)) return shareDaily(r.k, r.v, r.d);
  if (r.boss && bosses[r.boss]) return shareBoss(r.boss);
  const film = replays.find((x) => r.id && x.id === r.id);
  dare({ diff: r.d, variant: r.v, t: r.t, m: r.m, h: r.h, p: r.p, marks: r.b ? [...r.b].map(Number) : film && marksOf(film) }, film || (r.q && r));
}
/** How each box went, for games finished before that was kept. */
function marksOf({ variant, solution, log }) {
  const { n, box } = topology(variant), marks = new Array(n).fill(0);
  for (const [, i, v, src] of log) marks[box[i]] |= src === 1 ? 1 : v && v !== +solution[i] ? 2 : 0;
  return marks;
}
/** A friend's puzzle, with their time to beat. The clock waits until you're ready. */
function challenge(p, beat) {
  const open = games.find((x) => x.beat && x.given === p.given && x.solution === p.solution);
  if (open) { g = open; return enterGame(); }
  openSheet(`<h2>Can you beat ${fmt(beat.t)}?</h2><p>A friend solved this ${levelById(p.diff).name}${p.variant === 'classic' ? '' : ` ${variantName(p.variant)}`} in ${fmt(beat.t)}${beat.h ? `, with ${plural(beat.h, 'hint')}` : ' with no hints'}. Your clock starts when you do.</p><div class="stack"><button class="btn primary" id="yes">Start the clock</button><button class="btn" data-act="closeSheet">Not now</button></div>`);
  $('#yes').onclick = () => { closeSheet(); openGame(p, { kind: 'challenge', beat }); };
}
/** What a friend solved in a day, each one a tap away. */
function linkedDay(k, list) {
  if (!list.length) return go('daily');
  if (list.length === 1) return playDaily(k, list[0].variant, list[0].diff);
  // Behind it, the Daily page for the same day and type.
  day = k; prefs.variant = list[0].variant; savePrefs(); go('daily');
  const one = list.every((x) => x.variant === list[0].variant), title = k === dayKey() ? 'today' : `on ${shortDay(k)}`;
  openSheet(sheetHead(`${one && list[0].variant !== 'classic' ? variantName(list[0].variant) : 'Dailies'} ${title}`) + `<p>These are the exact games that were shared. They’re the same for everyone.</p><div class="list">${list.map(({ variant, diff }) => {
    const r = solvedOn(k, variant, diff), open = openDaily(k, variant, diff);
    return `<button class="row" data-act="playLinked" data-k="${k}" data-t="${variant}" data-d="${diff}">${dots(LEVELS.findIndex((l) => l.id === diff) + 1)}<span class="grow"><strong>${levelById(diff).name}${variant === 'classic' ? '' : ` ${variantName(variant)}`}</strong></span><span class="end num">${r ? fmt(r.t) : open ? `${filled(open)}%` : 'Play'}</span></button>`; }).join('')}</div>`);
}
const isDay = (k) => /^\d{4}-\d\d-\d\d$/.test(k) && dayKey(fromKey(k)) === k;
function readHash() {
  const h = location.hash.slice(1);
  if (!h) return;
  try { history.replaceState(null, '', baseURL()); } catch {}
  // On an iPhone links always open in the browser, where a score wouldn't reach the app.
  if (isIOS && !standalone() && /^(p|daily|boss)(=|$)/.test(h) && h !== 'daily') return whichWay(h);
  openLink(h);
}
/** Someone's link has opened in the browser. Play it here, or take it to the app? */
function whichWay(h) {
  const btn = (act, text, main) => `<button class="btn ${main ? 'primary' : ''}" id="${act}">${text}</button>`, app = prefs.links === 'app';
  const both = [btn('play-here', 'Play here', !app), btn('to-app', 'Copy for the app', app)];
  openSheet(`<h2>Where do you want to play?</h2><p>If you have the 9×9 app, play it there so your score counts. The app and the browser keep separate scores.</p><div class="stack">${(app ? both.reverse() : both).join('')}</div>`);
  $('#play-here').onclick = () => { prefs.links = 'here'; savePrefs(); closeSheet(); openLink(h); };
  $('#to-app').onclick = async () => {
    if (!await copy(`${baseURL()}#${h}`)) return;
    prefs.links = 'app'; savePrefs();
    openSheet('<h2>Link copied</h2><ol class="tips"><li>Open <strong>9×9</strong> from your home screen.</li><li>Tap <strong>Open a copied link</strong>, at the bottom.</li><li>If your phone asks, tap <strong>Paste</strong>.</li></ol><div class="stack"><button class="btn primary" data-act="closeSheet">Got it</button></div>');
  };
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { toast('Your browser won’t let us copy that.'); return false; }
}
/** Opens whatever was copied, a link or scores, whichever button was tapped. */
async function pasteIn(missing) {
  let text;
  try { text = await navigator.clipboard.readText(); } catch { return toast('Your phone didn’t let us see what you copied. Try again, and tap Paste if it asks.', null, 6000); }
  const all = unpackScores(text);
  if (all) return addScores(all);
  const link = (text.match(/https?:\/\/\S+/g) || []).find((x) => x.startsWith(`${baseURL()}#`));
  if (!link) return toast(missing, null, 6000);
  closeSheet(); openLink(link.slice(link.indexOf('#') + 1).replace(/[).,]+$/, ''));
}
function addScores(theirs) {
  if (view === 'game') saveGame();
  const fresh = isNew() && !games.length, { data, added } = merge({ records, daily, badges, bosses, ghosts, coach, replays, games, prefs }, theirs);
  ({ records, daily, badges, bosses, ghosts, coach, replays, prefs } = data);
  // The game on screen stays the one that's saved.
  games = g && !g.done && view === 'game' ? [g, ...data.games.filter((x) => x.id !== g.id && !(x.kind === g.kind && g.date && x.date === g.date && x.variant === g.variant && x.diff === g.diff))] : data.games;
  if (fresh && theirs.settings) { // nothing's been set up here yet, so take their settings too
    for (const [k, v] of Object.entries(theirs.settings)) if (Object.hasOwn(DEFAULTS, k) && typeof v === typeof DEFAULTS[k] && /^\w*$/.test(v)) S[k] = v;
    saveSettings(); applyTheme();
  }
  let ok = true;
  for (const [k, v] of Object.entries({ records, daily, badges, bosses, ghosts, coach, replays, games, prefs })) ok = save(k, v) && ok;
  standing = standingNow();
  closeSheet(); render(); topUp();
  const got = [added.results ? plural(added.results, 'result') : '', added.games ? plural(added.games, 'unfinished game') : ''].filter(Boolean).join(' and ');
  toast(!ok ? 'There isn’t enough room on this device to keep all of that.' : got ? `Added ${got}. Everything already here is still here.` : 'All of those scores are already here.', null, 6000);
}
function openLink(h) {
  if (h === 'daily') return go('daily');
  if (h === 'boss') return playBoss();
  if (h === 'continue') return games[0] && actions.resume({ id: games[0].id });
  const q = new URLSearchParams(h);
  if (q.has('boss')) {
    const k = q.get('boss');
    if (!isDay(k) || bossDay(fromKey(k)) !== k) return playBoss();
    return k > bossDay() ? toast('That boss hasn’t arrived here yet.') : playBoss(k);
  }
  if (q.has('learn')) {
    const k = Object.hasOwn(LESSONS, q.get('learn')) ? q.get('learn') : 'rules', open = games.find((x) => x.kind === 'tour' && x.lesson === k);
    return open ? actions.resume({ id: open.id }) : actions.tour({ k });
  }
  if (q.has('daily')) {
    const [k, diff, variant = 'classic'] = q.get('daily').split('.');
    const list = diff === 'all' ? readDay(variant) : null;
    if (!isDay(k) || (!list && (!VARIANTS.some((v) => v.id === variant) || !levelsFor(variant).some((l) => l.id === diff)))) return go('daily');
    if (k > dayKey()) { go('daily'); return toast('That day hasn’t started here yet.'); }
    if (list) return linkedDay(k, list);
    return playDaily(k, variant, diff);
  }
  if (!q.has('p')) return;
  const v = VARIANTS.some((x) => x.id === q.get('v')) ? q.get('v') : 'classic', cages = v === 'killer' ? unpackCages(q.get('k')) : undefined, lines = variantOf(v).lines ? unpackLines(q.get('l'), v) : undefined, vals = readGrid(q.get('p'), v);
  if (!vals || cages === null || lines === null) return toast('That puzzle link is incomplete.');
  const said = (q.get('c') || '').split('.'), [t, hints = 0] = said.map(Number);
  if (t > 0 && t < 1e5) vet(vals, v, { cages, lines }, (p) => challenge(p, { t: Math.floor(t), h: Math.min(999, Math.max(0, Math.floor(hints) || 0)), pace: rewards.unpackPace(said[2]) }));
  else playCustom(vals, v, { cages, lines });
}
addEventListener('hashchange', readHash);

// ----------------------------------------------------------------- settings

const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const ua = navigator.userAgent;
/** How to install in this particular browser. */
function installSteps() {
  if (installEvent) return null;
  if (/FBAN|FBAV|Instagram|Snapchat|TikTok|musical_ly|Line\//.test(ua)) return ['Open this page’s menu and choose the option to open it in your browser.', `Then, in ${isIOS ? 'Safari' : 'Chrome'}, come back here for the next step.`];
  if (isIOS && !/CriOS|FxiOS|EdgiOS/.test(ua)) return ['Tap <strong>Share</strong>, the square with an arrow. If you can’t see it, tap <strong>•••</strong> first.', 'Scroll down and tap <strong>Add to Home Screen</strong>.', 'Tap <strong>Add</strong>, then open 9×9 from your home screen.'];
  if (isIOS) return ['Tap <strong>Share</strong> in the address bar or menu.', 'Tap <strong>Add to Home Screen</strong>. If it isn’t there, open this page in Safari instead.', 'Tap <strong>Add</strong>, then open 9×9 from your home screen.'];
  if (/Android/.test(ua)) return ['Open the browser menu, usually <strong>⋮</strong> or <strong>☰</strong>.', 'Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.', 'Confirm, then open 9×9 from your home screen.'];
  if (/Firefox/.test(ua)) return ['Open this page in Chrome or Edge.', 'Click the install icon at the end of the address bar.'];
  if (/Safari/.test(ua) && !/Chrome|Edg/.test(ua)) return ['Open the <strong>File</strong> menu.', 'Choose <strong>Add to Dock</strong>.'];
  return ['Click the install icon at the end of the address bar, or open the browser menu.', 'Choose <strong>Install 9×9 Sudoku</strong>.'];
}
function installSheet() {
  const steps = installSteps(), saved = records.length || games.length;
  openSheet(sheetHead('Install 9×9') + `<p>Put it on your ${/Mobi|Android/.test(ua) || isIOS ? 'home screen' : 'computer'} and it opens full screen, like any other app, and works with no signal.</p>
    ${steps ? `<ol class="tips">${steps.map((s) => `<li>${s}</li>`).join('')}</ol>` : ''}
    ${isIOS ? `<p class="hintline">Open it once while you’re online so it can save itself for offline play.${saved ? ' The installed app starts fresh. To bring your scores, copy them here, then tap Bring my scores in the app.' : ''}</p>${saved ? '<button class="btn wide" data-act="copyScores">Copy my scores</button>' : ''}` : ''}
    <div class="stack">${steps ? '' : '<button class="btn primary" data-act="install">Install</button>'}<button class="btn" data-act="closeSheet">${steps ? 'Got it' : 'Not now'}</button></div>`, () => { delete sheet.dataset.kind; });
  sheet.dataset.kind = 'install';
}
/** Asks by itself on the home screen, at most once a fortnight. */
function offerInstall() {
  if (standalone() || view !== 'home' || sheetOpen() || Date.now() - load('installAsked', 0) < 14 * 864e5) return;
  save('installAsked', Date.now());
  installSheet();
}
// ---- version

const VERSION_SAYS = {
  checking: 'Checking for a newer version…', latest: 'You’re on the latest version.', loading: 'A newer version is downloading.',
  ready: 'A newer version is ready. It goes in when you close this.',
  offline: 'You’re offline, so there’s no way to check for a newer version.', failed: 'Couldn’t check for a newer version. Try again in a moment.',
};
let askVersion = null; // set once the service worker is registered
const sayVersion = (state) => { const p = $('#version'); if (p) p.textContent = VERSION_SAYS[state]; };
/** Whether this is the installed app or a web page, and whether it would open with no signal. */
async function sayMode() {
  const app = standalone(), can = 'serviceWorker' in navigator && isSecureContext;
  // Ask the cache itself, because phones can clear it to free up space.
  const saved = offlineReady && await caches.match('js/app.js').then(Boolean, () => false), box = $('#mode');
  if (!box) return;
  const line = (ok, name, text) => `<li class="${ok ? 'ok' : ''}">${icon(ok ? 'tick' : 'close')}<span><strong>${name}</strong><span>${text}</span></span></li>`;
  box.innerHTML = (app ? line(1, 'Installed app', 'Running as its own app, not in a browser.') : line(0, 'Web page', 'Running in a browser. The app isn’t installed, or you didn’t open it from its icon.'))
    + (!can ? line(0, 'Won’t work offline', 'This browser can’t save it. Try Safari or Chrome.')
      : !saved ? line(0, 'Not ready for offline yet', 'Stay connected for a moment while it saves.')
        : app ? line(1, 'Works offline', 'Everything it needs is saved on this device.')
          : line(1, 'Works offline for now', 'Browsers clear out sites you haven’t opened in a while. Install it to keep it.'));
}
function aboutSheet() {
  openSheet(sheetHead('9×9') + `<p class="version"><strong>Version ${RELEASE.n}</strong><span>${fromKey(RELEASE.on).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</span></p>
  <p class="hintline" id="version" role="status"></p>
  <ul class="mode" id="mode"></ul>${standalone() ? '' : '<button class="btn wide" data-act="install">Install the app</button>'}
  <h3>What’s new</h3><ul class="news">${RELEASE.news.map((x) => `<li>${x}</li>`).join('')}</ul>`);
  sayMode();
  if (askVersion) { sayVersion('checking'); askVersion().then(sayVersion); }
}

let offlineReady = false;
function settings() {
  const sw = (k, name, note = '') => `<button class="set" role="switch" aria-checked="${!!S[k]}" data-act="toggle" data-k="${k}"><span class="grow">${name}${note ? `<small>${note}</small>` : ''}</span><i class="switch"></i></button>`;
  const pick = (k, name, opts, note = '') => `<div class="set col"><span>${name}${note ? `<small>${note}</small>` : ''}</span><div class="seg" role="group" aria-label="${name}">${opts.map(([v, n]) => `<button data-act="pick" data-k="${k}" data-v="${v}" aria-pressed="${String(S[k]) === String(v)}">${n}</button>`).join('')}</div></div>`;
  const errNote = { off: 'Nothing is flagged. You find out at the end.', rules: 'Flags repeats, and broken cages, thermometers and arrows.', answers: 'Flags any wrong number as soon as you enter it.' }[S.errors];
  const top = sheet.scrollTop, keep = sheet.dataset.kind === 'settings' && sheetOpen();
  openSheet(sheetHead('Settings') + `
  <h3>Mistakes</h3>${pick('errors', 'Show errors', [['off', 'Off'], ['rules', 'Repeats'], ['answers', 'Any wrong']], errNote)}
  ${S.errors === 'answers' ? pick('limit', 'Mistake limit', [[0, 'None'], [3, '3'], [5, '5']]) : ''}
  <h3>Notes</h3>${sw('possDefault', 'Start with possibles on', 'You can switch them on or off in any game.')}${pick('possAll', 'Possibles show in', [[false, 'Selected cell'], [true, 'Every cell']])}${sw('tidy', 'Tidy notes as I go', 'Placing a number clears it from notes nearby.')}${sw('autoFinish', 'Offer to finish easy endings')}
  <h3>Entering numbers</h3>
  ${pick('keys', 'Number pad', [['two', 'Two rows'], ['grid', '3×3'], ['row', 'One row']])}${sw('counts', 'Show how many are left')}
  <h3>Highlighting</h3>${sw('hlPeers', 'Row, column and box')}${sw('hlSame', 'Matching numbers')}${sw('hlNotes', 'Matching notes')}
  <h3>Appearance</h3>${pick('theme', 'Theme', [['auto', 'Auto'], ['day', 'Day'], ['paper', 'Paper'], ['night', 'Night'], ['black', 'Black']])}
  <div class="set col"><span>Pen colour</span><div class="inks" role="group" aria-label="Pen colour">${['blue', 'green', 'purple', 'pink', 'orange', 'red', 'teal', 'gold'].map((a) => !owned('accent', a) ? `<button data-act="locked" data-id="accent:${a}" data-accent="${a}" aria-label="${upper(a)}, locked">${icon('lock')}</button>` : `<button data-act="pick" data-k="accent" data-v="${a}" data-accent="${a}" aria-pressed="${S.accent === a}" aria-label="${upper(a)}"><b>9</b></button>`).join('')}</div></div>
  ${pick('digits', 'Number size', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']])}
  <div class="set col"><span>Confetti</span><div class="seg many" role="group" aria-label="Confetti">${['paper', 'hearts', 'stars', 'snow', 'ghosts'].map((c) => owned('confetti', c) ? `<button data-act="pick" data-k="confetti" data-v="${c}" aria-pressed="${S.confetti === c}">${upper(c)}</button>` : lockedBtn(`confetti:${c}`, upper(c))).join('')}</div></div>${sw('motion', 'Animations')}
  <h3>Playing</h3>${sw('timer', 'Show the timer')}${sw('ghost', 'Race your best game', 'A ghost shows how far you’d got by now. Needs the timer.')}${sw('awake', 'Keep the screen on')}${navigator.vibrate ? sw('haptics', 'Vibrate') : ''}${sw('sounds', 'Sounds')}
  <h3>App and data</h3><div class="stack">${standalone() ? '' : '<button class="btn" data-act="install">Install the app</button>'}
  <div class="duo"><button class="btn" data-act="copyScores">Copy my scores</button><button class="btn" data-act="pasteScores">Paste my scores</button></div>
  <p class="hintline">The app and your browser keep separate scores. Copy them in one and paste them in the other. They’re added together, and nothing is wiped.</p>
  <button class="btn" data-act="backup">Save a backup</button><button class="btn" data-act="restore">Restore a backup</button><button class="btn danger" data-act="reset">Erase everything</button></div>
  <p class="hintline" id="offline">${offlineReady ? 'Ready to play offline.' : 'Not saved for offline play yet. Stay connected for a moment.'}</p>
  <p class="hintline">Games, stats and scanned photos stay on this device. Nothing is sent anywhere.</p>`, () => { delete sheet.dataset.kind; render(); });
  sheet.dataset.kind = 'settings';
  if (keep) sheet.scrollTop = top;
}

// ------------------------------------------------------------------ actions

const actions = {
  go: (d) => go(d.v), settings, closeSheet,
  pack: (d) => { S.pack = d.v; saveSettings(); render(); $('[data-act=pack][aria-pressed=true]')?.focus({ preventScroll: true }); },
  variant: (d) => { prefs.variant = d.v; savePrefs(); render(); topUp(); },
  boss: () => playBoss(), bossAgain: (d) => { closeSheet(); playBoss(d.k, true); }, shareBoss: (d) => shareBoss(d.k), shareHat: (d) => shareHat(d.k, d.t),
  locked: (d) => { const u = rewards.UNLOCKS.find((x) => x.id === d.id); toast(`${u.name}: ${u.how[0].toLowerCase()}${u.how.slice(1)} to unlock it.`); },
  seeStuck: (d) => { openReplay(g.id, 'result'); film.playing = false; seek(+d.n); },
  review: (d) => reviewSheet(+d.y || yearsPlayed(records)[0]), sharePoster, replayPoster: () => playPoster(),
  statVariant: (d) => { statVariant = d.v; render(); },
  newGame: (d) => newGame(d.d),
  resume: (d) => { const x = games.find((y) => y.id === d.id); if (x) { closeSheet(); g = x; enterGame(); } },
  saved: () => openSheet(sheetHead('In progress') + `<div class="list">${games.map((x) => `<div class="saved"><button class="row" data-act="resume" data-id="${x.id}">${mini(x)}<span class="grow"><strong>${gameTitle(x)}</strong><span>${x.variant !== 'classic' ? `${variantName(x.variant)}, ` : ''}${fmt(x.t)}, ${filled(x)}% filled</span></span></button><button class="icon-btn" data-act="discard" data-id="${x.id}" aria-label="Delete ${gameTitle(x)}">${icon('close')}</button></div>`).join('')}</div>`, render),
  discard: (d) => { const old = games; games = games.filter((x) => x.id !== d.id); save('games', games); games.length ? actions.saved() : closeSheet(); toast('Game deleted.', { label: 'Undo', run: () => { games = old; save('games', games); if (sheetOpen()) actions.saved(); else render(); } }); },
  playDaily: (d) => playDaily(d.k, prefs.variant, d.d), playLinked: (d) => { closeSheet(); playDaily(d.k, d.t, d.d); },
  play: () => go('choose'), type: (d) => { prefs.variant = d.v; savePrefs(); topUp(); go('level'); },
  pickDay: (d) => { day = d.k; render(); scrollTo({ top: 0, behavior: animated() ? 'smooth' : 'auto' }); },
  shareDay: (d) => shareDay(d.k),
  watch: (d) => openWatch(d.k),
  replay: (d) => openReplay(d.id, d.from), replayDaily: (d) => openReplay(d.id, view, { daily: [d.k, d.t, d.d] }),
  shareDaily: (d) => shareDaily(d.k, d.t, d.d), againDaily: (d) => { closeSheet(); playDaily(d.k, d.t, d.d, true); },
  month: (d) => { month = new Date(month.getFullYear(), month.getMonth() + +d.n, 1); render(); },
  practise: (d) => {
    closeSheet();
    loading('Looking for a good example', () => run('practice', { key: d.k }), (p) => {
      openGame(p, { kind: 'practice', practice: d.k, values: p.values, elim: p.removed, start: p.values.slice(), startElim: p.removed.slice(), poss: true, possAll: true, usedPoss: true, log: null });
      const { place, elim } = nextStep(makeState(g.values, topo(), g.elim), topo());
      g.goal = { place: !!place, elim: place ? [] : elim };
      if (!place) mode = 'notes';
      saveGame(); paint();
      toast(place ? `Next move: ${inText(d.k)}. Find it and fill it in.` : `Next move: ${inText(d.k)}. Find it, then cross off a number it rules out.`, null, 6000);
    });
  },
  tour: ({ k = 'rules' }) => {
    closeSheet(); if (!variantOf(k)) { prefs.taught = true; savePrefs(); }
    if (g && view === 'game' && !g.done) saveGame();
    games = games.filter((x) => x.kind !== 'tour' || x.lesson !== k);
    openGame(LESSONS[k].puzzle, { kind: 'tour', lesson: k, tour: 0, poss: false, possAll: false, usedPoss: false });
  },
  tourNext: () => { g.tour++; saveGame(); paint(); },
  tourEnd: () => { g.tour = null; saveGame(); render(); },
  filmBack: () => { film.playing = false; seek(film.at - 1); }, filmNext: () => { film.playing = false; seek(film.at + 1); },
  filmPlay: () => { film.playing = !film.playing; if (film.playing) { film.seen.add(film.at); if (film.at === film.game.log.length) { film.seen.clear(); return seek(0); } } paintFilm(); roll(); },
  filmStop: (d) => { film.playing = false; seek(+d.n); }, filmShow: showStuck,
  // game
  result: () => resultSheet(won.note, won.fresh),
  about: aboutSheet,
  leave: () => film?.won ? backToResult() : go(above()),
  quit: () => { closeSheet(); actions.leave(); }, moreDaily: () => { closeSheet(); day = g.date; prefs.variant = g.variant; savePrefs(); go('daily'); },
  again: () => { closeSheet(); newGame(g.diff, g.variant); },
  pause: togglePause, erase,
  undo: () => timeTravel('undo', 'redo'), redo: () => timeTravel('redo', 'undo'),
  notes: () => { mode = mode === 'notes' ? 'digit' : 'notes'; paint(); },
  colour: () => { mode = mode === 'colour' ? 'digit' : 'colour'; paint(); },
  poss: () => {
    if (paused || g.done || hint) return;
    g.poss = !g.poss;
    paint(); saveGame();
    if (g.poss && !possEverywhere() && !g.possTold) {
      g.possTold = true;
      toast(sel.size ? 'Showing what fits in the selected cell.' : 'Select a cell to see what fits.', { label: 'Show all', run: () => setPossAll(true) }, 5000);
    }
  },
  possAll: () => { closeSheet(); setPossAll(!possEverywhere()); },
  key: (d) => pressKey(+d.d),
  hint: openHint, hintName: () => { nameIt(); paint(); }, hintMore: () => { showSteps(); paint(); },
  sceneBack: () => moveScene(hint.at - 1), sceneNext: () => moveScene(hint.at + 1), sceneReplay: () => { hint.at = 0; hint.auto = animated(); paint(); }, hintClose: () => { hint = null; paint(); }, hintApply: applyHint,
  menu: () => openSheet(sheetHead(gameTitle(g)) + `<div class="menu">
    ${g.done ? '' : `<button data-act="possAll">${possEverywhere() ? 'Show possibles in the selected cell only' : 'Show possibles in every cell'}</button>` + '<button data-act="doCheck">Check my answers</button><button data-act="fillNotes">Write in all the notes</button><button data-act="clearNotes">Clear all notes</button><button data-act="clearColours">Clear colours</button>'}
    ${g.kind === 'practice' ? '' : '<button data-act="sharePuzzle">Share this puzzle</button>'}${g.variant === 'classic' || g.kind === 'tour' ? '' : `<button data-act="tour" data-k="${g.variant}">How ${variantName(g.variant)} works</button>`}<button data-act="settings">Settings</button><button data-act="askRestart">Start again</button>${g.done ? '' : '<button data-act="askReveal">Show the answer</button>'}</div>`),
  doCheck: () => { closeSheet(); check(); },
  fillNotes: () => { closeSheet(); const c = candidates(g.values, topo()); edit(() => g.values.forEach((v, i) => { if (!v) g.notes[i] = c[i] & ~g.elim[i]; })); g.poss = false; sawPoss(topo().cells); saveGame(); paint(); },
  clearNotes: () => { closeSheet(); edit(() => { g.notes.fill(0); g.elim.fill(0); }); saveGame(); paint(); },
  clearColours: () => { closeSheet(); edit(() => g.colors.fill(0)); saveGame(); paint(); },
  sharePuzzle: () => { closeSheet(); share('Try this sudoku.', gameLink(g)); },
  shareResult, shareRecord: (d) => shareRecord(records[d.n]), shareFirst: () => share(`I just solved my first sudoku! 🎉\n${gameLink(g)}`),
  askRestart: () => confirmSheet('Start again?', 'Everything you’ve filled in will go, and the timer resets.', 'Start again', restart),
  doRestart: () => { closeSheet(); restart(); },
  askReveal: () => confirmSheet('Show the answer?', 'This ends the game, and it won’t count in your stats.', 'Show it', () => { g.revealed = true; g.values = [...g.solution].map(Number); paused = false; win(); }),
  // create
  create: () => { closeSheet(); startDraft(); }, scan: () => { closeSheet(); pickPhoto(); },
  draftVariant: (d) => { if (topology(d.v).n !== topology(draft.variant).n) Object.assign(draft, { vals: topology(d.v).blank.slice(), unsure: new Set() }), cursor = 0; draft.variant = d.v; render(); },
  draftClear: () => { Object.assign(draft, { vals: topology(draft.variant).blank.slice(), unsure: new Set() }); cursor = 0; paintDraft(); },
  draftPaste: async () => { try { const v = readGrid(await navigator.clipboard.readText(), draft.variant); if (v) { draft.vals = v; draft.unsure.clear(); paintDraft(); } else toast(`Copy a puzzle as ${topology(draft.variant).cells.length} digits, with 0 or a dot for blanks, then tap Paste.`, null, 5000); } catch { toast('Your browser won’t let us read the clipboard.'); } },
  draftPlay: () => playCustom(draft.vals, draft.variant),
  // settings
  toggle: (d) => { S[d.k] = !S[d.k]; saveSettings(); applyTheme(); if (d.k === 'sounds') tone([523, 784]); if (d.k === 'haptics') buzz(20); settings(); $(`[data-k="${d.k}"]`, sheet)?.focus({ preventScroll: true }); },
  pick: (d) => { if (d.k === 'possAll' && view === 'game') g.possAll = d.v === 'true'; S[d.k] = d.v === 'true' ? true : d.v === 'false' ? false : d.k === 'limit' ? +d.v : d.v; saveSettings(); applyTheme(); settings(); $(`[data-k="${d.k}"][data-v="${d.v}"]`, sheet)?.focus({ preventScroll: true }); },
  install: async () => {
    if (!installEvent) return installSheet();
    const e = installEvent; installEvent = null;
    closeSheet();
    try { await e.prompt(); } catch { installSheet(); }
  },
  openCopied: () => pasteIn('Copy a 9×9 link first, then tap this again.'),
  pasteScores: () => pasteIn('No scores copied yet. In your browser, open 9×9, then Settings, and tap Copy my scores.'),
  copyScores: async () => { if (view === 'game') saveGame(); const all = exportAll(); Object.assign(all.data, { daily, settings: S }); if (await copy(packScores(all))) toast(standalone() ? 'Scores copied. Now tap Paste my scores in the other 9×9.' : 'Scores copied. Now open the app and tap Paste my scores, in Settings.', null, 6000); },
  bring: () => openSheet(sheetHead('Bring your scores') + '<p>The app and your browser keep separate scores. If you’ve played in the browser, bring them across.</p><ol class="tips"><li>Open <strong>9×9</strong> in your browser.</li><li>Go to <strong>Settings</strong> and tap <strong>Copy my scores</strong>, near the bottom.</li><li>Come back here and tap the button.</li></ol><div class="stack"><button class="btn primary" data-act="pasteScores">Paste my scores</button></div>'),
  backup: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(exportAll())], { type: 'application/json' })); a.download = `9x9-backup-${dayKey()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); },
  restore: () => { const f = document.createElement('input'); f.type = 'file'; f.accept = '.json,application/json'; f.onchange = async () => { let ok = false; try { ok = importAll(JSON.parse(await f.files[0].text())); } catch {} if (ok) location.reload(); else toast('That isn’t a 9×9 backup.'); }; f.click(); },
  reset: () => confirmSheet('Erase everything?', 'Your games, stats, streaks and settings will be gone for good.', 'Erase', () => { g = null; view = 'home'; wipe(); location.reload(); }),
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) actions[b.dataset.act](b.dataset);
  else if (e.target === sheetWrap && !$('.loading', sheet)) closeSheet();
});
document.addEventListener('contextmenu', (e) => { if (e.target.closest('.game')) e.preventDefault(); });

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (sheetOpen()) closeSheet(); else if (view === 'watch') go('learn'); else if (hint) { hint = null; paint(); } return; }
  if (sheetOpen()) {
    if (e.key !== 'Tab') return;
    const f = [...sheet.querySelectorAll('button:not(:disabled)')], a = document.activeElement;
    if (!f.length) return e.preventDefault();
    if (e.shiftKey && (a === f[0] || a === sheet)) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && a === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    return;
  }
  if (view === 'replay' && !hint) {
    const n = { ArrowLeft: 'filmBack', ArrowRight: 'filmNext' }[e.key];
    if (n) { e.preventDefault(); actions[n](); }
    return;
  }
  if (view !== 'game' && view !== 'create') return;
  const k = e.key.toLowerCase();
  if (view === 'game' && led()) { if (k >= '1' && k <= '9') pressKey(+k); return; }
  if ((e.ctrlKey || e.metaKey) && view === 'game') { if (k === 'z') { e.preventDefault(); actions[e.shiftKey ? 'redo' : 'undo'](); } else if (k === 'y') { e.preventDefault(); actions.redo(); } return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const move = { arrowup: [-1, 0], arrowdown: [1, 0], arrowleft: [0, -1], arrowright: [0, 1] }[k];
  if (move) {
    e.preventDefault();
    if (hint) return;
    const { n } = view === 'create' ? topology(draft.variant) : topo(), at = cursor < 0 ? (n >> 1) * 10 : ((rowOf(cursor) + move[0] + n) % n) * 9 + ((colOf(cursor) + move[1] + n) % n);
    if (view === 'game') { if (e.shiftKey) sel.add(at); else sel = new Set([at]); }
    cursor = at;
    return paint();
  }
  if (/^[1-9]$/.test(k)) return pressKey(+k);
  if (k === 'backspace' || k === 'delete' || k === '0') { e.preventDefault(); return erase(); }
  if (view !== 'game' || hint) return;
  if (symbols === 'letters' && view === 'game' && /^[a-i]$/.test(k)) return pressKey(k.charCodeAt(0) - 96);
  const act = { n: 'notes', p: 'poss', c: 'colour', h: 'hint', z: 'undo', y: 'redo' }[k];
  if (act) actions[act]();
});

// -------------------------------------------------------------------- start

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); installEvent = e;
  if (sheetOpen() && sheet.dataset.kind === 'install') installSheet();
});
addEventListener('appinstalled', () => { installEvent = null; if (sheet.dataset.kind === 'install') closeSheet(); toast('Installed. Look for 9×9 with your other apps.'); });
setTimeout(offerInstall, 1500);
applyTheme();
// After an update, carry on from the same place.
let was = null;
try { was = JSON.parse(sessionStorage['9x9:at'] || 'null'); delete sessionStorage['9x9:at']; } catch {}
if (['choose', 'level', 'daily', 'stats', 'learn'].includes(was?.[0])) go(was[0]); else render();
if (was) scrollTo(0, was[1]);
readHash();
topUp();
if (standalone()) navigator.storage?.persist?.().catch(() => {});

// New versions put themselves in, at a moment when nobody will notice: on one
// of the main pages, with nothing open and nobody mid-tap.
let pending = null, touched = 0;
for (const e of ['pointerdown', 'keydown', 'scroll']) addEventListener(e, () => { touched = performance.now(); }, { passive: true, capture: true });
const quiet = () => !onBoard() && view !== 'create' && !sheetOpen() && !picker && !toastEl.classList.contains('on') && performance.now() - touched > 1200;
function whenQuiet(fn) {
  pending = fn;
  if (whenQuiet.timer) return;
  whenQuiet.timer = setInterval(() => { if (!quiet()) return; clearInterval(whenQuiet.timer); whenQuiet.timer = 0; pending(); }, 500);
}
if ('serviceWorker' in navigator && isSecureContext) {
  let had = !!navigator.serviceWorker.controller; // false on a first visit, when there's nothing to replace
  let swapped = false; // a newer version has taken over, and this page is about to reload into it
  navigator.serviceWorker.ready.then(() => { offlineReady = true; const p = $('#offline'); if (p) p.textContent = 'Ready to play offline.'; sayMode(); });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    // Installed apps can stay open for days, so look on return and now and then.
    const look = () => { if (!document.hidden && navigator.onLine) reg.update().catch(() => {}); };
    document.addEventListener('visibilitychange', look);
    setInterval(look, 36e5);
    const ready = (w) => had && whenQuiet(() => w.postMessage('update'));
    if (reg.waiting) ready(reg.waiting);
    const state = () => (swapped || (had && reg.waiting) ? 'ready' : had && reg.installing ? 'loading' : 'latest');
    askVersion = async () => {
      if (state() === 'latest') {
        if (!navigator.onLine) return 'offline';
        try { await reg.update(); } catch { return navigator.onLine ? 'failed' : 'offline'; }
      }
      const w = reg.installing;
      w?.addEventListener('statechange', () => sayVersion(w.state === 'redundant' ? 'failed' : state()));
      return state();
    };
    reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => w.state === 'installed' && ready(w)); });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    swapped = had;
    if (had) whenQuiet(() => {
      try { sessionStorage['9x9:at'] = JSON.stringify([view, scrollY]); } catch {}
      location.reload();
    });
    had = true;
  });
}
