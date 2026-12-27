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
  if (group !== 'install') await ctx.addInitScript(() => { localStorage['9x9:installAsked'] ??= Date.now(); });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const shot = (n) => shots && page.screenshot({ path: `${shots}/${n}.png` });
  const cell = (i) => page.locator('.cell').nth(i);
  const key = (d) => page.locator('.key').nth(d - 1);
  const act = (a) => page.locator(`[data-act="${a}"]:visible`).first();
  const game = () => page.evaluate(() => JSON.parse(localStorage['9x9:games'])[0]);
  const step = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e) { await shot(`failure-${group}`); console.log('FAIL', name); throw e; } };
  await page.goto(url);
  await fn({ page, ctx, shot, cell, key, act, game, step });
  assert.deepEqual(errors, [], group);
  await ctx.close();
}
const empties = (g) => [...g.given].map((c, i) => (c === '0' ? i : -1)).filter((i) => i >= 0);

const groups = {
  play: async ({ page, ctx, shot, cell, key, act, game, step }) => {
    await step('home lists seven difficulties and has no text boxes', async () => { assert.equal(await page.locator('[data-act=newGame]').count(), 7); assert.equal(await page.locator('input, textarea, [contenteditable]').count(), 0); await shot('home'); });
    await page.locator('[data-d=hard]').click(); await page.locator('#board').waitFor();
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
  possibles: async ({ page, ctx, shot, cell, key, act, game, step }) => {
    await page.locator('[data-d=hard]').click(); await page.locator('#board').waitFor();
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
    await step('holding a number locks it', async () => { const d = +g.solution[e[3]], b = await key(d).boundingBox(); await page.mouse.move(b.x + 9, b.y + 9); await page.mouse.down(); await page.waitForTimeout(450); await page.mouse.up(); assert.match(await key(d).getAttribute('class'), /locked/); await cell(e[3]).tap(); assert.equal((await game()).values[e[3]], d); await shot('locked'); if (await page.locator('.key.locked').count()) await key(d).tap(); });
    await step('colours', async () => { await cell(e[4]).tap(); await act('colour').tap(); await key(4).tap(); assert.equal((await game()).colors[e[4]], 4); await shot('colour'); await act('colour').tap(); });
    await step('pause hides the board', async () => { await page.locator('#clock').tap(); assert.ok(await page.locator('#cover').isVisible()); await shot('paused'); await page.locator('#cover').tap(); });
    await step('hint clears wrong numbers first', async () => { await cell(e[1]).tap(); await key((+g.solution[e[1]] % 9) + 1).tap(); await act('hint').tap(); assert.match(await page.locator('#hintbox').textContent(), /wrong/); await act('hintApply').tap(); assert.equal((await game()).values[e[1]], 0); });
  },
  finish: async ({ page, ctx, shot, cell, key, act, game, step }) => {
    await page.locator('[data-d=hard]').click(); await page.locator('#board').waitFor();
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
    await step('done goes home, result is kept', async () => { await act('leave').tap(); await page.locator('[data-act=newGame]').first().waitFor(); await page.locator('[data-v=stats]').tap(); assert.match(await page.locator('.figures dd').first().textContent(), /^1$/); await shot('stats'); });
  },
  daily: async ({ page, ctx, shot, cell, key, act, game, step }) => {
    await step('daily starts and resumes after a reload', async () => { await page.locator('#tabs [data-v=daily]').tap(); await act('playDaily').tap(); await page.locator('#board').waitFor(); const id = (await game()).id; await page.reload(); await page.locator('.continue').tap(); assert.equal((await game()).id, id); await act('leave').tap(); await shot('daily'); });
    await step('back gesture steps back inside the app', async () => { await act('playDaily').tap(); await page.locator('#board').waitFor(); await page.goBack(); await page.locator('[data-act=newGame]').first().waitFor(); });
  },
  practice: async ({ page, ctx, shot, cell, key, act, game, step }) => {
    await step('practice', async () => { await page.locator('#tabs [data-v=learn]').tap(); await shot('learn'); await page.locator('[data-k=chain]').tap(); await page.locator('#board').waitFor({ timeout: 30000 }); await act('hint').tap(); await act('hintMore').tap(); assert.match(await page.locator('#hintbox h2').textContent(), /chain/i); while (await act('sceneNext').count()) await act('sceneNext').tap(); await page.waitForTimeout(700); await shot('chain'); await act('hintClose').tap(); await act('leave').tap(); });
  },
  create: async ({ page, ctx, shot, cell, key, act, game, step }) => {
    await step('typing in a puzzle', async () => {
      await page.locator('#tabs [data-v=home]').tap(); await act('create').tap();
      for (const c of '530070000600195000098000060800060003400803001700020006060000280000419005000080079') await (c === '0' ? act('erase') : key(+c)).tap();
      await shot('create'); await act('draftPlay').tap(); assert.equal((await game()).kind, 'custom'); await act('leave').tap(); });
    await step('shared links open', async () => { await page.goto(`${url}#p=530070000600195000098000060800060003400803001700020006060000280000419005000080079&v=classic`); await page.locator('#board').waitFor(); await act('leave').tap(); });
  },
  settings: async ({ page, ctx, shot, cell, key, act, game, step }) => {
    await step('variants', async () => { for (const v of ['diagonal', 'hyper']) { await page.locator(`[data-act=variant][data-v=${v}]`).tap(); await page.locator('[data-d=medium]').tap(); await page.locator('#board').waitFor(); await page.locator('.cell:not(.given)').first().tap(); await shot(v); await act('leave').tap(); } });
    await step('settings and themes', async () => { await act('settings').tap(); await shot('settings'); for (const t of ['paper', 'night', 'black']) { await page.locator(`[data-k=theme][data-v=${t}]`).tap(); assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), t); } await page.locator('[data-k=theme][data-v=night]').tap(); await page.locator('[data-k=pad][data-v=grid]').tap(); await page.locator('[data-k=errors][data-v=rules]').tap(); await act('closeSheet').tap(); await shot('home-night'); await page.locator('.continue').tap(); await act('poss').tap(); await page.locator('.cell:not(.given)').nth(5).tap(); await shot('night-grid'); });
  },
  install: async ({ page, act, shot, step }) => {
    await step('a browser tab explains how to install', async () => { await page.locator('#sheet[data-kind=install]').waitFor(); assert.match(await page.locator('#sheet').textContent(), /Add to Home Screen/); await page.waitForTimeout(300); await shot('install'); await act('closeSheet').tap(); await page.reload(); await page.waitForTimeout(1900); assert.equal(await page.locator('#sheet:visible').count(), 0); assert.ok(await page.locator('.text-btn[data-act=install]').isVisible()); });
  },
  share: async ({ page, act, cell, key, game, shot, step }) => {
    await step('a finished daily shares as emoji', async () => {
      await page.evaluate(() => { navigator.share = async (x) => { window.shared = x; }; });
      await page.locator('[data-act=playDaily]').tap(); await page.locator('#board').waitFor();
      const g = await game(), e = empties(g);
      await cell(e[0]).tap(); await key((+g.solution[e[0]] % 9) + 1).tap(); // slip in the first cell's box
      await act('hint').tap(); await act('hintApply').tap();
      for (const i of e) { if (await page.locator('.result').count()) break; await cell(i).click(); await page.keyboard.press(g.solution[i]); }
      await page.locator('.result').waitFor(); await page.waitForTimeout(400); await shot('share');
      await act('shareResult').tap();
      const { text } = await page.evaluate(() => window.shared); console.log(text.replace(/^/gm, '     | '));
      const rows = text.split('\n').filter((l) => /^[🟩🟨🟥]{3}$/u.test(l)); assert.equal(rows.length, 3);
      assert.equal([...rows.join('')].filter((c) => c === '🟥').length, 1); assert.match(text, /❌ 1 {2}💡 1/); assert.match(text, /#daily$/); assert.ok(!text.includes(g.given));
      await act('quitTo').tap(); await act('shareDaily').tap(); assert.equal((await page.evaluate(() => window.shared)).text, text);
    });
  },
  hints: async ({ page, act, shot, step }) => {
    // The hint from the screenshot: the 27 December daily opens with a hidden single.
    await page.clock.setFixedTime(new Date('2026-12-27T12:00:00')); await page.reload();
    await step('a hint plays itself through', async () => {
      await page.locator('[data-act=playDaily]').tap(); await page.locator('#board').waitFor(); await act('hint').tap(); await act('hintMore').tap();
      assert.match(await page.locator('.player').textContent(), /Step 1 of 5/); await page.locator('.player', { hasText: 'Step 2 of 5' }).waitFor(); await page.waitForTimeout(800); await shot('anim2');
      await page.locator('.player', { hasText: 'Step 5 of 5' }).waitFor({ timeout: 15000 }); await page.waitForTimeout(700); await shot('anim5');
      assert.equal(await page.locator('.cell.src').count(), 3); assert.equal(await page.locator('.cell.blocked').count(), 6);
    });
    await step('steps can be taken by hand', async () => { await act('sceneBack').tap(); assert.match(await page.locator('.player').textContent(), /Step 4/); await page.waitForTimeout(3500); assert.match(await page.locator('.player').textContent(), /Step 4/); await act('sceneNext').tap(); await act('sceneReplay').tap(); assert.match(await page.locator('.player').textContent(), /Step 1/); await act('hintApply').tap(); assert.equal(await page.locator('.beam').count(), 0); });
  },
  techniques: async ({ page, act, shot, step }) => {
    for (const k of ['nakedSingle', 'xWing', 'xyWing', 'contradiction']) await step(`explains ${k}`, async () => {
      await page.locator('#tabs [data-v=learn]').tap(); await page.locator(`[data-act=practise][data-k=${k}]`).tap(); await page.locator('#board').waitFor({ timeout: 30000 });
      await act('hint').tap(); await act('hintMore').tap(); await act('sceneNext').tap(); await page.waitForTimeout(700); await page.waitForTimeout(k === 'contradiction' ? 1500 : 0); await shot(`s-${k}`);
      while (await act('sceneNext').count()) await act('sceneNext').tap(); await page.waitForTimeout(700); await shot(`e-${k}`); await act('hintClose').tap(); await act('leave').tap();
    });
  },
};
const results = await Promise.allSettled(Object.entries(groups).map(([n, fn]) => run(n, fn)));
const failed = results.filter((r) => r.status === 'rejected');
failed.forEach((f) => console.error(f.reason));
console.log(failed.length ? `${failed.length} group(s) failed` : 'All good.');
await browser.close(); server.close(); server.closeAllConnections();
process.exitCode = failed.length ? 1 : 0;
