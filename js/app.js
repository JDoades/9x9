import { LEVELS, VARIANTS, TECHNIQUES, levelById, topology, candidates, makeState, nextStep, inspect,
  bit, popcount, digitsOf, rowOf, colOf, boxOf, cellName } from './engine.js';
import { load, save, exportAll, importAll, wipe, DEFAULTS, run, fillPool, takePuzzle } from './store.js';
import { explain } from './explain.js';
import { ICONS, TIPS, NO_PRACTICE, BADGES } from './content.js';

const $ = (s, el = document) => el.querySelector(s);
const app = $('#app'), tabs = $('#tabs'), sheetWrap = $('#sheet-wrap'), sheet = $('#sheet'), toastEl = $('#toast');
const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
const setPossAll = (on) => { if (!g || view !== 'game' || g.done) return; g.possAll = on; g.poss = true; g.usedPoss = true; saveGame(); paint(); };
const plural = (n, w, p = `${w}s`) => `${n} ${n === 1 ? w : p}`;
const variantName = (id) => VARIANTS.find((v) => v.id === id).name;
const upper = (s) => s[0].toUpperCase() + s.slice(1);

// ------------------------------------------------------------------- state

let S = { ...DEFAULTS, ...load('settings', {}) };
let games = load('games', []);
let records = load('records', []);
let daily = load('daily', {});
let badges = load('badges', {});
let prefs = { variant: 'classic', ...load('prefs', {}) };

let view = 'home';
let g = null;                 // game on screen
let sel = new Set(), cursor = -1;
let lock = 0;                 // number held down for repeated entry
let mode = 'digit';           // digit | notes | colour
let hint = null;
let paused = false, busy = false;
let flagged = new Set();      // cells marked wrong by "Check my answers"
let draft = null;             // puzzle being typed in
let month = null;             // calendar month on show
let statVariant = 'all';
let installEvent = null;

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
const fromKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const niceDay = (k) => fromKey(k).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const DAILY = [ // Sunday first
  ['evil', 'classic'], ['easy', 'classic'], ['medium', 'classic'], ['medium', 'diagonal'],
  ['hard', 'classic'], ['hard', 'hyper'], ['expert', 'classic'],
];
const dailyKind = (k) => DAILY[fromKey(k).getDay()];

function streaks() {
  const on = (d) => daily[dayKey(d)]?.on;
  const d = new Date();
  let now = 0, best = 0, runLen = 0;
  if (!on(d)) d.setDate(d.getDate() - 1);
  while (on(d)) { now++; d.setDate(d.getDate() - 1); }
  let prev = null;
  for (const k of Object.keys(daily).filter((x) => daily[x].on).sort()) {
    const t = fromKey(k);
    runLen = prev && Math.round((t - prev) / 864e5) === 1 ? runLen + 1 : 1;
    best = Math.max(best, runLen);
    prev = t;
  }
  return { now, best };
}
const bestTime = (diff, variant) => records.reduce((b, r) => (r.d === diff && (!variant || r.v === variant) && r.t < b ? r.t : b), Infinity);

// ---------------------------------------------------------------- feedback

const stillMotion = matchMedia('(prefers-reduced-motion: reduce)');
const animated = () => S.motion && !stillMotion.matches;
const buzz = (p) => { if (S.haptics) try { navigator.vibrate?.(p); } catch {} };
let audio = null;
function tone(freqs, len = 0.09, gap = 0.07) {
  if (!S.sound) return;
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
    freqs.forEach((f, k) => {
      const o = audio.createOscillator(), a = audio.createGain(), t = audio.currentTime + k * gap;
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
  toastEl.firstChild.textContent = msg;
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
  else if (hint) { hint = null; paint(); }
  else if (view !== 'home') go('home');
  if (view !== 'home') guard();
});

// ----------------------------------------------------------------- theming

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const root = document.documentElement;
  root.dataset.theme = S.theme === 'auto' ? (darkQuery.matches ? 'night' : 'day') : S.theme;
  root.dataset.accent = S.accent;
  root.dataset.digits = S.digits;
  root.classList.toggle('still', !S.motion);
  $('meta[name=theme-color]').content = getComputedStyle(root).getPropertyValue('--bg').trim();
}
darkQuery.addEventListener('change', applyTheme);

// ------------------------------------------------------------------- views

function go(v) {
  if (view === 'game' && v !== 'game') { saveGame(); releaseWake(); hideToast(); }
  view = v; hint = null;
  if (v !== 'home') guard();
  render();
  scrollTo(0, 0);
}
function render() {
  document.body.dataset.view = view;
  const full = view === 'game' || view === 'create';
  tabs.hidden = full;
  if (!full) tabs.innerHTML = [['home', 'Play', 'tabPlay'], ['daily', 'Daily', 'tabDaily'], ['stats', 'Stats', 'tabStats'], ['learn', 'Learn', 'tabLearn']]
    .map(([v, n, i]) => `<button data-act="go" data-v="${v}" ${view === v ? 'aria-current="page"' : ''}>${icon(i)}<span>${n}</span></button>`).join('');
  ({ home: viewHome, daily: viewDaily, stats: viewStats, learn: viewLearn, game: viewGame, create: viewCreate })[view]();
}
const pageHead = (t) => `<header class="page-head"><h1>${t}</h1><button class="icon-btn" data-act="settings" aria-label="Settings">${icon('gear')}</button></header>`;
const dots = (n) => `<span class="dots" aria-hidden="true">${Array.from({ length: 9 }, (_, k) => `<i class="${k < n ? 'on' : ''}"></i>`).join('')}</span>`;
const filled = (x) => { let e = 0, t = 0; for (let i = 0; i < 81; i++) if (x.given[i] === '0') { t++; if (x.values[i]) e++; } return Math.round((e / t) * 100); };
const gameTitle = (x) => x.kind === 'custom' ? 'Your puzzle' : x.kind === 'practice' ? 'Practice' : levelById(x.diff).name;
function mini(x) {
  let s = '';
  for (let i = 0; i < 81; i++) if (x.values[i]) s += `<rect x="${colOf(i) * 10 + 1.5}" y="${rowOf(i) * 10 + 1.5}" width="7" height="7" rx="1.500" class="${x.given[i] !== '0' ? 'gv' : 'us'}"/>`;
  return `<svg class="mini" viewBox="0 0 90 90" aria-hidden="true">${s}<path d="M30 0v90M60 0v90M0 30h90M0 60h90"/></svg>`;
}

function viewHome() {
  const cur = games[0], today = dayKey(), [dd, dv] = dailyKind(today), done = daily[today], st = streaks().now;
  app.innerHTML = pageHead('9×9') + `
  ${cur ? `<button class="continue" data-act="resume" data-id="${cur.id}">${mini(cur)}
    <span class="grow"><strong>Continue</strong><span>${gameTitle(cur)}${cur.variant !== 'classic' ? `, ${variantName(cur.variant)}` : ''}</span><span class="num">${fmt(cur.t)}, ${filled(cur)}% filled</span></span>${icon('play')}</button>` : ''}
  ${games.length > 1 ? `<button class="text-btn" data-act="saved">${plural(games.length - 1, 'other game')} in progress</button>` : ''}
  <button class="row daily-row" data-act="playDaily" data-k="${today}">${icon(st ? 'flame' : 'tabDaily')}
    <span class="grow"><strong>Today’s puzzle</strong><span>${levelById(dd).name}${dv !== 'classic' ? `, ${variantName(dv)}` : ''}${st ? `. ${plural(st, 'day')} in a row` : ''}</span></span>
    <span class="end num">${done ? `${icon('tick')}${fmt(done.t)}` : 'Play'}</span></button>
  ${standalone() ? '' : `<button class="text-btn" data-act="install">Install 9×9 to play full screen and offline</button>`}
  <h2 class="section">New puzzle</h2>
  <div class="seg" role="group" aria-label="Type of sudoku">${VARIANTS.map((v) => `<button data-act="variant" data-v="${v.id}" aria-pressed="${prefs.variant === v.id}">${v.name}</button>`).join('')}</div>
  <p class="hintline">${VARIANTS.find((v) => v.id === prefs.variant).blurb}</p>
  <div class="list">${LEVELS.map((l, k) => { const b = bestTime(l.id, prefs.variant); return `<button class="row" data-act="newGame" data-d="${l.id}">${dots(k + 1)}
    <span class="grow"><strong>${l.name}</strong><span>${l.blurb}</span></span><span class="end num">${b < Infinity ? `<small>Best</small> ${fmt(b)}` : ''}</span></button>`; }).join('')}</div>
  <button class="btn wide" data-act="create">Enter a puzzle from paper</button>`;
}

