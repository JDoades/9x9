// Everything that moves for the joy of it. Nothing in here changes a game, and
// app.js only calls it when animations are switched on. Dailies get the big
// ones (`grand`). Other games stay quiet, so the daily feels like an occasion.

import { sym, symbols } from './symbols.js';

/** Nine colours round the wheel, one for each digit. */
const shade = (k) => `oklch(70% .19 ${(k * 40 + 258) % 360})`;
let glyphs = null;
/** What confetti is made of: paper, or paper with some of these mixed in. */
export const confetti = (name) => { glyphs = { hearts: ['❤️', '💛', '💙', '💜'], stars: ['⭐', '🌟', '✨'], snow: ['❄️', '⛄', '☃️'], ghosts: ['👻'] }[name] || null; };
const rand = (a, b) => a + Math.random() * (b - a);
const digitOf = (el) => el?.querySelector('b');

/** A number settling into its cell. */
export const land = (el, grand) => digitOf(el)?.animate(grand
  ? [{ transform: 'scale(.35)', opacity: 0.2 }, { transform: 'scale(1.2)', opacity: 1, offset: 0.6 }, { transform: 'none' }]
  : [{ opacity: 0.3 }, { opacity: 1 }], { duration: grand ? 240 : 130, easing: 'ease-out' });

/** Washes over a finished row, column, box or cage, spreading out from `from`. */
export function ripple(els, cells, from, far, grand) {
  for (const i of cells) {
    const d = far(i, from);
    els[i]?.animate(grand ? [{}, { transform: 'scale(1.16)', backgroundColor: shade(d), offset: 0.35 }, {}] : [{}, { backgroundColor: 'var(--wash-2)', offset: 0.35 }, {}], { duration: 420, delay: d * 38, easing: 'ease-out' });
  }
}

/** In a daily, all nine of a number hop once they're in. */
export const hop = (els, cells) => cells.forEach((i, k) => digitOf(els[i])?.animate([{ transform: 'none' }, { transform: 'translateY(-28%) rotate(-7deg)', offset: 0.35 }, { transform: 'translateY(6%)', offset: 0.75 }, { transform: 'none' }], { duration: 380, delay: 200 + k * 35, easing: 'ease-out' }));

/**
 * Sets out a new puzzle. A daily drops its numbers in one at a time, all the 1s,
 * then the 2s and so on. Anything else just fades in.
 * Returns how long it takes, in milliseconds.
 */
export function deal(board, els, cells, vals, grand) {
  if (!grand) { board.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' }); return 0; }
  const given = cells.filter((i) => vals[i]), cages = [...board.querySelectorAll('.cage, .sum, .line')];
  board.parentNode.animate([{ transform: 'scale(.9)', opacity: 0 }, { transform: 'scale(1.015)', opacity: 1, offset: 0.7 }, { transform: 'none' }], { duration: 420, easing: 'ease-out' });
  // Killer starts nearly empty, so there the cages are what's set out. Thermo and Arrow do the same with their lines.
  const each = Math.min(45, 1000 / (cages.length || 1));
  cages.forEach((c, k) => c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 260 + (k >> 1) * each * 2, fill: 'backwards' }));
  const start = 320 + (cages.length ? cages.length * each * 0.6 : 0), gap = Math.min(70, 1500 / (given.length || 1));
  given.sort((a, b) => vals[a] - vals[b] || a - b).forEach((i, k) => {
    const delay = start + k * gap, tint = shade(vals[i]);
    digitOf(els[i])?.animate([
      { transform: `translateY(-55%) scale(1.9) rotate(${k % 2 ? 16 : -16}deg)`, opacity: 0, color: tint },
      { transform: 'scale(.8)', opacity: 1, color: tint, offset: 0.5 }, { transform: 'scale(1.12)', color: tint, offset: 0.75 }, { transform: 'none' },
    ], { duration: 460, delay, easing: 'ease-out', fill: 'backwards' });
    els[i].animate([{ zIndex: 2 }, { zIndex: 2, backgroundColor: `color-mix(in oklab, ${tint} 45%, var(--board))`, offset: 0.5 }, { zIndex: 2 }], { duration: 620, delay, easing: 'ease-out' });
  });
  return start + given.length * gap + 460;
}

/** The end of an ordinary game: a soft wash from the last number placed. */
export function wave(els, cells, from, far) {
  for (const i of cells) els[i]?.animate([{}, { backgroundColor: 'var(--wash-2)', offset: 0.4 }, {}], { duration: 380, delay: far(i, from) * 40, easing: 'ease-out' });
}

