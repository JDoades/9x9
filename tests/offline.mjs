// Visits once, shuts the server down for real, then plays: node tests/offline.mjs
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { levelsFor } from '../js/engine.js';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = new URL('../', import.meta.url).pathname;
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
const server = createServer(async (q, r) => {
  const p = q.url.split('?')[0].replace(/^\/9x9/, '').replace(/\/$/, '/index.html');
  try { const b = await readFile(root + p); r.writeHead(200, { 'content-type': types[p.split('.').pop()] || 'text/plain' }); r.end(b); } catch { r.writeHead(404); r.end(); }
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}/9x9/`; // a subfolder, as on GitHub Pages
const browser = await chromium.launch(), ctx = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined });
await ctx.addInitScript(() => { try { localStorage['9x9:installAsked'] ??= Date.now(); } catch {} });
try {
  let page = await ctx.newPage();
  await page.goto(url);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.close();
  await new Promise((r) => { server.close(r); server.closeAllConnections(); });
  await assert.rejects(fetch(url), 'server is really gone');

  page = await ctx.newPage();
  const problems = [], outside = [];
  page.on('pageerror', (e) => problems.push(e.stack)); page.on('requestfailed', (q) => problems.push(q.url()));
  page.on('request', (q) => { if (!q.url().startsWith(url) && !/^(data|blob):/.test(q.url())) outside.push(q.url()); });
  await page.goto(url);
  const pick = async (v) => { await page.locator('#tabs [data-v=home]').tap(); await page.locator('[data-act=play]').tap(); await page.locator(`[data-act=type][data-v=${v}]`).tap(); };
  // An empty pool forces every puzzle to be made now, in the worker.
  let made = 0;
  for (const v of ['classic', 'diagonal', 'hyper', 'killer', 'thermo', 'arrow', 'six']) for (const { id: d } of levelsFor(v)) {
    made++;
    await pick(v);
    await page.evaluate(() => localStorage.removeItem('9x9:pool'));
    await page.locator(`[data-act=newGame][data-d=${d}]`).tap(); await page.locator('#board').waitFor(); await page.locator('[data-act=leave]').tap();
  }
  assert.equal(made, 40);
  console.log(`ok   ${made} new puzzles made`);
  await pick('classic');
  const daily = async (d) => { await page.locator('#tabs [data-v=daily]').tap(); await page.locator(`[data-act=playDaily][data-d=${d}]`).tap(); await page.locator('#board').waitFor(); };
  for (const { id: d } of levelsFor('classic')) { await daily(d); await page.locator('[data-act=leave]').tap(); }
  await daily('hard'); await page.locator('[data-act=hint]').tap(); await page.locator('#hintbox').waitFor(); await page.locator('[data-act=hintClose]').tap(); await page.locator('[data-act=leave]').tap();
  console.log('ok   daily and hints');
  await page.locator('#tabs [data-v=learn]').tap(); await page.locator('[data-act=watch][data-k=xWing]').tap(); await page.locator('.player').waitFor(); await page.locator('[data-act=practise]').tap(); await page.locator('.tools').waitFor(); await page.locator('[data-act=leave]').tap();
  console.log('ok   worked examples and practice');
  await page.locator('#tabs [data-v=home]').tap(); await page.locator('[data-act=play]').tap(); const [f] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-act=scan]').tap()]); await f.setFiles(`${root}icons/icon-512.png`); await page.locator('#sheet h2', { hasText: 'Couldn’t read' }).waitFor(); await page.locator('#sheet [data-act=create]').tap(); await page.locator('#board').waitFor();
  console.log('ok   the photo reader runs');
  assert.ok(await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('16px "Atkinson Next"') && [...document.fonts].some((f) => f.status === 'loaded'); }));
  await page.goto('about:blank'); await page.goto(`${url}#daily`); await page.locator('.boxes').waitFor();
  console.log('ok   opens again from a link, font loaded');
  await page.locator('#tabs [data-v=home]').tap(); await page.locator('[data-act=about]').tap(); await page.locator('#mode .ok', { hasText: 'Works offline' }).waitFor();
  console.log('ok   and says it works offline');
  assert.deepEqual(problems, []); assert.deepEqual(outside, []);
  console.log('Fully offline.');
} catch (e) { console.error(e); process.exitCode = 1; } finally { await browser.close(); server.close(); }