function viewDaily() {
  const now = new Date();
  month ||= new Date(now.getFullYear(), now.getMonth(), 1);
  const y = month.getFullYear(), m = month.getMonth(), lead = (new Date(y, m, 1).getDay() + 6) % 7;
  const days = new Date(y, m + 1, 0).getDate(), today = dayKey(), s = streaks();
  let cells = '<i></i>'.repeat(lead);
  for (let d = 1; d <= days; d++) {
    const k = dayKey(new Date(y, m, d)), r = daily[k], open = games.some((x) => x.kind === 'daily' && x.date === k);
    cells += `<button data-act="playDaily" data-k="${k}" class="${r ? (r.on ? 'done' : 'late') : ''} ${k === today ? 'today' : ''} ${open ? 'open' : ''}" ${k > today ? 'disabled' : ''}
      aria-label="${niceDay(k)}${r ? `, solved in ${fmt(r.t)}` : open ? ', in progress' : ''}">${d}</button>`;
  }
  const [dd, dv] = dailyKind(today), nextOff = y === now.getFullYear() && m === now.getMonth();
  app.innerHTML = pageHead('Daily') + `
  <div class="today"><p>${niceDay(today)}</p><p class="big">${levelById(dd).name}${dv !== 'classic' ? ` ${variantName(dv)}` : ''}</p>
    <button class="btn primary wide" data-act="playDaily" data-k="${today}">${daily[today] ? `Solved in ${fmt(daily[today].t)}. Play again` : games.some((x) => x.kind === 'daily' && x.date === today) ? 'Carry on' : 'Play today’s puzzle'}</button>${daily[today] ? '<button class="btn wide" data-act="shareDaily">Share today’s result</button>' : ''}</div>
  <dl class="figures"><div><dt>Current streak</dt><dd>${s.now}</dd></div><div><dt>Longest streak</dt><dd>${s.best}</dd></div><div><dt>Dailies solved</dt><dd>${Object.keys(daily).length}</dd></div></dl>
  <div class="cal-head"><button class="icon-btn" data-act="month" data-n="-1" aria-label="Previous month">${icon('back')}</button><h2>${month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
    <button class="icon-btn flip" data-act="month" data-n="1" aria-label="Next month" ${nextOff ? 'disabled' : ''}>${icon('back')}</button></div>
  <div class="cal"><b>M</b><b>T</b><b>W</b><b>T</b><b>F</b><b>S</b><b>S</b>${cells}</div>
  <p class="hintline">Everyone gets the same puzzle each day. Mondays are easy and Sundays are Evil. Missed days can still be played, but only same-day finishes count towards a streak.</p>`;
}

function viewStats() {
  const rs = records.filter((r) => statVariant === 'all' || r.v === statVariant);
  const total = rs.reduce((a, r) => a + r.t, 0), clean = rs.filter((r) => !r.m && !r.h).length;
  app.innerHTML = pageHead('Stats') + `
  <div class="seg" role="group" aria-label="Type of sudoku">${[{ id: 'all', name: 'All' }, ...VARIANTS].map((v) => `<button data-act="statVariant" data-v="${v.id}" aria-pressed="${statVariant === v.id}">${v.name}</button>`).join('')}</div>
  ${rs.length ? `<dl class="figures"><div><dt>Solved</dt><dd>${rs.length}</dd></div><div><dt>No mistakes or hints</dt><dd>${clean}</dd></div><div><dt>Time played</dt><dd>${total >= 3600 ? `${(total / 3600).toFixed(1)}h` : `${Math.round(total / 60)}m`}</dd></div></dl>
  <table><thead><tr><th>Difficulty</th><th>Solved</th><th>Best</th><th>Average</th></tr></thead><tbody>${LEVELS.map((l) => {
    const a = rs.filter((r) => r.d === l.id);
    return `<tr class="${a.length ? '' : 'none'}"><td>${l.name}</td><td>${a.length}</td><td>${a.length ? fmt(Math.min(...a.map((r) => r.t))) : '–'}</td><td>${a.length ? fmt(a.reduce((x, r) => x + r.t, 0) / a.length) : '–'}</td></tr>`;
  }).join('')}</tbody></table>
  <h2 class="section">Recent</h2><ul class="recent">${rs.slice(-8).reverse().map((r) => `<li><span class="grow"><strong>${levelById(r.d).name}${r.v !== 'classic' ? `, ${variantName(r.v)}` : ''}</strong><span>${new Date(r.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}${r.k ? ', daily' : ''}${r.m ? `, ${plural(r.m, 'mistake')}` : ''}${r.h ? `, ${plural(r.h, 'hint')}` : ''}</span></span><span class="num">${fmt(r.t)}</span></li>`).join('')}</ul>`
    : '<p class="empty">Nothing here yet. Finish a puzzle and your times will show up.</p>'}
  <h2 class="section">Badges <small>${Object.keys(badges).length} of ${BADGES.length}</small></h2>
  <ul class="badges">${BADGES.map((b) => `<li class="${badges[b.id] ? 'got' : ''}">${dots(badges[b.id] ? 9 : 0)}<span><strong>${b.name}</strong><span>${b.how}</span></span></li>`).join('')}</ul>`;
}

function viewLearn() {
  const groups = [[1, 'Beginner and Easy'], [2, 'Medium'], [3, 'Hard'], [4, 'Expert'], [5, 'Evil'], [6, 'Nightmare']];
  app.innerHTML = pageHead('Learn') + `
  <p>Fill the grid so every row, column and 3×3 box holds 1 to 9 once each. Every puzzle here has one answer, and you can reach it by logic alone.</p>
  <details><summary>Getting around the board</summary><ul class="tips">
    <li>Tap a cell, then a number. Tap the same number again to clear it.</li>
    <li>Hold a number to lock it, then tap cells to fill them one after another. Tap the number again to let go.</li>
    <li>Drag across cells to select several, then tap a number to note it in all of them.</li>
    <li>Turn on <strong>Possibles</strong> to see what still fits in the cell you select. The game menu can show them in every cell at once, and then Notes mode lets you cross numbers off.</li>
    <li><strong>Hint</strong> names a technique first. Tap <strong>Show me how</strong> to watch it worked through on the board.</li>
    <li>With a keyboard: arrows to move, 1–9 to enter, N for notes, P for possibles, C for colours, H for a hint, Z to undo.</li></ul></details>
  <h2 class="section">Techniques</h2>
  <p class="hintline">Practise drops you into a real puzzle at the exact moment that technique is the way forward.</p>
  ${groups.map(([lv, n]) => `<h3>${n}</h3><div class="techs">${TECHNIQUES.filter((t) => t.level === lv).map((t) => `<div class="tech"><span class="grow"><strong>${t.key === 'hiddenSingleBox' ? 'Hidden single in a box' : t.key === 'hiddenSingle' ? 'Hidden single on a line' : t.name}</strong><span>${TIPS[t.key]}</span></span>
    ${NO_PRACTICE.includes(t.key) ? '' : `<button class="btn small" data-act="practise" data-k="${t.key}" aria-label="Practise ${t.name}">Practise</button>`}</div>`).join('')}</div>`).join('')}`;
}

