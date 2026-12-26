/** Real App boot in installed-app emulation; offline APIs, no wallet, no push.
 * Native AVD playback still requires an Android 12+ device/emulator. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer';
const base = new URL(process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:5173');
if (!['127.0.0.1', 'localhost'].includes(base.hostname)) throw Error('LOCAL_FIXTURES_ONLY');
const folder = '.scratch/launch-animation';
await mkdir(folder, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'] });
const results = [];
try {
  for (const reduced of [false, true]) {
    const context = await browser.createBrowserContext(), page = await context.newPage();
    await page.setViewport({ width: reduced ? 1440 : 390, height: reduced ? 1000 : 844 });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }]);
    await page.evaluateOnNewDocument(reduced => {
      Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
      localStorage.setItem('fbt-settings-v1', JSON.stringify({ state: { theme: reduced ? 'light' : 'dark' }, version: 0 }));
      // Optional fluid background is not the subject of this test.
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(kind, ...args) {
        if (String(kind).startsWith('webgl')) return null;
        return original.call(this, kind, ...args);
      };
    }, reduced);
    await page.setRequestInterception(true);
    page.on('request', r => {
      const u = new URL(r.url());
      if (u.pathname.startsWith('/api/')) return r.respond({ status: u.pathname === '/api/health' ? 200 : 503, contentType: 'application/json', body: u.pathname === '/api/health' ? '{"ok":true}' : '{"ok":false,"error":"TEST_OFFLINE"}' });
      if (u.origin !== base.origin && !/^(data|blob):/.test(u.protocol)) return r.abort();
      return r.continue();
    });
    try {
      await page.goto(base.href, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.splash .launch-emblem--animated', { timeout: 90000 });
      const names = await page.$eval('.launch-emblem', el => el.getAnimations({ subtree: true }).map(a => ({ name: a.animationName, iterations: a.effect.getTiming().iterations, duration: a.effect.getTiming().duration })));
      if (reduced) {
        assert.deepEqual(names, []);
        assert.equal(await page.$eval('.launch-emblem-core', e => getComputedStyle(e).opacity), '1');
        assert.equal(await page.$eval('.launch-emblem-core', e => getComputedStyle(e, '::after').display), 'none');
      } else {
        assert.equal(names.length, 5);
        assert.ok(names.every(a => a.iterations === 1 && a.duration <= 1100));
        // Capture actual CSS animation at deterministic times, not an artist's mock.
        const emblem = await page.$('.launch-emblem');
        for (let frame = 0; frame <= 10; frame++) {
          await page.$eval('.launch-emblem', (el, time) => el.getAnimations({ subtree: true }).forEach(a => { a.pause(); a.currentTime = time; }), frame * 110);
          await emblem.screenshot({ path: `${folder}/frame-${String(frame).padStart(2, '0')}.png` });
        }
        await page.$eval('.launch-emblem', el => el.getAnimations({ subtree: true }).forEach(a => a.finish()));
        assert.equal(await page.$eval('.launch-emblem-core', e => getComputedStyle(e).opacity), '1');
        const running = await page.$eval('.launch-emblem', el => el.getAnimations({ subtree: true }).filter(a => a.playState === 'running').length);
        assert.equal(running, 0);
        await page.screenshot({ path: `${folder}/installed-start.png` });
        // Put it mid-reveal and confirm the Start button still acts immediately.
        await page.$eval('.launch-emblem', el => el.getAnimations({ subtree: true }).forEach(a => { a.pause(); a.currentTime = 250; }));
      }
      await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.splash-foot')).opacity) === 1);
      // The global cold-boot loader briefly fades above the app. Wait for
      // its hit target to leave, not for the decorative emblem to finish.
      await page.waitForFunction(() => {
        const el = document.querySelector('.splash-btn'), r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      });
      await page.click('.splash-btn');
      await page.waitForSelector('.welcome-stage', { timeout: 30000 });
      assert.equal(await page.$('.welcome-stage .launch-emblem--animated'), null);
      assert.equal(await page.$('.splash'), null);
      results.push({ installedEmulation: true, reduced, names, startWorksDuringReveal: true, welcomeStatic: true });
    } catch(error) {
      await page.screenshot({ path: `${folder}/failure-${reduced}.png` });
      throw error;
    } finally { await context.close(); }
  }
  // An ordinary browser must still enter Market and its educational dialog,
  // not the installed-app splash or a newly introduced branding delay.
  const context = await browser.createBrowserContext(), page = await context.newPage();
  await page.setRequestInterception(true);
  page.on('request', r => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/')) return r.respond({ status: u.pathname === '/api/health' ? 200 : 503, contentType: 'application/json', body: u.pathname === '/api/health' ? '{"ok":true}' : '{"ok":false}' });
    if (u.origin !== base.origin && !/^(data|blob):/.test(u.protocol)) return r.abort();
    return r.continue();
  });
  await page.goto(base.href, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.mx-market', { timeout: 90000 });
  assert.equal(await page.$('.splash, .launch-emblem--animated'), null);
  await page.waitForSelector('.browser-guide-dialog', { timeout: 30000 });
  results.push({ browserDirectMarket: true, educationPreserved: true });
  await context.close();
} finally { await browser.close(); await writeFile(`${folder}/results.json`, JSON.stringify(results, null, 2)); }
console.log(JSON.stringify(results, null, 2));
