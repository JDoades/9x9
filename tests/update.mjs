// Releases new versions under a running app: node tests/update.mjs
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = new URL('../', import.meta.url).pathname;
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
let release = 1;
const server = createServer(async (q, r) => {
  const p = q.url.split('?')[0].replace(/\/$/, '/index.html');
  try {
    let b = await readFile(root + p);
    if (p === '/sw.js') b = String(b).replace(/VERSION = '\w+'/, `VERSION = 'test${release}'`);
    if (p === '/js/version.js') b = String(b).replace(/\bn: \d+/, `n: ${release}`);
    if (p === '/index.html') b = String(b).replace('<body', `<body data-release="${release}"`);
    r.writeHead(200, { 'content-type': types[p.split('.').pop()] || 'text/plain' }); r.end(b);
  } catch { r.writeHead(404); r.end(); }
});
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch(), ctx = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined });
await ctx.addInitScript(() => { try { localStorage['9x9:installAsked'] ??= Date.now(); sessionStorage.loads = +(sessionStorage.loads || 0) + 1; } catch {} });
const page = await ctx.newPage(), errors = [];
page.setDefaultTimeout(8000); page.on('pageerror', (e) => errors.push(e.stack));
const loads = () => page.evaluate(() => +sessionStorage.loads), look = () => page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
const running = (n) => page.locator(`body[data-release="${n}"]`).waitFor({ state: 'attached' });
try {
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1500);
  assert.equal(await loads(), 1);
  console.log('ok   a first visit doesn’t reload');

  release = 2; await look(); await running(2);
  await page.waitForTimeout(1500);
  assert.equal(await loads(), 2);
  assert.equal(await page.locator('#toast.on').count(), 0);
  console.log('ok   a new version goes in by itself, once');

  await page.locator('#tabs [data-v=learn]').tap(); await page.evaluate(() => scrollTo(0, 600)); await page.waitForTimeout(300);
  release = 3; await look(); await running(3);
  await page.locator('#tabs [data-v=learn][aria-current]').waitFor(); await page.waitForTimeout(200);
  assert.ok(Math.abs(await page.evaluate(() => scrollY) - 600) < 5);
  console.log('ok   and stays on the same page');

  await page.locator('#tabs [data-v=home]').tap(); await page.locator('[data-act=play]').tap(); await page.locator('[data-act=type][data-v=classic]').tap(); await page.locator('[data-act=newGame][data-d=easy]').tap(); await page.locator('#board').waitFor();
  const g = await page.evaluate(() => JSON.parse(localStorage['9x9:games'])[0]), i = g.given.indexOf('0');
  release = 4; await look();
  await page.waitForTimeout(2500);
  assert.equal(await loads(), 3); assert.ok(await page.locator('#board').isVisible());
  await page.locator(`.cell[data-i="${i}"]`).tap(); await page.locator(`.key[data-d="${g.solution[i]}"]`).tap();
  await page.locator('[data-act=leave]').tap(); await page.locator('[data-act=settings]').tap(); await page.waitForTimeout(2500);
  assert.equal(await loads(), 3);
  await page.locator('[data-act=closeSheet]').tap(); await running(4);
  assert.equal(await page.evaluate((k) => JSON.parse(localStorage['9x9:games'])[0].values[k], i), +g.solution[i]);
  console.log('ok   never during a game or with something open, and the game is kept');

  const about = async () => { await page.locator('[data-act=about]').tap(); return page.locator('.version strong').textContent(); }, says = (t) => page.locator('#version', { hasText: t }).waitFor();
  assert.equal(await about(), 'Version 4'); await says('on the latest version');
  await page.locator('[data-act=closeSheet]').tap(); release = 5;
  assert.equal(await about(), 'Version 4'); await says('is ready. It goes in when you close this');
  await page.waitForTimeout(2000); await page.locator('[data-act=closeSheet]').tap(); await running(5);
  assert.equal(await about(), 'Version 5'); await says('on the latest version'); await page.locator('[data-act=closeSheet]').tap();
  await ctx.setOffline(true); assert.equal(await about(), 'Version 5'); await says('You’re offline'); await page.locator('[data-act=closeSheet]').tap();
  await ctx.setOffline(false);
  console.log('ok   tapping the name shows the version that’s running, and finds a newer one');
  assert.deepEqual(errors, []);
} finally { await browser.close(); server.close(); server.closeAllConnections(); }
