/** Full App boot, not a component fixture: fresh browser vs installed web app.
 * APIs are deliberately offline; no transaction, spin or wallet is invoked. */
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
const base = process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:5173';
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'] });
async function fresh({ installed = false, lang = 'en' } = {}) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 390, height: 844 });
  await page.evaluateOnNewDocument(({ installed, lang }) => {
    if (installed) Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    else localStorage.setItem('fbt-lang', lang);
  }, { installed, lang });
  await page.setRequestInterception(true);
  page.on('request', r => {
    if (new URL(r.url()).pathname === '/api/health') return r.respond({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    if (new URL(r.url()).pathname.startsWith('/api/')) return r.respond({ status: 503, contentType: 'application/json', body: '{"ok":false,"error":"TEST_OFFLINE"}' });
    if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) return r.abort();
    return r.continue();
  });
  return { page, context };
}
try {
  const { page, context } = await fresh();
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.mx-market', { timeout: 90000 });
  await page.waitForSelector('.browser-guide-dialog', { timeout: 60000 });
  assert.equal(await page.$('.splash, .welcome-stage, .onb-stage'), null);
  const sheet = await page.$eval('.browser-guide-dialog', el => { const r = el.getBoundingClientRect(); return { top: r.top, height: r.height, bottom: r.bottom, center: r.x + r.width / 2, width: r.width }; });
  assert.ok(sheet.height >= 844 * .5 && sheet.height <= 844 * .9, JSON.stringify(sheet));
  assert.ok(sheet.top >= 12 && sheet.top <= 24 && sheet.bottom <= 844);
  assert.ok(sheet.width <= 480 && Math.abs(sheet.center - 195) <= 1);
  await page.screenshot({ path: '.scratch/entry-academy/browser-market-guide.png' });
  for (let i = 1; i < 4; i++) {
    await page.click(`.guide-rail-item:nth-child(${i + 1})`);
  }
  await page.waitForFunction(() => !document.querySelector('.guide-cta').disabled);
  await page.click('.guide-cta');
  await page.waitForFunction(() => !document.querySelector('.browser-guide-dialog'));
  assert.equal(await page.$eval('.mx-market', el => !!el), true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.mx-market', { timeout: 60000 });
  assert.equal(await page.$('.browser-guide-dialog, .splash, .welcome-stage'), null);
  assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem('fbt-settings-v1')).state.guideReadAt > 0));
  console.log('PASS fresh browser: Market + half-screen education; completion survives reload; no welcome or onboarding.');
  await page.evaluate(() => { location.hash = '#/swap'; });
  await page.waitForSelector('.asset-direction-button', { timeout: 60000 });
  await page.waitForSelector('.nav-centre-glyph svg');
  assert.equal(await page.$$eval('.nav-centre-glyph circle', els => els.length), 4);
  assert.equal(await page.$eval('.nav-centre', el => el.getBoundingClientRect().width), 60);
  await page.click('.nav-centre');
  await page.waitForFunction(() => location.hash === '#/intent');
  await page.waitForSelector('.iaos-header', { timeout: 60000 });
  console.log('PASS actual Swap: restored four-node AI glyph/60px circle opens the assistant.');
  await context.close();

  const installed = await fresh({ installed: true });
  await installed.page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await installed.page.waitForSelector('.splash .launch-emblem', { timeout: 60000 });
  await installed.page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.splash-foot')).opacity) === 1);
  assert.equal(await installed.page.$('.browser-guide-dialog'), null);
  await installed.page.click('.splash-btn');
  await installed.page.waitForSelector('.welcome-stage .launch-emblem', { timeout: 60000 });
  await installed.page.click('.welcome-foot button');
  await installed.page.waitForSelector('.onb-stage', { timeout: 60000 });
  console.log('PASS installed app: modern Start → Welcome → existing onboarding/terms; no browser sheet.');
  await installed.context.close();
} finally { await browser.close(); }
