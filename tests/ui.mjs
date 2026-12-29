// End-to-end check in a phone-sized browser: node tests/ui.mjs [screenshot dir]
// Each group has its own browser context, so they run side by side.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = new URL('../', import.meta.url).pathname, shots = process.argv[2];
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
const server = createServer(async (q, r) => {
  const p = decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html');
  try { const b = await readFile(root + p); r.writeHead(200, { 'content-type': types[p.split('.').pop()] || 'text/plain' }); r.end(b); } catch { r.writeHead(404); r.end(); }
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch();
async function run(group, fn) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined });
  if (group !== 'install') await ctx.addInitScript(() => { try { localStorage['9x9:installAsked'] ??= Date.now(); } catch {} }); // about:blank has no storage
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const shot = (n) => shots && page.screenshot({ path: `${shots}/${n}.png` });
  const cell = (i) => page.locator('.cell').nth(i);
  const key = (d) => page.locator('.key').nth(d - 1);
  const act = (a) => page.locator(`[data-act="${a}"]:visible`).first();
  const game = () => page.evaluate(() => JSON.parse(localStorage['9x9:games'])[0]);
  /** An ordinary game. The first of its kind each day is the daily, so leave that and go again. */
  /** Home, Play now, then a type, which leaves the difficulties on show. */
  const pick = async (v = 'classic') => { await page.locator('#tabs [data-v=home]').tap(); await act('play').tap(); await page.locator(`[data-act=type][data-v=${v}]`).tap(); await page.locator('[data-act=newGame]').first().waitFor(); };
  const start = async (d, v) => { for (;;) { await pick(v); await page.locator(`[data-act=newGame][data-d=${d}]`).tap(); await page.locator('#board').waitFor(); const g = await game(); if (g.kind === 'normal') return g; await act('leave').tap(); } };
  const daily = async (d = 'medium', v = '') => { await page.locator('#tabs [data-v=daily]').tap(); if (v) await page.locator(`[data-act=variant][data-v=${v}]`).tap(); await page.locator(`[data-act=playDaily][data-d=${d}]`).tap(); await page.locator('#board').waitFor(); return game(); };
  const at = (i) => page.locator(`.cell[data-i="${i}"]`);
  const fill = async (g, stop = 0) => { for (const i of empties(g).slice(0, stop || 81)) { if (await page.locator('.result').count()) break; if (await at(i).locator('b').count()) continue; await at(i).click(); await page.keyboard.press(g.solution[i]); } };
  const step = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e) { await shot(`failure-${group}`); console.log('FAIL', name); throw e; } };
  // Links ask an iPhone's browser where to play. Only one group is about that.
  const goto = page.goto.bind(page);
  if (group !== 'handoff') page.goto = async (to) => { await goto(to); if (/#(p|daily|boss)(=|$)/.test(to)) await page.locator('#play-here').tap(); };
  await goto(url);
  await fn({ pick, page, ctx, shot, cell, key, act, game, step, start, daily, at, fill });
  assert.deepEqual(errors, [], group);
  await ctx.close();
}
const empties = (g) => [...g.given].map((c, i) => (c === '0' ? i : -1)).filter((i) => i >= 0);

const groups = {
  play: async ({ pick, page, ctx, shot, cell, key, act, game, step }) => {
    await step('home is just the one button, and the rest is two steps in, with no text boxes', async () => {
      const seen = () => page.locator('#app button:visible').evaluateAll((b) => b.map((x) => x.dataset.act)), none = async () => assert.equal(await page.locator('input, textarea, [contenteditable]').count(), 0);
      assert.deepEqual(await seen(), ['about', 'settings', 'play', 'tour', 'install']); await none(); await shot('home'); await act('play').tap(); assert.equal(await page.locator('[data-act=type]').count(), 9); await none(); await shot('choose');
      for (const w of [320, 390]) { await page.setViewportSize({ width: w, height: 664 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); }
      await page.locator('[data-act=type][data-v=classic]').tap(); assert.equal(await page.locator('[data-act=newGame]').count(), 7); await none(); await shot('level'); await page.goBack(); await page.locator('[data-act=type]').first().waitFor(); await page.goBack(); await act('play').waitFor(); });
    await pick(); await page.locator('[data-act=newGame][data-d=hard]').click(); await page.locator('#board').waitFor();
    let g = await game(), e = empties(g);
    await step('nothing overflows the screen', async () => {
      for (const s of [[320, 568], [375, 667], [390, 844], [844, 390], [820, 1180], [1280, 800]]) {
        await page.setViewportSize({ width: s[0], height: s[1] });
        const bad = await page.evaluate(() => { const out = []; for (const el of document.querySelectorAll('.cell, .key, .tool, .bar button')) { const r = el.getBoundingClientRect(); if (r.width && (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)) out.push(el.className + JSON.stringify(r)); }
          const b = document.querySelector('.board').getBoundingClientRect(), c = document.querySelector('.tools').getBoundingClientRect(); if (innerWidth <= innerHeight && c.top < b.bottom) out.push('tools overlap board'); return out; });
        assert.deepEqual(bad, [], s.join('x')); await shot(`size-${s.join('x')}`);
      }
      await page.setViewportSize({ width: 390, height: 664 });
    });
    await step('a right number goes in', async () => { await cell(e[0]).tap(); await key(+g.solution[e[0]]).tap(); assert.equal((await game()).values[e[0]], +g.solution[e[0]]); });
    await step('a wrong number is flagged and counted', async () => { await cell(e[1]).tap(); await key((+g.solution[e[1]] % 9) + 1).tap(); assert.match(await cell(e[1]).getAttribute('class'), /bad/); assert.equal((await game()).mistakes, 1); await shot('error'); });
    await step('undo and redo', async () => { await act('undo').tap(); assert.equal((await game()).values[e[1]], 0); await act('redo').tap(); assert.notEqual((await game()).values[e[1]], 0); await act('undo').tap(); });
    await step('notes', async () => { await act('notes').tap(); await cell(e[1]).tap(); await key(3).tap(); await key(7).tap(); assert.equal((await game()).notes[e[1]], (1 << 2) | (1 << 6)); await act('erase').tap(); assert.equal((await game()).notes[e[1]], 0); });
    await step('dragging selects several cells for notes', async () => {
      const boxes = await Promise.all([0, 1, 2].map((i) => cell(i).boundingBox()));
      await page.mouse.move(boxes[0].x + 9, boxes[0].y + 9); await page.mouse.down(); for (const b of boxes) await page.mouse.move(b.x + 9, b.y + 9, { steps: 3 }); await page.mouse.up();
      assert.equal(await page.locator('.cell.sel').count(), 3); await key(5).tap(); const x = await game(); assert.ok([0, 1, 2].every((i) => x.values[i] || x.notes[i] & 16)); await act('undo').tap(); await act('notes').tap();
    });
  },
  possibles: async ({ pick, page, ctx, shot, cell, key, act, game, step }) => {
    await pick(); await page.locator('[data-act=newGame][data-d=hard]').click(); await page.locator('#board').waitFor();
    const g = await game(), e = empties(g);
    await step('possibles show for the selected cell only', async () => {
      await cell(e[2]).tap(); await act('poss').tap(); await shot('possibles-one');
      assert.equal(await page.locator('.cell i').count(), await cell(e[2]).locator('i').count()); assert.ok(await cell(e[2]).locator('i').count());
      await cell(e[5]).tap(); assert.equal(await cell(e[2]).locator('i').count(), 0); assert.ok(await cell(e[5]).locator('i').count());
      const d = +(await cell(e[5]).locator('i').first().textContent()); await act('notes').tap(); await key(d).tap(); assert.equal(await cell(e[5]).locator('i.own').count(), 1); await cell(e[2]).tap(); assert.equal(await cell(e[5]).locator('i').count(), 1); await act('undo').tap(); await act('notes').tap();
    });
    await step('possibles can show everywhere and be crossed off', async () => {
      await act('menu').tap(); await act('possAll').tap(); const n = await page.locator('.cell i').count(); assert.ok(n > 80); await shot('possibles');
      await act('notes').tap(); await cell(e[2]).tap(); const d = +(await cell(e[2]).locator('i').first().textContent()); await key(d).tap(); assert.equal(await page.locator('.cell i').count(), n - 1); await key(d).tap(); assert.equal(await page.locator('.cell i').count(), n); await act('notes').tap();
    });
    await step('it’s always a square, then a number, and the number never sticks', async () => {
      const d = +g.solution[e[3]], was = async () => (await game()).values.join(), before = await was(), look = (k) => key(k).evaluate((b) => getComputedStyle(b).backgroundColor), plain = await look(d);
      const hold = async () => { const b = await key(d).boundingBox(); await page.mouse.move(b.x + 9, b.y + 9); await page.mouse.down(); await page.waitForTimeout(600); await page.mouse.up(); await page.mouse.move(1, 1); };
      await act('leave').tap(); await page.locator('.continue').tap(); await page.locator('#board').waitFor(); await page.waitForTimeout(400);
      await key(d).tap(); await page.locator('#toast.on', { hasText: 'Tap a square first' }).waitFor(); await hold(); await cell(e[3]).tap(); await cell(e[4]).tap(); assert.equal(await was(), before, 'a number on its own does nothing');
      await cell(e[3]).tap(); await hold(); assert.equal((await game()).values[e[3]], d); assert.equal(await look(d), plain); const now = await was(); for (const i of [4, 5, 6]) await cell(e[i]).tap(); assert.equal(await was(), now, 'tapping about writes nothing'); });
    await step('colours', async () => { await cell(e[4]).tap(); await act('colour').tap(); await key(4).tap(); assert.equal((await game()).colors[e[4]], 4); await shot('colour'); await act('colour').tap(); });
    await step('pause hides the board', async () => { await page.locator('#clock').tap(); assert.ok(await page.locator('#cover').isVisible()); await shot('paused'); await page.locator('#cover').tap(); });
    await step('hint clears wrong numbers first', async () => { await cell(e[1]).tap(); await key((+g.solution[e[1]] % 9) + 1).tap(); await act('erase').tap(); await key((+g.solution[e[1]] % 9) + 1).tap(); await cell(e[6]).tap(); await act('hint').tap(); assert.match(await page.locator('#hintbox').textContent(), /wrong/); await act('hintApply').tap(); assert.equal((await game()).values[e[1]], 0); });
  },
  finish: async ({ pick, page, ctx, shot, cell, key, act, game, step }) => {
    await pick(); await page.locator('[data-act=newGame][data-d=hard]').click(); await page.locator('#board').waitFor();
    await step('possibles start on one cell', async () => { assert.equal((await game()).possAll, false); });
    await step('hints alone finish the puzzle', async () => {
      let pic = new Set();
      for (let k = 0; k < 300 && !(await page.locator('.result').count()); k++) {
        if (!(await page.locator('#hintbox').isVisible())) { const t = page.locator('[data-act=hint]:visible'); if (!(await t.count())) break; if ((await page.evaluate(() => { const g = document.querySelectorAll('.cell b').length; return g; })) === 81) { await page.waitForTimeout(300); continue; } await t.tap(); }
        const name = await page.locator('#hintbox h2').textContent();
        if (k === 0) await shot('hint1');
        if (await act('hintMore').count()) await act('hintMore').tap();
        if (!pic.has(name)) { pic.add(name); await shot(`hint-${name.replace(/\W/g, '')}`); }
        await act('hintApply').tap();
      }
      await page.locator('.result').waitFor(); await page.waitForTimeout(400); await shot('result');
      assert.equal(await page.evaluate(() => JSON.parse(localStorage['9x9:records']).length), 1);
    });
    await step('replaying a solved puzzle stays out of the stats', async () => { assert.equal(await page.evaluate(() => JSON.parse(localStorage['9x9:games'] || '[]').length), 0); await page.keyboard.press('Escape'); await act('menu').tap(); await act('askRestart').tap(); await page.locator('#yes').tap(); await page.locator('#board').waitFor(); const x = await game(); assert.equal(x.replay, true); assert.ok(x.values.includes(0)); });
    await step('done goes home, result is kept', async () => { await act('leave').tap(); await act('play').waitFor(); await page.locator('[data-v=stats]').tap(); assert.match(await page.locator('.figures dd').first().textContent(), /^1$/); await shot('stats'); });
  },
  daily: async ({ pick, page, daily, ctx, shot, cell, key, act, game, step }) => {
    await step('daily starts and resumes after a reload', async () => { await page.locator('#tabs [data-v=daily]').tap(); await act('playDaily').tap(); await page.locator('#board').waitFor(); const id = (await game()).id; await page.reload(); await page.locator('.continue').tap(); assert.equal((await game()).id, id); await act('leave').tap(); await page.locator('#tabs [data-v=daily]').tap(); await shot('daily'); });
    await step('back gesture steps back inside the app', async () => { await daily(); assert.equal((await game()).diff, 'medium'); await page.goBack(); await act('playDaily').waitFor(); });
  },
  practice: async ({ pick, page, ctx, shot, cell, key, act, game, step }) => {
    await step('practice', async () => { await page.locator('#tabs [data-v=learn]').tap(); await shot('learn'); await page.locator('[data-act=practise][data-k=chain]').tap(); await page.locator('#board').waitFor({ timeout: 30000 }); await act('hint').tap(); await act('hintMore').tap(); assert.match(await page.locator('#hintbox h2').textContent(), /chain/i); while (await act('sceneNext').count()) await act('sceneNext').tap(); await page.waitForTimeout(700); await shot('chain'); await act('hintClose').tap(); await act('leave').tap(); });
  },
  create: async ({ pick, page, ctx, shot, cell, key, act, game, step }) => {
    await step('typing in a puzzle', async () => {
      await page.locator('#tabs [data-v=home]').tap(); await act('play').tap(); await act('create').tap();
      for (const c of '530070000600195000098000060800060003400803001700020006060000280000419005000080079') await (c === '0' ? act('erase') : key(+c)).tap();
      await shot('create'); await act('draftPlay').tap(); assert.equal((await game()).kind, 'custom'); await act('leave').tap(); });
    await step('shared links open', async () => { await page.goto(`${url}#p=530070000600195000098000060800060003400803001700020006060000280000419005000080079&v=classic`); await page.locator('#board').waitFor(); await act('leave').tap(); });
  },
  settings: async ({ pick, page, ctx, shot, cell, key, act, game, step }) => {
    await step('variants', async () => { for (const v of ['diagonal', 'hyper']) { await pick(v); await page.locator('[data-act=newGame][data-d=medium]').tap(); await page.locator('#board').waitFor(); await page.locator('.cell:not(.given)').first().tap(); await shot(v); await act('leave').tap(); } });
    await step('tapping 9×9 shows the version and what’s new', async () => { const { RELEASE } = await import('../js/version.js'); const b = await act('about').boundingBox(); assert.ok(b.width >= 44 && b.height >= 44); await act('about').tap(); assert.equal(await page.locator('.version strong').textContent(), `Version ${RELEASE.n}`); assert.match(await page.locator('.version span').textContent(), /2\d{3}/); assert.equal(await page.locator('.news li').count(), RELEASE.news.length); await page.locator('#version', { hasText: 'latest version' }).waitFor(); await shot('version'); await act('closeSheet').tap(); await page.locator('#tabs [data-v=stats]').tap(); assert.equal(await page.locator('[data-act=about]').count(), 0); await page.locator('#tabs [data-v=home]').tap(); });
    await step('it also says whether this is the app or a web page, and if it works offline', async () => {
      const mode = () => page.locator('#mode').innerText(), open = async () => { await act('about').tap(); await page.locator('#mode li').nth(1).waitFor(); };
      await open(); await page.locator('#mode', { hasText: 'Works offline for now' }).waitFor(); assert.match(await mode(), /^Web page/); assert.equal(await page.locator('#mode .ok').count(), 1); await shot('mode-web'); await page.locator('#sheet [data-act=install]').tap(); await page.locator('#sheet[data-kind=install]').waitFor(); await act('closeSheet').tap();
      await page.evaluate(async () => { for (const k of await caches.keys()) await caches.delete(k); }); await open(); assert.match(await mode(), /Not ready for offline yet/); await act('closeSheet').tap();
      await page.evaluate(() => Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })); await open(); assert.match(await mode(), /^Installed app/); assert.equal(await page.locator('#sheet [data-act=install]').count(), 0); await act('closeSheet').tap();
      await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.unregister())); await page.reload(); await page.evaluate(() => Object.defineProperty(navigator, 'standalone', { value: true, configurable: true }));
      await open(); await page.locator('#mode', { hasText: /Works offline(?! for now)/ }).waitFor(); assert.equal(await page.locator('#mode .ok').count(), 2); await shot('mode-app'); await act('closeSheet').tap(); await page.reload();
    });
    await step('sounds are on until they’re turned off', async () => {
      await page.addInitScript(() => { window.notes = 0; const start = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (...a) { window.notes++; return start.apply(this, a); }; });
      const place = async () => { await page.locator('.continue').tap(); const g = await game(), i = g.values.findIndex((v) => !v); await page.locator(`.cell[data-i="${i}"]`).tap(); await page.locator(`.key[data-d="${g.solution[i]}"]`).tap(); const n = await page.evaluate(() => window.notes); await act('leave').tap(); return n; };
      await page.evaluate(() => { localStorage['9x9:settings'] = JSON.stringify({ sound: false }); }); await page.reload(); assert.ok(await place() > 0, 'on, even with the old setting saved as off');
      await act('settings').tap(); await page.locator('[data-k=sounds]').tap(); await act('closeSheet').tap(); await page.reload(); assert.equal(await place(), 0, 'off, and stays off');
      await page.evaluate(() => { localStorage.removeItem('9x9:settings'); }); await page.reload();
    });
    await step('settings and themes', async () => { await act('settings').tap(); await shot('settings'); for (const t of ['paper', 'night', 'black']) { await page.locator(`[data-k=theme][data-v=${t}]`).tap(); assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), t); } await page.locator('[data-k=theme][data-v=night]').tap(); await page.locator('[data-k=keys][data-v=grid]').tap(); await page.locator('[data-k=errors][data-v=rules]').tap(); await act('closeSheet').tap(); await shot('home-night'); await page.locator('.continue').tap(); await act('poss').tap(); await page.locator('.cell:not(.given)').nth(5).tap(); await shot('night-grid'); });
  },
  install: async ({ pick, page, act, shot, step }) => {
    await step('a browser tab explains how to install', async () => { await page.locator('#sheet[data-kind=install]').waitFor(); assert.match(await page.locator('#sheet').textContent(), /Add to Home Screen/); await page.waitForTimeout(300); await shot('install'); await act('closeSheet').tap(); await page.reload(); await page.waitForTimeout(1900); assert.equal(await page.locator('#sheet:visible').count(), 0); assert.ok(await page.locator('.text-btn[data-act=install]').isVisible()); });
  },
  share: async ({ pick, page, daily, act, cell, key, game, shot, step }) => {
    await step('a finished daily shares as emoji', async () => {
      await page.evaluate(() => { navigator.share = async (x) => { window.shared = x; }; });
      await daily('medium');
      const g = await game(), e = empties(g);
      await cell(e[0]).tap(); await key((+g.solution[e[0]] % 9) + 1).tap(); // slip in the first cell's box
      await cell(e[1]).tap(); await act('hint').tap(); await act('hintApply').tap();
      for (const i of e) { if (await page.locator('.result').count()) break; await cell(i).click(); await page.keyboard.press(g.solution[i]); }
      await page.locator('.result').waitFor(); await page.waitForTimeout(400); await shot('share');
      await act('shareResult').tap();
      const { text } = await page.evaluate(() => window.shared); console.log(text.replace(/^/gm, '     | '));
      const rows = text.split('\n').filter((l) => /^[🟩🟨🟥]{3}$/u.test(l)); assert.equal(rows.length, 3);
      assert.equal([...rows.join('')].filter((c) => c === '🟥').length, 1); assert.match(text, /❌ 1 {2}💡 1/); assert.match(text, /#daily=\d{4}-\d\d-\d\d\.medium$/); assert.ok(!text.includes(g.given));
      await act('moreDaily').tap(); await act('shareDay').tap(); assert.equal((await page.evaluate(() => window.shared)).text, text);
      await page.locator('#tabs [data-v=stats]').tap(); await act('shareRecord').tap(); assert.equal((await page.evaluate(() => window.shared)).text, text, 'the same from Stats');
      const [a, b] = await Promise.all(['replay', 'shareRecord'].map((x) => page.locator(`.recent [data-act=${x}]`).first().boundingBox())); assert.ok(a.x + a.width <= b.x + 0.5 && a.width >= 40 && b.width >= 40, 'room for a thumb'); await page.locator('.recent').scrollIntoViewIfNeeded(); await shot('stats-share');
      // Games from before grids were kept: rebuilt from the replay if there is one, left out if not.
      const from = async (r) => { await page.evaluate((x) => { localStorage['9x9:records'] = JSON.stringify([x]); }, r); await page.reload(); await page.locator('#tabs [data-v=stats]').tap(); await page.evaluate(() => { navigator.share = async (x) => { window.shared = x; }; }); await act('shareRecord').tap(); return (await page.evaluate(() => window.shared)).text; };
      const old = { d: 'medium', v: 'classic', t: 300, m: 1, h: 1, at: Date.now() };
      assert.deepEqual((await from({ ...old, id: g.id })).split('\n').filter((l) => /^[🟩🟨🟥]{3}$/u.test(l)), rows); assert.doesNotMatch(await from({ ...old, id: 'gone' }), /🟩|undefined|Can you/);
    });
  },
  blue: async ({ pick, page, daily, act, at, key, game, start, fill, shot, step }) => {
    const box = (i) => 3 * Math.floor(i / 27) + Math.floor((i % 9) / 3);
    const finish = async (g) => { await page.evaluate(() => { navigator.share = async (x) => { window.shared = x; }; }); await fill(g); await page.locator('.result').waitFor(); await act('shareResult').tap(); const { text } = await page.evaluate(() => window.shared), grid = text.split('\n').filter((l) => /^[🟩🟦🟨🟥]{3}$/u.test(l)).join('\n'); assert.equal(await page.locator('.emoji').textContent(), grid); return { text, grid: [...grid.replace(/\n/g, '')] }; };
    await step('possibles in one cell turn only its box blue', async () => {
      const g = await start('medium'), i = empties(g).find((x) => box(x) === 4) ?? empties(g)[0]; await at(i).tap(); await act('poss').tap(); await act('poss').tap(); await page.reload(); await page.locator('.continue').tap();
      const { text, grid } = await finish(g); assert.deepEqual(grid, Array.from({ length: 9 }, (_, b) => (b === box(i) ? '🟦' : '🟩'))); assert.match(text, /🟦 Possibles, no mistakes, no hints/); assert.doesNotMatch(text, /✨/); assert.match(await page.locator('.result').textContent(), /no hints, with possibles\./); await act('quit').tap();
    });
    await step('switched on but never shown stays green', async () => { const g = await start('medium'); await act('poss').tap(); await act('poss').tap(); const { text, grid } = await finish(g); assert.ok(grid.every((x) => x === '🟩')); assert.match(text, /✨/); await act('quit').tap(); });
    await step('possibles in every cell turn the whole board blue, with mistakes and hints on top', async () => {
      const g = await daily('medium'), e = empties(g); await act('poss').tap(); await page.locator('#toast button').tap(); await act('poss').tap();
      await at(e[0]).tap(); await key((+g.solution[e[0]] % 9) + 1).tap(); await key(+g.solution[e[0]]).tap();
      const { text, grid } = await finish(g); assert.deepEqual(grid, Array.from({ length: 9 }, (_, b) => (b === box(e[0]) ? '🟥' : '🟦'))); assert.match(text, /❌ 1 {2}🟦 Possibles/); await page.waitForTimeout(400); await shot('result-blue');
      await act('moreDaily').tap(); await act('shareDay').tap(); assert.equal((await page.evaluate(() => window.shared)).text, text); await page.locator('#tabs [data-v=stats]').tap(); await act('shareRecord').tap(); assert.equal((await page.evaluate(() => window.shared)).text, text);
    });
    await step('always starting with possibles in every cell is blue too', async () => { await act('settings').tap(); await page.locator('[data-k=possDefault]').tap(); await page.locator('[data-k=possAll][data-v=true]').tap(); await act('closeSheet').tap(); await page.locator('#tabs [data-v=home]').tap(); const { grid } = await finish(await start('beginner', 'hyper')); assert.ok(grid.every((x) => x === '🟦')); await page.waitForTimeout(300); await shot('result-blue-all'); });
  },
  reopen: async ({ pick, page, daily, act, at, key, game, fill, shot, step }) => {
    const mock = () => page.evaluate(() => { navigator.share = async (x) => { window.shared = x; }; }), shared = () => page.evaluate(() => window.shared.text), result = page.locator('#sheet .result'), count = () => page.evaluate(() => JSON.parse(localStorage['9x9:games'] || '[]').length);
    let text, grid;
    await step('a finished daily’s result opens again from the home page', async () => {
      const g = await daily('medium'), [i] = empties(g); await at(i).tap(); await key((+g.solution[i] % 9) + 1).tap(); await key(+g.solution[i]).tap(); await fill(g); await result.waitFor(); await mock(); await act('shareResult').tap(); text = await shared(); grid = await page.locator('.emoji').textContent(); await act('quit').tap();
      await page.reload(); await mock(); await page.locator('#tabs [data-v=daily]').tap(); await shot('reopen-picker'); await act('shareDay').tap(); assert.equal(await shared(), text);
      await page.locator('[data-act=playDaily][data-d=medium]').tap(); await result.waitFor(); assert.equal(await count(), 0, 'nothing restarted');
      assert.equal(await page.locator('.emoji').textContent(), grid); assert.match(await result.textContent(), /1 mistake, no hints/); await page.waitForTimeout(500); await shot('reopen-result'); await page.evaluate(() => { window.shared = null; }); await act('shareDaily').tap(); assert.equal(await shared(), text);
    });
    await step('watching it back returns to the result', async () => {
      for (const back of [() => act('leave').tap(), () => page.goBack()]) { await act('replayDaily').tap(); await page.locator('#film').waitFor(); await back(); await result.waitFor(); assert.equal(await page.locator('.emoji').textContent(), grid); }
      await act('closeSheet').tap(); assert.equal(await page.locator('[data-act=playDaily]').count(), 7);
    });
    await step('the Daily tab and links show it too, and it can be played again', async () => {
      await page.locator('#tabs [data-v=daily]').tap(); await page.locator('[data-act=playDaily][data-d=medium]').tap(); await result.waitFor(); await page.goBack(); assert.equal(await result.count(), 0); assert.equal(await page.locator('.cal').count(), 1);
      await page.goto('about:blank'); await page.goto(text.match(/http\S+$/)[0]); await result.waitFor(); await mock(); assert.equal(await count(), 0);
      await act('againDaily').tap(); await page.locator('#board').waitFor(); await fill(await game()); await page.locator('#sheet .result', { hasText: 'Solved' }).waitFor(); assert.match(await act('shareResult').textContent(), /first result/); await act('shareResult').tap(); assert.equal(await shared(), text); await act('quit').tap();
    });
    await step('results saved before grids were kept still open', async () => {
      const k = await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() - 1); const k = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'), all = JSON.parse(localStorage['9x9:daily']); all[k] = { 'classic:hard': { t: 754, on: true } }; localStorage['9x9:daily'] = JSON.stringify(all); return k; });
      await page.goto('about:blank'); await page.goto(`${url}#daily=${k}.hard`); await result.waitFor(); assert.match(await result.textContent(), /Hard.*12:34No mistakes, no hints\./s); assert.equal(await page.locator('.emoji').count(), 0); assert.equal(await act('replayDaily').count(), 0); await mock(); await act('shareDaily').tap(); assert.doesNotMatch(await shared(), /undefined|NaN/);
    });
  },
  rewards: async ({ pick, page, act, daily, at, fill, game, shot, step }) => {
    const store = (k, v) => page.evaluate(([k, v]) => { localStorage[`9x9:${k}`] = JSON.stringify(v); }, [k, v]), back = (n) => page.evaluate((n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }, n);
    const done = { t: 100, on: true, m: 0, h: 0, p: 0, marks: new Array(9).fill(0) }, mock = () => page.evaluate(() => { navigator.share = async (x) => { window.shared = x; }; }), shared = () => page.evaluate(() => window.shared.text);
    await step('a missed day uses a streak saver, and shows on the calendar', async () => {
      const all = {}; for (const n of [1, 2, 3, 5, 6, 7, 8, 9, 10, 11]) all[await back(n)] = { 'classic:beginner': done }; await store('daily', all); await page.reload();
      await page.locator('#tabs [data-v=daily]').tap(); assert.equal(await page.locator('.figures dd').first().textContent(), '10'); assert.match(await page.locator('.savers').textContent(), /0 streak savers/);
      const day = page.locator(`.cal .saved[data-k="${await back(4)}"]`); if (!(await day.count())) await act('month').tap(); assert.match(await day.getAttribute('aria-label'), /streak saved/); await shot('rewards-daily');
    });
    await step('Easy, Medium and Hard in a day is a hat-trick, with one share for all three', async () => {
      const today = await back(0), all = JSON.parse(await page.evaluate(() => localStorage['9x9:daily'])); all[today] = { 'classic:easy': done, 'classic:hard': { ...done, t: 900 } }; await store('daily', all); await page.reload(); await mock();
      await page.locator('#tabs [data-v=daily]').tap(); assert.match(await page.locator('#app').textContent(), /2 of 3 so far/); await shot('rewards-hat-line');
      await fill(await daily('medium')); await page.waitForTimeout(3900); await shot('rewards-hats'); await page.locator('.result').waitFor(); await page.waitForTimeout(800); await shot('rewards-hat');
      assert.match(await page.locator('.result').textContent(), /Hat-trick!.*Star confetti unlocked/s); await act('shareHat').tap(); const text = await shared();
      assert.match(text, /^9×9 Hat-trick 🎩 .+\nEasy 1:40, Medium \d+:\d\d, Hard 15:00\n🔥 11\n\n(🟩{3} .{3} 🟩{3}\n){3}\nhttp.*#daily=\d{4}-\d\d-\d\d\.all\.classic123$/u); await act('quit').tap();
      await page.locator('#tabs [data-v=daily]').tap(); await act('shareHat').tap(); assert.equal(await shared(), text);
    });
    await step('trophies and unlocks are on the Stats page', async () => {
      const all = JSON.parse(await page.evaluate(() => localStorage['9x9:daily'])); for (let d = 1; d <= 31; d++) all[`2025-01-${String(d).padStart(2, '0')}`] = { 'classic:easy': done }; for (let d = 1; d <= 21; d++) all[`2025-03-${String(d).padStart(2, '0')}`] = { 'classic:easy': done }; await store('daily', all); await page.reload();
      await page.locator('#tabs [data-v=stats]').tap(); assert.equal(await page.locator('.shelf .gold').count(), 1); assert.equal(await page.locator('.shelf .silver').count(), 1); await page.locator('.shelf').scrollIntoViewIfNeeded(); await shot('rewards-shelf');
    });
    await step('unlocked looks can be picked, and locked ones say how to get them', async () => {
      await act('settings').tap(); await page.locator('[data-k=accent][data-v=gold]').tap(); assert.equal(await page.evaluate(() => document.documentElement.dataset.accent), 'gold'); await page.locator('[data-k=confetti][data-v=stars]').tap(); assert.equal(await page.locator('[data-k=confetti][data-v=stars]').getAttribute('aria-pressed'), 'true');
      await page.locator('#sheet [data-act=locked][data-id="confetti:ghosts"]').tap(); assert.match(await page.locator('#toast').textContent(), /beat a weekly boss to unlock/); await shot('rewards-settings'); await act('closeSheet').tap();
      await pick('emoji'); assert.equal(await page.locator('.packs [data-act=locked]').count(), 1); await page.setViewportSize({ width: 320, height: 640 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 320)); await shot('rewards-packs');
    });
  },
  stuck: async ({ pick, page, act, start, fill, shot, step }) => {
    await step('the result shows where they got stuck, and leads to the moment', async () => {
      await page.clock.install(); await page.reload(); const g = await start('medium'); for (const i of empties(g)) if (i % 2) { await page.locator(`.cell[data-i="${i}"]`).click(); await page.keyboard.press(g.solution[i]); await page.clock.runFor(1000); }
      await page.clock.runFor(80000); await fill(g); await page.clock.runFor(2500); const card = page.locator('.stuck'); await card.waitFor(); assert.match(await card.textContent(), /You paused for 1:(1|2)\d with \d+ to go. The move to find was .+\./); await shot('stuck');
      await act('seeStuck').tap(); assert.match(await page.locator('#film-say').textContent(), /stuck here for 1:/); await act('leave').tap(); await card.waitFor(); await card.locator('button').last().tap(); await page.locator('#board').waitFor(); assert.equal(await card.count(), 0);
    });
  },
  boss: async ({ pick, page, act, game, fill, at, shot, step }) => {
    const mock = () => page.evaluate(() => { navigator.share = async (x) => { window.shared = x; }; });
    let g;
    await step('the weekly boss opens from the home page and loses health', async () => {
      assert.equal(await page.locator('.home [data-act=boss]').count(), 0, 'not for someone brand new'); await page.evaluate(() => { localStorage['9x9:prefs'] = JSON.stringify({ taught: true }); }); await page.reload();
      await shot('boss-home'); await page.locator('.home .card.boss').tap(); await page.locator('#board').waitFor({ timeout: 30000 }); await act('leave').tap(); assert.match(await page.locator('.home .continue').textContent(), /0% filled/); assert.equal(await page.locator('.home .card.boss').count(), 0, 'only once');
      await page.locator('#tabs [data-v=daily]').tap(); await act('boss').tap(); await page.locator('#board').waitFor({ timeout: 30000 }); g = await game(); assert.equal(g.kind, 'boss'); assert.equal(new Date(`${g.date}T12:00`).getDay(), 0); assert.equal(g.diff, 'nightmare');
      assert.equal(await page.locator('#race').getAttribute('aria-label'), '100% health left'); await fill(g, 20); assert.match(await page.locator('#race').getAttribute('aria-label'), /^[67]\d% health/); await shot('boss-game');
      await act('leave').tap(); assert.match(await act('boss').textContent(), /health left/); await act('boss').tap(); assert.equal((await game()).id, g.id);
    });
    await step('beating it has its own ending, badge and share', async () => {
      await fill(g); await page.locator('.foe').waitFor(); await page.waitForTimeout(1500); await shot('boss-fight'); await page.locator('.result').waitFor(); assert.equal(await page.locator('.foe, .shot').count(), 0); await page.waitForTimeout(700); await shot('boss-result');
      assert.match(await page.locator('.result').textContent(), /beaten.*Ghost confetti unlocked.*Giant slayer/s); await mock(); await act('shareResult').tap(); const t = await page.evaluate(() => window.shared.text); assert.match(t, /^9×9 Weekly Boss, .+\n.+ beaten in \d+:\d\d\n.+\n\n(.{3}\n){3}\nhttp.*#boss=\d{4}-\d\d-\d\d$/u);
      await act('quit').tap(); assert.match(await act('boss').textContent(), /Beaten in/); await page.locator('#tabs [data-v=home]').tap(); await act('play').waitFor(); assert.equal(await page.locator('.home [data-act=boss]').count(), 0, 'beaten'); await page.reload(); await mock(); await page.locator('#tabs [data-v=daily]').tap(); await act('boss').tap(); await page.locator('.result').waitFor(); await act('shareBoss').tap(); assert.equal(await page.evaluate(() => window.shared.text), t); await act('closeSheet').tap();
      await page.goto(page.url().split('#')[0] + '#boss'); await page.locator('.result').waitFor(); await act('bossAgain').tap(); await page.locator('#board').waitFor({ timeout: 30000 }); assert.equal((await game()).given, g.given); await act('leave').tap(); await page.locator('#tabs [data-v=daily]').tap(); assert.match(await act('boss').textContent(), /Beaten in/);
    });
  },
  ghost: async ({ pick, page, act, start, game, fill, at, shot, step }) => {
    await step('a second game races the ghost of the best one', async () => {
      const a = await start('beginner'); assert.equal(await page.locator('#race').isVisible(), false); await fill(a); await page.locator('.result').waitFor(); await act('quit').tap();
      const kept = await page.evaluate(() => JSON.parse(localStorage['9x9:ghosts'])['classic:beginner']); assert.equal(kept.pace.length, 9);
      await page.evaluate(() => { const r = JSON.parse(localStorage['9x9:records']); r[0].t = 100; localStorage['9x9:records'] = JSON.stringify(r); localStorage['9x9:ghosts'] = JSON.stringify({ 'classic:beginner': { t: 100, pace: [2, 4, 6, 8, 20, 40, 60, 80, 90] } }); }); await page.reload();
      const b = await start('beginner'); assert.ok(await page.locator('#race').isVisible()); await page.waitForTimeout(3500); assert.match(await page.locator('#race').getAttribute('aria-label'), /You’ve filled 0%. Your best game was at [1-3]\d% by now/); await fill(b, 8); await shot('ghost');
      await act('menu').tap(); await act('settings').tap(); await page.locator('[data-k=ghost]').tap(); await act('closeSheet').tap(); await page.waitForTimeout(600); assert.equal(await page.locator('#race').isVisible(), false); await act('menu').tap(); await act('settings').tap(); await page.locator('[data-k=ghost]').tap(); await act('closeSheet').tap(); await fill(b); await page.locator('.result').waitFor();
    });
    await step('a challenge carries the pace, so a friend races your ghost', async () => {
      await page.evaluate(() => { navigator.share = async (x) => { window.shared = x; }; }); await act('shareResult').tap(); const link = (await page.evaluate(() => window.shared.text)).match(/http\S+/)[0]; assert.match(link, /&c=\d+\.0\.\d{18}$/); await act('quit').tap();
      await page.goto(link.replace(/c=\d+\.0\.\d+/, 'c=50.0.051015202530354050')); await page.locator('#yes').tap(); await page.waitForTimeout(3500); const g = await game(); assert.deepEqual(g.ghost.pace, [5, 10, 15, 20, 25, 30, 35, 40, 50]); assert.match(await page.locator('#race').getAttribute('aria-label'), /Your friend was at [1-9]/); await act('leave').tap();
    });
  },
  review: async ({ pick, page, act, shot, step }) => {
    const seed = (n) => page.evaluate((n) => {
      const recs = [], daily = {}, y = 2026;
      for (let k = 0; k < n; k++) { const at = new Date(y, (k * 7) % 12, 1 + (k % 27), 12), key = `${y}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`; recs.push({ id: `r${k}`, d: ['easy', 'medium', 'hard', 'medium'][k % 4], v: k % 5 ? 'classic' : 'killer', t: 200 + k, m: k % 3 ? 0 : 1, h: 0, at: +at, ...(k % 2 ? { k: key } : {}) }); if (k % 2) daily[key] = { 'classic:medium': { t: 200, on: true } }; }
      recs.unshift({ id: 'old', d: 'easy', v: 'classic', t: 99, m: 0, h: 0, at: +new Date(2025, 5, 1) });
      localStorage['9x9:records'] = JSON.stringify(recs); localStorage['9x9:daily'] = JSON.stringify(daily);
    }, n);
    await step('the year in review appears on the home page around New Year', async () => {
      assert.equal(await page.locator('.card.review').count(), 0, 'nothing to show yet');
      await seed(180); await page.clock.setFixedTime(new Date(2026, 10, 20, 12)); await page.reload(); await page.locator('#tabs [data-v=stats]').tap(); assert.equal(await page.locator('.card.review').count(), 0, 'not in November');
      await page.clock.setFixedTime(new Date(2027, 0, 3, 12)); await page.reload(); assert.match(await page.locator('.home .card.review').textContent(), /Your 2026/); await shot('review-home');
      await page.locator('.card.review').tap(); const img = page.locator('#poster canvas'); await img.waitFor(); assert.match(await img.getAttribute('aria-label'), /2026 in sudoku. 180 puzzles solved/); const look = () => page.evaluate(() => document.querySelector('#poster canvas').toDataURL()); await page.waitForTimeout(1300); const early = await look(); await shot('review-early'); await page.waitForTimeout(3000); assert.notEqual(await look(), early, 'it moves'); await shot('review');
      await act('replayPoster').tap(); await page.waitForTimeout(300); assert.equal(await page.locator('#poster canvas').count(), 1);
    });
    await step('the picture shares as a file, or saves where sharing isn’t offered', async () => {
      await page.evaluate(() => { navigator.canShare = () => true; navigator.share = async (x) => { window.sent = x.files[0]; }; }); await act('sharePoster').tap(); assert.deepEqual(await page.evaluate(() => [window.sent.name, window.sent.type, window.sent.size > 20000]), ['9x9-2026.png', 'image/png', true]);
      await page.evaluate(() => { navigator.canShare = undefined; }); const [d] = await Promise.all([page.waitForEvent('download'), act('sharePoster').tap()]); assert.equal(d.suggestedFilename(), '9x9-2026.png');
      if (shots) await d.saveAs(`${shots}/review-picture.png`);
    });
    await step('other years are a tap away, and it stays to be found again', async () => {
      await page.locator('[data-act=review][data-y="2025"]').tap(); await page.locator('#poster canvas[aria-label^="2025"]').waitFor(); await act('closeSheet').tap(); assert.equal(await page.locator('.card.review').count(), 1);
      await page.clock.setFixedTime(new Date(2027, 0, 8, 12)); await page.reload(); await page.locator('#tabs [data-v=stats]').tap(); assert.equal(await page.locator('.card.review').count(), 0, 'gone after 7 January'); await act('review').tap(); await page.locator('#poster canvas[aria-label^="2026"]').waitFor(); await act('closeSheet').tap();
    });
  },
  first: async ({ pick, page, act, game, fill, shot, step }) => {
    const go = async (d, v) => { await pick(v); await page.locator(`[data-act=newGame][data-d=${d}]`).tap(); await page.locator('#board').waitFor(); return game(); };
    const today = await page.evaluate(() => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); });
    await step('the first game of each kind is today’s daily, and the next is an ordinary one', async () => {
      await shot('first-home'); const a = await go('medium'); assert.equal(a.kind, 'daily'); assert.equal(a.date, today); await act('leave').tap();
      const b = await go('medium'); assert.equal(b.kind, 'normal'); assert.notEqual(b.given, a.given); await act('leave').tap(); assert.equal((await go('hard')).kind, 'daily'); await act('leave').tap(); await shot('first-started');
    });
    await step('finishing it counts, and playing on gives ordinary games', async () => {
      const a = await go('beginner'); assert.equal(a.kind, 'daily'); await fill(a); await page.locator('.result').waitFor(); await act('quit').tap(); assert.equal(await page.locator('.home .streak').textContent(), '1 day in a row');
      const b = await go('beginner'); assert.equal(b.kind, 'normal'); await fill(b); await page.locator('.result').waitFor(); await act('again').tap(); await page.locator('#clock').waitFor(); await page.waitForTimeout(300); const c = await game(); assert.equal(c.kind, 'normal'); assert.notEqual(c.id, b.id); await act('leave').tap();
    });
    await step('each type has its own, and it still holds after a reload', async () => {
       const a = await go('easy', 'six'); assert.equal(a.kind, 'daily'); assert.equal(a.variant, 'six'); await act('leave').tap(); await page.reload(); assert.equal((await go('easy', 'six')).kind, 'normal'); await act('leave').tap();
    });
    await step('yesterday’s doesn’t count for today', async () => {
      await page.evaluate((t) => { const d = new Date(`${t}T12:00`); d.setDate(d.getDate() - 1); const y = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); localStorage['9x9:daily'] = JSON.stringify({ [y]: { 'six:easy': { t: 60, on: true } } }); localStorage['9x9:games'] = '[]'; }, today);
      await page.reload(); assert.equal((await go('easy', 'six')).date, today); await act('leave').tap();
    });
  },
  symbols: async ({ pick, page, act, at, key, game, start, fill, shot, step }) => {
    const { PACKS } = await import('../js/symbols.js'), board = () => page.locator('#board').textContent(), pad = () => page.locator('.key b').allTextContents();
    const plain = (s) => s.replace(/R\dC\d|(rows?|columns?|box) \d|\d+ (more )?\w+/gi, '');
    let g;
    await step('Letters is a type of its own: board, pad and hints', async () => {
      await pick('letters'); await shot('symbols-home'); assert.equal(await page.locator('.packs').count(), 0); assert.equal(await page.locator('[data-act=newGame]').count(), 7);
      g = await start('medium', 'letters'); assert.equal(g.variant, 'letters'); assert.match(await page.locator('#sub').textContent(), /Letters/); assert.equal((await pad()).join(''), 'ABCDEFGHI');
      assert.equal((await board()).replace(/\s/g, ''), [...g.given].filter((c) => c !== '0').map((c) => 'ABCDEFGHI'[c - 1]).join(''));
      const [i, j] = empties(g); await at(i).tap(); await page.keyboard.press('abcdefghi'[g.solution[i] - 1]); assert.equal((await game()).values[i], +g.solution[i]);
      await at(j).tap(); await key((+g.solution[j] % 9) + 1).tap(); await act('hint').tap(); assert.match(await page.locator('#hintbox h2').textContent(), /^Why not [A-I]\?$/); await act('hintApply').tap();
      await act('hint').tap(); await act('hintMore').tap(); assert.doesNotMatch(plain(await page.locator('#hintbox p').textContent()), /\d|number/); await act('hintClose').tap(); await act('leave').tap();
    });
    await step('Emoji lets you choose a set, and keeps it', async () => {
      await pick('emoji'); assert.equal(await page.locator('[data-act=pack]').count(), 3); await page.locator('[data-act=pack][data-v=silly]').tap(); await shot('symbols-emoji-home');
      await page.reload(); await pick('emoji'); assert.equal(await page.locator('[data-act=pack][data-v=silly]').getAttribute('aria-pressed'), 'true');
      g = await start('medium', 'emoji'); assert.deepEqual(await pad(), PACKS.silly); assert.doesNotMatch(await board(), /[A-I0-9]/);
      const wide = await page.evaluate(() => [...document.querySelectorAll('.cell b, .key b')].filter((b) => { const r = b.getBoundingClientRect(), o = b.parentElement.getBoundingClientRect(); return r.width > o.width || r.height > o.height; }).length); assert.equal(wide, 0);
      const tint = (i) => at(i).evaluate((c) => getComputedStyle(c).backgroundColor), e = empties(g); await at(e[1]).tap(); await key(+g.solution[e[1]]).tap(); await page.keyboard.press('Escape');
      const far = [...g.given].findIndex((c, i) => c !== '0' && c !== g.solution[e[1]] && i % 9 !== e[1] % 9 && Math.floor(i / 9) !== Math.floor(e[1] / 9) && (Math.floor(i / 27) !== Math.floor(e[1] / 27) || Math.floor((i % 9) / 3) !== Math.floor((e[1] % 9) / 3))); assert.notEqual(await tint(far), await tint(e.at(-1)), 'printed ones stand out');
      await shot('symbols-emoji'); await act('leave').tap(); await pick('emoji'); await page.locator('[data-act=pack][data-v=food]').tap(); await page.locator('#tabs [data-v=home]').tap(); await page.locator('.continue').tap(); assert.deepEqual(await pad(), PACKS.food, 'a game under way follows the set'); assert.equal((await game()).id, g.id);
    });
    await step('emoji win, and the shared result is the usual one', async () => {
      await page.evaluate(() => { navigator.share = async (x) => { window.shared = x; }; }); await fill(g); await page.locator('.result').waitFor(); await act('shareResult').tap();
      const { text } = await page.evaluate(() => window.shared); assert.ok(text.includes(`#p=${g.given}`)); assert.equal(text.split('\n').filter((l) => /^[🟩🟨🟥]{3}$/u.test(l)).length, 3);
      await act('replay').tap(); await page.locator('#film').waitFor(); assert.doesNotMatch(await board(), /[0-9]/); await act('leave').tap(); await page.locator('.result').waitFor(); await act('quit').tap();
    });
    await step('it has its own dailies, best times and links', async () => {
      await pick('emoji'); assert.match(await page.locator('[data-act=newGame][data-d=medium] .end').textContent(), /Best/); await pick('classic'); assert.doesNotMatch(await page.locator('[data-act=newGame][data-d=medium] .end').textContent(), /Best/);
      await page.locator('#tabs [data-v=daily]').tap(); await page.locator('[data-act=variant][data-v=emoji]').tap(); await page.locator('[data-act=pack][data-v=animals]').tap(); await page.waitForTimeout(400); await shot('symbols-daily'); await page.setViewportSize({ width: 320, height: 568 }); assert.ok(await page.locator('.packs + .hintline').evaluate((p) => p.scrollWidth <= p.clientWidth && p.clientHeight < 40), 'the set fits on one line'); await page.setViewportSize({ width: 390, height: 664 }); await page.locator('[data-act=playDaily][data-d=medium]').tap(); await page.locator('#board').waitFor(); assert.deepEqual(await pad(), PACKS.animals);
      const x = await game(); assert.equal(x.kind, 'daily'); assert.equal(x.variant, 'emoji'); await act('leave').tap(); await page.locator('#tabs [data-v=daily]').tap(); await page.locator('[data-act=variant][data-v=emoji]').tap(); assert.equal(await page.locator('[data-act=pack]').count(), 3); await shot('symbols-daily-tab');
      await page.goto('about:blank'); await page.goto(`${url}#p=${x.given}&v=emoji`); await page.locator('#board').waitFor(); assert.deepEqual(await pad(), PACKS.animals); await act('leave').tap();
    });
    await step('every other type, the lessons and entering a puzzle keep numbers', async () => {
      if (!(await page.locator('[data-act=create]').count())) await page.locator('#tabs [data-v=home]').tap();
      await page.locator('#tabs [data-v=home]').tap(); await act('play').tap(); await act('create').tap(); assert.equal((await pad()).join(''), '123456789'); assert.equal(await page.locator('[data-act=draftVariant]').count(), 4); assert.equal(await page.locator('[data-act=draftVariant][aria-pressed=true]').getAttribute('data-v'), 'classic'); await page.locator('header [data-act=go][data-v="choose"]').tap();
      for (const v of ['classic', 'killer']) { await start('easy', v); assert.equal((await pad()).join(''), '123456789'); await act('leave').tap(); }
      await act('settings').tap(); assert.equal(await page.locator('#sheet [data-k=symbols]').count(), 0); await act('closeSheet').tap();
      await page.locator('#tabs [data-v=learn]').tap(); await act('tour').tap(); await page.locator('#board').waitFor(); assert.match(await board(), /^[0-9?\s]+$/); await act('leave').tap();
    });
    await step('colours show on Hyper’s shaded boxes', async () => {
      
      await start('medium', 'hyper'); const look = () => at(10).evaluate((c) => getComputedStyle(c).getPropertyValue('--under').trim()), was = await look();
      await at(10).tap(); await act('colour').tap(); await key(4).tap(); assert.notEqual(await look(), was);
    });
  },
  hints: async ({ pick, page, daily, act, shot, step }) => {
    // The hint from the screenshot: the 27 December daily opens with a hidden single.
    await page.clock.setFixedTime(new Date('2026-12-27T12:00:00')); await page.reload();
    await step('a hint plays itself through', async () => {
      await daily('evil'); await act('hint').tap(); await act('hintMore').tap();
      assert.match(await page.locator('.player').textContent(), /Step 1 of 5/); await page.locator('.player', { hasText: 'Step 2 of 5' }).waitFor(); await page.waitForTimeout(800); await shot('anim2');
      await page.locator('.player', { hasText: 'Step 5 of 5' }).waitFor({ timeout: 15000 }); await page.waitForTimeout(700); await shot('anim5');
      assert.equal(await page.locator('.cell.src').count(), 3); assert.equal(await page.locator('.cell.blocked').count(), 6);
    });
    await step('steps can be taken by hand', async () => { await act('sceneBack').tap(); assert.match(await page.locator('.player').textContent(), /Step 4/); await page.waitForTimeout(3500); assert.match(await page.locator('.player').textContent(), /Step 4/); await act('sceneNext').tap(); await act('sceneReplay').tap(); assert.match(await page.locator('.player').textContent(), /Step 1/); await act('hintApply').tap(); assert.equal(await page.locator('.beam').count(), 0); });
  },
  techniques: async ({ pick, page, act, shot, step }) => {
    for (const k of ['nakedSingle', 'xWing', 'xyWing', 'contradiction']) await step(`explains ${k}`, async () => {
      await page.locator('#tabs [data-v=learn]').tap(); await page.locator(`[data-act=practise][data-k=${k}]`).tap(); await page.locator('#board').waitFor({ timeout: 30000 });
      await act('hint').tap(); await act('hintMore').tap(); await act('sceneNext').tap(); await page.waitForTimeout(700); await page.waitForTimeout(k === 'contradiction' ? 1500 : 0); await shot(`s-${k}`);
      while (await act('sceneNext').count()) await act('sceneNext').tap(); await page.waitForTimeout(700); await shot(`e-${k}`); await act('hintClose').tap(); await act('leave').tap();
    });
  },
  dailies: async ({ pick, page, act, at, game, fill, shot, step }) => {
    const today = await page.evaluate(() => new Date().toLocaleDateString('en-CA')), back = (n) => page.evaluate((k) => { const d = new Date(); d.setDate(d.getDate() - k); return d.toLocaleDateString('en-CA'); }, n);
    const [y1, y2] = [await back(1), await back(2)];
    await step('results from the old single daily carry over', async () => {
      await page.evaluate(([a, b]) => { localStorage['9x9:daily'] = JSON.stringify({ [a]: { t: 300, on: true, m: 0, h: 0, marks: Array(9).fill(0) }, [b]: { t: 200, on: true, m: 1, h: 0 } }); }, [y1, y2]); await page.reload();
      assert.match(await page.locator('.home .streak').textContent(), /2 days/); await page.locator('#tabs [data-v=daily]').tap(); assert.deepEqual(await page.locator('.figures dd').allTextContents(), ['2', '2', '2']);
    });
    await step('each difficulty has its own daily, and one keeps the streak', async () => {
      const seen = new Set();
      for (const d of ['beginner', 'easy', 'medium']) { await page.locator(`[data-act=playDaily][data-d=${d}]`).tap(); await page.locator('#board').waitFor(); const g = await game(); assert.equal(g.date, today); seen.add(g.given); if (d === 'beginner') { await fill(g); await page.locator('.result').waitFor(); await act('moreDaily').tap(); } else await act('leave').tap(); }
      assert.equal(seen.size, 3); assert.equal(await page.locator('.boxes .done').count(), 1); assert.equal(await page.locator('.boxes .open').count(), 2); assert.equal((await page.locator('.figures dd').allTextContents())[0], '3'); await shot('dailies');
    });
    await step('other types have dailies too, and missed days stay open', async () => {
      await page.locator('[data-act=variant][data-v=killer]').tap(); assert.equal(await page.locator('.boxes button').count(), 6); await page.locator('[data-act=variant][data-v=six]').tap(); assert.equal(await page.locator('.boxes button').count(), 3);
      await page.locator('[data-act=playDaily][data-d=easy]').tap(); await page.locator('#board').waitFor(); await fill(await game()); await page.locator('.result').waitFor(); await act('moreDaily').tap();
      await page.evaluate(() => { navigator.share = async (x) => { window.shared = x; }; }); await act('shareDay').tap(); const { text } = await page.evaluate(() => window.shared); console.log(text.replace(/^/gm, '     | ')); assert.match(text, /Beginner \d+:\d\d ✨\nEasy 6×6/);
      if (y1.slice(0, 7) !== today.slice(0, 7)) await page.locator('[data-act=month][data-n="-1"]').tap();
      await page.locator(`[data-act=pickDay][data-k="${y1}"]`).tap(); await page.locator('[data-act=playDaily][data-d=beginner]').tap(); await page.locator('#board').waitFor(); assert.equal((await game()).date, y1); await act('leave').tap();
    });
    await step('a friend’s daily link opens that puzzle', async () => { await page.goto('about:blank'); await page.goto(`${url}#daily=${y2}.easy.six`); await page.locator('#board').waitFor(); const g = await game(); assert.deepEqual([g.date, g.diff, g.variant], [y2, 'easy', 'six']); await page.goto('about:blank'); await page.goto(`${url}#daily=2099-01-01.easy`); await page.locator('.boxes').waitFor(); await page.goto('about:blank'); await page.goto(`${url}#daily=nonsense`); await page.locator('.boxes').waitFor(); });
  },
  motion: async ({ pick, page, act, at, game, daily, start, fill, step }) => {
    const moving = () => page.evaluate(() => document.getAnimations().filter((a) => a.effect.target?.closest('.board-wrap')).length);
    const ink = (c) => page.evaluate((c) => { const el = document.querySelector(c); if (!el?.width) return 0; const d = el.getContext('2d').getImageData(0, 0, el.width, el.height).data; let n = 0; for (let k = 3; k < d.length; k += 16) if (d[k]) n++; return n; }, c);
    await step('a daily deals its numbers in, and the clock waits for them', async () => { await daily('easy'); assert.ok(await moving() > 40); await page.waitForTimeout(900); assert.ok((await page.locator('#clock').textContent()).startsWith('0:00')); await page.waitForTimeout(1600); assert.equal(await moving(), 0); });
    await step('finishing a row, column or box in a daily plays a little tune, and nowhere else', async () => {
      await page.evaluate(() => { window.notes = []; const start = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (...a) { window.notes.push(Math.round(this.frequency.value)); return start.apply(this, a); }; });
      const tunes = [[], [523, 659, 784], [659, 784, 1047], [784, 1047, 1319]], heard = new Set();
      const play = async (g, sings) => {
        const v = [...g.values], full = (test) => v.every((x, i) => !test(i) || x);
        for (const i of empties(g).slice(0, 14)) {
          v[i] = +g.solution[i]; const r = Math.floor(i / 9), c = i % 9, n = [(k) => Math.floor(k / 9) === r, (k) => k % 9 === c, (k) => Math.floor(k / 27) === Math.floor(i / 27) && Math.floor((k % 9) / 3) === Math.floor(c / 3)].filter(full).length;
          await page.evaluate(() => { window.notes.length = 0; }); await at(i).tap(); await page.locator(`.key[data-d="${v[i]}"]`).tap(); assert.deepEqual(await page.evaluate(() => window.notes), [440 + v[i] * 30, ...(sings ? tunes[n] : [])]); if (n) heard.add(n);
        }
      };
      await play(await game(), true); assert.ok(heard.size, 'at least one finished'); await act('leave').tap(); await play(await start('beginner'), false); await act('leave').tap();
      await daily('easy'); await page.waitForTimeout(2600);
    });
    await step('it ends with a show, and the result follows', async () => { await fill(await game()); assert.equal(await page.locator('.show').count(), 1); await page.waitForTimeout(1300); assert.ok(await ink('.show') > 50, 'confetti while the numbers light up'); assert.equal(await page.locator('.result').count(), 0); await page.locator('.result.grand').waitFor(); await page.locator('.show').waitFor({ state: 'detached' }); await page.waitForTimeout(300); assert.equal(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length), 0); });
    await step('confetti keeps falling behind the result until it’s closed', async () => {
      assert.ok(await ink('.rain') > 50); await page.waitForTimeout(2500); assert.ok(await ink('.rain') > 50);
      const [s, r] = [await page.locator('#sheet').boundingBox(), await page.locator('.rain').boundingBox()]; for (const k of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(s[k] - r[k]) < 2, `fills the sheet: ${k} ${s[k]} ${r[k]}`);
      assert.equal(await page.evaluate(() => { const { x, y, width, height } = document.querySelector('.time').getBoundingClientRect(); return document.elementFromPoint(x + width / 2, y + height / 2).closest('.result') !== null; }), true);
      await act('quit').tap(); assert.equal(await page.locator('.rain').count(), 0);
    });
    await step('a tap skips the show without pressing anything', async () => { await page.locator('#tabs [data-v=home]').tap(); await daily('beginner'); await fill(await game()); await page.waitForTimeout(700); const b = await page.locator('.bar').boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await page.locator('.result').waitFor({ timeout: 700 }); await page.waitForTimeout(400); assert.ok(await page.locator('.result').isVisible()); await act('moreDaily').tap(); assert.equal(await page.locator('.show').count(), 0); await page.locator('#tabs [data-v=home]').tap(); });
    await step('leaving early clears it away', async () => { await daily('medium'); await fill(await game()); await act('leave').tap(); await page.waitForTimeout(4700); assert.equal(await page.locator('.show').count(), 0); assert.equal(await page.locator('.result').count(), 0); await page.locator('#tabs [data-v=home]').tap(); });
    await step('other games are calmer', async () => { await start('beginner'); assert.ok(await moving() < 3); await fill(await game()); assert.equal(await page.locator('.show').count(), 0); await page.locator('.result').waitFor(); assert.equal(await page.locator('.rain').count(), 0); await act('quit').tap(); });
    await step('with animations off, nothing moves', async () => { await page.evaluate(() => { localStorage['9x9:settings'] = JSON.stringify({ motion: false }); }); await page.reload(); await daily('hard'); assert.equal(await moving(), 0); await fill(await game()); await page.locator('.result').waitFor({ timeout: 700 }); assert.equal(await page.locator('.show, .rain').count(), 0); });
  },
  result: async ({ pick, page, act, at, daily, start, fill, game, shot, step }) => {
    const mock = () => page.evaluate(() => { navigator.share = async (x) => { window.shared = x; }; });
    const share = async () => { await page.evaluate(() => { window.shared = null; }); await act('shareResult').tap(); return (await page.evaluate(() => window.shared)).text; };
    for (const [name, go, sign] of [['a daily', () => daily('beginner'), /9×9 Daily/], ['another game', () => start('beginner'), /Can you beat that/]]) await step(`${name} can be watched back and then shared`, async () => {
      await mock(); await go(); await fill(await game(), 3); await page.waitForTimeout(100); await fill(await game()); await page.locator('.result').waitFor(); const text = await share(); assert.match(text, sign); assert.match(text, /🟩/);
      const body = await page.locator('.result').textContent();
      const back = async () => { await page.locator('.result').waitFor(); await page.waitForTimeout(100); assert.equal(await page.locator('.result').textContent(), body); assert.equal(await share(), text); assert.equal(await page.locator('.cell b').count(), 81); };
      await act('replay').tap(); await page.locator('#film').waitFor(); await act('leave').tap(); await back(); // the arrow, part way through
      await act('replay').tap(); await page.locator('#film').waitFor(); await page.goBack(); await back(); // the phone's own back gesture
      await act('replay').tap(); const t = await page.locator('#track').boundingBox(); await page.mouse.click(t.x + t.width - 1, t.y + t.height / 2); await page.locator('#film-say button').waitFor(); await shot('replay-end'); await page.locator('#film-say button').tap(); await back(); // the button at the end
      await page.touchscreen.tap(195, 12); assert.equal(await page.locator('#sheet:visible').count(), 0); assert.equal(await page.locator('.tools:visible').count(), 0); await shot('finished'); await page.locator('#to-result').tap(); await back(); // closed by tapping outside
      await act('quit').tap(); await page.locator('#tabs [data-v=home]').tap(); });
    await step('starting again doesn’t show the old result', async () => { await start('beginner'); await fill(await game()); await page.locator('.result').waitFor(); await page.touchscreen.tap(195, 12); await act('menu').tap(); await act('askRestart').tap(); await page.locator('#yes').tap(); assert.equal(await page.locator('#to-result:visible').count(), 0); assert.ok(await page.locator('.tools').isVisible()); await act('leave').tap(); });
    await step('from Stats, a replay still goes back to Stats', async () => { await page.locator('#tabs [data-v=stats]').tap(); await act('replay').tap(); await page.locator('#film').waitFor(); await act('leave').tap(); await page.locator('#tabs [data-v=stats][aria-current]').waitFor(); assert.equal(await page.locator('#sheet:visible').count(), 0); });
  },
  killer: async ({ pick, page, act, at, key, game, start, fill, shot, step }) => {
    const g = await start('easy', 'killer');
    await step('cages cover the board and the header explains the selected one', async () => { assert.equal(await page.locator('.lines .cage').count(), g.cages.length); assert.equal(await page.locator('.sum').count(), g.cages.length); const c = g.cages.find((x) => x.cells.every((i) => g.given[i] === '0')) || g.cages[0]; await at(c.cells[0]).tap(); assert.match(await page.locator('#sub').textContent(), new RegExp(`^Cage of ${c.sum}`)); assert.equal(await page.locator('.cage.hot').count(), 1); });
    await step('repeats in a cage and wrong totals are flagged', async () => {
      await page.evaluate(() => { localStorage['9x9:settings'] = JSON.stringify({ errors: 'rules' }); }); await page.reload(); await page.locator('.continue').tap();
      const sol = [...g.solution].map(Number), two = g.cages.find((c) => c.cells.length === 2 && c.cells.every((i) => g.given[i] === '0')); assert.ok(two);
      const see = (a, b) => (a % 9 === b % 9) || ((a / 9 | 0) === (b / 9 | 0)) || ((a % 9 / 3 | 0) === (b % 9 / 3 | 0) && (a / 27 | 0) === (b / 27 | 0));
      const [a, b] = two.cells, free = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((d) => d !== sol[b] && d !== sol[a] && ![...g.given].some((x, i) => +x === d && see(i, b))); assert.ok(free);
      await at(a).tap(); await key(sol[a]).tap(); await at(b).tap(); await key(free).tap(); assert.match(await at(b).getAttribute('class'), /bad/); await act('hint').tap(); assert.match(await page.locator('#hintbox h2').textContent(), /Why not/); await act('hintApply').tap();
    });
    await step('hints work and it can be finished', async () => { for (let k = 0; k < 6; k++) { await act('hint').tap(); await act('hintMore').tap(); while (await act('sceneNext').count()) await act('sceneNext').tap(); await act('hintApply').tap(); } await fill(await game()); await page.locator('.result').waitFor(); assert.ok(await page.evaluate(() => JSON.parse(localStorage['9x9:badges']).killer)); });
  },
  six: async ({ pick, page, act, at, key, game, start, fill, shot, step }) => {
    const g = await start('medium', 'six');
    await step('6×6 has 36 cells and six keys', async () => { assert.equal(await page.locator('.cell').count(), 36); assert.equal(await page.locator('.key').count(), 6); });
    await step('fits every screen', async () => { for (const [w, h] of [[320, 568], [390, 664], [844, 390]]) { await page.setViewportSize({ width: w, height: h }); assert.ok(await page.evaluate(() => [...document.querySelectorAll('.cell, .key, .tool')].every((el) => { const r = el.getBoundingClientRect(); return r.left > -1 && r.top > -1 && r.right < innerWidth + 1 && r.bottom < innerHeight + 1; })), `${w}x${h}`); } await page.setViewportSize({ width: 390, height: 664 }); });
    await step('hint, arrows, 7 ignored, and a finish with a 2×3 result', async () => {
      await act('hint').tap(); await act('hintMore').tap(); while (await act('sceneNext').count()) await act('sceneNext').tap(); await page.waitForTimeout(500); await shot('six-hint'); await act('hintApply').tap();
      const i = empties(g).find((x) => true); await at(32).click(); await page.keyboard.press('ArrowRight'); assert.match(await at(27).getAttribute('class'), /sel/); await at(i).click(); const before = (await game()).values[i]; await page.keyboard.press('7'); assert.equal((await game()).values[i], before);
      await fill(await game()); await page.locator('.result').waitFor(); assert.equal((await page.locator('.emoji').textContent()).split('\n').length, 3); });
  },
  why: async ({ pick, page, act, at, key, game, start, shot, step }) => {
    const g = await start('hard'), e = empties(g);
    await step('“Why?” explains a wrong number, for free', async () => {
      for (const i of [e[0], e[7], e[19]]) for (const d of [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((x) => x !== +g.solution[i]).slice(0, 4)) {
        await at(i).tap(); await key(d).tap(); assert.match(await act('hint').textContent(), /Why/); await act('hint').tap(); assert.match(await page.locator('#hintbox h2').textContent(), new RegExp(`Why not ${d}`));
        while (await act('sceneNext').count()) await act('sceneNext').tap(); assert.ok((await page.locator('#hintbox p').textContent()).length > 12); if (d > 4) await shot('why'); await act('hintApply').tap(); assert.equal((await game()).values[i], 0);
      }
      assert.equal((await game()).hints, 0); assert.match(await act('hint').textContent(), /Hint/);
    });
    await step('the first look is free, the rest counts once', async () => {
      await act('hint').tap(); assert.match(await page.locator('#hintbox h2').textContent(), /Look here/); assert.equal((await game()).hints, 0); await act('hintClose').tap();
      await act('hint').tap(); await act('hintName').tap(); assert.equal((await game()).hints, 1); await act('hintMore').tap(); await act('hintClose').tap(); assert.equal((await game()).hints, 1);
      await act('hint').tap(); assert.equal(await page.locator('.player').count(), 1); assert.equal((await game()).hints, 1); await act('hintClose').tap();
    });
  },
  replay: async ({ pick, page, act, at, game, start, shot, step }) => {
    await page.clock.install(); await page.reload();
    const g = await start('medium'), e = empties(g);
    await step('a finished game plays back and stops where it stalled', async () => {
      for (let k = 0; k < e.length && !(await page.locator('.result').count()); k++) {
        await page.clock.runFor(k === 12 ? 50000 : 1500); if (await at(e[k]).locator('b').count()) continue; await at(e[k]).click();
        if (k === 5) await page.keyboard.press(String((+g.solution[e[k]] % 9) + 1)); await page.keyboard.press(g.solution[e[k]]);
      }
      await page.clock.runFor(2000); await page.locator('.result').waitFor(); await act('replay').tap(); await page.clock.runFor(200);
      assert.equal(await page.locator('.track .slow').count(), 1); await page.clock.runFor(12000); assert.match(await page.locator('#film-say').textContent(), /stuck here for 0:(49|50|51)/);
      await act('filmShow').tap(); await page.clock.runFor(500); assert.ok(await page.locator('#hintbox').isVisible()); await act('hintClose').tap(); await act('filmPlay').tap(); for (let k = 0; k < 60; k++) await page.clock.runFor(500);
      assert.match(await page.locator('#film-say').textContent(), /Finished/); assert.equal(await page.locator('.cell b').count(), 81);
      const b = await page.locator('#track').boundingBox(); await page.mouse.click(b.x + b.width * 0.1, b.y + b.height / 2); assert.ok(await page.locator('.cell b').count() < 81); await page.keyboard.press('ArrowRight'); await act('leave').tap(); await page.locator('.result').waitFor(); await act('quit').tap();
    });
    await step('and again later from Stats', async () => { await page.locator('#tabs [data-v=stats]').tap(); await act('replay').tap(); await page.locator('#film').waitFor(); await act('leave').tap(); assert.ok(await page.locator('.recent').isVisible()); });
  },
  challenge: async ({ pick, page, act, at, game, start, fill, shot, step }) => {
    const mock = () => page.evaluate(() => { navigator.share = async (x) => { window.shared = x; }; });
    for (const [v, d] of [['classic', 'easy'], ['killer', 'medium'], ['six', 'easy']]) await step(`challenge a friend: ${v}`, async () => {
      if (v !== 'classic') await page.locator('#tabs [data-v=home]').tap(); await mock();
      const mine = await start(d, v); await fill(mine); await page.locator('.result').waitFor(); await act('shareResult').tap(); const { text } = await page.evaluate(() => window.shared), link = text.match(/http\S+$/)[0]; assert.match(text, /Can you beat that\?/); assert.match(link, /&c=\d+\.0(\.\d{18})?$/);
      await page.goto('about:blank'); await page.goto(link); await page.locator('#sheet h2').waitFor(); assert.match(await page.locator('#sheet h2').textContent(), /Can you beat \d+:\d\d\?/); await page.waitForTimeout(300); await shot(`challenge-${v}`); assert.equal(await page.locator('#board').count(), 0);
      await page.locator('#yes').tap(); const g = await game(); assert.equal(g.given, mine.given); assert.equal(g.solution, mine.solution); assert.equal(g.kind, 'challenge'); assert.match(await page.locator('#sub').textContent(), /Beat/);
      await mock(); await fill(g); await page.locator('.result').waitFor(); assert.match(await page.locator('.result').textContent(), /beat|heat|stands/i); await act('shareResult').tap(); const reply = (await page.evaluate(() => window.shared)).text; assert.match(reply, /beat|heat|win/i); assert.equal(reply.split('\n').filter((l) => /^[🟩🟨🟥]+$/u.test(l)).length, 3, reply); await act('quit').tap();
    });
    await step('broken links are turned away', async () => { for (const h of ['p=123&v=classic', `p=${'0'.repeat(81)}&v=killer&k=rubbish`, `p=${'9'.repeat(36)}&v=six`, `p=${'1'.repeat(81)}&v=classic&c=50.0`]) { await page.goto('about:blank'); await page.goto(`${url}#${h}`); await page.locator('#toast.on').waitFor(); assert.equal(await page.locator('#board').count(), 0); } });
  },
  coach: async ({ pick, page, act, at, key, game, start, fill, shot, step }) => {
    await step('the coach suggests what keeps needing hints', async () => {
      const g = await start('beginner'); for (let k = 0; k < 6; k++) { await act('hint').tap(); await act('hintMore').tap(); await act('hintApply').tap(); }
      await fill(await game()); await page.locator('.result').waitFor(); await page.waitForTimeout(400); await shot('coach-result'); await act('quit').tap(); await page.locator('#tabs [data-v=learn]').tap(); assert.ok(await page.locator('.coach .tech').count()); await shot('coach'); });
    await step('finding it unaided in practice is noticed', async () => {
      const before = await page.evaluate(() => JSON.parse(localStorage['9x9:coach'])); await page.locator('[data-act=practise][data-k=pointing]').tap(); await page.locator('#board').waitFor(); const g = await game(), { i, d } = g.goal.elim[0];
      assert.equal(await page.locator('#t-notes').getAttribute('aria-pressed'), 'true'); await at(i).tap(); await key(d).tap(); assert.match(await page.locator('#toast').textContent(), /found it yourself/); assert.equal((await page.evaluate(() => JSON.parse(localStorage['9x9:coach']))).pointing.ok, (before.pointing?.ok || 0) + 1); await shot('found'); });
  },
  tour: async ({ pick, page, act, at, key, game, fill, shot, step }) => {
    const n = () => page.locator('#guide .num').textContent(), says = () => page.locator('#guide p').textContent(), next = () => act('tourNext').tap();
    const fits = async (name) => { for (const [w, h] of [[844, 390], [667, 375], [320, 568], [390, 664]]) { await page.setViewportSize({ width: w, height: h }); assert.deepEqual(await page.evaluate(() => {
      const shown = [...document.querySelectorAll('.board, .key, .tool, #guide')].filter((el) => el.getClientRects().length), R = shown.map((el) => el.getBoundingClientRect()), wrong = [];
      if (R.some((r) => r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.height < 24)) wrong.push('off screen');
      if (R.some((a, i) => R.some((b, j) => j > i && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2))) wrong.push('overlapping');
      if (R[0].width < 180) wrong.push('board too small'); if ([...document.querySelectorAll('.key')].some((k) => k.scrollHeight > k.clientHeight + 1)) wrong.push('keys cut off');
      return wrong; }), [], `${name} ${w}x${h}`); await shot(`${name}-${w}`); } };
    await step('the first lesson starts with one row and nothing else', async () => {
      await act('tour').tap(); await page.locator('#guide').waitFor(); assert.equal(await n(), '1 of 9'); await fits('learn-1'); await next();
      assert.equal(await page.locator('.cell.off').count(), 72); assert.equal(await page.locator('.ask').count(), 1); assert.equal(await page.locator('.tool:visible').count(), 0); assert.equal(await act('tourNext').count(), 0); });
    await step('a wrong number gets a reason, and nothing goes in', async () => {
      await key(6).tap(); assert.match(await says(), /already a 6 in this row/); assert.equal((await game()).values[40], 0); assert.equal((await game()).mistakes, 0); assert.equal(await page.locator('.cell.bad').count(), 1); assert.equal(await page.locator('.key.spent').count(), 8); await fits('learn-wrong');
      await key(8).tap(); assert.match(await says(), /already an 8/); const y = (await key(1).boundingBox()).y; await at(0).tap(); await page.keyboard.press('ArrowUp'); await page.keyboard.press('Control+z');
      await key(3).tap(); assert.match(await says(), /^Yes!/); assert.ok(Math.abs((await key(1).boundingBox()).y - y) < 1, 'the keys stay put'); assert.equal((await game()).values[40], 3); assert.equal(await page.locator('.cell.bad').count(), 0); await key(5).tap(); assert.equal((await game()).values[40], 3); await next(); });
    await step('then a column, a box, the rule, and working out which goes where', async () => {
      for (const [i, d] of [[15, 8], [64, 7]]) { assert.equal(await page.locator('.key.spent').count(), 0); await key(d).tap(); assert.equal((await game()).values[i], d); await next(); }
      assert.match(await says(), /only rule/); await next(); await fits('learn-6'); await key(1).tap(); assert.match(await says(), /already a 1 in this row/); await key(4).tap(); await next(); await key(1).tap(); await next(); await key(2).tap(); assert.match(await says(), /already a 2 in this column/); await key(9).tap(); await next(); });
    await step('leaving and coming back keeps the place', async () => { assert.equal(await n(), '9 of 9'); await act('leave').tap(); await page.reload(); await page.locator('.continue').tap(); assert.equal(await n(), '9 of 9'); await fits('learn-9'); });
    await step('the rest is theirs, with only three tools', async () => { assert.equal(await page.locator('.tool:visible').count(), 3); assert.equal(await page.locator('.clock:visible, .key small:visible, #sub:visible').count(), 0); await act('tourEnd').tap(); assert.equal(await page.locator('#guide:visible').count(), 0); await at(2).tap(); await key(9).tap(); await page.locator('#toast.on', { hasText: 'already a 9 in this row' }).waitFor(); await shot('learn-slip'); await key(8).tap(); assert.equal((await game()).values[2], 8); await at(25).tap(); await act('hint').tap(); await page.waitForTimeout(500); await shot('learn-hint'); await act('hintMore').tap(); await page.waitForTimeout(900); await shot('learn-hint2'); await act('hintClose').tap(); await fill(await game()); await page.locator('.result', { hasText: 'You did it!' }).waitFor(); await shot('learn-done'); await page.evaluate(() => { navigator.share = async (x) => { window.shared = x; }; }); await act('shareFirst').tap(); assert.match((await page.evaluate(() => window.shared)).text, /^I just solved my first sudoku! 🎉\nhttp\S+$/); });
    await step('the second lesson waits for each tool to be tried', async () => {
      await act('tour').tap(); await page.locator('#guide').waitFor(); assert.equal(await n(), '1 of 7'); await fits('tools-1'); await at(70).tap(); await key(8).tap(); assert.equal(await n(), '2 of 7'); await fits('tools-2');
      await act('notes').tap(); assert.equal(await n(), '3 of 7'); await key(2).tap(); await key(4).tap(); assert.equal(await n(), '4 of 7'); await shot('tools-4'); await act('notes').tap(); assert.equal(await n(), '5 of 7'); await act('poss').tap(); assert.equal(await n(), '6 of 7'); await act('hint').tap(); await act('hintClose').tap(); assert.equal(await n(), '7 of 7'); await act('tourEnd').tap(); assert.equal(await page.locator('#guide:visible').count(), 0);
      await act('leave').tap(); assert.equal(await page.locator('[data-act=tour]').count(), 0); });
    await step('someone part-way through the old lesson can still play on, or start the new one', async () => {
      await page.evaluate(() => { const [x] = JSON.parse(localStorage['9x9:games']); delete x.lesson; x.tour = 3; localStorage['9x9:games'] = JSON.stringify([x]); localStorage['9x9:prefs'] = JSON.stringify({ variant: 'classic', toured: true }); }); await page.reload();
      await page.locator('.continue').tap(); assert.equal(await page.locator('#guide:visible').count(), 0); assert.equal(await page.locator('.tool:visible').count(), 7); await act('leave').tap(); await act('tour').tap(); assert.equal(await n(), '1 of 9'); });
    await step('it can be skipped, and restarted', async () => { await act('tourEnd').tap(); assert.equal(await page.locator('#guide:visible').count(), 0); await act('menu').tap(); await act('askRestart').tap(); await page.locator('#yes').tap(); assert.equal(await n(), '1 of 9'); await act('leave').tap(); await page.locator('#tabs [data-v=learn]').tap(); assert.equal(await page.locator('[data-act=tour]').count(), 10); await shot('learn-page'); });
  },
  handoff: async ({ page, ctx, act, start, daily, game, fill, shot, step }) => {
    // The browser is `page` and the app is another device's worth of storage, with a clipboard between them.
    let clip = '';
    const other = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined }), app = await other.newPage(), wrong = [];
    app.setDefaultTimeout(12000); app.on('pageerror', (e) => wrong.push(e.stack));
    for (const c of [ctx, other]) { await c.exposeFunction('clipGet', () => clip); await c.exposeFunction('clipSet', (t) => { clip = t; }); await c.addInitScript(() => { try { Object.defineProperty(navigator, 'clipboard', { value: { readText: () => window.clipGet(), writeText: (t) => window.clipSet(t) } }); } catch {} }); }
    await other.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    const on = (a) => app.locator(`[data-act="${a}"]:visible`).first(), says = (p, t) => p.locator('#toast.on', { hasText: t }).waitFor(), kept = (p, k) => p.evaluate((k) => JSON.parse(localStorage[`9x9:${k}`] || 'null'), k), snap = (n) => shots && app.screenshot({ path: `${shots}/${n}.png` });
    await page.reload(); await app.goto(url);
    await step('a link in the browser asks where to play, and the app opens the copy', async () => {
      await page.goto('about:blank'); await page.goto(`${url}#daily=2026-01-05.easy.six`); await page.locator('#to-app').waitFor(); assert.equal(await page.locator('#board').count(), 0); await page.waitForTimeout(300); await shot('handoff-ask');
      await page.locator('#to-app').tap(); await page.locator('#sheet h2', { hasText: 'Link copied' }).waitFor(); assert.equal(clip, `${url}#daily=2026-01-05.easy.six`); await shot('handoff-copied'); await act('closeSheet').tap();
      await snap('handoff-app-new'); clip = `Emoji and words 🟩\n${clip}`; await on('openCopied').tap(); await app.locator('#board').waitFor(); const g = (await kept(app, 'games'))[0]; assert.deepEqual([g.date, g.variant, g.diff], ['2026-01-05', 'six', 'easy']); await on('leave').tap(); });
    await step('playing here still works, and the last choice comes first', async () => {
      await page.goto('about:blank'); await page.goto(`${url}#daily=2026-01-05.easy.six`); assert.equal(await page.locator('#sheet .btn').first().getAttribute('id'), 'to-app'); await page.locator('#play-here').tap(); await page.locator('#board').waitFor(); await act('leave').tap(); });
    await step('anything else on the clipboard is explained', async () => {
      for (const t of ['', 'milk, eggs', 'https://example.com/#p=1', '{"app":"9x9"}']) { clip = t; await on('openCopied').tap(); await says(app, 'Copy a 9×9 link first'); assert.equal(await app.locator('#board').count(), 0); }
      await app.evaluate(() => { navigator.clipboard.readText = () => Promise.reject(new Error('no')); }); await on('openCopied').tap(); await says(app, 'tap Paste if it asks'); await app.reload(); });
    await step('scores add up, both ways, and never twice', async () => {
      // One finished and one half done in the browser, and one finished in the app.
      await fill(await daily('easy', 'six')); await page.locator('.result').waitFor(); await act('quit').tap(); const half = await start('medium'); await fill(half, 3); await act('leave').tap();
      await on('play').tap(); await app.locator('[data-act=type][data-v=six]').tap(); await app.locator('[data-act=newGame][data-d=beginner]').tap(); await app.locator('#board').waitFor(); const mine = (await kept(app, 'games'))[0];
      for (const i of empties(mine)) { if (await app.locator('.result').count()) break; if (await app.locator(`.cell[data-i="${i}"] b`).count()) continue; await app.locator(`.cell[data-i="${i}"]`).click(); await app.keyboard.press(mine.solution[i]); } await app.locator('.result').waitFor(); await on('quit').tap();
      await act('settings').tap(); await act('copyScores').tap(); await says(page, 'Scores copied'); await act('copyScores').scrollIntoViewIfNeeded(); await shot('handoff-settings'); await act('closeSheet').tap();
      await on('settings').tap(); await on('pasteScores').tap(); await says(app, 'Added 1 result'); await snap('handoff-added');
      const rs = await kept(app, 'records'); assert.deepEqual(rs.map((r) => r.d).sort(), ['beginner', 'easy']); const got = (await kept(app, 'games')).find((x) => x.id === half.id); assert.equal(got.values.filter(Boolean).length, [...half.given].filter((c) => c !== '0').length + 3);
      await on('settings').tap(); await on('pasteScores').tap(); await says(app, 'already here'); assert.equal((await kept(app, 'records')).length, 2);
      await on('settings').tap(); await on('copyScores').tap(); await on('closeSheet').tap(); await act('settings').tap(); await act('pasteScores').tap(); await says(page, 'Added 1 result'); assert.equal((await kept(page, 'records')).length, 2);
      await app.reload(); await app.locator('#tabs [data-v=stats]').tap(); assert.equal(await app.locator('.figures dd').first().textContent(), '2'); await app.locator('#tabs [data-v=home]').tap();
      await app.locator('.continue').first().waitFor(); await app.evaluate(() => localStorage.clear()); await app.reload(); });
    await step('a brand new app offers to bring them, and a small screen fits', async () => {
      await app.setViewportSize({ width: 320, height: 568 }); await on('bring').tap(); await app.waitForTimeout(300); await snap('handoff-bring'); assert.ok(await app.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await on('pasteScores').tap(); await says(app, 'Added 2 results'); assert.equal(await on('bring').count(), 0); });
    await step('it can go in during a game without disturbing it', async () => {
      await app.setViewportSize({ width: 390, height: 664 }); await on('play').tap(); await app.locator('[data-act=type][data-v=classic]').tap(); await app.locator('[data-act=newGame][data-d=hard]').tap(); await app.locator('#board').waitFor(); const g = (await kept(app, 'games'))[0] ; await app.waitForTimeout(2600);
      const i = empties(g)[0]; await app.locator(`.cell[data-i="${i}"]`).tap(); await app.locator(`.key[data-d="${g.solution[i]}"]`).tap(); await on('menu').tap(); await on('settings').tap(); await on('pasteScores').tap(); await says(app, 'already here'); const now = (await kept(app, 'games')).filter((x) => x.id === g.id); assert.equal(now.length, 1); assert.equal(now[0].values[i], +g.solution[i]); assert.ok(await app.locator('#board').isVisible()); });
    assert.deepEqual(wrong, []); await other.close();
  },
  links: async ({ pick, page, act, daily, start, game, fill, shot, step }) => {
    // Shares it, wipes the phone, then opens the link as a friend would.
    const mock = () => page.evaluate(() => { window.shared = null; navigator.share = async (x) => { window.shared = x; }; });
    const link = async (name) => { await mock(); await act(name).first().tap(); const { text, url: link = '' } = await page.evaluate(() => window.shared); return `${text} ${link}`.trim().match(/http\S+$/)[0]; };
    const friend = async (to) => { await page.evaluate(() => { localStorage.clear(); localStorage['9x9:installAsked'] = Date.now(); }); await page.goto('about:blank'); await page.goto(to); };
    const same = (a, b) => assert.deepEqual([b.given, b.variant, b.solution, b.date], [a.given, a.variant, a.solution, a.date]);
    const board = async () => { await page.locator('#board').waitFor({ timeout: 40000 }); return game(); }, day = (n) => page.evaluate((n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }, n);
    const put = (k, v) => page.evaluate(([k, v]) => { localStorage[`9x9:${k}`] = JSON.stringify(v); }, [k, v]), done = { t: 100, on: true, m: 0, h: 0, p: 0, marks: new Array(9).fill(0) }, home = page.url().split('#')[0];
    await step('an emoji hat-trick opens those three emoji dailies', async () => {
      const k = await day(0); await put('daily', { [k]: { 'emoji:easy': done, 'emoji:medium': done, 'emoji:hard': done } }); await put('prefs', { variant: 'emoji' }); await page.reload(); await page.locator('#tabs [data-v=daily]').tap();
      const to = await link('shareHat'); assert.match(to, /\.all\.emoji123$/); await friend(to); const rows = page.locator('[data-act=playLinked]'); await rows.first().waitFor(); assert.deepEqual(await rows.locator('strong').allTextContents(), ['Easy Emoji', 'Medium Emoji', 'Hard Emoji']); await page.waitForTimeout(400); await shot('links-hat');
      await rows.nth(1).tap(); const g = await board(); assert.deepEqual([g.kind, g.date, g.variant, g.diff], ['daily', k, 'emoji', 'medium']); await act('leave').tap(); });
    await step('a day of different types opens exactly those, on that day', async () => {
      const k = await day(3); await put('daily', { [k]: { 'classic:evil': done, 'six:easy': done, 'thermo:hard': done } }); await page.reload(); await page.locator('#tabs [data-v=daily]').tap(); const cell = page.locator(`[data-act=pickDay][data-k="${k}"]`); if (!(await cell.count())) await act('month').tap(); await cell.first().tap();
      const to = await link('shareDay'); await friend(to); assert.deepEqual(await page.locator('[data-act=playLinked] strong').allTextContents(), ['Evil', 'Hard Thermo', 'Easy 6×6']); await page.locator('[data-act=playLinked]').nth(2).tap(); const g = await board(); assert.deepEqual([g.date, g.variant, g.diff], [k, 'six', 'easy']); await act('leave').tap(); });
    await step('one daily opens that daily, finished or not', async () => {
      await friend(home); const a = await daily('easy'); await act('menu').tap(); const half = await link('sharePuzzle'); await fill(a); await page.locator('.result').waitFor(); const to = await link('shareResult'); assert.equal(half, to); await friend(to); same(a, await board()); await act('leave').tap(); });
    await step('last week’s boss is still last week’s boss', async () => {
      const k = await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() - d.getDay() - 7); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
      await friend(`${home}#boss=${k}`); const a = await board(); assert.deepEqual([a.kind, a.date], ['boss', k]); await fill(a); await page.locator('.result').waitFor({ timeout: 20000 }); const to = await link('shareResult'); assert.ok(to.endsWith(`#boss=${k}`)); await act('quit').tap(); await page.locator('#tabs [data-v=stats]').tap(); assert.equal(await link('shareRecord'), to); await friend(to); same(a, await board()); await act('leave').tap(); });
    for (const v of ['classic', 'diagonal', 'hyper', 'killer', 'thermo', 'arrow', 'six', 'letters', 'emoji']) await step(`${v}: a result, the reply, and one from Stats all open the same puzzle`, async () => {
      await friend(home); const a = await start('easy', v); await fill(a); await page.locator('.result').waitFor(); const first = await link('shareResult'); await act('quit').tap();
      await put('replays', []); await page.reload(); await page.locator('#tabs [data-v=stats]').tap(); const old = await link('shareRecord'); assert.equal(old.replace(/\.\d{18}$/, ''), first.replace(/\.\d{18}$/, ''));
      await friend(first); await page.locator('#yes').tap(); const b = await board(); same(a, b); await fill(b); await page.locator('.result').waitFor(); const reply = await link('shareResult');
      await friend(reply); await page.locator('#yes').tap(); same(a, await board()); await act('leave').tap(); });
    await step('the first lesson, and links that make no sense', async () => {
      await friend(`${home}#learn=rules`); assert.equal((await board()).lesson, 'rules'); await act('leave').tap();
      for (const bad of ['daily=2026-01-05.all', 'daily=2026-01-05.all.nope12-six9', 'daily=2026-02-31.easy', 'daily=2026-01-05.easy.constructor']) { await friend(`${home}#${bad}`); await page.locator('#tabs').waitFor(); assert.equal(await page.locator('[data-act=playLinked]').count(), 0); } });
  },
  lessons: async ({ pick, page, act, at, key, game, fill, shot, step }) => {
    const { LESSONS } = await import('../js/tour.js'), says = () => page.locator('#guide p').textContent();
    for (const v of ['diagonal', 'hyper', 'killer', 'thermo', 'arrow', 'six', 'letters', 'emoji']) await step(`${v}: its lesson can be played right through`, async () => {
      const { stops, puzzle } = LESSONS[v]; await pick(v); if (v === 'diagonal') await shot('lessons-home'); await page.locator(`.card.learn[data-k=${v}]`).tap(); await page.locator('#guide').waitFor();
      for (const [k, s] of stops.entries()) {
        for (const [w, h] of [[320, 568], [390, 664]]) { await page.setViewportSize({ width: w, height: h }); assert.deepEqual(await page.evaluate(() => {
          const R = [...document.querySelectorAll('.board, .key, .tool, #guide')].filter((el) => el.getClientRects().length).map((el) => el.getBoundingClientRect()), wrong = [];
          if (R.some((r) => r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)) wrong.push('off screen');
          if (R.some((a, i) => R.some((b, j) => j > i && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2))) wrong.push('overlapping'); return wrong; }), [], `${v} ${k} ${w}`); }
        await shot(`lesson-${v}-${k + 1}`);
        if (s.end) { await act('tourEnd').tap(); break; }
        if (s.at != null) { const d = +puzzle.solution[s.at], bad = d === 1 ? 2 : 1; await key(bad).tap(); assert.match(await says(), /(has to be|makes|add up to|already).*so try another/); assert.equal((await game()).values[s.at], 0); if (k === stops.length - 2) await shot(`lesson-${v}-wrong`); await key(d).tap(); assert.equal((await game()).values[s.at], d); }
        await act('tourNext').tap();
      }
      await fill(await game()); await page.locator('.result').waitFor(); await shot(`lesson-${v}-end`); await act('quit').tap(); assert.equal(await page.evaluate(() => JSON.parse(localStorage['9x9:records'] || '[]').length), 0);
    });
    await step('it’s on the difficulty page and in the game menu too, and doesn’t lose the game', async () => {
      await page.locator('#tabs [data-v=daily]').tap(); await page.locator('[data-act=variant][data-v=thermo]').tap(); assert.equal(await page.locator('[data-act=tour][data-k=thermo]').count(), 1);
      await pick('arrow'); await page.locator('[data-act=newGame][data-d=easy]').tap(); await page.locator('#board').waitFor(); const { id } = await game(); await act('menu').tap(); await page.locator('#sheet [data-act=tour]').tap(); assert.equal((await game()).lesson, 'arrow');
      await act('leave').tap(); assert.ok(await page.evaluate((id) => JSON.parse(localStorage['9x9:games']).some((x) => x.id === id), id)); });
  },
  keys: async ({ pick, page, act, start, shot, step }) => {
    const sizes = () => page.locator('.key').evaluateAll((k) => k.map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), Math.round(r.top)]; }));
    await step('number keys are big enough for a thumb, on two rows', async () => {
      await start('easy', 'classic');
      for (const [w, h] of [[320, 568], [375, 553], [390, 664], [430, 932]]) { await page.setViewportSize({ width: w, height: h }); const k = await sizes(); assert.equal(new Set(k.map((x) => x[2])).size, 2); assert.ok(k.every((x) => x[0] >= 56 && x[1] >= 44), `${w}: ${k[0]}`); await shot(`keys-${w}`); } });
    await step('someone who had the old single row gets them too, and 3×3 stays 3×3', async () => {
      for (const [pad, rows] of [['row', 2], ['grid', 3]]) { await page.setViewportSize({ width: 390, height: 664 }); await page.evaluate((pad) => { const s = JSON.parse(localStorage['9x9:settings'] || '{}'); delete s.keys; localStorage['9x9:settings'] = JSON.stringify({ ...s, pad }); }, pad); await page.reload(); await page.locator('.continue').tap(); await page.locator('#board').waitFor(); assert.equal(new Set((await sizes()).map((x) => x[2])).size, rows); } });
    await step('one row is still there to choose', async () => { await act('menu').tap(); await page.locator('#sheet [data-act=settings]').tap(); await page.locator('#sheet [data-v=row]').tap(); await act('closeSheet').first().tap(); assert.equal(new Set((await sizes()).map((x) => x[2])).size, 1); });
  },
  watch: async ({ pick, page, act, shot, step }) => {
    await step('every technique has a worked example', async () => {
      await page.locator('#tabs [data-v=learn]').tap(); const keys = await page.locator('.techs [data-act=watch]').evaluateAll((b) => b.map((x) => x.dataset.k)); assert.equal(keys.length, 40);
      for (const k of keys) { await page.locator(`[data-act=watch][data-k=${k}]`).tap(); let n = 1; while (await act('sceneNext').count()) { await act('sceneNext').tap(); n++; } assert.ok(n > 1, k); if (['uniqueRectangle', 'bug', 'colouring', 'jellyfish'].includes(k)) { await page.waitForTimeout(500); await shot(`w-${k}`); } await act('leave').tap(); } });
  },
  scan: async ({ pick, page, act, at, game, shot, step }) => {
    // A slightly turned, unevenly lit picture of a printed puzzle, drawn here.
    const P = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
    const photo = (turn, blank) => page.evaluate(([p, t, no]) => { const c = document.createElement('canvas'); c.width = 1500; c.height = 2000; const x = c.getContext('2d'); x.fillStyle = '#e9e4d8'; x.fillRect(0, 0, 1500, 2000); x.translate(750, 1000); x.rotate(t); x.fillStyle = x.strokeStyle = '#222'; x.font = '30px Georgia, serif'; for (let y = -900; y < -600; y += 45) x.fillText('Fill the grid so that every row, column and box contains 1 to 9.', -520, y);
      if (!no) { for (let k = 0; k <= 9; k++) { x.lineWidth = k % 3 ? 2 : 7; x.beginPath(); x.moveTo(-495 + k * 110, -495); x.lineTo(-495 + k * 110, 495); x.moveTo(-495, -495 + k * 110); x.lineTo(495, -495 + k * 110); x.stroke(); } x.font = '74px Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; [...p].forEach((d, i) => +d && x.fillText(d, -440 + (i % 9) * 110, -436 + ((i / 9) | 0) * 110)); }
      x.setTransform(1, 0, 0, 1, 0, 0); const s = x.createLinearGradient(0, 0, 1500, 2000); s.addColorStop(0, '#0000'); s.addColorStop(1, '#0008'); x.fillStyle = s; x.fillRect(0, 0, 1500, 2000); return c.toDataURL('image/jpeg', 0.8).split(',')[1]; }, [P, turn, blank]);
    const send = async (b64) => { const [f] = await Promise.all([page.waitForEvent('filechooser'), (async () => { if (!(await page.locator('[data-act=scan]:visible').count())) { await page.locator('#tabs [data-v=home]').tap(); await act('play').tap(); } await act('scan').tap(); })()]); await f.setFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') }); };
    await step('a photo becomes a puzzle to check, then play', async () => { await send(await photo(0.06)); await page.locator('#toast.on').waitFor(); assert.match(await page.locator('#toast').textContent(), /Read 30 numbers/); await shot('scan'); await act('draftPlay').tap(); assert.equal((await game()).given, P); await act('leave').tap(); });
    await step('sideways works, and no grid gets advice', async () => { await send(await photo(Math.PI / 2 - 0.04)); await page.locator('#toast.on', { hasText: 'Read 30' }).waitFor(); await act('draftPlay').tap(); assert.equal((await game()).given, P); await act('leave').tap(); await send(await photo(0, true)); await page.locator('#sheet h2', { hasText: 'Couldn’t read' }).waitFor(); await page.locator('#sheet [data-act=create]').tap(); assert.equal(await page.locator('#sheet:visible').count(), 0); });
  },
  lineswin: async ({ pick, page, act, game, start, fill, shot, step }) => {
    for (const v of ['thermo', 'arrow']) await step(`${v}: a daily wins, replays, and leaves a ghost to race`, async () => {
      await pick(v); await page.locator('[data-act=newGame][data-d=easy]').tap(); await page.locator('#board').waitFor(); const g = await game(); assert.equal(g.kind, 'daily'); assert.ok(g.lines.length);
      await fill(g); await page.locator('.result').waitFor(); await act('replay').tap(); await page.locator('#film').waitFor(); assert.equal(await page.locator('.under .line').count(), g.lines.length); await act('leave').tap(); await page.locator('.result').waitFor(); await act('quit').tap();
      assert.ok(await page.evaluate((v) => JSON.parse(localStorage['9x9:ghosts'])[`${v}:easy`], v)); const b = await start('easy', v); assert.equal(b.kind, 'normal'); await page.waitForTimeout(600); assert.ok(await page.locator('#race').isVisible()); await shot(`lineswin-${v}`); await act('leave').tap();
    });
  },
  lines: async ({ pick, daily, page, act, at, key, game, start, fill, shot, step }) => {
    const themes = ['day', 'paper', 'night', 'black'], set = (s) => page.evaluate((x) => { localStorage['9x9:settings'] = JSON.stringify({ ...JSON.parse(localStorage['9x9:settings'] || '{}'), ...x }); }, s);
    const back = async () => { await page.reload(); await page.locator('.continue').tap(); await page.locator('#board').waitFor(); };
    await step('nine types wrap tidily, three to a row', async () => { await page.locator('#tabs [data-v=daily]').tap();
      for (const w of [320, 390]) { await page.setViewportSize({ width: w, height: 664 });
        const rows = await page.locator('[data-act=variant]').evaluateAll((b) => { const out = {}; for (const x of b) { const r = x.getBoundingClientRect(); (out[Math.round(r.top)] ||= []).push(Math.round(r.width)); if (x.scrollWidth > x.clientWidth + 1 || r.right > innerWidth) out.over = [x.textContent]; } return out; });
        assert.ok(!rows.over, rows.over?.[0]); assert.deepEqual(Object.values(rows).map((r) => r.length), [3, 3, 3]); await shot(`lines-home-${w}`); } });
    for (const v of ['thermo', 'arrow']) {
      await pick(v); assert.equal(await page.locator('[data-act=newGame]').count(), 5); if (v === 'thermo') await shot('lines-levels');
      const g = await start('medium', v), sol = [...g.solution].map(Number), free = (l) => l.cells.every((i) => g.given[i] === '0');
      await step(`${v}: every line is drawn, and the header follows the selected one`, async () => {
        assert.equal(await page.locator('.under .line').count(), g.lines.length); const l = g.lines.find(free); await at(l.cells[1]).tap(); assert.equal(await page.locator('.line.hot').count(), 1);
        assert.match(await page.locator('#sub').textContent(), v === 'thermo' ? /^Thermo: \d to \d$/ : /^Circle is/); assert.match(await at(l.cells[0]).getAttribute('aria-label'), v === 'thermo' ? /bulb of a thermometer/ : /circle of an arrow/); });
      await step(`${v}: possibles keep to the lines`, async () => { const l = g.lines.find(free); await act('poss').tap(); await at(l.cells[0]).tap(); const seen = await at(l.cells[0]).locator('i').allTextContents(), top = v === 'thermo' ? 9 - l.cells.length + 1 : 9; assert.ok(seen.length && seen.every((d) => +d <= top && (v === 'thermo' || +d >= l.cells.length - 1)), seen.join()); assert.ok(seen.includes(String(sol[l.cells[0]]))); await act('poss').tap(); });
      await step(`${v}: readable in every theme, on a small phone, with notes and colours`, async () => {
        const l = g.lines.filter(free)[0], m = g.lines.filter((x) => x !== l)[0];
        await act('leave').tap(); await page.evaluate(([id, cells, more]) => { const all = JSON.parse(localStorage['9x9:games']), x = all.find((y) => y.id === id); cells.forEach((i, k) => { x.notes[i] = 511 >> (k * 2); }); more.forEach((i, k) => { x.colors[i] = k + 1; }); localStorage['9x9:games'] = JSON.stringify(all); }, [g.id, l.cells, m.cells]);
        for (const theme of themes) { await set({ theme, errors: 'answers' }); await back(); await page.setViewportSize(theme === 'paper' ? { width: 320, height: 568 } : { width: 390, height: 664 }); await at(l.cells[1]).tap(); await page.waitForTimeout(150); await shot(`lines-${v}-${theme}`); }
        assert.equal(await page.evaluate(() => { const b = document.querySelector('.board').getBoundingClientRect(), u = document.querySelector('.under').getBoundingClientRect(); return Math.round(b.width - u.width); }), 0);
        await set({ theme: 'day' }); });
      await step(`${v}: "Repeats" flags a broken line, and Why? explains it`, async () => {
        await set({ errors: 'rules' }); await back();
        const see = (a, b) => a % 9 === b % 9 || (a / 9 | 0) === (b / 9 | 0) || ((a % 9 / 3 | 0) === (b % 9 / 3 | 0) && (a / 27 | 0) === (b / 27 | 0));
        // Right everywhere else on the line, then a number that only the line objects to.
        let hit; for (const l of g.lines.filter(free)) for (const i of l.cells) for (let d = 1; d <= 9 && !hit; d++) { if (d === sol[i] || l.cells.some((c) => c !== i && see(c, i) && sol[c] === d) || [...g.given].some((x, c) => +x === d && see(c, i))) continue; const k = l.cells.indexOf(i), s = l.cells.map((c) => (c === i ? d : sol[c])); if (v === 'thermo' ? (k && s[k - 1] >= d) || (k < s.length - 1 && s[k + 1] <= d) : true) hit = { l, i, d }; }
        assert.ok(hit); const { l, i, d } = hit;
        for (const c of l.cells) if (c !== i) { await at(c).tap(); await key(sol[c]).tap(); assert.doesNotMatch(await at(c).getAttribute('class'), /bad/); }
        await at(i).tap(); await key(d).tap(); assert.match(await at(i).getAttribute('class'), /bad/); assert.ok(await page.locator('.cell.bad').count() > 1); await shot(`lines-${v}-wrong`);
        await act('hint').tap(); assert.match(await page.locator('#hintbox h2').textContent(), /Why not/); while (await act('sceneNext').count()) await act('sceneNext').tap(); assert.match(await page.locator('#hintbox p').textContent(), v === 'thermo' ? /^On this thermometer, .* at (least|most) \d/ : /arrow/); await shot(`lines-${v}-why`); await act('hintApply').tap(); assert.equal(await page.locator('.cell.bad').count(), 0); });
      await step(`${v}: hints show the line they use, and it can be finished`, async () => {
        let lit = 0; for (let k = 0; k < 40 && lit < 2; k++) { await act('hint').tap(); await act('hintMore').tap(); for (;;) { if (await page.locator('.line.hot').count()) { if (!lit) { await page.waitForTimeout(300); await shot(`lines-${v}-hint`); } lit++; } if (!await act('sceneNext').count()) break; await act('sceneNext').tap(); } await act('hintApply').tap(); }
        assert.ok(lit); const now = await game(); assert.deepEqual(now.lines, g.lines); for (const i of empties(now)) if (!now.values[i]) { await at(i).click(); await page.keyboard.press(now.solution[i]); if (await page.locator('.result').count()) break; } await page.locator('.result').waitFor(); });
      await step(`${v}: a replay keeps its lines`, async () => { await act('replay').tap(); await page.locator('#film').waitFor(); assert.equal(await page.locator('.under .line').count(), g.lines.length); await act('leave').tap(); await page.evaluate(() => { navigator.share = async (x) => { window.shared = x; }; }); });
      await step(`${v}: a shared link brings the same puzzle, and a tampered one is refused`, async () => {
        await act('shareResult').tap(); const link = (await page.evaluate(() => window.shared)).text.match(/http\S+$/)[0]; assert.match(link, /&l=[\d.]+/);
        await page.goto('about:blank'); await page.goto(link); await page.locator('#yes').tap(); const x = await game(); assert.deepEqual(x.lines, g.lines); assert.equal(x.given, g.given); assert.equal(x.variant, v); assert.equal(await page.locator('.under .line').count(), g.lines.length);
        for (const bad of [link.replace(/&l=[\d.]+/, ''), link.replace(/&l=[\d.]+/, '&l=4022.4122'), link.replace(/&l=[\d.]+/, '&l=<b>'), link.replace(/&l=[\d.]+/, '&l=4022')]) { await page.goto('about:blank'); await page.goto(bad); await page.locator('#toast.on').waitFor(); assert.equal(await page.locator('#board').count(), 0); } });
      await step(`${v}: the daily is the same one each time`, async () => { const a = await daily('hard', v); assert.equal(a.kind, 'daily'); assert.ok(a.lines.length); await act('leave').tap(); assert.equal(await page.locator('[data-act=playDaily]').count(), 5); if (v === 'thermo') await shot('lines-daily'); await page.evaluate(() => { localStorage['9x9:games'] = '[]'; localStorage.removeItem('9x9:pool'); }); await page.reload(); const b = await daily('hard', v); assert.equal(b.given, a.given); assert.deepEqual(b.lines, a.lines); await act('leave').tap(); });
    }
    await step('Learn describes both and shows their techniques', async () => {
      await page.locator('#tabs [data-v=learn]').tap(); for (const k of ['thermoLimits', 'thermoPair', 'arrowTotals', 'arrowHome']) { await page.locator(`[data-act=watch][data-k=${k}]`).tap(); assert.ok(await page.locator('.line.hot').count()); while (await act('sceneNext').count()) await act('sceneNext').tap(); await page.waitForTimeout(300); await shot(`lines-w-${k}`); await act('leave').tap(); }
      await page.locator('[data-act=practise][data-k=thermoHome]').tap(); await page.locator('.tools').waitFor(); assert.ok(await page.locator('.under .line').count()); await act('leave').tap(); });
    await step('Stats and typing a puzzle in cope with the new types', async () => { await page.setViewportSize({ width: 320, height: 568 }); await page.locator('#tabs [data-v=stats]').tap(); await page.locator('[data-act=statVariant][data-v=arrow]').tap(); assert.equal(await page.locator('tbody tr').count(), 5); await shot('lines-stats'); await page.locator('#tabs [data-v=home]').tap(); await act('play').tap(); await act('create').tap(); assert.equal(await page.locator('[data-act=draftVariant]').count(), 4); });
  },
};
const only = process.argv[3]?.split(','); // run some groups: node tests/ui.mjs "" tour,scan
if (only) for (const n of Object.keys(groups)) if (!only.includes(n)) delete groups[n];
// Six at a time keeps a small machine responsive.
const queue = Object.entries(groups), results = [];
await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) { const [n, fn] = queue.shift(); results.push(...await Promise.allSettled([run(n, fn)])); } }));
const failed = results.filter((r) => r.status === 'rejected');
failed.forEach((f) => console.error(f.reason));
console.log(failed.length ? `${failed.length} group(s) failed` : 'All good.');
await browser.close(); server.close(); server.closeAllConnections();
process.exitCode = failed.length ? 1 : 0;
