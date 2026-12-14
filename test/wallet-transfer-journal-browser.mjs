/** Built-app journal reload/recovery/account isolation; fixtures only. */
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
const base = process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:8787';
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'] });
const language = process.env.UI_TEST_LANG || 'en';
const width = Number(process.env.UI_TEST_WIDTH || 390);
let mined = false;
const H = '0x' + 'a'.repeat(64), A = '0x' + '1'.repeat(40), B = '0x' + '2'.repeat(40), C = '0x' + '3'.repeat(40);
try {
  const page = await browser.newPage();
  await page.setViewport({ width, height: 844 });
  const pageErrors = [];
  page.on('pageerror', e => { if (!/Failed to fetch/i.test(e.message)) pageErrors.push(e.message); });
  await page.evaluateOnNewDocument(language => {
    if (window !== window.top || !/^https?:$/.test(location.protocol)) return;
    const address = '0x' + '1'.repeat(40), now = Date.now(), listeners = new Map();
    let chain = 1, account = address;
    const hash = '0x' + 'a'.repeat(64);
    if (!localStorage.getItem('fbt.wallet.transfers.v1')) localStorage.setItem('fbt.wallet.transfers.v1', JSON.stringify([
      { owner: address, to: '0x' + '2'.repeat(40), hash, chainId: 1, symbol: 'ETH', decimals: 18, amount: '0.000000000000000001', status: 'pending', createdAt: now },
      { owner: '0x' + '3'.repeat(40), to: address, hash: '0x' + 'b'.repeat(64), chainId: 56, symbol: 'BNB', decimals: 18, amount: '2', status: 'confirmed', createdAt: now }
    ]));
    window.__changeWalletAccount = () => { account = '0x' + '3'.repeat(40); for (const fn of listeners.get('accountsChanged') ?? []) fn([account]); };
    localStorage.setItem('fbt-lang', language);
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
        if (method === 'eth_accounts') return [account];
        if (method === 'eth_chainId') return `0x${chain.toString(16)}`;
        throw new Error(`TEST_DISALLOWED_${method}`);
      }
    };
  }, language);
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
          if (item.method === 'eth_getTransactionReceipt') result = !mined ? null : {
            transactionHash: H, blockHash: '0x' + 'c'.repeat(64), blockNumber: '0x2', transactionIndex: '0x0',
            from: A, to: B, cumulativeGasUsed: '0x5208', gasUsed: '0x5208', contractAddress: null,
            logs: [], logsBloom: '0x' + '0'.repeat(512), status: '0x1', effectiveGasPrice: '0x3b9aca00', type: '0x0'
          };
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
  await page.evaluate(() => { location.hash = '#/wallet'; });
  await page.waitForSelector('[data-transfer-status="pending"]', { timeout: 60000 });
  assert.equal(await page.$$eval('.wallet-transfer-activity li', els => els.length), 1);
  assert((await page.$eval('.wallet-transfer-activity', el => el.textContent)).includes('0.000000000000000001'));
  assert(!(await page.$eval('.wallet-transfer-activity', el => el.textContent)).includes('2 BNB'));
  mined = true;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-transfer-status="confirmed"]', { timeout: 60000 });
  assert.equal(await page.$eval('.wallet-transfer-activity a', el => el.href), `https://etherscan.io/tx/${H}`);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('fbt.send.history.v1')).length), 1);
  await page.evaluate(() => window.__changeWalletAccount());
  await page.waitForFunction(() => document.querySelector('.wallet-transfer-activity')?.textContent.includes('2 BNB'));
  assert(!(await page.$eval('.wallet-transfer-activity', el => el.textContent)).includes('0.000000000000000001'));
  const methods = await page.evaluate(() => window.__walletCalls);
  assert(methods.every(method => ['eth_accounts', 'eth_chainId'].includes(method)), JSON.stringify(methods));
  assert(!rpcCalls.some(method => /sign|sendTransaction|sendRawTransaction/i.test(method)));
  assert.deepEqual(pageErrors, []);
  assert(await page.$eval('.wallet-transfer-activity', el => el.scrollWidth <= el.clientWidth + 1), 'activity must not overflow');
  console.log(`PASS ${language}/${width} built Wallet journal: pending → reload → matching mined receipt, exact amount, original explorer, idempotent trust and account isolation; no signatures/sends.`);
} finally { await browser.close(); }
