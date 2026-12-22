/** Opt-in, unmocked app acceptance: select native agents, type into the MAIN
 * composer, approve public reads, verify the broker's saved report. No signing,
 * transactions, paid model calls, or upstream-response fixtures.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer';

if (process.env.FBT_NATIVE_ALLOW_READ !== '1') throw new Error('Opt in with FBT_NATIVE_ALLOW_READ=1 (public read-only tasks).');
const base = new URL(process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:8787');
if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash || base.pathname !== '/') throw new Error('APP_ORIGIN_REQUIRED');
const out = '.scratch/internal-agents';
await mkdir(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'] });
const report = [];
try {
  for (const config of [{ lang: 'fa', width: 390, height: 844 }, { lang: 'en', width: 1440, height: 1000 }]) {
    const context = await browser.createBrowserContext(), page = await context.newPage();
    await page.setViewport(config);
    await page.evaluateOnNewDocument(({ lang }) => {
      try {
        localStorage.setItem('fbt-lang', lang);
        localStorage.setItem('fbt-settings-v1', JSON.stringify({ state: { theme: 'dark', guideReadAt: Date.now() }, version: 0 }));
      } catch { /* Third-party sandboxed frames may not access storage. */ }
    }, config);
    const errors = [], tasks = [], unexpected = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('request', req => {
      const path = new URL(req.url()).pathname;
      if (req.method() === 'POST' && /\/agent-hub\/agents\/[^/]+\/tasks$/.test(path)) tasks.push(path);
      if (req.method() === 'POST' && /\/work(?:\/turn)?$|\/message$|\/send-transaction$|\/sign$|\/cross-chain\/routes$/.test(path)) unexpected.push(path);
    });
    const click = async id => {
      const selector = `[data-testid="${id}"]`;
      await page.waitForSelector(selector, { visible: true, timeout: 60000 });
      await page.$eval(selector, el => el.scrollIntoView({ block: 'center' }));
      await page.click(selector);
    };
    const select = async slug => {
      await click('intent-ai-nav-toggle');
      await page.$$eval('.iaos-nav-card', buttons => buttons[2].click());
      await click('agents-view-external');
      await click('agent-hub-tab-discover');
      await click(`agent-hub-open-fbt-native-${slug}`);
      await click('agent-hub-use-in-chat');
      await page.waitForSelector('[data-testid="agent-chat-dock"]', { visible: true });
    };
    const send = async text => {
      await page.waitForSelector('.iaos-input', { visible: true });
      await page.click('.iaos-input');
      await page.type('.iaos-input', text);
      await page.keyboard.press('Enter');
    };
    const reply = () => page.waitForResponse(res => res.request().method() === 'POST' && /\/agent-hub\/agents\/[^/]+\/tasks$/.test(new URL(res.url()).pathname), { timeout: 60000 });
    const stored = async id => page.evaluate(async id => {
      const res = await fetch(`/api/ai/agent-hub/tasks/${encodeURIComponent(id)}`, { headers: { 'x-fbt-device': localStorage.getItem('fbt.ai.device.v1') } });
      return res.json();
    }, id);
    try {
      await page.goto(`${base.origin}/?app=1`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.app-shell', { timeout: 60000 });
      await page.evaluate(() => { location.hash = '#/intent'; });
      await page.waitForSelector('[data-testid="intent-ai-new-season"]', { timeout: 60000 });
      await click('intent-ai-new-season');
      await select('cross-chain-swap-assistant');
      const draftReply = reply();
      await send(config.lang === 'fa' ? '۱۰۰ USDC را از آربیتروم به بیس سواپ کن' : 'Swap 100 USDC from Arbitrum to Base');
      const draft = await (await draftReply).json();
      assert.equal(draft.task.state, 'completed');
      assert.equal(draft.task.result.data.dataStatus, 'intent');
      await page.waitForSelector('[data-testid="agent-chat-open-swap"]');
      assert.equal(tasks.length, 1);
      assert.equal((await stored(draft.task.id)).task.id, draft.task.id);
      await click('agent-chat-deactivate');
      await select('ai-trading-analyst');
      const prompt = config.lang === 'fa' ? 'اتریوم را تحلیل کن' : 'Analyse ETH on the daily timeframe';
      await send(prompt);
      await page.waitForFunction(prompt => document.querySelector('[data-testid="agent-chat-input"]')?.value === prompt, {}, prompt);
      assert.equal(tasks.length, 1, 'no public read before consent');
      await click('agent-chat-consent-approve');
      assert.equal(tasks.length, 1, 'consent alone cannot run');
      const analysisReply = reply();
      await click('agent-chat-send');
      const analysis = await (await analysisReply).json();
      assert.equal(analysis.ok, true);
      assert.equal(analysis.task.terminal, true);
      const dataStatus = analysis.task.result?.data?.dataStatus;
      assert.ok(['live', 'partial', 'unavailable'].includes(dataStatus));
      const marketReads = analysis.task.result.data.marketReads;
      assert.ok(Array.isArray(marketReads) && marketReads.length >= 2);
      assert.deepEqual(analysis.task.consent.nativeDataSources, ['CoinGecko', 'Coinbase Exchange']);
      if (dataStatus === 'unavailable') assert.ok(marketReads.every(read => typeof read.code === 'string'));
      assert.equal(analysis.task.state, dataStatus === 'unavailable' ? 'failed' : 'completed');
      if (dataStatus === 'unavailable') await page.waitForSelector('[data-testid="agent-chat-data-unavailable"]');
      assert.equal(analysis.task.consent.nativeDataApproved, true);
      const saved = await stored(analysis.task.id);
      assert.deepEqual(saved.task.result, analysis.task.result);
      assert.equal(tasks.length, 2, 'one task per actual submission');
      assert.deepEqual(unexpected, [], 'no generic Brain routing, model or financial execution');
      // The restricted test host can reject unrelated app bootstrap fetches.
      // Retain these warnings in evidence; never suppress application crashes.
      assert.deepEqual(errors.filter(message => message !== 'Failed to fetch'), []);
      await page.screenshot({ path: `${out}/${config.lang}-${config.width}.png` });
      report.push({ ...config, ok: true, tasks: tasks.length, draft: 'intent-only', analysis: { state: analysis.task.state, dataStatus, marketReads }, storedResultVerified: true, errors });
    } catch (err) {
      await page.screenshot({ path: `${out}/failure-${config.lang}.png` });
      throw err;
    } finally { await context.close(); }
  }
} finally {
  await writeFile(`${out}/browser-report.json`, JSON.stringify(report, null, 2));
  await browser.close();
}
console.log(JSON.stringify(report, null, 2));
