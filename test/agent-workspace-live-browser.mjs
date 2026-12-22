/** Opt-in acceptance against a RUNNING app/worker: no HTTP fixtures or model calls.
 * Creates and cancels one zero-budget read-only mission per viewport.
 * Run only on an approved test host: FBT_WORKSPACE_ALLOW_START=1.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer';

if (process.env.FBT_WORKSPACE_ALLOW_START !== '1') {
  console.error('Explicit approval required: FBT_WORKSPACE_ALLOW_START=1. This check creates read-only tasks on the target host.');
  process.exit(2);
}
const base = new URL(process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:8787');
if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash || base.pathname !== '/') throw new Error('APP_ORIGIN_REQUIRED');
const out = '.scratch/agent-workspace';
await mkdir(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'] });
const results = [];
try {
  for (const config of [{ lang: 'fa', width: 390, height: 844 }, { lang: 'en', width: 1440, height: 1000 }]) {
    const context = await browser.createBrowserContext(), page = await context.newPage();
    await page.setViewport({ width: config.width, height: config.height });
    await page.evaluateOnNewDocument(({ lang }) => {
      localStorage.setItem('fbt-lang', lang);
      localStorage.setItem('fbt-settings-v1', JSON.stringify({ state: { theme: 'dark', guideReadAt: Date.now() }, version: 0 }));
    }, config);
    const requests = [];
    let createdMissionId = null;
    page.on('request', req => {
      const path = new URL(req.url()).pathname;
      if (path.startsWith('/api/fbt-brain/')) requests.push({ path, method: req.method() });
    });
    const starts = () => requests.filter(r => r.path === '/api/fbt-brain/work' && r.method === 'POST').length;
    const commands = () => requests.filter(r => /\/tasks\/[^/]+\/(pause|resume|cancel)$/.test(r.path)).length;
    const send = async text => {
      await page.waitForFunction(() => { const el = document.querySelector('.iaos-input'); return el && !el.disabled; });
      await page.click('.iaos-input'); await page.keyboard.down('Control'); await page.keyboard.press('A'); await page.keyboard.up('Control');
      await page.type('.iaos-input', text); await page.keyboard.press('Enter');
    };
    const clickText = async pattern => {
      await page.waitForFunction(pattern => [...document.querySelectorAll('.fbt-chat-work button')].some(b => new RegExp(pattern).test(b.textContent.trim()) && !b.disabled), {}, pattern);
      await page.$$eval('.fbt-chat-work button', (buttons, pattern) => buttons.find(b => new RegExp(pattern).test(b.textContent.trim()) && !b.disabled).click(), pattern);
    };
    try {
    await page.goto(`${base.origin}/?app=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.app-shell', { timeout: 60000 });
    await page.evaluate(() => { location.hash = '#/intent'; });
    await page.waitForSelector('[data-testid="intent-ai-new-season"]', { timeout: 60000 });
    await page.click('[data-testid="intent-ai-new-season"]');
    const planReply = page.waitForResponse(res => new URL(res.url()).pathname === '/api/fbt-brain/work/turn');
    await send(config.lang === 'fa' ? 'تحلیل تکنیکال BTC همراه با اخبار و ریسک' : 'Research BTC technicals, news and risk');
    const preview = await (await planReply).json();
    assert.equal(preview.agentWork.kind, 'plan');
    assert.equal(preview.agentWork.plan.maxModelUsd, 0);
    assert.equal(preview.agentWork.plan.canSign, false);
    assert.equal(preview.agentWork.plan.canMoveFunds, false);
    await page.waitForSelector('[data-testid="chat-work-card"]');
    assert.equal(starts(), 0, 'typing a goal cannot start work');
    const startReply = page.waitForResponse(res => new URL(res.url()).pathname === '/api/fbt-brain/work' && res.request().method() === 'POST');
    await clickText('^(Confirm and start research|تأیید و شروع پژوهش)$');
    const started = await (await startReply).json();
    createdMissionId = started.mission?.id;
    assert.equal(started.mission.permissions.maxModelUsd, 0);
    assert.equal(started.mission.permissions.canSign, false);
    assert.equal(started.mission.permissions.canMoveFunds, false);
    await page.waitForSelector('.fbt-chat-work progress');
    assert.equal(starts(), 1);
    const verifiedActions = [], unavailableActions = [];
    let missionId;
    for (const [action, fa, en, expected] of [
      ['pause', 'همین پژوهش را متوقف کن', 'Pause this research', 'Paused|متوقف‌شده'],
      ['resume', 'این کار را ادامه بده', 'Resume this task', 'Pending|Running|Planning|در صف|در حال انجام|در حال برنامه‌ریزی'],
      ['cancel', 'همین پژوهش را لغو کن', 'Cancel this research', 'Cancelled|لغوشده'],
    ]) {
      const before = commands();
      const turnReply = page.waitForResponse(res => new URL(res.url()).pathname === '/api/fbt-brain/work/turn');
      await send(config.lang === 'fa' ? fa : en);
      let turn = await (await turnReply).json(), attempts = 0, settled = false;
      const review = async () => {
        const reply = page.waitForResponse(res => new URL(res.url()).pathname === '/api/fbt-brain/work/turn');
        await clickText('^(Review command again|بررسی دوبارهٔ فرمان)$');
        return (await reply).json();
      };
      for (let retry = 0; retry < 3 && !settled; retry++) {
        missionId = turn.agentWork?.missionId;
        assert.equal(typeof missionId, 'string');
        if (turn.agentWork.kind !== 'control') {
          assert.equal(turn.agentWork.kind, 'reference');
          assert.match(turn.content, /cannot be confirmed|قابل تأیید نیست/);
          assert.equal(commands(), before + attempts, 'a refusal cannot issue another command');
          unavailableActions.push(action); settled = true; break;
        }
        await page.waitForSelector('[data-testid="chat-work-control"]');
        assert.equal(commands(), before + attempts, 'a text proposal/review never executes');
        await page.waitForFunction(() => {
          const el = document.querySelector('[data-testid="chat-work-control"]');
          return el && (!el.querySelector('button')?.disabled || /task version changed|نسخهٔ کار تغییر/.test(el.textContent));
        });
        if (await page.$eval('[data-testid="chat-work-control"] button', b => b.disabled)) { turn = await review(); continue; }
        const commandReply = page.waitForResponse(res => new URL(res.url()).pathname.endsWith('/' + action) && res.request().method() === 'POST');
        await page.click('[data-testid="chat-work-control"] button'); attempts++;
        const receiptResponse = await commandReply, receipt = await receiptResponse.json();
        if (!receiptResponse.ok()) {
          assert.match(receipt.code, /STALE_VERSION|INVALID_TRANSITION/);
          turn = await review(); continue;
        }
        assert.equal(receipt.mission.status, { pause: 'Paused', resume: 'Pending', cancel: 'Cancelled' }[action]);
        // A resumed read can legitimately fail immediately when sources/circuits
        // are unavailable. The command receipt, not a fleeting UI frame, proves
        // the transition; pause itself must still remain Paused.
        await page.waitForFunction(pattern => new RegExp(pattern).test(document.querySelector('.fbt-chat-work-head')?.textContent || ''), {}, action === 'resume' ? expected + '|Failed|ناموفق' : expected);
        assert.equal(commands(), before + attempts);
        assert.equal(await page.$$eval('[data-testid="chat-work-control"]', els => els.length), 0);
        assert.equal(turn.agentWork.action, action);
        verifiedActions.push(action); settled = true;
      }
      assert.equal(settled, true, 'bounded command review could not settle; inspect the task state');
    }

    assert.ok(verifiedActions.includes('cancel'), 'the test task must be cancelled, including after an upstream data failure');
    const historicalReply = page.waitForResponse(async res => {
      if (new URL(res.url()).pathname !== '/api/fbt-brain/work/turn') return false;
      try { return (await res.json()).agentWork?.kind === 'reference'; } catch { return false; }
    });
    await send(config.lang === 'fa' ? 'منابع همین پژوهش چی بود؟' : 'What are the sources of this research?');
    const historical = await (await historicalReply).json();
    assert.equal(historical.agentWork.missionId, missionId);
    for (const [button, headings] of [
      ['^(Summary and evidence|خلاصه و شواهد)$', ['Summary|خلاصه', 'Risk|ریسک', 'Sources and receipts|منابع و رسیدها']],
      ['^(Gaps and reliability|کمبودها و اتکاپذیری)$', ['Coverage and gaps|پوشش و کمبودها', 'Freshness and reliability|تازگی و اتکاپذیری']],
    ]) {
      const reply = page.waitForResponse(res => new URL(res.url()).pathname === '/api/fbt-brain/work/turn');
      const before = commands(); await clickText(button);
      const answer = await (await reply).json();
      assert.equal(answer.agentWork.kind, 'reference'); assert.equal(answer.agentWork.missionId, missionId);
      for (const heading of headings) assert.match(answer.content, new RegExp(heading));
      assert.equal(answer.snapshot.insights.liveMarketVerified, false);
      assert.equal(starts(), 1); assert.equal(commands(), before, 'insight questions are read-only');
    }

    await page.waitForFunction(() => [...document.querySelectorAll('.iaos-msg-text')].some(el => /Freshness and reliability|تازگی و اتکاپذیری/.test(el.textContent)));
    await page.$$eval('.iaos-msg-text', els => els.findLast(el => /Freshness and reliability|تازگی و اتکاپذیری/.test(el.textContent)).scrollIntoView({ block: 'end' }));
    await page.screenshot({ path: `${out}/insights-${config.lang}-${config.width}.png` });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.app-shell', { timeout: 60000 });
    await page.evaluate(() => { location.hash = '#/intent'; });
    await page.waitForFunction(() => /Cancelled|لغوشده/.test(document.querySelector('.fbt-chat-work-head')?.textContent || ''), { timeout: 60000 });
    assert.equal(starts(), 1, 'a reload must only read the existing mission');
    await page.$eval('.fbt-chat-work', el => el.scrollIntoView({ block: 'center' }));
    assert.equal(await page.$eval('.fbt-chat-work', el => el.scrollWidth > el.clientWidth + 2), false);
    await page.screenshot({ path: `${out}/live-${config.lang}-${config.width}.png` });
    results.push({ locale: config.lang, viewport: config.width, missionId, starts: starts(), commands: commands(), verifiedActions, unavailableActions, status: 'Cancelled', multiPartAnswers: true, evidenceQualityAnswers: true, reloadWithoutRestart: true });
    console.log(`PASS real app/worker ${config.lang}/${config.width}: explicit start, confirmed ${verifiedActions.join('/')}, terminal-state refusals [${unavailableActions.join('/')}], multi-part answers, evidence-quality follow-up and reload without restart. No HTTP mocks. Data availability is not guaranteed.`);
    } finally {
      // Leave only audit history, never a running task from an interrupted check.
      // This uses the test browser's own identity and only the mission it created.
      if (createdMissionId) {
        const cleaned = await page.evaluate(async id => {
          try {
            const headers = { 'x-fbt-mission-device': localStorage.getItem('fbt.mission.device.v1'), 'content-type': 'application/json' };
            const response = await fetch(`/api/fbt-brain/tasks/${encodeURIComponent(id)}`, { headers, signal: AbortSignal.timeout(15000) });
            if (!response.ok) return false;
            const { mission } = await response.json();
            if (['Completed', 'Cancelled'].includes(mission.status)) return true;
            const cancelled = await fetch(`/api/fbt-brain/tasks/${encodeURIComponent(id)}/cancel`, { method: 'POST', headers, body: JSON.stringify({ version: mission.version }), signal: AbortSignal.timeout(15000) });
            return cancelled.ok;
          } catch { return false; }
        }, createdMissionId).catch(() => false);
        if (!cleaned) { console.error('TEST_TASK_CLEANUP_REQUIRED: inspect the task created by this check.'); process.exitCode = 1; }
      }
      await context.close();
    }
  }
  await writeFile(`${out}/live-browser-report.json`, JSON.stringify({ scope: 'running-test-host', httpFixtures: false, paidInference: false, marketDataQualityVerified: false, productionVerified: false, results }, null, 2));
} finally { await browser.close(); }
