// Everything that moves for the joy of it. Nothing in here changes a game, and
// app.js only calls it when animations are switched on.

/** Nine colours round the wheel, one for each digit. */
const shade = (k) => `oklch(70% .19 ${(k * 40 + 258) % 360})`;
const rand = (a, b) => a + Math.random() * (b - a);
const digitOf = (el) => el?.querySelector('b');

/** A number settling into its cell. */
export const land = (el) => digitOf(el)?.animate([{ transform: 'scale(.35)', opacity: 0.2 }, { transform: 'scale(1.16)', opacity: 1, offset: 0.6 }, { transform: 'none' }], { duration: 230, easing: 'ease-out' });

/** Washes over a finished row, column, box or cage, spreading out from `from`. */
export function ripple(els, cells, from, far, grand) {
  for (const i of cells) {
    const d = far(i, from);
    els[i]?.animate([{}, { transform: 'scale(1.16)', backgroundColor: grand ? shade(d) : 'var(--wash)', offset: 0.35 }, {}], { duration: 420, delay: d * 38, easing: 'ease-out' });
  }
}

/** All nine of a number are in, so they hop. */
export const hop = (els, cells) => cells.forEach((i, k) => digitOf(els[i])?.animate([{ transform: 'none' }, { transform: 'translateY(-28%) rotate(-7deg)', offset: 0.35 }, { transform: 'translateY(6%)', offset: 0.75 }, { transform: 'none' }], { duration: 380, delay: 200 + k * 35, easing: 'ease-out' }));

/**
 * Sets out a new puzzle. A daily drops its numbers in one at a time, all the 1s,
 * then the 2s and so on. Anything else fades in across the board.
 * Returns how long it takes, in milliseconds.
 */
export function deal(board, els, cells, vals, grand) {
  const given = cells.filter((i) => vals[i]), cages = [...board.querySelectorAll('.cage, .sum')];
  if (!grand) {
    for (const i of given) digitOf(els[i])?.animate([{ transform: 'scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, delay: (((i / 9) | 0) + (i % 9)) * 20, easing: 'ease-out', fill: 'backwards' });
    cages.forEach((c) => c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, fill: 'backwards' }));
    return 560;
  }
  board.parentNode.animate([{ transform: 'scale(.9)', opacity: 0 }, { transform: 'scale(1.015)', opacity: 1, offset: 0.7 }, { transform: 'none' }], { duration: 420, easing: 'ease-out' });
  // Killer starts nearly empty, so there the cages are what's set out.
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

/** The end of an ordinary game: one wave from the last number placed. */
export function wave(els, cells, from, far) {
  for (const i of cells) {
    const d = far(i, from);
    els[i]?.animate([{}, { transform: 'scale(1.18)', backgroundColor: 'var(--wash)', offset: 0.4 }, {}], { duration: 420, delay: d * 60, easing: 'ease-out' });
  }
}

let stopShow = null;
export const stop = () => stopShow?.();

/**
 * The end of a daily. Colour rolls out from the last number, the board draws
 * breath, and every number bursts off it. `ready` is called when it's time to
 * show the result, or as soon as the player taps.
 */
export function celebrate(board, els, cells, vals, from, far, ready) {
  stop();
  const wrap = board.parentNode, burstAt = 1080, resultAt = 2350, timers = [];
  for (const i of cells) {
    const d = far(i, from);
    for (let ring = 0; ring < 2; ring++) els[i].animate([{}, { transform: `scale(${ring ? 1.08 : 1.2})`, backgroundColor: shade(d * 0.8 + ring * 4), offset: 0.35 }, {}], { duration: 460, delay: d * 48 + ring * 230, easing: 'ease-out' });
    // The numbers leave with the burst, then come back in a wave.
    const away = 340 + d * 35, ms = away + 440;
    digitOf(els[i]).animate([{ opacity: 0, transform: 'scale(.2)' }, { opacity: 0, transform: 'scale(.2)', offset: away / ms }, { opacity: 1, transform: 'scale(1.2)', color: shade(vals[i]), offset: (away + 280) / ms }, { opacity: 1, transform: 'none' }], { duration: ms, delay: burstAt });
  }
  wrap.animate([{ transform: 'none' }, { transform: 'scale(.93) rotate(-.6deg)', offset: 0.42, easing: 'ease-in' }, { transform: 'scale(1.06) rotate(.5deg)', offset: 0.6, easing: 'ease-out' }, { transform: 'scale(.99)', offset: 0.82 }, { transform: 'none' }], { duration: 1000, delay: burstAt - 430, easing: 'ease-in-out' });

  const show = canvas(), { width: w, height: h, bits } = show, size = els[cells[0]].getBoundingClientRect().width;
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));
  later(burstAt, () => {
    const box = board.getBoundingClientRect(), mx = box.x + box.width / 2, my = box.y + box.height / 2;
    show.play();
    for (const i of cells) {
      const r = els[i].getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      bits.push({ x, y, vx: (x - mx) * rand(1.4, 3.2) + rand(-90, 90), vy: (y - my) * 1.6 - rand(420, 980), turn: rand(-0.3, 0.3), spin: rand(-7, 7), digit: vals[i], size: size * rand(0.7, 1.15) });
    }
    for (let k = 0; k < 90; k++) { const a = rand(0, Math.PI * 2), v = rand(200, 900); bits.push(scrap(mx, my, Math.cos(a) * v, Math.sin(a) * v - 350)); }
  });
  let shown = false;
  const result = () => {
    if (shown) return;
    shown = true;
    removeEventListener('click', skip, true);
    ready();
    // One more from each side, over the top of the result.
    show.play(true);
    for (const side of [0, 1]) for (let k = 0; k < 55; k++) bits.push(scrap(side ? w + 10 : -10, h * rand(0.55, 0.8), (side ? -1 : 1) * rand(120, 820), -rand(500, 1350)));
  };
  later(resultAt, result);
  // The tap that placed the last number doesn't count, and a skip waits for its
  // own tap to finish so that it can't land on the result.
  const began = performance.now(), skip = () => performance.now() - began > 500 && later(0, result);
  addEventListener('click', skip, true);
  stopShow = () => { timers.forEach(clearTimeout); removeEventListener('click', skip, true); show.end(); stopShow = null; };
}
const scrap = (x, y, vx, vy) => ({ x, y, vx, vy, turn: rand(0, 6), spin: rand(-6, 6), flip: rand(0, 6), size: rand(7, 14), long: rand(0.5, 1.1), round: Math.random() < 0.3, fill: shade((Math.random() * 9) | 0), drag: rand(0.6, 1.5) });

