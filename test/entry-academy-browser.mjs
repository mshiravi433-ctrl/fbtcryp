/** Real browser checks. All API responses below are isolated test fixtures;
 * no claim, spin, wallet connection, signature or financial action is made. */
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import { mkdir } from 'node:fs/promises';
const base = process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:5173';
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote', '--single-process'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.setRequestInterception(true);
page.on('request', r => {
  const url = new URL(r.url());
  if (url.pathname.startsWith('/api/')) return r.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { points: 0, referrals: { total: 0 } }, items: [], results: [] }) });
  if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) return r.abort();
  return r.continue();
});
await mkdir('.scratch/entry-academy', { recursive: true });
try {
  for (const [width, lang, theme] of [[320, 'fa', 'dark'], [390, 'fa', 'light'], [390, 'en', 'dark'], [1280, 'en', 'light']]) {
    await page.setViewport({ width, height: 844, deviceScaleFactor: 1 });
    for (const mode of ['rewards', 'learn', 'splash', 'welcome']) {
      await page.goto(`${base}/test/fixtures/entry-academy.html?mode=${mode}&lang=${lang}&theme=${theme}`, { waitUntil: 'networkidle0' });
      await page.waitForSelector({ rewards: '.rwd-studio', learn: '.lh-studio', splash: '.launch-emblem', welcome: '.welcome-stage .launch-emblem' }[mode]);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `overflow ${mode} ${width}`);
      if (mode === 'rewards') {
        assert.equal(await page.$eval('.rwd-dock', el => getComputedStyle(el).position), 'relative');
        const start = await page.$eval('.rwd-dock', el => el.getBoundingClientRect().top + scrollY);
        await page.evaluate(() => scrollTo(0, 400));
        const after = await page.$eval('.rwd-dock', el => el.getBoundingClientRect().top + scrollY);
        assert.ok(Math.abs(start - after) < 2, 'reward rail must stay in document flow');
        const chips = await page.$$('.rwd-dock-item');
        await chips[1].click();
        await page.waitForFunction(() => document.querySelectorAll('.rwd-dock-item')[1].getAttribute('aria-selected') === 'true');
        await page.waitForSelector('.rwd-streak-card');
        await page.waitForFunction(() => [...document.querySelectorAll('.rwd-fade')].every(el => Number(getComputedStyle(el).opacity) === 1));
        assert.equal(await page.$('.rwd-wheel-canvas'), null);
      } else if (mode === 'learn') {
        assert.equal(await page.$$eval('.lh-studio > .lh-tabs [role="tab"]', els => els.length), 3);
        await page.click('.lh-studio > .lh-tabs [role="tab"]:nth-child(2)');
        await page.waitForSelector('.lh-doc');
        await page.waitForFunction(() => [...document.querySelectorAll('.lh-doc')].every(el => Number(getComputedStyle(el).opacity) === 1));
        assert.equal(await page.$eval('.lh-studio > .lh-tabs [role="tab"]:nth-child(2)', el => el.getAttribute('aria-selected')), 'true');
      } else {
        await page.waitForFunction(selector => Number(getComputedStyle(document.querySelector(selector)).opacity) === 1, {}, mode === 'splash' ? '.splash-foot' : '.welcome-foot');
        const button = mode === 'splash' ? '.splash-btn' : '.welcome-foot button';
        const rect = await page.$eval(button, el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: r.height }; });
        assert.ok(rect.top >= 0 && rect.bottom <= 844 && rect.height >= 44, JSON.stringify({ mode, rect }));
        await page.click(button);
        assert.equal(await page.evaluate(key => document.body.dataset[key], mode === 'splash' ? 'started' : 'continued'), 'true');
      }
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: `.scratch/entry-academy/${mode}-${width}-${lang}-${theme}.png`, fullPage: true });
      console.log(`PASS ${mode} ${width}px ${lang} ${theme}`);
    }
  }
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.goto(`${base}/test/fixtures/entry-academy.html?mode=learn`, { waitUntil: 'networkidle0' });
  assert.equal(await page.$eval('.lh-orb', el => getComputedStyle(el).animationName), 'none');
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
