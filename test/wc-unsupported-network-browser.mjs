/** Real built app, fake injected wallet, no relay/signatures/transactions. */
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
const base = process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:8787';
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844 });
  await page.evaluateOnNewDocument(() => {
    const address = '0x' + '1'.repeat(40), now = Date.now();
    localStorage.setItem('fbt-lang', 'en');
    localStorage.setItem('fbt-settings-v1', JSON.stringify({ state: { guideReadAt: now, theme: 'dark' }, version: 0 }));
    localStorage.setItem('fbt-wallet-session-v1', JSON.stringify({ v: 1, mode: 'injected', address, chainId: 999999, minutes: 60, issuedAt: now, expiresAt: now + 3600000 }));
    window.__testWalletCalls = [];
    window.ethereum = {
      isMetaMask: true,
      on() {}, removeListener() {},
      request: async ({ method }) => {
        window.__testWalletCalls.push(method);
        if (method === 'eth_accounts') return [address];
        if (method === 'eth_chainId') return '0xf423f';
        throw new Error(`TEST_DISALLOWED_${method}`);
      }
    };
  });
  await page.setRequestInterception(true);
  page.on('request', r => {
    if (new URL(r.url()).pathname === '/api/health') return r.respond({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    if (new URL(r.url()).pathname.startsWith('/api/')) return r.respond({ status: 503, contentType: 'application/json', body: '{"ok":false,"error":"TEST_OFFLINE"}' });
    if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) return r.abort();
    return r.continue();
  });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.mx-market', { timeout: 60000 });
  await page.waitForFunction(() => window.__testWalletCalls.includes('eth_accounts'));
  await page.evaluate(() => { location.hash = '#/swap'; });
  await page.waitForSelector('.asset-direction-button', { timeout: 60000 });
  await page.waitForFunction(() => [...document.querySelectorAll('[role=alert]')].some(el => /network is not supported for swaps/.test(el.textContent)), { timeout: 30000 });
  const text = await page.$eval('main', el => el.textContent);
  assert(text.includes('999999'));
  assert(!text.includes('swap.err.UNSUPPORTED_CHAIN'));
  const review = await page.$$eval('button', els => els.filter(el => /^Review swap$|^Review$/.test(el.textContent.trim())).map(el => el.disabled));
  assert(review.length > 0); assert(review.every(Boolean));
  const calls = await page.evaluate(() => window.__testWalletCalls);
  assert(calls.every(method => ['eth_accounts', 'eth_chainId'].includes(method)), JSON.stringify(calls));
  console.log('PASS built Swap: unsupported injected network retained; explicit warning, review disabled, no signing or permission request.');
} finally { await browser.close(); }
