/** Built-app Lab acceptance with public-price fixtures only. No wallet, signatures,
 * live orders, external inference, or real-money operations are permitted. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer';
const base = new URL(process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:8787');
if (!['localhost', '127.0.0.1'].includes(base.hostname)) throw new Error('LOCAL_FIXTURES_ONLY');
const folder = '.scratch/lab-browser'; await mkdir(folder, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'] });
const results = [];
try {
  for (const lang of ['en', 'fa']) {
    const context = await browser.createBrowserContext(), page = await context.newPage();
    const errors = [], forbidden = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewport({ width: lang === 'fa' ? 390 : 1440, height: lang === 'fa' ? 844 : 1100 });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.evaluateOnNewDocument(lang => {
      if (window !== window.top) return;
      try {
        localStorage.setItem('fbt-lang', lang);
        localStorage.setItem('fbt-settings-v1', JSON.stringify({ state: { theme: 'dark', guideReadAt: Date.now() }, version: 0 }));
      } catch { /* sandboxed frames have no storage */ }
    }, lang);
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url()), path = url.pathname;
      const json = (data, status = 200) => request.respond({ status, contentType: 'application/json', body: JSON.stringify(data) });
      if (/send-transaction|\/sign$|\/execute$|\/gateway\//.test(path)) { forbidden.push(path); return json({ error: 'TEST_FORBIDDEN' }, 403); }
      if (path.endsWith('/simple/price') || path === '/api/simple') return json({ bitcoin: { usd: 100000 }, ethereum: { usd: 3000 }, solana: { usd: 200 } });
      if (path.endsWith('/health')) return json({ ok: true });
      if (path.startsWith('/api/')) return json({});
      if (url.origin !== base.origin && ['fetch', 'xhr', 'ping'].includes(request.resourceType())) return json({ error: 'FIXTURE_EXTERNAL_BLOCKED' }, 503);
      return request.continue();
    });
    try {
      await page.goto(`${base.origin}/?app=1#/lab`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="lab-overview"]', { timeout: 60000 });
      await page.waitForFunction(() => document.querySelector('.lab2').getBoundingClientRect().height > 200);
      assert.equal(await page.$eval('body', e => e.scrollWidth <= innerWidth + 1), true, 'no horizontal overflow');
      await page.screenshot({ path: `${folder}/overview-${lang}.png`, fullPage: true });
      await page.waitForSelector('.connectivity-alert-ack', { timeout: 2500 }).then(() => page.click('.connectivity-alert-ack')).catch(() => {});
      await page.type('.lab-overview-search input', 'paper');
      await page.waitForFunction(() => document.querySelector('.lab-overview-results button')?.textContent.length > 0);
      await page.$eval('.lab-overview-results button', e => e.click());
      await page.waitForSelector('#paper-qty');
      await page.waitForFunction(() => !document.querySelector('.lab2-screen > button.lab2-btn.buy')?.disabled);
      await page.$eval('#paper-qty', e => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(e, '.01'); e.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.click('.lab2-screen > button.lab2-btn.buy');
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('fbt-lab-v1')).state.paperTrades.some(t => !t.closed));
      const trade = await page.evaluate(() => JSON.parse(localStorage.getItem('fbt-lab-v1')).state.paperTrades[0]);
      assert.equal(trade.symbol, 'bitcoin'); assert.ok(trade.reservedMargin > 0); assert.equal(trade.source, 'simulated');
      await page.screenshot({ path: `${folder}/paper-${lang}.png`, fullPage: true });
      await page.goBack();
      await page.waitForSelector('[data-testid="lab-overview"]');
      await page.evaluate(() => { location.hash = '#/lab?tab=advanced&child=strategy'; });
      await page.waitForFunction(() => document.querySelector('#strategy-name'));
      await page.click('.lab2-screen > button.lab2-btn.primary');
      await page.waitForSelector('[data-testid="strategy-deploy-orders"]');
      const backtest = await page.evaluate(() => JSON.parse(localStorage.getItem('fbt-lab-v1')).state.strategies[0].backtest);
      assert.equal(backtest.source, 'synthetic'); assert.equal(backtest.equity[0], 10000); assert.equal(backtest.feeBps, 10);
      assert.ok(Math.abs(backtest.equity.at(-1) - backtest.finalCash) < .01);
      await page.screenshot({ path: `${folder}/strategy-${lang}.png`, fullPage: true });
      const sliders = await page.$$('.lab2-screen input[type="range"]'); await sliders.at(-1).focus(); await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => !document.querySelector('[data-testid="strategy-deploy-orders"]'));
      assert.deepEqual(errors, []); assert.deepEqual(forbidden, []);
      assert.equal(await page.$eval('.lab2', e => /NaN|Infinity/.test(e.textContent)), false);
      results.push({ lang, fixtureBacked: true, dashboard: true, navigationBack: true, marginReserved: true, strategyCosts: true, editedResultsInvalidated: true, pageErrors: errors });
    } catch (error) {
      await page.screenshot({ path: `${folder}/failure-${lang}.png`, fullPage: true }).catch(() => {});
      console.error('BROWSER_CONTEXT', lang, await page.evaluate(() => location.href), errors); throw error;
    } finally { await context.close(); }
  }
  await writeFile(`${folder}/results.json`, JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
} finally { await browser.close(); }