/** A see-through layer over everything, for whatever's flying about. */
function canvas() {
  const el = document.createElement('canvas'), x = el.getContext('2d'), dpr = Math.min(2, devicePixelRatio || 1), width = innerWidth, height = innerHeight, bits = [], stamps = {};
  el.className = 'show'; el.width = width * dpr; el.height = height * dpr; el.setAttribute('aria-hidden', 'true');
  document.body.append(el);
  // Drawing each number once and copying it is far quicker than drawing text.
  const stamp = (d) => {
    if (stamps[d]) return stamps[d];
    const c = document.createElement('canvas'), s = (c.width = c.height = 96), y = c.getContext('2d');
    y.font = `750 ${s * 0.86}px 'Atkinson Next', system-ui, sans-serif`; y.textAlign = 'center'; y.textBaseline = 'middle'; y.fillStyle = shade(d);
    y.fillText(d, s / 2, s * 0.54);
    return (stamps[d] = c);
  };
  let last = 0, frame = 0, over = false;
  const end = () => { cancelAnimationFrame(frame); frame = 0; el.remove(); };
  const draw = (now) => {
    const dt = Math.min(0.033, (now - (last || now)) / 1000);
    last = now;
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, el.width, el.height);
    for (let k = bits.length; k--;) {
      const b = bits[k];
      b.vy += (b.digit ? 1500 : 1150) * dt;
      if (b.drag) { b.vx -= b.vx * b.drag * dt; if (b.vy > 260) b.vy -= (b.vy - 260) * 4 * dt; b.flip += 9 * dt; }
      b.x += b.vx * dt; b.y += b.vy * dt; b.turn += b.spin * dt;
      if (b.y > height + 60) { bits.splice(k, 1); continue; }
      x.setTransform(dpr, 0, 0, dpr, b.x * dpr, b.y * dpr); x.rotate(b.turn);
      if (b.digit) x.drawImage(stamp(b.digit), -b.size / 2, -b.size / 2, b.size, b.size);
      else {
        x.fillStyle = b.fill;
        if (b.round) { x.beginPath(); x.arc(0, 0, b.size * 0.4, 0, 7); x.fill(); } else { x.scale(1, Math.cos(b.flip)); x.fillRect(-b.size / 2, (-b.size * b.long) / 2, b.size, b.size * b.long); }
      }
    }
    frame = bits.length ? requestAnimationFrame(draw) : 0;
    if (!frame && over) end();
  };
  return { width, height, bits, end, play: (final) => { over ||= !!final; if (!frame) { last = 0; frame = requestAnimationFrame(draw); } } };
}

/** Runs a time up from nothing. */
export function countUp(el, to, fmt) {
  const start = performance.now(), ms = 900;
  const tick = (now) => { const k = Math.min(1, (now - start) / ms); el.textContent = fmt(to * (1 - (1 - k) ** 3)); if (k < 1 && el.isConnected) requestAnimationFrame(tick); else el.textContent = fmt(to); };
  tick(start);
}
