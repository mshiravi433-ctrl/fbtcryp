/** Built-app send review, read-only fake wallet/RPC. Never click Send. */
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
const base = process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:8787';
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844 });
  const pageErrors = [];
  page.on('pageerror', e => { if (!/Failed to fetch/i.test(e.message)) pageErrors.push(e.message); });
  await page.evaluateOnNewDocument(() => {
    if (window !== window.top || !/^https?:$/.test(location.protocol)) return;
    const address = '0x' + '1'.repeat(40), now = Date.now(), listeners = new Map();
    let chain = 1;
    localStorage.setItem('fbt-lang', 'en');
    localStorage.setItem('fbt-settings-v1', JSON.stringify({ state: { guideReadAt: now, theme: 'dark' }, version: 0 }));
    localStorage.setItem('fbt-wallet-session-v1', JSON.stringify({ v: 1, mode: 'injected', address, chainId: 1, minutes: 60, issuedAt: now, expiresAt: now + 3600000 }));
    window.__walletCalls = [];
    window.__changeWalletChain = () => { chain = 56; for (const fn of listeners.get('chainChanged') ?? []) fn('0x38'); };
    window.ethereum = {
      isMetaMask: true,
      on(event, fn) { if (!listeners.has(event)) listeners.set(event, new Set()); listeners.get(event).add(fn); },
      removeListener(event, fn) { listeners.get(event)?.delete(fn); },
      request: async ({ method }) => {
        window.__walletCalls.push(method);
        if (method === 'eth_accounts') return [address];
        if (method === 'eth_chainId') return `0x${chain.toString(16)}`;
        throw new Error(`TEST_DISALLOWED_${method}`);
      }
    };
  });
  const rpcCalls = [];
  await page.setRequestInterception(true);
  page.on('request', r => {
    if (r.method() === 'POST') {
      let data;
      try { data = JSON.parse(r.postData() || 'null'); } catch { /* not JSON-RPC */ }
      const batch = Array.isArray(data) ? data : [data];
      if (batch.every(item => item?.jsonrpc === '2.0')) {
        const results = batch.map(item => {
          rpcCalls.push(item.method);
          let result = '0x0';
          if (item.method === 'eth_chainId') result = '0x1';
          if (item.method === 'eth_getBalance') result = '0xde0b6b3a7640001';
          if (item.method === 'eth_gasPrice') result = '0x3b9aca00';
          if (item.method === 'eth_call') result = '0x' + '0'.repeat(64);
          if (item.method === 'eth_getCode') result = '0x';
          return { id: item.id, jsonrpc: '2.0', result };
        });
        return r.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(Array.isArray(data) ? results : results[0]) });
      }
    }
    if (r.method() === 'OPTIONS') return r.respond({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' } });
    if (new URL(r.url()).pathname === '/api/health') return r.respond({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    if (new URL(r.url()).pathname.startsWith('/api/')) return r.respond({ status: 503, contentType: 'application/json', body: '{"ok":false,"error":"TEST_OFFLINE"}' });
    if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) return r.abort();
    return r.continue();
  });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.mx-market', { timeout: 60000 });
  await page.waitForFunction(() => window.__walletCalls.includes('eth_accounts'));
  await page.evaluate(() => { location.hash = '#/wallet?tab=send'; });
  try { await page.waitForSelector('.xfer-amount-input input', { timeout: 20000 }); } catch (error) { console.log(await page.evaluate(() => document.body.innerText.slice(-6000))); throw error; }
  await page.waitForFunction(() => document.querySelector('.xfer-balance')?.textContent.includes('1.000000000000000001'), { timeout: 30000 });
  await page.click('.xfer-pct:last-child');
  assert.equal(await page.$eval('.xfer-amount-input input', el => el.value), '0.996500000000000001');
  await page.type('input[placeholder="0x…"]', '0x' + '2'.repeat(40));
  await page.waitForSelector('.xfer-shield-confirm input');
  await page.click('.xfer-shield-confirm input');
  await page.waitForFunction(() => !document.querySelector('.xfer-submit').disabled);
  await page.click('.xfer-submit');
  await page.waitForSelector('.xfer-submit-danger');
  assert((await page.$eval('.xfer-summary', el => el.textContent)).includes('Ethereum'));
  await page.evaluate(() => window.__changeWalletChain());
  await page.waitForFunction(() => !document.querySelector('.xfer-submit-danger'));
  assert.equal(await page.$eval('.xfer-amount-input input', el => el.value), '');
  const methods = await page.evaluate(() => window.__walletCalls);
  assert(methods.every(method => ['eth_accounts', 'eth_chainId'].includes(method)), JSON.stringify(methods));
  assert.deepEqual(pageErrors, []);
  assert(rpcCalls.includes('eth_getBalance'));
  assert(!rpcCalls.some(method => /sign|sendTransaction|sendRawTransaction/i.test(method)));
  console.log('PASS built Wallet: exact selected-chain balance/Max, recipient confirmation, review, network-change invalidation; no signature or send.');
} finally { await browser.close(); }
