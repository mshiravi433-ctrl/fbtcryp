/** Real Chromium layout/interaction regression. Start the Vite web server.
 * Set UI_TEST_BASE_URL and optionally PUPPETEER_EXECUTABLE_PATH. API replies
 * below are TEST FIXTURES only; no wallet connection or trade is performed. */
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
const base = process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:5173';
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote', '--single-process'], headless: true });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.setRequestInterception(true);
let stale = false;
const offers = [1, 2].map(id => ({
  id: String(id), price: 91000 + id, currencyCode: 'USD', minAmount: 100,
  maxAmount: 2000, onchain: true, workingNow: true, fitsAmount: true,
  paymentWindowMinutes: 30, paymentMethods: [{ id: 'bank', name: 'Bank transfer' }],
  trader: { login: `Test trader ${id}`, verified: false, tradesCount: 20 }
}));
page.on('request', request => {
  const url = new URL(request.url());
  if (url.pathname.startsWith('/api/')) {
    const data = url.pathname.includes('/p2p/offers') ? { offers, stale, fetchedAt: Date.now() - (stale ? 120000 : 0), hasMore: false }
      : url.pathname.includes('/p2p/') ? { currencies: [], countries: [], paymentMethods: [] } : {};
    return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
  }
  if (!request.url().startsWith(base) && !/^(data|blob):/.test(request.url())) return request.abort();
  return request.continue();
});
try {
  for (const [width, theme, lang] of [[320, 'dark', 'fa'], [390, 'light', 'fa'], [390, 'dark', 'en'], [1280, 'light', 'en']]) {
    await page.setViewport({ width, height: 920, deviceScaleFactor: 1 });
    await page.goto(`${base}/test/fixtures/p2p-studio.html?lang=${lang}&theme=${theme}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.p2pm-list [role="listitem"]');
    const read = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > innerWidth,
      centers: document.querySelectorAll('.p2p-safety-hub').length,
      rawCopy: /p2p\.studio\./.test(document.querySelector('.p2p-page').innerText),
      feed: document.querySelector('.p2pm-feed-status').className,
      duplicates: !!document.querySelector('.p2p-hero-route, .p2p-escrow-note, .p2p-checklist-card')
    }));
    assert.equal(read.overflow, false); assert.equal(read.centers, 1);
    assert.equal(read.rawCopy, false); assert.equal(read.duplicates, false);
    assert.match(read.feed, /is-ok/);
    await page.click('.p2p-safety-trigger');
    await page.waitForSelector('.p2p-disclosure');
    assert.equal(await page.$eval('.p2p-safety-trigger', el => el.getAttribute('aria-expanded')), 'true');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.click('#p2p-tab-otc');
    await page.waitForSelector('.p2p-irreversible-note');
    assert.equal(await page.$$eval('.p2p-safety-hub', els => els.length), 1);
    assert.equal(await page.$eval('.p2p-safety-trigger', el => el.getAttribute('aria-expanded')), 'false');
    await page.click('.p2p-safety-trigger');
    assert.equal(await page.$$eval('.p2p-transfer-guide li', els => els.length), 5);
    console.log(`PASS Peer Studio ${width}px ${theme} ${lang}`);
  }
  stale = true;
  await page.goto(`${base}/test/fixtures/p2p-studio.html?lang=fa`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.p2pm-feed-status.is-stale');
  assert.equal(await page.$('.p2pm-feed-status.is-ok'), null);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.p2p-page.is-still');
  assert.equal(await page.$eval('.p2p-mark-orbit', el => getComputedStyle(el).animationName), 'none');
  assert.deepEqual(errors, []);
  console.log('PASS cached feed is not live; reduced motion; no page errors');
} finally { await browser.close(); }