// ------------------------------------------------------------------- board

let cellEls = [], cellKeys = [], overlay = null;
function boardHTML(variant) {
  const topo = topology(variant);
  const special = new Set(topo.units.filter((u) => u.type === 'window').flatMap((u) => u.cells));
  const lines = [1, 2, 4, 5, 7, 8].map((k) => `M${k} 0v9M0 ${k}h9`).join(''), thick = [3, 6].map((k) => `M${k} 0v9M0 ${k}h9`).join('');
  return `<div class="board" id="board" role="grid" aria-label="Sudoku board">${Array.from({ length: 9 }, (_, r) => `<div role="row">${Array.from({ length: 9 }, (_, c) =>
    `<div role="gridcell" class="cell" data-i="${r * 9 + c}" ${special.has(r * 9 + c) ? 'data-win' : ''}></div>`).join('')}</div>`).join('')}
    <svg class="lines" viewBox="0 0 9 9" aria-hidden="true">${variant === 'diagonal' ? '<path class="diag" d="M0 0L9 9M9 0L0 9"/>' : ''}<path d="${lines}"/><path class="thick" d="${thick}"/><g id="overlay"></g></svg></div>`;
}
function bindBoard() {
  const b = $('#board');
  cellEls = [...b.querySelectorAll('.cell')]; cellKeys = []; overlay = $('#overlay');
  let dragging = false, last = -1;
  const at = (e) => {
    const r = b.getBoundingClientRect(), x = Math.floor(((e.clientX - r.left) / r.width) * 9), y = Math.floor(((e.clientY - r.top) / r.height) * 9);
    return x < 0 || y < 0 || x > 8 || y > 8 ? -1 : y * 9 + x;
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
    if (!dragging || view !== 'game' || lock) return;
    const i = at(e);
    if (i < 0 || i === last) return;
    last = i; sel.add(i); cursor = i;
    paint();
  };
  b.onpointerup = b.onpointercancel = () => { dragging = false; };
  // Screen readers send a click with no pointer behind it.
  b.onclick = (e) => { const c = e.target.closest('.cell'); if (c && e.detail === 0) tapCell(+c.dataset.i); };
}
const notesHTML = (mask, cls) => digitsOf(mask).map((d) => `<i class="n${d} ${cls ? cls(d) : ''}">${d}</i>`).join('');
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
const topo = () => topology(g.variant);
const clashes = (vals, i, t) => vals[i] && t.peers[i].some((p) => vals[p] === vals[i]);
const isBad = (i) => {
  const v = g.values[i];
  if (!v) return false;
  if (flagged.has(i)) return true;
  if (S.errors === 'answers') return v !== +g.solution[i];
  return S.errors === 'rules' && clashes(g.values, i, topo());
};
const countOf = (d) => g.values.reduce((n, v) => n + (v === d), 0);

