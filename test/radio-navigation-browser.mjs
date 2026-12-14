/** Real browser regression; API episodes are fixtures, never live claims. */
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
const base = process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:5173';
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote', '--single-process'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.setRequestInterception(true);
const items = Array.from({ length: 12 }, (_, index) => ({ id: `episode-${index}`, station: `show-${index % 4}`, stationName: `Test station ${index % 4} — نام طولانی پادکست`, title: `Episode ${index + 1} — عنوان کامل پادکست و بررسی بازارهای جهانی ${'LongTitle'.repeat(8)}`, summary: 'Fixture episode description for responsive layout verification.', durationSec: 1800, at: Date.now(), audioUrl: '/test-fixture.mp3', pageUrl: 'https://example.com/episode' }));
page.on('request', request => {
  const url = new URL(request.url());
  if (url.pathname.startsWith('/api/')) return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(url.pathname.endsWith('/audio') ? { items, stationsOk: 4, stationsTotal: 4 } : {}) });
  if (request.resourceType() === 'media' || (!request.url().startsWith(base) && !/^(data|blob):/.test(request.url()))) return request.abort();
  return request.continue();
});
try {
  for (const [width, lang, theme] of [[320, 'fa', 'dark'], [390, 'fa', 'light'], [390, 'en', 'dark'], [1280, 'en', 'light']]) {
    await page.setViewport({ width, height: 920, deviceScaleFactor: 1 });
    await page.goto(`${base}/test/fixtures/radio-navigation.html?lang=${lang}&theme=${theme}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.radio-ep-card');
    await page.waitForFunction(() => [...document.querySelectorAll('.radio-ep-card')].every(el => Number(getComputedStyle(el).opacity) === 1));
    const layout = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > innerWidth,
      cards: [...document.querySelectorAll('.radio-ep-card')].map(el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, opacity: Number(getComputedStyle(el).opacity) }; }),
      compact: document.querySelector('.fbr')?.getBoundingClientRect().height,
      controls: document.querySelector('.fbr')?.querySelectorAll('button').length,
      toggle: document.querySelector('.quick-access__toggle').getBoundingClientRect().width
    }));
    assert.equal(layout.overflow, false, JSON.stringify(layout));
    assert.equal(layout.cards.length, 12);
    assert.ok(layout.cards.every(r => r.left >= 0 && r.right <= width && r.opacity === 1), JSON.stringify(layout));
    if (lang === 'fa') { assert.ok(layout.compact < 155, `Radio height ${layout.compact}`); assert.equal(layout.controls, 1); }
    assert.equal(layout.toggle, 44);
    await page.click('.quick-access__toggle');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.quick-access__rail')).opacity === '1');
    assert.equal(await page.$eval('.quick-access__rail', el => el.inert), false);
    await page.click('.quick-access__item[href="/learn"]');
    await page.waitForFunction(() => document.querySelector('[data-testid="fixture-route"]').textContent === '/learn');
    assert.equal(await page.$eval('.quick-access__rail', el => el.hidden), true);
    await page.click('.asset-direction-button');
    assert.equal(await page.$eval('[data-testid="flips"]', el => el.textContent), '1');
    await page.evaluate(() => [...document.querySelectorAll('button')].find(el => el.textContent === 'Open directory').click());
    await page.waitForSelector('.more-tile[href="/learn"]', { visible: true });
    await page.click('.more-tile[href="/developers"]');
    await page.waitForFunction(() => document.querySelector('[data-testid="fixture-route"]').textContent === '/developers');
    await page.waitForFunction(() => !document.querySelector('[data-testid="more-menu-dialog"]'));
    console.log(`PASS full podcast cards, compact radio, Quick Access→Learn, native directory link, asset reversal: ${width}px ${lang} ${theme}`);
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
