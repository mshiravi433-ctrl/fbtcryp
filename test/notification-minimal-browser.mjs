/** Real Market + actual notification components, in a browser. All APIs are
 * offline fixtures; no notification permission, wallet or push is requested. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer';
const base = new URL(process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:5173');
if (!['localhost', '127.0.0.1'].includes(base.hostname)) throw Error('LOCAL_FIXTURES_ONLY');
const folder = '.scratch/notification-minimal';
await mkdir(folder, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'] });
const results = [];
const cases = [
  { width: 390, height: 844, lang: 'fa', theme: 'dark' },
  { width: 320, height: 740, lang: 'fa', theme: 'light' },
  { width: 1440, height: 1000, lang: 'en', theme: 'dark' },
  { width: 844, height: 390, lang: 'en', theme: 'light' }
];
try {
  for (const config of cases) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewport({ width: config.width, height: config.height });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.evaluateOnNewDocument(({ lang, theme }) => {
      if (window !== window.top || !/^https?:$/.test(location.protocol)) return;
      localStorage.setItem('fbt-lang', lang);
      if (!localStorage.getItem('fbt-settings-v1')) localStorage.setItem('fbt-settings-v1', JSON.stringify({ state: { theme }, version: 0 }));
    }, config);
    await page.setRequestInterception(true);
    page.on('request', r => {
      const u = new URL(r.url());
      if (u.pathname === '/api/health') return r.respond({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
      if (u.pathname.startsWith('/api/')) return r.respond({ status: 503, contentType: 'application/json', body: '{"ok":false,"error":"TEST_OFFLINE"}' });
      if (u.origin !== base.origin && !/^(data|blob):/.test(u.protocol)) return r.abort();
      return r.continue();
    });
    try {
      await page.goto(base.href, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.mx-market', { timeout: 90000 });
      await page.waitForSelector('.browser-guide-dialog', { timeout: 60000 });
      const guide = await page.evaluate(() => {
        const el = document.querySelector('.browser-guide-dialog'), r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, scroll: document.querySelector('.guide-scroll').clientHeight, foot: document.querySelector('.guide-foot').getBoundingClientRect().bottom, motion: getComputedStyle(el).animationName };
      });
      assert.ok(guide.w <= 480 && guide.w <= config.width - 30, JSON.stringify(guide));
      assert.ok(Math.abs(guide.x + guide.w / 2 - config.width / 2) <= 1);
      assert.ok(guide.y >= 14 && guide.y <= 24 && guide.bottom < config.height, JSON.stringify(guide));
      assert.ok(guide.scroll > 20 && guide.foot <= guide.bottom + 1, JSON.stringify(guide));
      assert.equal(guide.motion, 'none');
      await page.screenshot({ path: `${folder}/guide-${config.width}-${config.lang}.png` });
      for (let i = 2; i <= 4; i++) await page.click(`.guide-rail-item:nth-child(${i})`);
      await page.waitForFunction(() => !document.querySelector('.guide-cta').disabled);
      await page.click('.guide-cta');
      await page.waitForFunction(() => !document.querySelector('.browser-guide-dialog'));
      const add = async (tone, long = false) => page.evaluate(async (tone, long) => {
        const { useAppStore } = await import('/src/store/useAppStore.js');
        useAppStore.setState({ notifBar: [] });
        useAppStore.getState().showNotifBar({
          title: long ? 'VeryLongAssetNameWithoutSpaces'.repeat(8) : document.documentElement.lang.startsWith('fa') ? 'هدف قیمت بیت‌کوین فعال شد' : 'Bitcoin price target reached',
          body: document.documentElement.lang.startsWith('fa') ? 'قیمت به سطح انتخابی رسید؛ پیش از هر اقدامی بازار را بررسی کن.' : 'Your selected level was reached. Review the market before acting.',
          tone, value: long ? '12345678901234567890.99' : '+12.4%', label: 'BTC → USDT', progress: 68, persist: true, link: '/orders'
        });
      }, tone, long);
      await add('profit');
      await page.waitForSelector('.nbar__card');
      const measure = () => page.evaluate(() => {
        const el = document.querySelector('.nbar__card'), r = el.getBoundingClientRect(), close = document.querySelector('.nbar__close').getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, overflow: el.scrollWidth > el.clientWidth + 1, pageOverflow: document.documentElement.scrollWidth > innerWidth + 1, closeW: close.width, closeH: close.height };
      });
      const card = await measure();
      assert.ok(card.w <= 392 && card.w <= config.width - 24, JSON.stringify(card));
      assert.ok(Math.abs(card.x + card.w / 2 - config.width / 2) <= 1, JSON.stringify(card));
      assert.ok(card.y >= 12 && card.y <= 24 && card.bottom < config.height, JSON.stringify(card));
      assert.equal(card.overflow, false); assert.equal(card.pageOverflow, false);
      assert.ok(card.closeW >= 44 && card.closeH >= 44);
      assert.equal(await page.$('.nbar__grid, .nbar__orbit, .nbar__sheen'), null);
      await page.screenshot({ path: `${folder}/market-${config.width}-${config.lang}.png` });
      await add('loss', true);
      assert.equal((await measure()).overflow, false);
      await page.click('.nbar__close');
      await page.waitForFunction(() => !document.querySelector('.nbar__card'));
      assert.ok(await page.$('.mx-market'));
      if (config.width === 390) {
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.mx-market', { timeout: 60000 });
        assert.equal(await page.$('.browser-guide-dialog, .nbar__card'), null);
      }
      assert.deepEqual(errors.filter(e => e !== 'Failed to fetch'), []);
      results.push({ ...config, guide, card, dismissed: true, longContentContained: true });
    } catch (error) {
      await page.screenshot({ path: `${folder}/failure-${config.width}.png` });
      throw error;
    } finally { await context.close(); }
  }
} finally { await browser.close(); await writeFile(`${folder}/results.json`, JSON.stringify(results, null, 2)); }
console.log(JSON.stringify(results, null, 2));
