/** Real app + HTTP fixtures. No vendor inference, credentials or orders. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer';
import { listBridges } from '../../server/agentHub/keyBridges.js';
const base = process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:5173';
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
await mkdir('.scratch/provider-connections', { recursive: true });
try {
  for (const config of [{ width: 390, height: 844, lang: 'fa', theme: 'dark' }, { width: 320, height: 740, lang: 'fa', theme: 'light' }, { width: 1440, height: 1000, lang: 'en', theme: 'light' }]) {
    const context = await browser.createBrowserContext(), page = await context.newPage();
    await page.setViewport({ width: config.width, height: config.height });
    await page.evaluateOnNewDocument(({ lang, theme }) => {
      if (window !== window.top || !/^https?:$/.test(location.protocol)) return;
      localStorage.setItem('fbt-lang', lang);
      localStorage.setItem('fbt-settings-v1', JSON.stringify({ state: { theme, guideReadAt: Date.now() }, version: 0 }));
    }, config);
    let connected = false, rejectNext = true, storageReady = true;
    const posts = [], errors = [], forbidden = [];
    page.on('pageerror', e => errors.push(e.stack || e.message));
    const providers = () => listBridges().map(p => ({ ...p, connected: p.id === 'xai' && connected, status: p.id === 'xai' && connected ? 'ACTIVE' : 'UNCONNECTED', model: p.id === 'xai' && connected ? 'grok-fixture' : null, hint: p.id === 'xai' && connected ? '••••1234' : null }));
    const capability = () => ({ supported: true, sealingConfigured: storageReady, durable: storageReady, providers: listBridges() });
    await page.setRequestInterception(true);
    page.on('request', req => {
      const url = new URL(req.url()), path = url.pathname;
      const json = (o, status = 200) => req.respond({ status, contentType: 'application/json', body: JSON.stringify({ ok: status < 400, ...o }) });
      if (url.origin !== new URL(base).origin) return req.respond({ status: 200, contentType: req.resourceType() === 'script' ? 'application/javascript' : req.resourceType() === 'document' ? 'text/html' : 'application/json', body: req.resourceType() === 'script' || req.resourceType() === 'document' ? '' : '{}' });
      if (req.method() === 'POST') {
        posts.push(path);
        if (/\/work(?:\/turn)?$|\/message$|\/exchange$|\/sign$|\/send-transaction$|\/trade-analysis$/.test(path)) forbidden.push(path);
      }
      if (path.endsWith('/agent-hub/catalog')) return json({ enabled: true, status: 'LIVE', agents: [], providers: [], providerKeys: capability() });
      if (path.endsWith('/agent-hub/provider-keys')) return json({ providers: providers(), capability: capability() });
      if (path.endsWith('/agent-hub/connections')) return json({ connections: [] });
      if (path.endsWith('/provider-keys/xai/connect')) {
        assert.equal(JSON.parse(req.postData()).secret, 'fixture-not-a-real-key-1234');
        if (rejectNext) { rejectNext = false; return json({ code: 'PROVIDER_REJECTED_KEY' }, 502); }
        connected = true;
        return json({ provider: providers().find(p => p.id === 'xai'), verified: { latencyMs: 15, modelCount: 1 } });
      }
      if (path.endsWith('/provider-keys/xai/ask')) {
        assert.equal(JSON.parse(req.postData()).context, 'Fixture context');
        return json({ answer: '<script>window.providerExecuted=true</script> Untrusted fixture — not live data.', model: 'grok-fixture', attribution: 'Grok · grok-fixture', latencyMs: 20 });
      }
      if (path.endsWith('/provider-keys/xai') && req.method() === 'DELETE') { connected = false; return json({ provider: { id: 'xai', connected: false, status: 'REVOKED' } }); }
      // No unmocked POSTs, and especially no signatures/exchange calls.
      if (req.method() === 'POST') return json({ code: 'FIXTURE_BLOCKED' }, 503);
      return req.continue();
    });
    const click = async id => {
      const selector = `[data-testid="${id}"]`;
      await page.waitForSelector(selector, { visible: true, timeout: 60000 });
      await page.$eval(selector, el => el.scrollIntoView({ block: 'center' }));
      await page.click(selector);
    };
    const openHub = async () => {
      await click('intent-ai-nav-toggle');
      await page.waitForSelector('.iaos-nav-card', { visible: true });
      await page.$$eval('.iaos-nav-card', els => els[2].click());
      await click('agents-view-external');
    };
    await page.goto(`${base}/?app=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.app-shell', { timeout: 60000 });
    await page.evaluate(() => { location.hash = '#/intent'; });
    await openHub();
    await click('agent-hub-recommendation-key-xai');
    await page.waitForSelector('[data-testid=agent-hub-key-input]');
    const rect = await page.$eval('[role=dialog]', el => { const r = el.getBoundingClientRect(); return { y: r.y, bottom: r.bottom, width: r.width, portal: el.parentElement.parentElement === document.body }; });
    assert.equal(rect.portal, true); assert.ok(rect.y >= 0 && rect.bottom <= config.height && rect.width <= config.width);
    await page.waitForFunction(() => { const el = document.querySelector('[role=dialog] img'); return el?.complete && el.naturalWidth > 0; });
    await page.type('[data-testid=agent-hub-key-input]', 'fixture-not-a-real-key-1234');
    await click('agent-hub-key-connect');
    await page.waitForSelector('[data-testid=agent-hub-key-error]');
    assert.equal(await page.$eval('[data-testid=agent-hub-key-input]', el => el.value), '');
    await page.type('[data-testid=agent-hub-key-input]', 'fixture-not-a-real-key-1234');
    await click('agent-hub-key-connect'); await page.waitForSelector('[data-testid=agent-hub-key-verified]');
    assert.equal(posts.filter(p => p.endsWith('/connect')).length, 2);
    await click('agent-hub-key-replace'); await page.waitForSelector('[data-testid=agent-hub-key-input]');
    await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('[role=dialog]'));
    await click('agent-hub-tab-connected'); await click('agent-hub-provider-manage-xai');
    await page.waitForSelector('[data-testid=agent-hub-key-question]', { visible: true });
    await page.type('[data-testid=agent-hub-key-question]', 'Review ETH risk before preparing a trade');
    await page.type('[data-testid=agent-hub-key-context]', 'Fixture context');
    await click('agent-hub-key-ask'); await page.waitForSelector('[data-testid=agent-hub-key-answer]');
    assert.equal(await page.evaluate(() => window.providerExecuted), undefined);
    await page.screenshot({ path: `.scratch/provider-connections/dialog-${config.lang}-${config.width}.png` });
    await click('agent-hub-key-collaborate');
    await page.waitForSelector('[data-testid=external-provider-review]');
    assert.equal(await page.$eval('.iaos-input', el => el.value), 'Review ETH risk before preparing a trade');
    assert.equal(forbidden.length, 0, `handoff must not auto-send anything: ${forbidden}`);
    assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('fixture-not-a-real-key')), false);
    await page.screenshot({ path: `.scratch/provider-connections/chat-${config.lang}-${config.width}.png` });
    // The actual AI Trade route must discover the same sealed key without a new paste.
    await page.evaluate(() => { location.hash = '#/ai-trade'; });
    try { await page.waitForSelector('.ai-trade', { timeout: 20000 }); } catch (e) { console.log(await page.evaluate(() => ({ url: location.href, text: document.body.innerText.slice(0, 2200) })), errors); throw e; }
    await page.$$eval('[role=tab]', els => els.find(el => /تحلیل و قوانین/.test(el.textContent)).click());
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=ai-trade-provider] option')].some(el => el.value === 'hub:xai'));
    await page.select('[data-testid=ai-trade-provider]', 'hub:xai');
    await page.waitForSelector('[data-testid=ai-trade-hub-key]');
    assert.equal(await page.$('[data-testid=ai-trade-ai-key]'), null);
    assert.equal(await page.$eval('.ai-trade-btn-primary', el => el.disabled), true, 'no trading session means no analysis or order');
    assert.equal(forbidden.length, 0);
    assert.deepEqual(errors, []);
    console.log(`PASS ${config.lang}/${config.width}/${config.theme}: visible portal, local Grok logo, rejection/replacement, connected management, attributed ask, explicit FBT handoff and sealed-key AI Trade selection; no order/signature/inference outside fixtures`);
    await context.close();
  }
} finally { await browser.close(); }