function openGame(p, extra = {}) {
  g = {
    id: `${Date.now()}${Math.floor(Math.random() * 1e4)}`, kind: 'normal', variant: p.variant, diff: p.diff,
    given: p.given, solution: p.solution, values: [...p.given].map(Number),
    notes: new Array(81).fill(0), elim: new Array(81).fill(0), colors: new Array(81).fill(0),
    undo: [], redo: [], t: 0, mistakes: 0, hints: 0, checks: 0, poss: S.possDefault, possAll: S.possAll, usedPoss: S.possDefault, marks: new Array(9).fill(0),
    ...extra,
  };
  enterGame();
}
function enterGame() {
  sel = new Set(); cursor = -1; lock = 0; mode = 'digit'; hint = null; paused = false; busy = false; flagged = new Set();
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
async function newGame(diff, variant = prefs.variant) {
  await loading('Making a puzzle', () => takePuzzle(variant, diff), (p) => openGame(p));
  topUp();
}
const topUp = () => setTimeout(() => fillPool([...new Set(['classic', prefs.variant])], LEVELS.map((l) => l.id)), 1200);

function playDaily(k) {
  const open = games.find((x) => x.kind === 'daily' && x.date === k);
  if (open) { g = open; return enterGame(); }
  const [diff, variant] = dailyKind(k);
  loading('Fetching the day’s puzzle', () => run('generate', { diff, variant, seed: `daily-${k}` }), (p) => openGame(p, { kind: 'daily', date: k, replay: !!daily[k] }));
}

function viewGame() {
  app.innerHTML = `<div class="game" data-pad="${S.pad}">
  <header class="bar"><button class="icon-btn" data-act="leave" aria-label="Back">${icon('back')}</button>
    <div class="title"><strong>${gameTitle(g)}</strong><span id="sub"></span></div>
    <button class="clock num" id="clock" data-act="pause" ${S.timer ? '' : 'hidden'}></button>
    <button class="icon-btn" data-act="menu" aria-label="Game menu">${icon('more')}</button></header>
  <div class="board-wrap">${boardHTML(g.variant)}<button id="cover" data-act="pause" hidden>${icon('play')}<strong>Paused</strong><span>Tap to carry on</span></button></div>
  <div class="controls" id="controls"></div></div>`;
  bindBoard();
  controls();
  paint();
}
function controls() {
  const tool = (act, ic, name, extra = '') => `<button class="tool" data-act="${act}" id="t-${act}" ${extra}>${icon(ic)}<span>${name}</span></button>`;
  $('#controls').innerHTML = `<div class="tools">${tool('undo', 'undo', 'Undo')}${tool('redo', 'redo', 'Redo')}${tool('erase', 'erase', 'Erase')}
    ${tool('notes', 'notes', 'Notes', 'aria-pressed="false"')}${tool('poss', 'possibles', 'Possibles', 'aria-pressed="false"')}${tool('colour', 'colour', 'Colour', 'aria-pressed="false"')}${tool('hint', 'hint', 'Hint')}</div>
    <div class="pad" id="pad">${Array.from({ length: 9 }, (_, k) => `<button class="key" data-act="key" data-d="${k + 1}"></button>`).join('')}</div>
    <div class="hintbox" id="hintbox" hidden></div>`;
  let timer;
  $('#pad').onpointerdown = (e) => {
    const k = e.target.closest('.key');
    if (!k || mode === 'colour') return;
    held = false;
    timer = setTimeout(() => { held = true; setLock(+k.dataset.d); buzz(20); }, 380);
  };
  $('#pad').onpointerup = $('#pad').onpointerleave = $('#pad').onpointercancel = () => clearTimeout(timer);
}
let held = false;

function drawScene(step, sc, t) {
  const mid = (c) => [colOf(c) + 0.5, rowOf(c) + 0.5];
  const beams = sc.beams || [], old = beams.length - sc.fresh;
  let out = beams.map((b, k) => {
    const cls = k >= old ? 'fresh' : '', wait = `style="animation-delay:${Math.max(0, k - old) * 160}ms"`;
    const line = (x1, y1, x2, y2, w = '') => `<path class="beam ${w} ${cls}" ${wait} pathLength="1" d="M${x1} ${y1}L${x2} ${y2}"/>`;
    if (b.unit == null) return line(...mid(b.from), ...mid(b.to), 'ray');
    const u = t.units[b.unit], [x, y] = mid(b.at);
    // Sweep outwards from the number doing the work.
    if (u.type === 'row') return line(x, y, 0.2, y) + line(x, y, 8.8, y);
    if (u.type === 'col') return line(x, y, x, 0.2) + line(x, y, x, 8.8);
    if (u.type === 'diag') { const s = u.cells[0] === 0 ? 1 : -1; return line(x, y, 0.3, s > 0 ? 0.3 : 8.7) + line(x, y, 8.7, s > 0 ? 8.7 : 0.3); }
    return `<rect class="patch ${cls}" ${wait} x="${colOf(u.cells[0]) + 0.12}" y="${rowOf(u.cells[0]) + 0.12}" width="2.76" height="2.76" rx=".25"/>`;
  }).join('');
  const n = sc.links || 0;
  if (step.links) step.links.slice(1).forEach(([i, d], k) => {
    if (!(k + 1 < n || (sc.pair && n === 2 && k === 2))) return;
    const [pi, pd] = step.links[k], xy = (c, m) => [colOf(c) + 0.06 + 0.88 * (((m - 1) % 3) + 0.5) / 3, rowOf(c) + 0.06 + 0.88 * (((m - 1) / 3 | 0) + 0.5) / 3];
    const [x1, y1] = xy(pi, pd), [x2, y2] = xy(i, d), L = Math.hypot(x2 - x1, y2 - y1) || 1, s = Math.min(0.16, L / 3);
    const ux = ((x2 - x1) / L) * s, uy = ((y2 - y1) / L) * s;
    out += `<path class="link ${k % 2 ? 'weak' : ''} ${k === n - 2 ? 'fresh' : ''}" d="M${x1 + ux} ${y1 + uy}L${x2 - ux} ${y2 - uy}"/>`;
  });
  return out;
}
function paint() {
  if (view === 'create') return paintDraft();
  if (view !== 'game') return;
  const t = topo(), one = sel.size === 1 ? cursor : -1;
  const active = lock || (one >= 0 ? g.values[one] : 0);
  const all = possEverywhere(), cands = g.poss || hint ? candidates(g.values, t) : null;
  const step = hint?.stage === 2 ? hint.step : null, sc = step ? hint.scenes[hint.at] : null;
  const units = new Set(sc ? sc.tint : (hint?.units || []).flatMap((u) => t.units[u].cells));
  const ghosts = new Map((sc?.ghosts || []).map(([i, d], k) => [i, [d, k]]));
  // In a chain, solid dots are true and hollow ones false.
  const linkAt = {};
  step?.links?.slice(0, sc.links || 0).forEach(([i, d], k) => (linkAt[`${i}:${d}`] = step.key === 'chain' && k % 2 === 0 ? 'koff' : 'k'));
  if (sc?.links === 2 && sc.pair) step.links.slice(2).forEach(([i, d]) => (linkAt[`${i}:${d}`] = 'k'));

  for (let i = 0; i < 81; i++) {
    const v = g.values[i], cls = [];
    if (isGiven(i)) cls.push('given');
    if (g.colors[i]) cls.push(`c${g.colors[i]}`);
    if (hint) {
      if (units.has(i)) cls.push('unit');
      if (hint.cells?.includes(i) || sc?.focus?.includes(i)) cls.push('focus');
      if (sc?.focus2?.includes(i)) cls.push('focus2');
      if (sc?.struck?.[i] && sc.struck[i] !== true) cls.push('cut');
      if (sc?.src?.includes(i)) cls.push('src');
      if (sc?.blocked?.includes(i)) cls.push('blocked');
      if (sc?.now === i) cls.push('now');
      if (step?.key === 'contradiction' && ghosts.has(i)) cls.push('trial');
    } else {
      if (sel.has(i)) cls.push('sel');
      else if (active && v === active && S.hlSame) cls.push('same');
      else if (one >= 0 && !lock && S.hlPeers && t.sees[one * 81 + i]) cls.push('peer');
    }
    if (isBad(i) || hint?.bad?.includes(i) || sc?.bad?.includes(i)) cls.push('bad');
    let inner = '';
    if (v) inner = `<b>${v}</b>`;
    else if (ghosts.has(i)) inner = `<b class="ghost" style="animation-delay:${ghosts.get(i)[1] * 220}ms">${ghosts.get(i)[0]}</b>`;
    else {
      const peek = g.poss && !all && !hint && sel.has(i);
      const mask = sc?.notes?.[i] || all ? sc?.notes?.[i] || cands[i] & ~g.elim[i] : peek ? (cands[i] & ~g.elim[i]) | g.notes[i] : g.notes[i];
      if (mask) inner = notesHTML(mask, (d) => (hint
        ? (sc?.struck?.[i] & bit(d) ? 'x' : linkAt[`${i}:${d}`] || (sc?.key?.[i] & bit(d) && !sc.links ? 'k' : ''))
        : d === active && S.hlNotes ? 'k' : peek && g.notes[i] & bit(d) ? 'own' : ''));
    }
    setCell(i, cls.join(' '), inner, `Row ${rowOf(i) + 1}, column ${colOf(i) + 1}, ${v || 'empty'}${isGiven(i) ? ', given' : ''}${isBad(i) ? ', wrong' : ''}`);
  }
  overlay.innerHTML = sc ? drawScene(step, sc, t) : '';

  // Header and controls
  const bits = [];
  if (g.kind === 'daily') bits.push(fromKey(g.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }));
  if (g.kind === 'practice') bits.push(TECHNIQUES.find((x) => x.key === g.practice).name);
  if (g.variant !== 'classic') bits.push(variantName(g.variant));
  if (S.errors === 'answers' && (g.mistakes || S.limit)) bits.push(S.limit && !g.noLimit ? `${g.mistakes} of ${S.limit} mistakes` : plural(g.mistakes, 'mistake'));
  $('#sub').textContent = bits.join(', ');
  $('#cover').hidden = !paused;
  $('#board').classList.toggle('hide', paused);
  $('#board').classList.toggle('noting', mode === 'notes');
  tickLabel();

  const showHint = !!hint;
  $('.tools').hidden = $('#pad').hidden = showHint;
  $('#hintbox').hidden = !showHint;
  if (showHint) return paintHint();
  $('#t-undo').disabled = !g.undo.length || g.done; $('#t-redo').disabled = !g.redo.length || g.done;
  $('#t-notes').setAttribute('aria-pressed', mode === 'notes');
  $('#t-poss').setAttribute('aria-pressed', g.poss);
  $('#t-colour').setAttribute('aria-pressed', mode === 'colour');
  $('#pad').dataset.mode = mode;
  for (const k of $('#pad').children) {
    const d = +k.dataset.d, left = 9 - countOf(d), colour = mode === 'colour';
    k.className = `key${colour ? ` c${d}` : ''}${!colour && lock === d ? ' locked' : ''}${!colour && left <= 0 ? ' spent' : ''}`;
    k.innerHTML = colour ? (d === 9 ? icon('close') : '') : `<b>${d}</b>${S.counts && left > 0 ? `<small>${left}</small>` : ''}`;
    k.setAttribute('aria-label', colour ? (d === 9 ? 'Remove colour' : `Colour ${d}`) : `${d}, ${Math.max(0, left)} left${lock === d ? ', locked' : ''}`);
  }
}

// ---- edits, all undoable

