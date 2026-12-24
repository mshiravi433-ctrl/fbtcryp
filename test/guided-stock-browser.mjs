/** Fixture-backed acceptance in the actual built app. NEVER production evidence.
 * Public market/quote/model traffic is intercepted: no signing or paid inference.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer';
import { validateGroundedReport } from '../server/guidedReportChat.js';
const base = new URL(process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:8787');
if (!['127.0.0.1', 'localhost'].includes(base.hostname)) throw new Error('LOCAL_FIXTURE_TEST_ONLY');
await mkdir('.scratch/stock-browser', { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'] });
const results = [];
try {
  for (const config of ['tokenized', 'robinhood', 'gold', 'assets', 'tokens', 'ostium', 'derivatives'].flatMap(action => [{ action, lang: 'en', width: 1440, height: 1000 }, { action, lang: 'fa', width: 390, height: 844 }])) {
    const context = await browser.createBrowserContext(), page = await context.newPage();
    const errors = [], forbidden = [];
    let researchPacket = null;
    const address = `0x${'1'.repeat(40)}`, mint = 'So11111111111111111111111111111111111111112';
    const reference = { id: 'selected-fixture', symbol: 'AAPL', name: 'Selected fixture', price: 100, lastUpdated: Date.now(), change24h: 1, change7d: 2, coingeckoId: 'selected-fixture' };
    const labels = { tokenized: ['Tokenized equities', 'سهام توکنی'], robinhood: ['Robinhood Chain', 'شبکهٔ رابین‌هود'], gold: ['Gold & metals', 'طلا و فلزات'], assets: ['RWA assets', 'دارایی‌های دنیای واقعی'], tokens: ['RWA sector tokens', 'توکن‌های حوزهٔ RWA'], ostium: ['Global horizon', 'افق جهانی'], derivatives: ['Derivatives', 'مشتقات'] };

    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport(config);
    await page.evaluateOnNewDocument(lang => {
      try { localStorage.setItem('fbt-lang', lang);
      localStorage.setItem('fbt-settings-v1', JSON.stringify({ state: { theme: 'dark', guideReadAt: Date.now() }, version: 0 })); } catch { /* Sandboxed ad frames cannot access storage. */ }
    }, config.lang);
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url()), path = url.pathname;
      const json = (data, status = 200) => request.respond({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(data) });
      if (/\/send-transaction|\/sign$|\/execute$/.test(path)) { forbidden.push(path); return json({ error: 'FORBIDDEN_TEST_ACTION' }, 403); }
      if (path === '/api/health') return json({ ok: true });
      if (url.hostname === 'tokens.uniswap.org') return json({ tokens: [{ chainId: 4663, address, symbol: 'AAPL', name: 'Selected fixture', decimals: 18 }] });
      if (path === '/api/solana/assets') return json({ live: true, lst: [], equities: [{ ...reference, mint, liquidity: 100000, usdPrice: 100, quoteAt: Date.now() }], commodities: [{ ...reference, mint, liquidity: 100000, usdPrice: 100, unit: 'etf', quoteAt: Date.now() }] });
      if (path === '/api/rwa/marketplace') return json({ tokens: [reference] });
      if (path.startsWith('/api/category/')) return json([reference]);
      if (path === '/api/stock-prices') return json({ prices: { [address]: { price: 100, change24h: 1 } } });
      if (path === '/api/stock-charts') return json({ charts: { [address]: [100, 99, 101, 103, 102] } });
      if (path === '/api/ostium/subgraph') return json({ data: { pairs: [{ id: '0', from: 'AAPL', to: 'USD', group: { name: 'Stocks' } }] } });
      if (path === '/api/ostium/prices') return json({ prices: [{ pair: 'AAPL/USD', mid: 100, bid: 99, ask: 101, timestampSeconds: Date.now() / 1000, isMarketOpen: true }], generatedAt: Date.now() });
      if (path === '/api/dydx/markets') return json({ markets: [{ ticker: 'AAPL-USD', oraclePrice: '100', priceChange24H: '1', updatedAt: new Date().toISOString() }] });
      if (path === '/api/dydx/candles' || path === '/api/v1/futures/candles') {
        const data = { live: true, ticker: 'AAPL-USD', provider: 'ostium', marketId: '0', resolution: path.includes('dydx') ? '1DAY' : '1D', candles: Array.from({ length: 30 }, (_, i) => ({ startedAt: Date.now() - (31 - i) * 86400000, close: 90 + i })) };
        return json(path.includes('dydx') ? data : { ok: true, data });
      }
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
      if (path.startsWith('/api/') && request.resourceType() === 'fetch') return json({ ok: false, error: 'FIXTURE_NO_ROUTE' }, 503);
      if (url.origin !== base.origin && ['fetch', 'xhr', 'ping'].includes(request.resourceType())) return json({ error: 'FIXTURE_BLOCKED_EXTERNAL' }, 503);
      return request.continue();
    });
    const clickText = async (selector, text) => {
      await page.waitForFunction((sel, value) => [...document.querySelectorAll(sel)].some(el => el.textContent.replace(/›/g, '').replace(/\s+/g, ' ').trim() === value && !el.disabled), { timeout: 60000 }, selector, text);
      await page.evaluate((sel, value) => [...document.querySelectorAll(sel)].find(el => el.textContent.replace(/›/g, '').replace(/\s+/g, ' ').trim() === value).click(), selector, text);
    };
    try {
      await page.goto(`${base.origin}/?app=1`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.app-shell', { timeout: 60000 });
      await page.evaluate(() => { location.hash = '#/intent'; });
      await page.waitForSelector('[data-testid="intent-ai-new-season"]', { timeout: 60000 });
      await page.click('[data-testid="intent-ai-new-season"]');
      await page.waitForSelector('.iaos-input');
      await page.type('.iaos-input', 'stocks');
      await page.keyboard.press('Enter');
      await clickText('.gfc-options button', labels[config.action][config.lang === 'fa' ? 1 : 0]);
      await page.waitForSelector('.gfc [role="combobox"]:not(:disabled)', { timeout: 60000 });
      await page.click('.gfc [role="combobox"]');
      await page.waitForSelector('.gfc-picker-list [role="option"]');
      await page.$eval('.gfc-picker-list [role="option"]', el => el.click());
      await clickText('.gfc form button', config.lang === 'fa' ? 'بعدی' : 'Next');
      await page.waitForSelector('[data-testid="guided-stock-report"]', { timeout: 90000 });
      const snapshot = await page.$eval('[data-testid="guided-stock-report"]', el => ({ charts: el.querySelectorAll('svg[role="img"]').length, text: el.textContent, overflow: document.documentElement.scrollWidth > window.innerWidth + 2 }));
      assert.equal(snapshot.charts, 1);
      assert.equal(snapshot.overflow, false);
      assert.ok(await page.$('[data-testid="guided-research-checklist"]'));
      assert.ok(researchPacket?.research, 'exact-instrument research must reach the real gateway request');
      const checked = validateGroundedReport(researchPacket);
      assert.ok(checked.facts.some(f => f.scope && f.eligible === false));
      assert.ok(checked.research.limits.includes('SAMPLED_NOT_FORECAST'));

      assert.match(snapshot.text, /AAPL/);
      assert.match(snapshot.text, config.lang === 'fa' ? /نتیجه‌گیری برای خرید/ : /purchase conclusion/);
      assert.match(snapshot.text, config.lang === 'fa' ? /تفسیر معتبر مدل خارجی دریافت نشد/ : /No verified external model interpretation/);
      await page.$eval('[data-testid="guided-stock-report"]', el => el.scrollIntoView({ block: 'start' }));
      await page.screenshot({ path: `.scratch/stock-browser/${config.action}-${config.lang}.png`, fullPage: true });
      assert.deepEqual(forbidden, []);
      assert.deepEqual(errors.filter(message => message !== 'Failed to fetch'), []);
      results.push({ ...config, fixtureBacked: true, charts: snapshot.charts, overflow: snapshot.overflow, researchEvidence: true, errors });
    } catch (error) {
      await page.screenshot({ path: `.scratch/stock-browser/failure-${config.action}-${config.lang}.png`, fullPage: true });
      throw error;
    } finally { await context.close(); }
  }
} finally {
  await browser.close();
  await writeFile('.scratch/stock-browser/results.json', JSON.stringify(results, null, 2));
}
console.log(JSON.stringify(results, null, 2));