let stopShow = null;
export const stop = () => stopShow?.();

/**
 * The end of a daily. Colour rolls out from the last number, then the numbers
 * light up in turn from 1, each with its own confetti, until the whole board is
 * lit and everything bursts off it.
 * Calls on.step(k) as each number lights, on.burst() at the big one, and
 * on.ready() when it's time for the result, or as soon as the player taps.
 */
export function celebrate(board, els, cells, vals, from, far, on) {
  stop();
  const wrap = board.parentNode, n = Math.max(...vals.filter((_, i) => cells.includes(i))), show = overlay(), { bits, width: w, height: h } = show;
  const size = els[cells[0]].getBoundingClientRect().width, timers = [], live = [];
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));
  const move = (el, frames, opts) => { const a = el.animate(frames, opts); live.push(a); return a; };
  const middle = (el) => { const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const cannons = (many) => { for (const side of [0, 1]) for (let k = 0; k < many; k++) bits.push(scrap(side ? w + 10 : -10, h * rand(0.55, 0.85), (side ? -1 : 1) * rand(120, 900), -rand(500, 1450))); };
  const pop = (x, y, many, d, v = 520) => { for (let k = 0; k < many; k++) { const a = rand(0, Math.PI * 2), s = rand(0.2, 1) * v; bits.push(scrap(x, y, Math.cos(a) * s, Math.sin(a) * s - v * 0.35, d)); } };

  // Opening ring, with every number turned down behind it.
  for (const i of cells) {
    const d = far(i, from);
    move(els[i], [{}, { transform: 'scale(1.16)', backgroundColor: shade(d * 0.8), offset: 0.35 }, {}], { duration: 440, delay: d * 36, easing: 'ease-out' });
    move(digitOf(els[i]), [{}, { opacity: 0.22 }], { duration: 260, delay: 120 + d * 36, fill: 'forwards' });
  }

  // 1 to 9, a little quicker each time.
  let at = 640;
  for (let d = 1; d <= n; d++) {
    later(at, () => {
      on.step(d - 1);
      const tint = shade(d);
      move(wrap, [{ transform: 'none' }, { transform: `scale(${1.008 + d * 0.0015})`, offset: 0.3 }, { transform: 'none' }], { duration: 240, easing: 'ease-out' });
      for (const i of cells) if (vals[i] === d) {
        move(els[i], [{ zIndex: 3 }, { zIndex: 3, transform: 'scale(1.34)', backgroundColor: tint, borderRadius: '22%', offset: 0.32 }, { zIndex: 1, transform: 'none', backgroundColor: `color-mix(in oklab, ${tint} 55%, var(--board))` }], { duration: 400, easing: 'ease-out', fill: 'forwards' });
        move(digitOf(els[i]), [{ opacity: 1 }, { opacity: 1, color: '#fff', transform: 'scale(1.15)', offset: 0.32 }, { opacity: 1, transform: 'none' }], { duration: 400, easing: 'ease-out', fill: 'forwards' });
        const [x, y] = middle(els[i]);
        for (let k = 0; k < 6; k++) { const a = rand(0, Math.PI * 2), v = rand(60, 330); bits.push({ ...scrap(x, y, Math.cos(a) * v, Math.sin(a) * v - 190, d), size: rand(5, 10), life: rand(0.7, 1.3) }); }
        bits.push({ x, y, vx: rand(-130, 130), vy: rand(-620, -330), turn: 0, spin: rand(-6, 6), digit: d, size: size * rand(0.4, 0.6), life: 1.1 });
      }
      show.play();
    });
    at += 310 - d * 15;
  }

  const burstAt = at + 330;
  later(burstAt - 430, () => move(wrap, [{ transform: 'none' }, { transform: 'scale(.9) rotate(-.8deg)', offset: 0.42, easing: 'ease-in' }, { transform: 'scale(1.08) rotate(.7deg)', offset: 0.58, easing: 'ease-out' }, { transform: 'scale(.985) rotate(-.3deg)', offset: 0.8 }, { transform: 'none' }], { duration: 1050, easing: 'ease-in-out' }));
  later(burstAt, () => {
    on.burst();
    const [mx, my] = middle(board);
    live.splice(0).forEach((a) => a.effect.target !== wrap && a.cancel());
    for (const i of cells) {
      const [x, y] = middle(els[i]), d = far(i, from), away = 420 + d * 35, ms = away + 440, tint = shade(vals[i]);
      move(els[i], [{ backgroundColor: `color-mix(in oklab, ${tint} 55%, var(--board))` }, {}], { duration: 700, easing: 'ease-out' });
      // The numbers leave, then come back in a wave.
      move(digitOf(els[i]), [{ opacity: 0, transform: 'scale(.2)' }, { opacity: 0, transform: 'scale(.2)', offset: away / ms }, { opacity: 1, transform: 'scale(1.2)', color: tint, offset: (away + 280) / ms }, { opacity: 1, transform: 'none' }], { duration: ms });
      bits.push({ x, y, vx: (x - mx) * rand(1.4, 3.4) + rand(-100, 100), vy: (y - my) * 1.6 - rand(480, 1080), turn: rand(-0.3, 0.3), spin: rand(-7, 7), digit: vals[i], size: size * rand(0.75, 1.3) });
    }
    pop(mx, my, 150, 0, 1000);
    cannons(60);
    // A hat-trick earns hats.
    if (on.hats) for (let k = 0; k < 34; k++) bits.push({ ...scrap(rand(0, w), h + rand(20, 260), rand(-120, 120), -rand(900, 1750)), glyph: '🎩', digit: 0, size: rand(26, 58) });
    show.play();
  });
  // Three more, up above the board, while the numbers come home.
  [[0.22, 0.2], [0.8, 0.16], [0.5, 0.1]].forEach(([x, y], k) => later(burstAt + 380 + k * 230, () => { pop(w * x, h * y, 45, 1 + ((k * 3 + 1) % 9), 480); show.play(); }));

  let shown = false;
  const result = () => {
    if (shown) return;
    shown = true;
    removeEventListener('click', skip, true);
    timers.forEach(clearTimeout); live.splice(0).forEach((a) => a.cancel());
    on.ready();
    cannons(55);
    show.play(true);
  };
  later(burstAt + 1250, result);
  // The tap that placed the last number doesn't count, and a skip waits for its
  // own tap to finish so that it can't land on the result.
  const began = performance.now(), skip = () => performance.now() - began > 500 && later(0, result);
  addEventListener('click', skip, true);
  stopShow = () => { timers.forEach(clearTimeout); live.forEach((a) => a.cancel()); removeEventListener('click', skip, true); show.end(); stopShow = null; };
}

