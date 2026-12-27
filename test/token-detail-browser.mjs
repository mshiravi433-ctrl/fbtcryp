/** Real CoinDetail and lazy research panels; all API traffic is offline fixtures.
 * No signatures, real trades, model inference or external upstream calls. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer';
const base = new URL(process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:5173');
if (!['127.0.0.1', 'localhost'].includes(base.hostname)) throw Error('LOCAL_FIXTURES_ONLY');
const folder = '.scratch/token-detail';
await mkdir(folder, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'] });
const start = Date.UTC(2026, 10, 1);
const series = (factor = 1) => Array.from({ length: 124 }, (_, i) => ({ t: start + i * 21_600_000, p: (2400 + i * 2 + Math.sin(i / 3) * 60) * factor }));
const coin = id => ({ id, symbol: id === 'bitcoin' ? 'BTC' : 'ETH', name: id === 'bitcoin' ? 'Bitcoin' : 'Ethereum', price: 2650, rank: 2, change1h: 0.2, change24h: 1.2, change7d: 4.3, athChange: -20, mcap: 300e9, volume: 12e9, supply: 120e6, low24h: 2600, high24h: 2700 });
const results = [];
try {
  for (const config of [{ width: 390, lang: 'fa', theme: 'dark', reduced: false }, { width: 320, lang: 'fa', theme: 'light', reduced: true }, { width: 1280, lang: 'en', theme: 'light', reduced: true }, { width: 390, lang: 'ar', theme: 'dark', reduced: true }]) {
    const context = await browser.createBrowserContext(), page = await context.newPage();
    const errors = [], requests = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport({ width: config.width, height: 900 });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: config.reduced ? 'reduce' : 'no-preference' }]);
    await page.setRequestInterception(true);
    page.on('request', r => {
      const u = new URL(r.url());
      const json = (body, status = 200) => r.respond({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (u.pathname.startsWith('/api/')) {
        requests.push(u.pathname + u.search);
        if (u.pathname === '/api/health') return json({ ok: true });
        if (/^\/api\/coin\/[^/]+\/profile$/.test(u.pathname)) return json({ id: u.pathname.split('/')[3], description: { en: 'A fixture project description with readable public information.', fa: 'توضیحات آزمایشی پروژه برای بررسی خوانایی شناسنامه.' }, categories: ['Currency'], platforms: { ethereum: '0x1111111111111111111111111111111111111111' }, links: { homepage: ['https://example.org'], whitepaper: 'https://example.org/paper.pdf' }, genesis_date: '2015-07-30' });
        if (/^\/api\/coin\/[^/]+$/.test(u.pathname)) return json(coin(u.pathname.split('/').at(-1)));
        if (u.pathname.startsWith('/api/chart/')) return json(series(u.pathname.endsWith('bitcoin') ? 20 : 1).slice(-(Number(u.searchParams.get('days') || 30) * 4 + 1)));
        if (u.pathname.startsWith('/api/ohlc/')) return json(series().slice(-(Number(u.searchParams.get('days') || 30) * 4 + 1)).map(r => ({ t: r.t, o: r.p - 5, h: r.p + 15, l: r.p - 15, c: r.p })));
        if (u.pathname === '/api/markets') return json([coin('ethereum'), coin('bitcoin')]);
        if (u.pathname.startsWith('/api/v1/smart-money/token/')) return json({ symbol: 'ETH', name: 'Ethereum', dataStatus: 'live', at: start + 30 * 86_400_000, markets: 4, liquidityUsd: 2e6, smartMoneyFlow: { basis: 'trades', buyUsd: 75000, sellUsd: 25000, netUsd: 50000, trades: 120, wallets: 42, volumeUsd: 100000, accumulation: { confidence: 60 }, distribution: { confidence: 20 }, coverage: { tradeSource: 'geckoterminal' } } });
        if (u.pathname === '/api/token-risk') return json({ ok: false }, 503);
        return json([]);
      }
      if (u.origin !== base.origin && !/^(data|blob):/.test(u.protocol)) return r.abort();
      return r.continue();
    });
    const noOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `overflow: ${JSON.stringify(config)}`);
    const top = () => page.evaluate(() => window.scrollTo(0, 0));
    const tab = async id => { await top(); await page.$eval(`#coin-detail-tab-${id}`, el => el.click()); assert.equal(await page.$('.coin-pane-intro'), null); };
    try {
      await page.goto(`${base.origin}/test/fixtures/token-detail.html?lang=${config.lang}&theme=${config.theme}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="token-chart"]', { timeout: 90000 });
      await page.waitForSelector('.pc-stage canvas', { timeout: 30000 });
      await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.coin-detail-tabs')).opacity) === 1);
      assert.equal(await page.$eval('.seg-indicator', el => {
        const pill = el.getBoundingClientRect(), button = el.parentElement.getBoundingClientRect();
        return pill.top >= button.top - 1 && pill.bottom <= button.bottom + 1;
      }), true, 'range highlight must remain inside its button');
      const before = await page.$eval('.coin-detail-tabs', el => ({ y: el.getBoundingClientRect().top, position: getComputedStyle(el).position }));
      await page.evaluate(() => window.scrollTo(0, 220));
      const after = await page.$eval('.coin-detail-tabs', el => el.getBoundingClientRect().top);
      assert.equal(before.position, 'static');
      assert.ok(after < before.y - 100, 'tabs should scroll away with the document');
      await noOverflow(); await top();
      assert.equal(requests.filter(r => r.includes('/forecast/') || r.includes('token-risk') || r.includes('/smart-money/token/')).length, 0);
      assert.equal(await page.$('[data-testid="coin-pane-intro"]'), null);
      const compactControl = await page.$eval('[data-testid="candle-style-toggle"]', el => {
        const r = el.getBoundingClientRect(), frame = el.closest('.pc-stage--inline')?.getBoundingClientRect();
        return { text: el.textContent.trim(), title: el.getAttribute('title'), label: el.getAttribute('aria-label'), inside: !!frame && r.x >= frame.x && r.y >= frame.y && r.right <= frame.right && r.bottom <= frame.bottom, awayFromPriceScale: !!frame && r.right < frame.right - 60, width: r.width, height: r.height };
      });
      assert.equal(compactControl.text, ''); assert.equal(compactControl.title, null);
      assert.ok(compactControl.label && compactControl.inside && compactControl.awayFromPriceScale);
      assert.ok(compactControl.width >= 44 && compactControl.height >= 44);
      const originalCanvas = await page.$('.pc-stage canvas');
      await page.click('[data-testid="candle-style-toggle"]');
      assert.equal(await page.$eval('[data-testid="candle-style-toggle"]', el => el.getAttribute('aria-pressed')), 'true');
      assert.equal(await page.evaluate(el => el === document.querySelector('.pc-stage canvas'), originalCanvas), true);
      await noOverflow();
      await page.screenshot({ path: `${folder}/trade-${config.width}-${config.lang}.png` });
      await page.$eval('.coin-trade-checklist summary', el => el.focus());
      await page.keyboard.press('Enter');
      assert.equal(await page.$eval('.coin-trade-checklist', el => el.open), true);
      assert.equal(await page.$$eval('.coin-trade-checklist li', els => els.length), 3);
      await page.$eval('.coin-trade-notice', el => el.scrollIntoView({ block: 'center' }));
      await noOverflow();
      await page.screenshot({ path: `${folder}/safety-${config.width}-${config.lang}.png` });
      await top();
      await page.click('.coin-workspace-rail button:nth-child(3)');
      await page.waitForSelector('[data-testid="forecast-reading"]');
      assert.equal(await page.$('[data-testid="token-chart"]'), null);
      assert.equal(requests.filter(r => r.includes('/forecast/')).length, 0);
      assert.equal(await page.$$eval('[data-testid="forecast-reading"]', els => els.length), 1);
      await noOverflow();
      await page.screenshot({ path: `${folder}/forecast-${config.width}-${config.lang}.png` });
      await page.click('.coin-workspace-rail button:nth-child(4)');
      await page.waitForSelector('.token-risk-card');
      assert.equal(await page.$('[data-testid="forecast-reading"]'), null);
      assert.equal(await page.$('.token-risk-card .infobox-head[aria-expanded]'), null);
      assert.ok(await page.$('.coin-risk-scope bdi'));
      await noOverflow();
      await tab('history');
      await page.waitForSelector('[data-testid="history-session-summary"]');
      assert.equal(await page.$$eval('.coin-history-ranges button', els => els.length), 4);
      assert.equal(await page.$$eval('[data-testid="history-dates"] time', els => els.length), 2);
      assert.ok(await page.$eval('[data-testid="history-panel"]', el => Number(el.querySelector('.hist-chip-value').textContent.match(/\d+/)?.[0]) < 40));
      // A seven-day sample still has a measured summary, not invented 20-day facts.
      await page.click('.coin-history-ranges button:first-child');
      await page.waitForFunction(() => document.querySelector('[data-testid="history-panel"]')?.getAttribute('data-facts') === '0');
      assert.ok(await page.$('[data-testid="history-session-summary"]'));
      await page.click('.coin-history-ranges button:nth-child(2)');
      await page.waitForFunction(() => Number(document.querySelector('[data-testid="history-panel"]')?.getAttribute('data-facts')) > 0);
      await noOverflow();
      await page.screenshot({ path: `${folder}/history-${config.width}-${config.lang}.png` });
      await tab('smartMoney');
      await page.waitForSelector('.sm-token-balance');
      assert.equal(await page.$eval('.sm-token-balance strong', el => el.textContent), '75.0%');
      assert.equal(requests.filter(r => r.includes('/smart-money/token/')).length, 1);
      await noOverflow();
      await new Promise(resolve => setTimeout(resolve, 350));
      await page.screenshot({ path: `${folder}/smart-money-${config.width}-${config.lang}.png` });
      await tab('compare');
      await page.waitForSelector('[data-testid="compare-readout"]');
      await page.waitForFunction(() => !document.querySelector('.cmp-readout').textContent.includes('—'));
      assert.equal(await page.$$eval('.cmp-metric', els => els.length), 11);
      await page.click('.cmp-groups button:nth-child(2)');
      assert.equal(await page.$$eval('.cmp-metric', els => els.length), 5);
      await noOverflow();
      await new Promise(resolve => setTimeout(resolve, 350));
      await page.screenshot({ path: `${folder}/compare-${config.width}-${config.lang}.png` });
      await tab('identity');
      await page.waitForSelector('[data-testid="coin-identity-description"]');
      assert.ok(await page.$('[data-testid="identity-market-snapshot"]'));
      assert.ok(await page.$('[data-testid="coin-identity-homepage"]'));
      await noOverflow();
      await page.screenshot({ path: `${folder}/identity-${config.width}-${config.lang}.png` });
      await tab('trade');
      await page.click('.coin-workspace-rail button:nth-child(3)');
      await page.$eval('#fixture-bitcoin', el => el.click());
      await page.waitForFunction(() => document.querySelector('.coin-workspace-rail button:nth-child(2)')?.getAttribute('aria-pressed') === 'true');
      assert.equal(await page.$('[data-testid="forecast-reading"]'), null);
      assert.equal(requests.filter(r => r.includes('/forecast/')).length, 0);
      assert.deepEqual(errors, []);
      results.push({ ...config, normalFlowTabs: true, exclusiveModes: true, historyDaily: true, allResearchTabs: true, lazySmartMoneyRequests: 1, inferenceRequests: 0, noOverflow: true, coinChangeResetsMode: true });
    } catch (error) {
      await page.screenshot({ path: `${folder}/failure-${config.width}-${config.lang}.png` });
      throw error;
    } finally { await context.close(); }
  }
} finally { await browser.close(); await writeFile(`${folder}/results.json`, JSON.stringify(results, null, 2)); }
console.log(JSON.stringify(results, null, 2));
