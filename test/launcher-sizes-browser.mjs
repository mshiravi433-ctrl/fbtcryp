/** Built-app layout checks; offline APIs, no wallet/signing/transactions. */
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
const base = process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:8787';
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'] });
const cases = [
  { width: 390, height: 844, lang: 'en', theme: 'dark' },
  { width: 320, height: 844, lang: 'fa', theme: 'light' },
  { width: 768, height: 1024, lang: 'fa', theme: 'dark' },
  { width: 1440, height: 1600, lang: 'en', theme: 'light' },
  { width: 844, height: 390, lang: 'fa', theme: 'dark' }
];
try {
  for (const config of cases) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setViewport({ width: config.width, height: config.height });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.evaluateOnNewDocument(({ lang, theme }) => {
      if (window !== window.top || !/^https?:$/.test(location.protocol)) return;
      localStorage.setItem('fbt-lang', lang);
      if (!localStorage.getItem('fbt-settings-v1')) localStorage.setItem('fbt-settings-v1', JSON.stringify({ state: { theme }, version: 0 }));
    }, config);
    await page.setRequestInterception(true);
    page.on('request', r => {
      if (new URL(r.url()).pathname === '/api/health') return r.respond({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
      if (new URL(r.url()).pathname.startsWith('/api/')) return r.respond({ status: 503, contentType: 'application/json', body: '{"ok":false,"error":"TEST_OFFLINE"}' });
      if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) return r.abort();
      return r.continue();
    });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.browser-guide-dialog', { timeout: 90000 });
    const guide = await page.evaluate(() => {
      const r = document.querySelector('.browser-guide-dialog').getBoundingClientRect();
      const foot = document.querySelector('.browser-guide-dialog .guide-foot').getBoundingClientRect();
      const scroll = document.querySelector('.browser-guide-dialog .guide-scroll').getBoundingClientRect();
      return { width: r.width, center: r.x + r.width / 2, height: r.height, top: r.top, bottom: r.bottom, footBottom: foot.bottom, scrollHeight: scroll.height };
    });
    assert(guide.height >= config.height * .5 && guide.height <= config.height * .91, JSON.stringify({ config, guide }));
    assert(guide.top >= 0 && guide.bottom <= config.height + 1 && guide.footBottom <= config.height + 1, JSON.stringify(guide));
    assert(guide.scrollHeight > 20, JSON.stringify(guide));
    assert(guide.width <= 480 && Math.abs(guide.center - config.width / 2) <= 1 && guide.top <= 24, JSON.stringify(guide));
    assert.equal(await page.$('.welcome-stage, .splash'), null);
    // Complete the real lessons; the popup must stay dismissed after reload.
    for (let i = 2; i <= 4; i++) await page.click(`.guide-rail-item:nth-child(${i})`);
    await page.waitForFunction(() => !document.querySelector('.guide-cta').disabled);
    await page.click('.guide-cta');
    await page.waitForFunction(() => !document.querySelector('.browser-guide-dialog'));
    await page.goto(base + '/#/swap', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.nav-centre-glyph svg', { timeout: 60000 });
    // Neutralize only the decorative bar float for exact notch-centre measurements.
    await page.addStyleTag({ content: '.bottom-nav { animation: none !important; }' });
    const ai = await page.evaluate(() => {
      const r = document.querySelector('.nav-centre').getBoundingClientRect();
      const bar = document.querySelector('.bottom-nav'); const b = bar.getBoundingClientRect();
      return { width: r.width, height: r.height, x: r.x + r.width / 2, y: r.y + r.height / 2, notchX: b.x + b.width / 2, notchY: b.y, diameter: parseFloat(getComputedStyle(bar).getPropertyValue('--notch-r')) * 2, nodes: document.querySelectorAll('.nav-centre-glyph circle').length };
    });
    assert.equal(ai.nodes, 4); assert.equal(ai.width, ai.height);
    assert.equal(ai.diameter - ai.width, 2, JSON.stringify(ai));
    assert(Math.abs(ai.x - ai.notchX) < 1 && Math.abs(ai.y - ai.notchY) < 3, JSON.stringify(ai));
    await page.evaluate(() => { location.hash = '#/wallet'; });
    await page.waitForSelector('.quick-access:not(.quick-access--centered) .quick-access__toggle', { timeout: 60000 });
    const side = await page.$eval('.quick-access__toggle', el => {
      const r = el.getBoundingClientRect();
      return { width: r.width, height: r.height, visible: Math.min(innerWidth, r.right) - Math.max(0, r.left), x: Math.max(0, r.left) + 10, y: r.y + r.height / 2 };
    });
    assert.equal(side.width, 44); assert.equal(side.height, 44); assert.equal(side.visible, 22);
    await page.mouse.click(side.x, side.y);
    await page.waitForSelector('.quick-access.is-open');
    assert(await page.$eval('.quick-access__rail', el => !el.hidden));
    await page.keyboard.press('Escape');
    await page.waitForSelector('.quick-access:not(.is-open)');
    await page.evaluate(() => { location.hash = '#/news'; });
    await page.waitForSelector('.quick-access--footer .fluid-voice-orb', { timeout: 60000 });
    await page.addStyleTag({ content: '.bottom-nav { animation: none !important; }' });
    const orb = await page.evaluate(() => {
      const r = document.querySelector('.quick-access--footer .quick-access__toggle').getBoundingClientRect();
      const canvas = document.querySelector('.quick-access--footer canvas').getBoundingClientRect();
      const bar = document.querySelector('.bottom-nav'); const b = bar.getBoundingClientRect();
      return { width: r.width, canvasWidth: canvas.width, x: r.x + r.width / 2, y: r.y + r.height / 2, notchX: b.x + b.width / 2, notchY: b.y, diameter: parseFloat(getComputedStyle(bar).getPropertyValue('--notch-r')) * 2, overflow: document.documentElement.scrollWidth > innerWidth };
    });
    assert.equal(orb.diameter - orb.width, 2, JSON.stringify(orb));
    assert(orb.canvasWidth >= orb.width - 2 && orb.canvasWidth <= orb.width, JSON.stringify(orb));
    assert(Math.abs(orb.x - orb.notchX) < 1 && Math.abs(orb.y - orb.notchY) < 3, JSON.stringify(orb));
    assert.equal(orb.overflow, false);
    assert.equal(await page.$('.browser-guide-dialog'), null);
    console.log(`PASS ${config.lang}/${config.theme} ${config.width}x${config.height}: guide >= half viewport, AI/orb fill notch, closed edge tab 22px visible, open/close and original icons preserved.`);
    await context.close();
  }
} finally { await browser.close(); }