/**
 * The end of a weekly boss. It looms over the board, takes a hit from each
 * number in turn, then goes up in smoke. Calls the same functions as celebrate.
 */
export function slay(board, els, cells, vals, face, on) {
  stop();
  const show = overlay(), { bits, width: w, height: h } = show, r = board.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, timers = [], live = [];
  const later = (ms, fn) => timers.push(setTimeout(fn, ms)), move = (el, frames, opts) => { const a = el.animate(frames, opts); live.push(a); return a; };
  const foe = document.createElement('div'), size = r.width * 0.6;
  foe.className = 'foe'; foe.setAttribute('aria-hidden', 'true'); foe.textContent = face;
  foe.style.cssText = `left:${x}px;top:${y}px;font-size:${size}px`;
  document.body.append(foe);
  const spray = (many, v, extra = {}) => { for (let k = 0; k < many; k++) { const a = rand(0, Math.PI * 2), s = rand(0.2, 1) * v; bits.push({ ...scrap(x, y, Math.cos(a) * s, Math.sin(a) * s - v * 0.3), ...extra }); } show.play(); };
  for (const i of cells) move(els[i], [{}, { filter: 'brightness(.45)' }], { duration: 300, fill: 'forwards' });
  move(foe, [{ transform: 'translate(-50%,-50%) scale(0) rotate(-20deg)' }, { transform: 'translate(-50%,-50%) scale(1.15)', offset: 0.7 }, { transform: 'translate(-50%,-50%)' }], { duration: 460, easing: 'ease-out' });
  let at = 620;
  for (let d = 1; d <= 9; d++) {
    const from = els[cells.find((i) => vals[i] === d)].getBoundingClientRect();
    later(at, () => {
      const n = document.createElement('b'); n.className = 'shot'; n.textContent = sym(d); n.style.color = shade(d); foe.after(n);
      const fly = move(n, [{ transform: `translate(${from.x}px,${from.y}px) scale(1)` }, { transform: `translate(${x - 20}px,${y - 30}px) scale(2.4) rotate(${d % 2 ? 40 : -40}deg)` }], { duration: 190, easing: 'ease-in' });
      fly.onfinish = fly.oncancel = () => n.remove();
      later(190, () => {
        on.step(d - 1); spray(12, 420, { fill: shade(d) });
        const s = 1 - d * 0.045, lean = d % 2 ? 9 : -9;
        move(foe, [{ transform: `translate(${lean * 2 - 100 / 2}%,-54%) scale(${s * 0.86}) rotate(${lean * 1.6}deg)`, filter: 'brightness(2.2)' }, { transform: `translate(-50%,-50%) scale(${s})`, filter: 'none' }], { duration: 210, easing: 'ease-out', fill: 'forwards' });
      });
    });
    at += 270 - d * 14;
  }
  later(at + 260, () => move(foe, [{ transform: 'translate(-50%,-50%) scale(.6)' }, { transform: 'translate(-46%,-50%) scale(.75) rotate(8deg)' }, { transform: 'translate(-54%,-50%) scale(.9) rotate(-8deg)' }, { transform: 'translate(-50%,-50%) scale(1.5)', filter: 'brightness(3)' }], { duration: 420, fill: 'forwards' }));
  later(at + 680, () => {
    foe.remove(); on.burst();
    live.splice(0).forEach((a) => a.cancel());
    spray(170, 1150); spray(14, 700, { glyph: '💥', size: 44 });
    for (const side of [0, 1]) for (let k = 0; k < 60; k++) bits.push(scrap(side ? w + 10 : -10, h * rand(0.5, 0.85), (side ? -1 : 1) * rand(120, 900), -rand(500, 1450)));
    for (const i of cells) move(digitOf(els[i]), [{ opacity: 0, transform: 'scale(.2)' }, { opacity: 1, transform: 'scale(1.3)', offset: 0.6 }, { opacity: 1, transform: 'none' }], { duration: 520, delay: Math.hypot((i % 9) - 4, ((i / 9) | 0) - 4) * 60, fill: 'backwards', easing: 'ease-out' });
  });
  let shown = false;
  const tidy = () => { removeEventListener('click', skip, true); timers.forEach(clearTimeout); live.splice(0).forEach((a) => a.cancel()); foe.remove(); };
  const result = () => { if (shown) return; shown = true; tidy(); on.ready(); show.play(true); };
  later(at + 1950, result);
  const began = performance.now(), skip = () => performance.now() - began > 500 && later(0, result);
  addEventListener('click', skip, true);
  stopShow = () => { tidy(); show.end(); stopShow = null; };
}