function edit(fn) {
  const before = ['values', 'notes', 'elim', 'colors'].map((k) => g[k].slice());
  fn();
  const diff = [];
  for (let i = 0; i < 81; i++) {
    if (g.values[i] !== before[0][i]) flagged.delete(i);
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
  for (const [i, v, n, e, c] of diff) { g.values[i] = v; g.notes[i] = n; g.elim[i] = e; g.colors[i] = c; flagged.delete(i); }
  if (diff.length < 12) { sel = new Set([diff[0][0]]); cursor = diff[0][0]; }
  buzz(8); saveGame(); paint();
}

function tapCell(i, add = false) {
  if (view === 'create') { cursor = i; return paintDraft(); }
  if (hint || paused || busy || g.done) return;
  if (lock && mode !== 'colour') {
    if (g.values[i] && (isGiven(i) || g.values[i] !== lock) && !isBad(i)) { setLock(g.values[i], true); return; }
    cursor = i; sel = new Set([i]);
    return apply(lock, [i]);
  }
  if (add) sel.has(i) && sel.size > 1 ? sel.delete(i) : sel.add(i); else sel = new Set([i]);
  cursor = i;
  paint();
}
function setLock(d, keep = false) {
  lock = lock === d && !keep ? 0 : d;
  sel = new Set(); cursor = -1;
  paint();
}
function pressKey(d) {
  if (view === 'create') return draftKey(d);
  if (hint || paused || busy || g.done) return;
  if (mode === 'colour') {
    if (!sel.size) return toast('Select some cells first, then pick a colour.');
    if (edit(() => sel.forEach((i) => (g.colors[i] = d === 9 ? 0 : d)))) { buzz(8); saveGame(); }
    return paint();
  }
  if (S.numberFirst || lock || !sel.size) return setLock(d);
  apply(d, [...sel]);
}
/** Remembers which boxes needed a hint (1) or had a mistake (2). */
function mark(cells, flag) {
  g.marks ||= new Array(9).fill(0);
  for (const i of cells) g.marks[boxOf(i)] |= flag;
}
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
    if (!live.length) { toast(`${d} is already ruled out there.`); nudge(cells[0]); return paint(); }
    const restore = live.some((i) => g.elim[i] & b);
    edit(() => live.forEach((i) => { g.elim[i] = restore ? g.elim[i] & ~b : g.elim[i] | b; }));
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
  if (lock && countOf(lock) >= 9 && !told) lock = 0;
  saveGame(); paint();
  if (told) nudge(i);
  if (wrong && S.errors === 'answers' && S.limit && !g.noLimit && g.mistakes >= S.limit) return limitReached();
  afterMove(i, wrong);
}
function afterMove(i, wrong) {
  if (g.values.every(Boolean)) {
    if (g.values.every((v, k) => v === +g.solution[k])) return win();
    if (S.errors !== 'answers') toast('The board’s full, but something isn’t right.', { label: 'Show me', run: check });
    return;
  }
  if (!wrong && animated()) for (const ui of topo().unitsOf[i]) {
    const cs = topo().units[ui].cells;
    if (cs.every((c) => g.values[c] === +g.solution[c])) cs.forEach((c, k) => pop(c, k * 30));
  }
  if (S.autoFinish && !g.offered && g.values.every((v, k) => !v || v === +g.solution[k])) {
    const c = candidates(g.values, topo()), left = c.filter(Boolean);
    if (left.length >= 4 && left.length <= 20 && left.every((m) => popcount(m) === 1)) {
      g.offered = true;
      toast('Only easy ones left.', { label: 'Fill them in', run: finish });
    }
  }
}
const pop = (c, delay) => cellEls[c]?.animate([{ transform: 'none' }, { transform: 'scale(1.18)', offset: 0.4 }, { transform: 'none' }], { duration: 320, delay, easing: 'ease-out' });
async function finish() {
  const mine = g;
  if (!g || g.done || view !== 'game') return;
  busy = true; lock = 0; sel = new Set(); cursor = -1;
  const left = g.values.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);
  for (const i of left) {
    if (g !== mine || view !== 'game') { busy = false; return; }
    edit(() => (g.values[i] = +g.solution[i]));
    paint();
    if (animated()) await new Promise((r) => setTimeout(r, 70));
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
  Object.assign(g, { values: g.start ? g.start.slice() : [...g.given].map(Number), notes: new Array(81).fill(0), elim: g.startElim ? g.startElim.slice() : new Array(81).fill(0), colors: new Array(81).fill(0),
    undo: [], redo: [], t: 0, mistakes: 0, hints: 0, checks: 0, marks: new Array(9).fill(0), usedPoss: g.poss, noLimit: false, offered: false, revealed: false, done: false });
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
const ranked = () => !g.revealed && !g.replay && (g.kind === 'normal' || g.kind === 'daily');
function win() {
  g.done = true;
  games = games.filter((x) => x.id !== g.id);
  save('games', games);
  lock = 0; sel = new Set(); cursor = -1; hideToast(); paint();
  buzz([20, 60, 20, 60, 60]); tone([523, 659, 784, 1047], 0.22, 0.11);
  let note = '', fresh = [];
  if (ranked()) {
    const prev = bestTime(g.diff, g.variant);
    const rec = { d: g.diff, v: g.variant, t: Math.floor(g.t), m: g.mistakes, h: g.hints + g.checks, p: g.usedPoss ? 1 : 0, at: Date.now(), ...(g.kind === 'daily' ? { k: g.date } : {}) };
    records.push(rec);
    records = records.slice(-2000);
    save('records', records);
    if (g.kind === 'daily' && !daily[g.date]) { daily[g.date] = { t: rec.t, on: g.date === dayKey(), m: rec.m, h: rec.h, marks: g.marks }; save('daily', daily); }
    note = prev === Infinity ? `Your first ${levelById(g.diff).name}${g.variant !== 'classic' ? ` ${variantName(g.variant)}` : ''}.` : rec.t < prev ? `A new best, ${fmt(prev - rec.t)} quicker than before.` : `Your best is ${fmt(prev)}.`;
    const sum = { n: records.length, last: { ...rec, clean: !rec.m && !rec.h }, rank: LEVELS.findIndex((l) => l.id === g.diff), streak: streaks().now,
      variants: new Set(records.map((r) => r.v)).size, diffs: new Set(records.map((r) => r.d)).size };
    fresh = BADGES.filter((b) => !badges[b.id] && b.ok(sum));
    fresh.forEach((b) => (badges[b.id] = Date.now()));
    if (fresh.length) save('badges', badges);
  }
  if (animated()) for (let i = 0; i < 81; i++) pop(i, Math.hypot(rowOf(i) - 4, colOf(i) - 4) * 70);
  const mine = g;
  setTimeout(() => { if (g === mine && view === 'game') resultSheet(note, fresh); }, animated() ? 900 : 100);
}
function resultSheet(note, fresh) {
  openSheet(`<div class="result"><h2>${g.revealed ? 'Here’s the answer' : 'Solved'}</h2>
    ${g.revealed ? '<p>This one won’t count in your stats.</p>' : `<p class="time num">${fmt(g.t)}</p><p>${note ? `${note} ` : ''}${g.mistakes ? upper(plural(g.mistakes, 'mistake')) : 'No mistakes'}, ${g.hints ? plural(g.hints, 'hint') : 'no hints'}.</p>`}
    ${g.kind === 'daily' && ranked() && streaks().now > 1 ? `<p class="streak">${icon('flame')}${streaks().now} days in a row</p>` : ''}
    ${ranked() && g.marks ? `<pre class="emoji" aria-label="How each box went">${emojiGrid(g.marks)}</pre><p class="hintline">🟩 clean, 🟨 needed help, 🟥 had a mistake</p>` : ''}
    ${fresh.map((b) => `<div class="won">${dots(9)}<span><strong>${b.name}</strong><span>${b.how}</span></span></div>`).join('')}
    <div class="stack">${g.kind === 'practice' ? `<button class="btn primary" data-act="practise" data-k="${g.practice}">Practise another</button>` : g.kind === 'daily' ? `${ranked() ? '<button class="btn primary" data-act="shareResult">Share result</button>' : ''}<button class="btn" data-act="quitTo" data-v="daily">See the calendar</button>`
      : `<button class="btn primary" data-act="again">${g.kind === 'custom' ? 'New' : 'Another'} ${levelById(g.diff).name}</button>`}
    ${ranked() && g.kind !== 'daily' ? '<button class="btn" data-act="shareResult">Share result</button>' : ''}<button class="btn" data-act="quit">Done</button></div></div>`);
}

// ---- hints

function openHint() {
  if (paused || busy || g.done) return;
  sel = new Set(); cursor = -1; lock = 0; hideToast();
  const t = topo(), bad = g.values.map((v, i) => (v && v !== +g.solution[i] ? i : -1)).filter((i) => i >= 0);
  if (bad.length) {
    hint = { stage: 1, bad, title: bad.length === 1 ? 'Something’s wrong' : 'Some of these are wrong', text: `${bad.map(cellName).join(', ')} ${bad.length === 1 ? 'doesn’t' : 'don’t'} match the answer. Clear ${bad.length === 1 ? 'it' : 'them'} before going further.`,
      act: 'Clear', run: () => edit(() => bad.forEach((i) => (g.values[i] = 0))) };
  } else {
    const slips = g.values.map((v, i) => (!v && g.elim[i] & bit(+g.solution[i]) ? i : -1)).filter((i) => i >= 0);
    const fix = () => slips.forEach((i) => (g.elim[i] &= ~bit(+g.solution[i])));
    if (slips.length && possEverywhere()) {
      hint = { stage: 1, cells: slips, title: 'You’ve crossed off too much', text: `A number that belongs in ${slips.map(cellName).join(', ')} has been ruled out.`, act: 'Put it back', run: () => edit(fix) };
    } else {
      fix();
      const step = nextStep(makeState(g.values, t, g.elim), t);
      if (step) {
        const units = step.units.length ? step.units : step.key === 'nakedSingle' ? [18 + boxOf(step.place.i)] : [];
        hint = { stage: 1, step, units: units.slice(0, step.level === 1 ? 1 : 4), title: step.name, text: TIPS[step.key] };
      } else {
        const i = g.values.findIndex((v) => !v), d = +g.solution[i];
        hint = { stage: 2, units: [], step: { place: { i, d }, elim: [], cells: [i], digits: [], text: () => `No named technique helps here. ${cellName(i)} is ${d}.` }, title: 'Just the answer' };
      }
    }
  }
  if (hint.stage === 2) showSteps();
  g.hints++;
  const about = hint.step?.place?.i ?? hint.step?.elim[0]?.i;
  mark(about == null ? hint.bad || hint.cells : [about], 1);
  guard(); saveGame(); paint();
}
/** Plays the explanation scene by scene. Buttons take over from the timer. */
function showSteps() {
  hint.stage = 2;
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
  const s = hint.step, two = hint.stage === 2;
  const box = $('#hintbox'), last = two && hint.at === hint.scenes.length - 1, focused = box.contains(document.activeElement) ? document.activeElement.dataset.act : null;
  box.innerHTML = `<div class="hint-text"><h2>${hint.title}</h2><p aria-live="polite">${two ? hint.scenes[hint.at].say : hint.text}</p></div>
    ${two && hint.scenes.length > 1 ? `<div class="player"><button class="icon-btn" data-act="sceneBack" aria-label="Previous step" ${hint.at ? '' : 'disabled'}>${icon('back')}</button>
      <span class="num">Step ${hint.at + 1} of ${hint.scenes.length}</span>
      ${last ? `<button class="icon-btn" data-act="sceneReplay" aria-label="Play again">${icon('undo')}</button>` : `<button class="icon-btn flip" data-act="sceneNext" aria-label="Next step">${icon('back')}</button>`}</div>` : ''}
    <div class="pair"><button class="btn" data-act="hintClose">Close</button>${s && !two ? '<button class="btn primary" data-act="hintMore">Show me how</button>'
      : `<button class="btn primary" data-act="hintApply">${hint.act || (s.place ? `Place the ${s.place.d}` : `Cross ${s.elim.length === 1 ? 'it' : 'them'} off`)}</button>`}</div>`;
  if (focused) (box.querySelector(`[data-act="${focused}"]:not(:disabled)`) || box.querySelector('.player button:not(:disabled)'))?.focus({ preventScroll: true });
  if (two) queueScene();
}
function applyHint() {
  const h = hint, s = h.step;
  hint = null;
  if (h.run) { h.run(); saveGame(); return paint(); }
  edit(() => {
    if (s.place) { g.values[s.place.i] = s.place.d; if (S.tidy) tidyPeers(s.place.i, s.place.d); }
    for (const e of s.elim) { g.elim[e.i] |= bit(e.d); g.notes[e.i] &= ~bit(e.d); }
  });
  buzz(12);
  if (s.place) { sel = new Set([s.place.i]); cursor = s.place.i; }
  saveGame(); paint();
  if (s.place) afterMove(s.place.i, false);
  else if (!g.poss) toast('Crossed off. Turn on Possibles to see it.');
}

// ---- timer, pause, wake lock

const running = () => view === 'game' && g && !g.done && !paused && !document.hidden && !sheetOpen();
let lastTick = performance.now(), ticks = 0;
setInterval(() => {
  const now = performance.now(), dt = (now - lastTick) / 1000;
  lastTick = now;
  if (!running()) return;
  g.t += Math.min(dt, 2);
  tickLabel();
  if (++ticks % 20 === 0) saveGame();
}, 500);
function tickLabel() {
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

function startDraft() { draft = { variant: prefs.variant, vals: new Array(81).fill(0) }; cursor = 0; go('create'); }
function viewCreate() {
  app.innerHTML = `<div class="game" data-pad="row"><header class="bar"><button class="icon-btn" data-act="go" data-v="home" aria-label="Back">${icon('back')}</button>
    <div class="title"><strong>Enter a puzzle</strong><span id="sub"></span></div><button class="text-btn" data-act="draftPaste">Paste</button><button class="text-btn" data-act="draftClear">Clear</button></header>
  <div class="board-wrap">${boardHTML(draft.variant)}</div>
  <div class="controls"><div class="seg" role="group" aria-label="Type of sudoku">${VARIANTS.map((v) => `<button data-act="draftVariant" data-v="${v.id}" aria-pressed="${draft.variant === v.id}">${v.name}</button>`).join('')}</div>
    <div class="pad" id="pad">${Array.from({ length: 9 }, (_, k) => `<button class="key" data-act="key" data-d="${k + 1}"><b>${k + 1}</b></button>`).join('')}</div>
    <div class="pair"><button class="btn" data-act="erase">Blank, next cell</button><button class="btn primary" data-act="draftPlay">Check and play</button></div></div></div>`;
  bindBoard(); paintDraft();
}
function paintDraft() {
  const t = topology(draft.variant);
  draft.vals.forEach((v, i) => setCell(i, `given ${i === cursor ? 'sel' : ''} ${clashes(draft.vals, i, t) ? 'bad' : ''}`, v ? `<b>${v}</b>` : '', `Row ${rowOf(i) + 1}, column ${colOf(i) + 1}, ${v || 'empty'}`));
  $('#sub').textContent = `${plural(draft.vals.filter(Boolean).length, 'number')} in`;
}
function draftKey(d) { draft.vals[cursor] = d; cursor = (cursor + 1) % 81; buzz(8); paintDraft(); }
const readGrid = (s) => { const c = s.replace(/[^0-9.*_]/g, '').replace(/[.*_]/g, '0'); return c.length === 81 ? [...c].map(Number) : null; };
function playCustom(vals, variant) {
  const r = inspect(vals, variant);
  if (!r.ok) return toast({ few: 'That’s too few numbers for a single answer. Add the rest first.', many: 'This has more than one answer. Check for a missing number.', none: 'This can’t be solved. Check for a wrong number.' }[r.why], null, 5000);
  openGame({ variant, diff: r.diff, given: vals.join(''), solution: r.solution.join('') }, { kind: 'custom' });
  toast(`One answer. We’d call it ${levelById(r.diff).name}.`);
}

// ------------------------------------------------------------------ sharing

const baseURL = () => location.href.split('#')[0];
async function share(text, url = '') {
  if (navigator.share) { try { await navigator.share(url ? { text, url } : { text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(`${text} ${url}`.trim()); toast('Copied. Paste it anywhere.'); } catch { toast('Sharing isn’t available in this browser.'); }
}
const emojiGrid = (marks) => [0, 3, 6].map((r) => marks.slice(r, r + 3).map((m) => (m & 2 ? '🟥' : m & 1 ? '🟨' : '🟩')).join('')).join('\n');
/** Spoiler-free: one square per 3×3 box, and no numbers from the grid. */
function resultText({ title, diff, variant, t, m, h, marks, streak = 0 }, url) {
  return [title, `${levelById(diff).name}${variant !== 'classic' ? ` ${variantName(variant)}` : ''} in ${fmt(t)}`,
    [m ? `❌ ${m}` : '', h ? `💡 ${h}` : '', !m && !h ? '✨ No mistakes, no hints' : '', streak > 1 ? `🔥 ${streak}` : ''].filter(Boolean).join('  '),
    ...(marks ? ['', emojiGrid(marks), ''] : ['']), url].join('\n');
}
function shareDaily(k) {
  const r = daily[k], [diff, variant] = dailyKind(k);
  if (r) share(resultText({ title: `9×9 Daily, ${fromKey(k).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`, diff, variant, t: r.t, m: r.m || 0, h: r.h || 0, marks: r.marks, streak: r.on ? streaks().now : 0 }, `${baseURL()}#daily`));
}
function readHash() {
  const h = location.hash.slice(1);
  if (!h) return;
  try { history.replaceState(null, '', baseURL()); } catch {}
  if (h === 'daily') return playDaily(dayKey());
  if (h === 'continue') return games[0] && actions.resume({ id: games[0].id });
  const q = new URLSearchParams(h), p = q.get('p') && readGrid(q.get('p')), v = VARIANTS.some((x) => x.id === q.get('v')) ? q.get('v') : 'classic';
  if (p) playCustom(p, v); else if (q.has('p')) toast('That puzzle link is incomplete.');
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
    ${isIOS ? `<p class="hintline">Open it once while you’re online so it can save itself for offline play.${saved ? ' The installed app starts fresh, so save a backup in Settings first if you want to bring your games across.' : ''}</p>` : ''}
    <div class="stack">${steps ? '' : '<button class="btn primary" data-act="install">Install</button>'}<button class="btn" data-act="closeSheet">${steps ? 'Got it' : 'Not now'}</button></div>`, () => { delete sheet.dataset.kind; });
  sheet.dataset.kind = 'install';
}
/** Asks by itself on the home screen, at most once a fortnight. */
function offerInstall() {
  if (standalone() || view !== 'home' || sheetOpen() || Date.now() - load('installAsked', 0) < 14 * 864e5) return;
  save('installAsked', Date.now());
  installSheet();
}
let offlineReady = false;
function settings() {
  const sw = (k, name, note = '') => `<button class="set" role="switch" aria-checked="${!!S[k]}" data-act="toggle" data-k="${k}"><span class="grow">${name}${note ? `<small>${note}</small>` : ''}</span><i class="switch"></i></button>`;
  const pick = (k, name, opts, note = '') => `<div class="set col"><span>${name}${note ? `<small>${note}</small>` : ''}</span><div class="seg" role="group" aria-label="${name}">${opts.map(([v, n]) => `<button data-act="pick" data-k="${k}" data-v="${v}" aria-pressed="${String(S[k]) === String(v)}">${n}</button>`).join('')}</div></div>`;
  const errNote = { off: 'Nothing is flagged. You find out at the end.', rules: 'Flags a number that repeats in a row, column or box.', answers: 'Flags any wrong number as soon as you enter it.' }[S.errors];
  const top = sheet.scrollTop, keep = sheet.dataset.kind === 'settings' && sheetOpen();
  openSheet(sheetHead('Settings') + `
  <h3>Mistakes</h3>${pick('errors', 'Show errors', [['off', 'Off'], ['rules', 'Repeats'], ['answers', 'Any wrong']], errNote)}
  ${S.errors === 'answers' ? pick('limit', 'Mistake limit', [[0, 'None'], [3, '3'], [5, '5']]) : ''}
  <h3>Notes</h3>${sw('possDefault', 'Start with possibles on', 'You can switch them on or off in any game.')}${pick('possAll', 'Possibles show in', [[false, 'Selected cell'], [true, 'Every cell']])}${sw('tidy', 'Tidy notes as I go', 'Placing a number clears it from notes nearby.')}${sw('autoFinish', 'Offer to finish easy endings')}
  <h3>Entering numbers</h3>${pick('numberFirst', 'Pick first', [[false, 'Cell'], [true, 'Number']], S.numberFirst ? 'Tap a number, then every cell it goes in.' : 'Tap a cell, then its number. Hold a number to lock it.')}
  ${pick('pad', 'Number pad', [['row', 'One row'], ['grid', '3×3']])}${sw('counts', 'Show how many are left')}
  <h3>Highlighting</h3>${sw('hlPeers', 'Row, column and box')}${sw('hlSame', 'Matching numbers')}${sw('hlNotes', 'Matching notes')}
  <h3>Appearance</h3>${pick('theme', 'Theme', [['auto', 'Auto'], ['day', 'Day'], ['paper', 'Paper'], ['night', 'Night'], ['black', 'Black']])}
  <div class="set col"><span>Pen colour</span><div class="inks" role="group" aria-label="Pen colour">${['blue', 'green', 'purple', 'pink', 'orange'].map((a) => `<button data-act="pick" data-k="accent" data-v="${a}" data-accent="${a}" aria-pressed="${S.accent === a}" aria-label="${upper(a)}"><b>9</b></button>`).join('')}</div></div>
  ${pick('digits', 'Number size', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']])}${sw('motion', 'Animations')}
  <h3>Playing</h3>${sw('timer', 'Show the timer')}${sw('awake', 'Keep the screen on')}${navigator.vibrate ? sw('haptics', 'Vibrate') : ''}${sw('sound', 'Sounds')}
  <h3>App and data</h3><div class="stack">${standalone() ? '' : '<button class="btn" data-act="install">Install the app</button>'}
  <button class="btn" data-act="backup">Save a backup</button><button class="btn" data-act="restore">Restore a backup</button><button class="btn danger" data-act="reset">Erase everything</button></div>
  <p class="hintline" id="offline">${offlineReady ? 'Ready to play offline.' : 'Not saved for offline play yet. Stay connected for a moment.'}</p>
  <p class="hintline">Games and stats stay on this device. Nothing is sent anywhere.</p>`, () => { delete sheet.dataset.kind; render(); });
  sheet.dataset.kind = 'settings';
  if (keep) sheet.scrollTop = top;
}

// ------------------------------------------------------------------ actions

const actions = {
  go: (d) => go(d.v), settings, closeSheet,
  variant: (d) => { prefs.variant = d.v; savePrefs(); render(); topUp(); },
  statVariant: (d) => { statVariant = d.v; render(); },
  newGame: (d) => newGame(d.d),
  resume: (d) => { const x = games.find((y) => y.id === d.id); if (x) { closeSheet(); g = x; enterGame(); } },
  saved: () => openSheet(sheetHead('In progress') + `<div class="list">${games.map((x) => `<div class="saved"><button class="row" data-act="resume" data-id="${x.id}">${mini(x)}<span class="grow"><strong>${gameTitle(x)}</strong><span>${x.variant !== 'classic' ? `${variantName(x.variant)}, ` : ''}${fmt(x.t)}, ${filled(x)}% filled</span></span></button><button class="icon-btn" data-act="discard" data-id="${x.id}" aria-label="Delete ${gameTitle(x)}">${icon('close')}</button></div>`).join('')}</div>`, render),
  discard: (d) => { const old = games; games = games.filter((x) => x.id !== d.id); save('games', games); games.length ? actions.saved() : closeSheet(); toast('Game deleted.', { label: 'Undo', run: () => { games = old; save('games', games); if (sheetOpen()) actions.saved(); else render(); } }); },
  playDaily: (d) => playDaily(d.k),
  month: (d) => { month = new Date(month.getFullYear(), month.getMonth() + +d.n, 1); render(); },
  practise: (d) => { closeSheet(); loading('Looking for a good example', () => run('practice', { key: d.k }), (p) => { openGame(p, { kind: 'practice', practice: d.k, values: p.values, elim: p.removed, start: p.values.slice(), startElim: p.removed.slice(), poss: true, possAll: true, usedPoss: true }); toast(`There’s a ${TECHNIQUES.find((t) => t.key === d.k).name.toLowerCase()} on the board. Stuck? Tap Hint.`, null, 5000); }); },
  // game
  leave: () => go(g.kind === 'practice' ? 'learn' : g.kind === 'daily' ? 'daily' : 'home'),
  quit: () => { closeSheet(); actions.leave(); }, quitTo: (d) => { closeSheet(); go(d.v); },
  again: () => { closeSheet(); newGame(g.diff, g.variant); },
  pause: togglePause, erase,
  undo: () => timeTravel('undo', 'redo'), redo: () => timeTravel('redo', 'undo'),
  notes: () => { mode = mode === 'notes' ? 'digit' : 'notes'; paint(); },
  colour: () => { mode = mode === 'colour' ? 'digit' : 'colour'; lock = 0; paint(); },
  poss: () => {
    if (paused || g.done || hint) return;
    g.poss = !g.poss; g.usedPoss ||= g.poss;
    saveGame(); paint();
    if (g.poss && !possEverywhere() && !g.possTold) {
      g.possTold = true;
      toast(sel.size ? 'Showing what fits in the selected cell.' : 'Select a cell to see what fits.', { label: 'Show all', run: () => setPossAll(true) }, 5000);
    }
  },
  possAll: () => { closeSheet(); setPossAll(!possEverywhere()); },
  key: (d) => { if (held) { held = false; return; } pressKey(+d.d); },
  hint: openHint, hintMore: () => { showSteps(); paint(); },
  sceneBack: () => moveScene(hint.at - 1), sceneNext: () => moveScene(hint.at + 1), sceneReplay: () => { hint.at = 0; hint.auto = animated(); paint(); }, hintClose: () => { hint = null; paint(); }, hintApply: applyHint,
  menu: () => openSheet(sheetHead(gameTitle(g)) + `<div class="menu">
    ${g.done ? '' : `<button data-act="possAll">${possEverywhere() ? 'Show possibles in the selected cell only' : 'Show possibles in every cell'}</button>` + '<button data-act="doCheck">Check my answers</button><button data-act="fillNotes">Write in all the notes</button><button data-act="clearNotes">Clear all notes</button><button data-act="clearColours">Clear colours</button>'}
    ${g.kind === 'practice' ? '' : '<button data-act="sharePuzzle">Share this puzzle</button>'}<button data-act="settings">Settings</button><button data-act="askRestart">Start again</button>${g.done ? '' : '<button data-act="askReveal">Show the answer</button>'}</div>`),
  doCheck: () => { closeSheet(); check(); },
  fillNotes: () => { closeSheet(); const c = candidates(g.values, topo()); edit(() => g.values.forEach((v, i) => { if (!v) g.notes[i] = c[i] & ~g.elim[i]; })); g.poss = false; g.usedPoss = true; saveGame(); paint(); },
  clearNotes: () => { closeSheet(); edit(() => { g.notes.fill(0); g.elim.fill(0); }); saveGame(); paint(); },
  clearColours: () => { closeSheet(); edit(() => g.colors.fill(0)); saveGame(); paint(); },
  sharePuzzle: () => { closeSheet(); share('Try this sudoku.', `${baseURL()}#p=${g.given}&v=${g.variant}`); },
  shareResult: () => (g.kind === 'daily' ? shareDaily(g.date)
    : share(resultText({ title: '9×9 Sudoku', diff: g.diff, variant: g.variant, t: g.t, m: g.mistakes, h: g.hints + g.checks, marks: g.marks }, `${baseURL()}#p=${g.given}&v=${g.variant}`))),
  shareDaily: () => shareDaily(dayKey()),
  askRestart: () => confirmSheet('Start again?', 'Everything you’ve filled in will go, and the timer resets.', 'Start again', restart),
  doRestart: () => { closeSheet(); restart(); },
  askReveal: () => confirmSheet('Show the answer?', 'This ends the game, and it won’t count in your stats.', 'Show it', () => { g.revealed = true; g.values = [...g.solution].map(Number); hint = null; paused = false; win(); }),
  // create
  create: startDraft,
  draftVariant: (d) => { draft.variant = d.v; render(); },
  draftClear: () => { draft.vals.fill(0); cursor = 0; paintDraft(); },
  draftPaste: async () => { try { const v = readGrid(await navigator.clipboard.readText()); if (v) { draft.vals = v; paintDraft(); } else toast('Copy a puzzle as 81 digits, with 0 or a dot for blanks, then tap Paste.', null, 5000); } catch { toast('Your browser won’t let us read the clipboard.'); } },
  draftPlay: () => playCustom(draft.vals, draft.variant),
  // settings
  toggle: (d) => { S[d.k] = !S[d.k]; saveSettings(); applyTheme(); if (d.k === 'sound') tone([523, 784]); if (d.k === 'haptics') buzz(20); settings(); $(`[data-k="${d.k}"]`, sheet)?.focus({ preventScroll: true }); },
  pick: (d) => { if (d.k === 'possAll' && view === 'game') g.possAll = d.v === 'true'; S[d.k] = d.v === 'true' ? true : d.v === 'false' ? false : d.k === 'limit' ? +d.v : d.v; saveSettings(); applyTheme(); settings(); $(`[data-k="${d.k}"][data-v="${d.v}"]`, sheet)?.focus({ preventScroll: true }); },
  install: async () => {
    if (!installEvent) return installSheet();
    const e = installEvent; installEvent = null;
    closeSheet();
    try { await e.prompt(); } catch { installSheet(); }
  },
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
  if (e.key === 'Escape') { if (sheetOpen()) closeSheet(); else if (hint) { hint = null; paint(); } else if (lock) setLock(lock); return; }
  if (sheetOpen()) {
    if (e.key !== 'Tab') return;
    const f = [...sheet.querySelectorAll('button:not(:disabled)')], a = document.activeElement;
    if (!f.length) return e.preventDefault();
    if (e.shiftKey && (a === f[0] || a === sheet)) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && a === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    return;
  }
  if (view !== 'game' && view !== 'create') return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && view === 'game') { if (k === 'z') { e.preventDefault(); actions[e.shiftKey ? 'redo' : 'undo'](); } else if (k === 'y') { e.preventDefault(); actions.redo(); } return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const move = { arrowup: [-1, 0], arrowdown: [1, 0], arrowleft: [0, -1], arrowright: [0, 1] }[k];
  if (move) {
    e.preventDefault();
    if (hint) return;
    const at = cursor < 0 ? 40 : ((rowOf(cursor) + move[0] + 9) % 9) * 9 + ((colOf(cursor) + move[1] + 9) % 9);
    if (view === 'game') { lock = 0; if (e.shiftKey) sel.add(at); else sel = new Set([at]); }
    cursor = at;
    return paint();
  }
  if (/^[1-9]$/.test(k)) return pressKey(+k);
  if (k === 'backspace' || k === 'delete' || k === '0') { e.preventDefault(); return erase(); }
  if (view !== 'game' || hint) return;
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
render();
readHash();
topUp();
if (standalone()) navigator.storage?.persist?.().catch(() => {});

if ('serviceWorker' in navigator && isSecureContext) {
  const had = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.ready.then(() => { offlineReady = true; const p = $('#offline'); if (p) p.textContent = 'Ready to play offline.'; });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    // Installed apps can stay open for days, so look for updates on return too.
    document.addEventListener('visibilitychange', () => { if (!document.hidden && navigator.onLine) reg.update().catch(() => {}); });
    const offer = (w) => had && toast('There’s a new version.', { label: 'Update', run: () => { reloading = true; saveGame(); w.postMessage('update'); } }, 15000);
    if (reg.waiting) offer(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => w.state === 'installed' && offer(w)); });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => reloading && location.reload());
}
