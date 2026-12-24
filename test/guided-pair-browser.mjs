/** Fixture-backed acceptance in the actual built app. NEVER production evidence.
 * Public market/quote/model traffic is intercepted: no signing or paid inference.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer';
import { validateGroundedReport } from '../server/guidedReportChat.js';
const base = new URL(process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:8787');
if (!['127.0.0.1', 'localhost'].includes(base.hostname)) throw new Error('LOCAL_FIXTURE_TEST_ONLY');
await mkdir('.scratch/pair-browser', { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'] });
const results = [];
try {
  for (const config of [{ lang: 'en', category: 'swap', width: 1440, height: 1000 }, { lang: 'fa', category: 'swap', width: 390, height: 844 }, { lang: 'en', category: 'bridge', width: 1440, height: 1000 }, { lang: 'fa', category: 'bridge', width: 390, height: 844 }]) {
    const context = await browser.createBrowserContext(), page = await context.newPage();
    const errors = [], forbidden = [];
    let researchPacket = null;
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport(config);
    await page.evaluateOnNewDocument(lang => {
      try { localStorage.setItem('fbt-lang', lang);
      localStorage.setItem('fbt-settings-v1', JSON.stringify({ state: { theme: 'dark', guideReadAt: Date.now() }, version: 0 })); } catch { /* Sandboxed ad frames cannot access storage. */ }
    }, config.lang);
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url()), path = url.pathname;
      const json = (data, status = 200) => request.respond({ status, contentType: 'application/json', body: JSON.stringify(data) });
      if (/\/send-transaction|\/sign$|\/execute$/.test(path)) { forbidden.push(path); return json({ error: 'FORBIDDEN_TEST_ACTION' }, 403); }
      if (path.endsWith('/gateway/report')) {
        try { researchPacket = JSON.parse(request.postData() || '{}'); } catch { researchPacket = null; }
        return json({ ok: false, error: 'FIXTURE_NO_MODEL' }, 503);
      }
      if (/\/gateway\//.test(path)) return json({ ok: false, error: 'FIXTURE_NO_MODEL' }, 503);
      if (path.startsWith('/api/coin/')) {
        const id = decodeURIComponent(path.split('/').at(-1));
        return json({ id, symbol: id, price: 10, dataProvenance: 'live', lastUpdated: Date.now(), change24h: -1.5, change7d: 3.5 });
      }
      if (path.startsWith('/api/chart/')) return json(Array.from({ length: 241 }, (_, i) => ({ t: Date.now() - (240 - i) * 3600000, p: 10 + Math.sin(i / 20), dataProvenance: 'live' })));
      if (request.resourceType() === 'fetch' && /quote|aggregator|rpc|routes/.test(path)) return json({ ok: false, error: 'FIXTURE_NO_ROUTE' }, 503);
      if (url.origin !== base.origin && ['fetch', 'xhr', 'ping'].includes(request.resourceType())) return json({ error: 'FIXTURE_BLOCKED_EXTERNAL' }, 503);
      return request.continue();
    });
    const clickText = async (selector, text) => {
      await page.waitForFunction((sel, value) => [...document.querySelectorAll(sel)].some(el => el.textContent.replace(/›/g, '').replace(/\s+/g, ' ').trim() === value && !el.disabled), { timeout: 60000 }, selector, text);
      await page.evaluate((sel, value) => [...document.querySelectorAll(sel)].find(el => el.textContent.replace(/›/g, '').replace(/\s+/g, ' ').trim() === value).click(), selector, text);
    };
    const choose = async value => {
      await page.waitForSelector('.gfc [role="combobox"]:not(:disabled)');
      await page.click('.gfc [role="combobox"]');
      await page.waitForSelector('.gfc-picker-list [role="option"]');
      await page.evaluate(value => {
        const options = [...document.querySelectorAll('.gfc-picker-list [role="option"]')];
        const option = options.find(el => el.dataset.value === value || el.querySelector('strong')?.textContent.trim() === value || el.textContent.trim().split(/\s/)[0] === value);
        if (!option) throw new Error(`MISSING_OPTION:${value}`);
        option.click();
      }, value);
      await clickText('.gfc form button', config.lang === 'fa' ? 'بعدی' : 'Next');
    };
    try {
      await page.goto(`${base.origin}/?app=1`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.app-shell', { timeout: 60000 });
      await page.evaluate(() => { location.hash = '#/intent'; });
      await page.waitForSelector('[data-testid="intent-ai-new-season"]', { timeout: 60000 });
      await page.click('[data-testid="intent-ai-new-season"]');
      await page.waitForSelector('.iaos-input');
      await page.type('.iaos-input', config.category === 'swap' ? 'swap' : 'bridge');
      await page.keyboard.press('Enter');
      await clickText('.gfc-options button', config.category === 'swap' ? (config.lang === 'fa' ? 'سواپ' : 'Swap') : (config.lang === 'fa' ? 'بریج' : 'Bridge'));
      if (config.category === 'swap') { await choose('56'); await choose('CAKE'); await choose('ETH'); }
      else { await choose('1'); await choose('8453'); await choose('USDT'); await choose('USDC'); }
      await page.waitForSelector('.gfc form input', { visible: true });
      await page.click('.gfc form input');
      await page.type('.gfc form input', '12.345678', { delay: 25 });
      await page.waitForFunction(() => document.querySelector('.gfc form input')?.value === '12.345678');
      await clickText('.gfc form button', config.lang === 'fa' ? 'بعدی' : 'Next');
      await clickText('.gfc-actions button', config.lang === 'fa' ? 'تحلیل همین‌جا' : 'Analyze here');
      await page.waitForSelector('[data-testid="guided-pair-report"]', { timeout: 90000 });
      const snapshot = await page.$eval('[data-testid="guided-pair-report"]', el => ({ charts: el.querySelectorAll('svg[role="img"]').length, text: el.textContent, overflow: document.documentElement.scrollWidth > window.innerWidth + 2 }));
      assert.equal(snapshot.charts, 2);
      assert.equal(snapshot.overflow, false);
      assert.ok(await page.$('[data-testid="guided-research-checklist"]'));
      assert.ok(researchPacket?.research, 'exact-instrument research must reach the real gateway request');
      const checked = validateGroundedReport(researchPacket);
      assert.ok(checked.facts.some(f => f.scope && f.eligible === false));
      assert.ok(checked.research.limits.includes('SAMPLED_NOT_FORECAST'));

      assert.match(snapshot.text, config.lang === 'fa' ? /احتمال ضرر آینده: نامشخص/ : /Future loss probability: unknown/);
      await page.$eval('[data-testid="guided-pair-report"]', el => el.scrollIntoView({ block: 'start' }));
      await page.screenshot({ path: `.scratch/pair-browser/${config.category}-${config.lang}.png`, fullPage: true });
      await clickText('.gfc-report button', config.category === 'swap' ? (config.lang === 'fa' ? 'ادامه در صفحهٔ سواپ ↗' : 'Continue to swap ↗') : (config.lang === 'fa' ? 'ادامه در صفحهٔ پل ↗' : 'Continue to bridge ↗'));
      if (config.category === 'swap') {
        await page.waitForSelector('[data-testid="swap-from-amount"]', { timeout: 60000 });
        await page.waitForFunction(() => document.querySelector('[data-testid="swap-from-amount"]')?.value === '12.345678');
        const tokens = await page.$$eval('.swap-token-chip-sym', els => els.map(el => el.textContent));
        assert.deepEqual(tokens.slice(0, 2), ['CAKE', 'ETH']);
      } else {
        await page.waitForFunction(() => location.hash.startsWith('#/bridge'), { timeout: 60000 });
        await page.waitForFunction(() => [...document.querySelectorAll('input')].some(el => el.value === '12.345678'));
        const fields = await page.evaluate(() => Object.fromEntries(['bridge-from-chain', 'bridge-to-chain', 'bridge-from-token', 'bridge-to-token'].map(id => [id, document.querySelector(`[data-testid="${id}"]`)?.textContent || ''])));
        assert.match(fields['bridge-from-chain'], /Ethereum/);
        assert.match(fields['bridge-to-chain'], /Base/);
        assert.match(fields['bridge-from-token'], /USDT/);
        assert.match(fields['bridge-to-token'], /USDC/);
      }
      assert.deepEqual(forbidden, []);
      assert.deepEqual(errors.filter(message => message !== 'Failed to fetch'), []);
      results.push({ ...config, fixtureBacked: true, charts: snapshot.charts, exactPrefill: true, researchEvidence: true, errors });
    } catch (error) {
      await page.screenshot({ path: `.scratch/pair-browser/failure-${config.category}-${config.lang}.png`, fullPage: true });
      throw error;
    } finally { await context.close(); }
  }
} finally {
  await browser.close();
  await writeFile('.scratch/pair-browser/results.json', JSON.stringify(results, null, 2));
}
console.log(JSON.stringify(results, null, 2));