/**
 * Confetti that keeps falling behind a daily's result for as long as it's open,
 * with a small pop every so often that counts round from 1 to 9 again. It's
 * faint enough to read over, and stops when the sheet's contents go.
 */
export function rain(sheet) {
  const css = getComputedStyle(sheet), pad = (side) => parseFloat(css[`padding${side}`]);
  const s = stage(0, 0), { el, bits } = s;
  const fit = () => {
    const w = sheet.clientWidth, h = sheet.clientHeight;
    if (!w || (w === s.width && h === s.height)) return;
    s.resize(w, h);
    // Sticks to the top of the sheet, taking up no room, however it's scrolled.
    el.style.cssText = `top:${-pad('Top')}px;width:${w}px;height:${h}px;margin:${-pad('Top')}px ${-pad('Right')}px ${pad('Top') - h}px ${-pad('Left')}px`;
  };
  el.className = 'rain';
  fit();
  sheet.prepend(el);
  const watch = new ResizeObserver(() => (el.isConnected ? fit() : watch.disconnect()));
  watch.observe(sheet);
  let drip = 0, beat = 1.6, d = 0;
  s.alpha = 0.6;
  s.each = (dt) => {
    if ((drip -= dt) < 0 && bits.length < 90) {
      drip = 0.11;
      const b = { ...scrap(rand(0, s.width), -16, rand(-30, 30), 80), sink: rand(70, 150) };
      bits.push(Math.random() < 0.18 ? { ...b, digit: 1 + ((Math.random() * 9) | 0), size: rand(16, 28), spin: rand(-1.5, 1.5), turn: rand(-0.5, 0.5) } : b);
    }
    if ((beat -= dt) < 0) {
      beat = 2.2; d = (d % 9) + 1;
      const x = s.width * rand(0.12, 0.88), y = s.height * rand(0.08, 0.6);
      for (let k = 0; k < 16; k++) { const a = rand(0, Math.PI * 2), v = rand(60, 260); bits.push({ ...scrap(x, y, Math.cos(a) * v, Math.sin(a) * v - 90, d), size: rand(5, 10), sink: 130, life: rand(1, 1.8) }); }
      bits.push({ x, y, vx: rand(-20, 20), vy: -190, turn: 0, spin: rand(-1, 1), digit: d, size: 34, drag: 1, sink: 120, flip: 0, life: 1.7 });
    }
  };
  s.play();
}

/** One piece of confetti, in digit `d`'s colour or any. `sink` is how fast it ends up falling. */
const scrap = (x, y, vx, vy, d) => ({ x, y, vx, vy, turn: rand(0, 6), spin: rand(-6, 6), flip: rand(0, 6), size: rand(7, 14), long: rand(0.5, 1.1), round: Math.random() < 0.3, ...(glyphs && Math.random() < 0.45 ? { glyph: glyphs[(Math.random() * glyphs.length) | 0], size: rand(16, 28) } : {}), fill: shade(d || (Math.random() * 9) | 0), drag: rand(0.6, 1.5), sink: 260 });

/** A see-through layer over the whole app. */
function overlay() {
  const s = stage(innerWidth, innerHeight);
  s.el.className = 'show';
  document.body.append(s.el);
  return s;
}
/** A canvas, and whatever's flying about on it. */
function stage(width, height) {
  const el = document.createElement('canvas'), x = el.getContext('2d'), dpr = Math.min(2, devicePixelRatio || 1), bits = [], stamps = {};
  el.setAttribute('aria-hidden', 'true');
  // Drawing each number once and copying it is far quicker than drawing text.
  const stamp = (d, glyph) => {
    const k = glyph || sym(d);
    if (stamps[k]) return stamps[k];
    const c = document.createElement('canvas'), s = (c.width = c.height = 96), y = c.getContext('2d');
    y.font = `750 ${s * (glyph || symbols === 'emoji' ? 0.72 : 0.86)}px 'Atkinson Next', system-ui, sans-serif`; y.textAlign = 'center'; y.textBaseline = 'middle'; y.fillStyle = shade(d || 0);
    y.fillText(k, s / 2, s * 0.54);
    return (stamps[k] = c);
  };
  let last = 0, frame = 0, over = false;
  const s = {
    el, bits, width, height, alpha: 1, each: null,
    resize(w, h) { s.width = w; s.height = h; el.width = w * dpr; el.height = h * dpr; },
    end() { cancelAnimationFrame(frame); frame = 0; el.remove(); },
    play(final) { over ||= !!final; if (!frame) { last = 0; frame = requestAnimationFrame(draw); } },
  };
  const draw = (now) => {
    frame = 0;
    if (!el.isConnected) return;
    const dt = Math.min(0.033, (now - (last || now)) / 1000);
    last = now;
    s.each?.(dt);
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, el.width, el.height);
    for (let k = bits.length; k--;) {
      const b = bits[k];
      b.vy += (b.sink ? 1150 : 1500) * dt;
      if (b.sink) { b.vx -= b.vx * b.drag * dt; if (b.vy > b.sink) b.vy -= (b.vy - b.sink) * Math.min(1, 5 * dt) + 1150 * dt; b.flip += 9 * dt; }
      b.x += b.vx * dt; b.y += b.vy * dt; b.turn += b.spin * dt;
      if (b.life) b.life = Math.max(1e-6, b.life - dt);
      if (b.y > s.height + 60 || b.life < 0.01) { bits.splice(k, 1); continue; }
      x.globalAlpha = s.alpha * (b.life ? Math.min(1, b.life / 0.35) : 1);
      x.setTransform(dpr, 0, 0, dpr, b.x * dpr, b.y * dpr); x.rotate(b.turn);
      if (b.digit || b.glyph) x.drawImage(stamp(b.digit, b.glyph), -b.size / 2, -b.size / 2, b.size, b.size);
      else {
        x.fillStyle = b.fill;
        if (b.round) { x.beginPath(); x.arc(0, 0, b.size * 0.4, 0, 7); x.fill(); } else { x.scale(1, Math.cos(b.flip)); x.fillRect(-b.size / 2, (-b.size * b.long) / 2, b.size, b.size * b.long); }
      }
    }
    if (bits.length || s.each) frame = requestAnimationFrame(draw); else if (over) s.end();
  };
  s.resize(width, height);
  return s;
}

/** Runs a time up from nothing. */
export function countUp(el, to, fmt) {
  const start = performance.now(), ms = 900;
  const tick = (now) => { const k = Math.min(1, (now - start) / ms); el.textContent = fmt(to * (1 - (1 - k) ** 3)); if (k < 1 && el.isConnected) requestAnimationFrame(tick); else el.textContent = fmt(to); };
  tick(start);
}
