/** Full app wiring + viewport geometry with HTTP fixtures; not live data quality. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer';
const base = process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:8787';
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'] });
await mkdir('.scratch/agent-workspace', { recursive: true });
try {
  for (const config of [{ width: 390, height: 844, lang: 'fa', theme: 'dark' }, { width: 320, height: 740, lang: 'fa', theme: 'light' }, { width: 1440, height: 1000, lang: 'en', theme: 'light' }]) {
    const context = await browser.createBrowserContext(), page = await context.newPage();
    await page.setViewport({ width: config.width, height: config.height });
    if (config.width === 320) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.evaluateOnNewDocument(({ lang, theme }) => {
      if (window !== window.top || !/^https?:$/.test(location.protocol)) return;
      localStorage.setItem('fbt-lang', lang);
      localStorage.setItem('fbt-settings-v1', JSON.stringify({ state: { theme, guideReadAt: Date.now() }, version: 0 }));
    }, config);
    let created = false, status = 'Running', starts = 0, pauses = 0, failNextTurn = false, failTaskRead = false; const turns = [];
    const goal = config.lang === 'fa' ? 'تحلیل تکنیکال BTC همراه با اخبار و ریسک' : 'Analyze BTC technicals, news and risk';
    const mission = () => ({ id: 'browser-fixture', goal, status, version: 2, plan: ['market_analyst', 'final_judge'].map(id => ({ id })), result: status === 'Completed' ? { summary: 'Browser fixture — not live market data.', modelStatus: 'not_requested' } : null });
    await page.setRequestInterception(true);
    page.on('request', req => {
      const url = new URL(req.url());
      const json = body => req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, ...body }) });
      if (url.pathname === '/api/fbt-brain/work/turn') {
        const body = JSON.parse(req.postData()); turns.push(body);
        if (failNextTurn) { failNextTurn = false; return req.respond({ status: 503, contentType: 'application/json', body: '{"ok":false,"code":"WORKER_UNAVAILABLE"}' }); }
        if (body.context?.missionId) {
          assert.equal(body.context.missionId, 'browser-fixture');
          assert.equal(body.context.summary, undefined);
          if (/متوقف کن|^Pause/i.test(body.message)) return json({ handled: true, content: 'Review this command; nothing changed.', agentWork: { kind: 'control', missionId: 'browser-fixture', symbol: 'BTC', goal, action: 'pause', version: 2, request: body.message } });
          if (/برای ETH|for ETH|به‌روز کن|^Refresh/i.test(body.message)) {
            const symbol = /ETH/.test(body.message) ? 'ETH' : 'BTC';
            return json({ handled: true, content: 'NEW research plan; previous report unchanged.', agentWork: { kind: 'plan', symbol, goal: `Analyze ${symbol} technicals, news and risk`, sourceMissionId: 'browser-fixture', plan: { goal: `Analyze ${symbol} technicals, news and risk`, symbol, locale: config.lang, planDigest: 'b'.repeat(64), steps: [{ id: 'market_analyst', label: 'Market Analyst', toolId: 'world.market' }, { id: 'final_judge', label: 'Final Judge', toolId: 'analysis.judge' }] } } });
          }
          return json({ handled: true, content: /sources|منابع/.test(body.message) ? 'Stored sources fixture: controlled receipt, not a fresh market check.' : 'Stored report fixture: ELEVATED risk, limited coverage. Not a fresh market check.', agentWork: { kind: 'reference', missionId: 'browser-fixture', symbol: 'BTC', goal } });
        }
        if (!/BTC/.test(body.message) && !body.context?.pendingGoal) return json({ handled: true, content: config.lang === 'fa' ? 'این پژوهش را برای کدام دارایی انجام بدهم؟' : 'Which asset should this research cover?', agentWork: { kind: 'clarify', pendingGoal: body.message } });
        return json({ handled: true, content: config.lang === 'fa' ? 'طرح آماده است؛ هنوز شروع نشده.' : 'Plan ready; nothing started.', agentWork: { kind: 'plan', goal, symbol: 'BTC', plan: { goal, symbol: 'BTC', locale: config.lang, planDigest: 'a'.repeat(64), steps: [{ id: 'market_analyst', label: 'Market Analyst', toolId: 'world.market' }, { id: 'final_judge', label: 'Final Judge', toolId: 'analysis.judge' }] } } });
      }
      if (url.pathname === '/api/fbt-brain/work/preview') return json({ plan: { goal, locale: config.lang, planDigest: 'a'.repeat(64), steps: [{ id: 'market_analyst', label: 'Market Analyst', toolId: 'world.market' }, { id: 'final_judge', label: 'Final Judge', toolId: 'analysis.judge' }] } });
      if (url.pathname === '/api/fbt-brain/work' && req.method() === 'POST') { starts++; created = true; return json({ mission: mission() }); }
      if (url.pathname === '/api/fbt-brain/work') return json({ available: true, health: { checks: { enabled: true, durable: true, worker: true, scheduler: true, healthy: true, notStopped: true } }, missions: created ? [mission()] : [] });
      if (url.pathname.endsWith('/browser-fixture/pause')) { assert.equal(JSON.parse(req.postData()).version, 2); pauses++; status = 'Paused'; return json({ mission: mission() }); }
      if (url.pathname.endsWith('/tasks/browser-fixture') && failTaskRead) return req.respond({ status: 503, contentType: 'application/json', body: '{"ok":false,"code":"WORKER_UNAVAILABLE"}' });
      if (url.pathname.endsWith('/tasks/browser-fixture')) return json({ mission: mission(), tasks: [{ id: 't1', agent_id: 'market_analyst', status: 'completed' }, ...(status === 'Completed' ? [{ id: 't2', agent_id: 'final_judge', status: 'completed' }] : [])], insights: { state: 'insufficient_evidence', counts: { recordedVerified: 1, receipts: 1, expired: 0, unknownTime: 1, duplicateReceipts: 1, scopeMismatches: 1 }, coverage: { basis: 'plan', completed: status === 'Completed' ? 2 : 1, expected: 2, unsupported: ['market_analyst'] }, opposingStances: false }, evidence: [{ id: 'e1', source: 'Controlled browser fixture', status: 'verified', source_url: 'javascript:alert(1)' }] });
      if (url.pathname === '/api/research/openquantum/connection-summary') {
        assert.equal(req.method(), 'GET');
        assert.equal(req.headers().authorization, undefined);
        return json({ summary: { schema: 'fbt.openquantum-summary.v1', sourceMode: 'cached-operator-check',
          connection: { status: 'metadata-verified', checkedAt: Date.now(), providerState: null },
          job: { status: 'not-checked', checkedAt: null, providerState: null } } });
      }
      if (url.pathname === '/api/research/openquantum/result') return json({ result: { schema: 'fbt.quantum-counts.v1', sourceMode: 'published-user-import', rawCountsSha256: 'a'.repeat(64), counts: { '00': 66, '01': 8, '10': 2, '11': 52 } } });
      if (url.pathname === '/api/health') return json({});
      if (url.pathname.startsWith('/api/')) return req.respond({ status: 503, contentType: 'application/json', body: '{"ok":false,"code":"OFFLINE_BROWSER_FIXTURE"}' });
      if (url.origin !== new URL(base).origin && !/^(data|blob):/.test(req.url())) return req.abort();
      return req.continue();
    });
    await page.goto(`${base}/?app=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.app-shell', { timeout: 60000 });
    await page.evaluate(() => { location.hash = '#/intent'; });
    await page.waitForSelector('[data-testid="intent-ai-workspace"]', { timeout: 60000 });
    await page.click('[data-testid="intent-ai-workspace"]');
    await page.waitForSelector('#fbt-work-goal');
    assert.ok(await page.$('[data-testid="work-connections"]'));
    await page.screenshot({ path: `.scratch/agent-workspace/connections-${config.lang}-${config.width}.png` });
    await page.type('#fbt-work-goal', goal);
    await page.waitForFunction(() => !document.querySelector('.fbt-work-foot button').disabled);
    await page.click('.fbt-work-foot button');
    await page.waitForSelector('.fbt-work-card > button');
    assert.equal(starts, 0, 'preview must not execute');
    await page.click('.fbt-work-card > button');
    await page.waitForSelector('.fbt-work-report progress');
    assert.equal(starts, 1);
    assert.ok(await page.$('[data-testid="work-evidence-health"]'));
    assert.equal(await page.$eval('progress', el => el.value / el.max), 0.5);
    assert.equal(await page.$$eval('.fbt-work-timeline li', els => els.length), 1, 'one created task must not mean 100% of a two-step plan');
    await page.click('.fbt-work-actions button');
    await page.waitForFunction(() => ['Paused', 'متوقف‌شده'].includes(document.querySelector('.fbt-work-report > small')?.textContent));
    assert.equal(pauses, 1);
    status = 'Completed';
    await page.click('.fbt-workspace > .fbt-work-head:nth-of-type(2) button');
    await page.waitForFunction(() => document.querySelector('.fbt-work-report')?.textContent.includes('Browser fixture — not live market data.'));
    assert.equal(await page.$eval('progress', el => el.value / el.max), 1);
    assert.equal(await page.$$eval('.fbt-work-report a', els => els.length), 0);
    const geometry = await page.evaluate(() => {
      const h = document.querySelector('.iaos-header').getBoundingClientRect(), w = document.querySelector('.fbt-workspace').getBoundingClientRect();
      return { top: h.top, headerBottom: h.bottom, workTop: w.top, workBottom: w.bottom, viewport: innerHeight };
    });
    assert(geometry.top >= 0 && geometry.headerBottom <= geometry.workTop + 2 && geometry.workBottom <= geometry.viewport + 2, JSON.stringify(geometry));
    assert.equal(await page.$eval('.fbt-workspace', el => el.scrollWidth > el.clientWidth + 2), false);
    if (config.theme === 'light') assert.equal(await page.$eval('.fbt-workspace', el => getComputedStyle(el).color), 'rgb(23, 32, 51)');
    await page.screenshot({ path: `.scratch/agent-workspace/${config.lang}-${config.width}.png` });
    await page.click('.fbt-work-head button');
    await page.waitForSelector('.iaos-page[data-ai-tab="chat"]');
    console.log(`PASS full-app workspace ${config.lang}/${config.width}/${config.theme}: controlled fixtures, explicit start, actual progress, versioned pause, safe result, non-overlap, back to chat`);
    // The user never opens a different page: goal -> one clarification -> plan
    // -> explicit start -> versioned command -> result -> grounded follow-up.
    await page.click('[data-testid="intent-ai-new-season"]');
    const send = async text => {
      await page.waitForSelector('.iaos-input');
      await page.click('.iaos-input'); await page.keyboard.down('Control'); await page.keyboard.press('A'); await page.keyboard.up('Control'); await page.keyboard.press('Backspace');
      await page.type('.iaos-input', text); await page.keyboard.press('Enter');
    };
    await send(config.lang === 'fa' ? 'تحلیل تکنیکال همراه اخبار و ریسک' : 'Analyze technicals, news and risk');
    await page.waitForFunction(() => /کدام دارایی|Which asset/.test(document.querySelector('.iaos-conversation')?.textContent || ''));
    assert.equal(starts, 1, 'clarification must not start work');
    failNextTurn = true;
    await send('BTC');
    await page.waitForFunction(() => /Research connection failed|اتصال پژوهش برقرار نشد/.test(document.querySelector('.iaos-conversation')?.textContent || ''));
    assert.ok(turns.at(-1).context.pendingGoal, 'failed clarification must keep its pending goal');
    await send('BTC');
    await page.waitForSelector('[data-testid="chat-work-card"]');
    assert.equal(starts, 1, 'in-chat plan must not start work');
    status = 'Running';
    await page.click('.fbt-chat-work > button');
    await page.waitForSelector('.fbt-chat-work progress');
    assert.equal(starts, 2); assert.equal(await page.$eval('.fbt-chat-work progress', el => el.value / el.max), 0.5);
    failTaskRead = true;
    await page.$$eval('.fbt-chat-work button', buttons => buttons.find(b => /^(Refresh|تازه‌سازی)$/.test(b.textContent.trim())).click());
    await page.waitForSelector('.fbt-chat-work [role="alert"]');
    assert.equal(await page.$$eval('.fbt-chat-work button', buttons => buttons.find(b => /^(Pause|توقف)$/.test(b.textContent.trim())).disabled), true);
    assert.equal(await page.$eval('.fbt-chat-work progress', el => el.value / el.max), 0.5);
    failTaskRead = false;
    await page.$$eval('.fbt-chat-work button', buttons => buttons.find(b => /Retry status|تلاش مجدد برای وضعیت/.test(b.textContent)).click());
    await page.waitForFunction(() => [...document.querySelectorAll('.fbt-chat-work button')].some(b => /^(Pause|توقف)$/.test(b.textContent.trim()) && !b.disabled));
    await send(config.lang === 'fa' ? 'همین پژوهش را متوقف کن' : 'Pause this research');
    await page.waitForSelector('[data-testid="chat-work-control"]');
    assert.equal(pauses, 1, 'interpreting a text command must never execute it');
    await page.waitForFunction(() => !document.querySelector('[data-testid="chat-work-control"] button').disabled);
    await page.click('[data-testid="chat-work-control"] button');
    await page.waitForFunction(() => /Paused|متوقف‌شده/.test(document.querySelector('.fbt-chat-work-head')?.textContent || ''));
    assert.equal(await page.$$eval('[data-testid="chat-work-control"]', els => els.length), 0, 'confirmed command must no longer expose its confirm button');
    assert.equal(pauses, 2);
    status = 'Completed';
    await page.$$eval('.fbt-chat-work button', buttons => buttons.find(b => /^(Refresh|تازه‌سازی)$/.test(b.textContent.trim())).click());
    await page.waitForSelector('.fbt-chat-work-result');
    await page.$$eval('.fbt-chat-work button', buttons => buttons.find(b => /Explain the risk|دربارهٔ ریسک/.test(b.textContent)).click());
    await page.waitForFunction(() => document.querySelector('.iaos-conversation')?.textContent.includes('Stored report fixture: ELEVATED risk'));
    assert.equal(await page.$$eval('[data-testid="chat-work-card"]', els => els.length), 1, 'follow-up must not duplicate the same running task card');
    assert.equal(await page.$eval('.fbt-chat-work', el => el.scrollWidth > el.clientWidth + 2), false);
    assert.equal(await page.$$eval('.fbt-chat-work a', els => els.length), 0);
    assert.ok(await page.$('.fbt-chat-work [data-testid="work-evidence-health"]'), 'chat must retain the same evidence-integrity notice as Workspace');
    await page.$$eval('.fbt-chat-work button', buttons => buttons.find(b => /^(Full report|گزارش کامل)$/.test(b.textContent.trim())).click());
    await page.waitForSelector('.fbt-work-report');
    await page.$$eval('.fbt-work-report button', buttons => buttons.find(b => /Discuss this report|ادامهٔ گفتگو/.test(b.textContent)).click());
    await page.waitForSelector('.iaos-page[data-ai-tab="chat"]');
    await page.reload({ waitUntil: 'domcontentloaded' });
    // Browser entry intentionally opens Market; re-enter Intent as a user would.
    await page.waitForSelector('.app-shell', { timeout: 60000 });
    await page.evaluate(() => { location.hash = '#/intent'; });
    try { await page.waitForSelector('.fbt-chat-work-result', { timeout: 20000 }); }
    catch (error) {
      console.log(JSON.stringify(await page.evaluate(() => ({
        text: document.querySelector('.iaos-conversation')?.textContent,
        stored: Object.keys(localStorage).filter(key => /thread.v1|conversation.state/.test(key)).map(key => { const row = JSON.parse(localStorage.getItem(key)); return { key, messages: row.messages?.map(m => ({ kind: m.kind, id: m.id, agentWork: m.agentWork?.kind, missionId: m.agentWork?.missionId })) }; })
      })), null, 2));
      await page.screenshot({ path: '.scratch/agent-workspace/remount-diagnostic.png' });
      throw error;
    }
    assert.equal(starts, 2, 'restoring conversation must never restart its task');
    await send(config.lang === 'fa' ? 'منابع همین پژوهش چی بود؟' : 'What are the sources of this research?');
    await page.waitForFunction(() => document.querySelector('.iaos-conversation')?.textContent.includes('Stored sources fixture:'));
    assert.equal(turns.at(-1).context.missionId, 'browser-fixture');
    await page.$eval('.fbt-chat-work-result', el => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: `.scratch/agent-workspace/chat-${config.lang}-${config.width}.png` });
    console.log(`PASS unified conversation ${config.lang}/${config.width}: one clarification, same-chat plan/start/result, text command with explicit versioned confirmation, owner-reference follow-up, workspace round-trip and remount without restart (HTTP fixtures)`);
    const beforeErrors = await page.$eval('.iaos-conversation', el => (el.textContent.match(/Research connection failed|اتصال پژوهش برقرار نشد/g) || []).length);
    failNextTurn = true;
    const riskQuestion = config.lang === 'fa' ? 'ریسک همین پژوهش چی بود؟' : 'What was the risk in this research?';
    await send(riskQuestion);
    await page.waitForFunction(count => (document.querySelector('.iaos-conversation')?.textContent.match(/Research connection failed|اتصال پژوهش برقرار نشد/g) || []).length > count, {}, beforeErrors);
    const beforeAnswers = await page.$eval('.iaos-conversation', el => (el.textContent.match(/Stored report fixture:/g) || []).length);
    await send(riskQuestion);
    await page.waitForFunction(count => (document.querySelector('.iaos-conversation')?.textContent.match(/Stored report fixture:/g) || []).length > count, {}, beforeAnswers);
    assert.equal(turns.at(-1).context.missionId, 'browser-fixture', 'retry must keep the same report reference');
    assert.equal(starts, 2, 'status and question retries must not start new work');
    console.log(`PASS transient recovery ${config.lang}/${config.width}: pending clarification and report context preserved; stale commands blocked; no duplicate starts`);
    await send(config.lang === 'fa' ? 'همین پژوهش را برای ETH هم انجام بده' : 'Do the same research for ETH');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="chat-work-card"]').length === 2);
    assert.equal(starts, 2, 'similar-asset plan requires a separate explicit start');
    assert.equal(turns.at(-1).context.missionId, 'browser-fixture');
    // Explicitly return to the original report: an unstarted new plan is a context barrier.
    await page.$$eval('.fbt-chat-work button', buttons => buttons.find(b => /^(Full report|گزارش کامل)$/.test(b.textContent.trim())).click());
    await page.waitForSelector('.fbt-work-report');
    await page.$$eval('.fbt-work-report button', buttons => buttons.find(b => /Discuss this report|ادامهٔ گفتگو/.test(b.textContent)).click());
    await page.waitForSelector('.iaos-page[data-ai-tab="chat"]');
    await send(config.lang === 'fa' ? 'این گزارش را به‌روز کن' : 'Refresh this report');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="chat-work-card"]').length === 3);
    assert.equal(starts, 2, 'fresh-data preview must not run automatically');
    assert.equal(turns.at(-1).context.missionId, 'browser-fixture');
    console.log(`PASS fresh/similar follow-ups ${config.lang}/${config.width}: separate unstarted plans, original report retained, explicit source context restored (HTTP fixtures)`);
    await page.click('[data-testid="intent-ai-nav-toggle"]');
    await page.$$eval('.iaos-nav-card', els => els.find(el => /^(Cortex|کورتکس)$/.test(el.querySelector('strong')?.textContent || '')).click());
    await page.waitForSelector('[data-testid="neuromorphic-cortex-panel"]');
    await page.$eval('[data-testid="pru-panel"]', el => { el.open = true; });
    await page.waitForSelector('[data-testid="quantum-source-mode"]');
    assert.equal(await page.$$eval('[data-testid="openquantum-result-panel"] input', els => els.length), 0);
    await page.waitForFunction(() => /Metadata verified only|فقط فراداده تأیید شده/.test(document.querySelector('[data-testid="quantum-connection-status"]')?.textContent || ''));
    assert.equal(await page.$eval('[data-testid="quantum-connection-status"]', el => el.scrollWidth > el.clientWidth + 2), false);
    await page.$eval('[data-testid="openquantum-result-panel"]', el => el.scrollIntoView({ block: 'start' }));
    assert.equal(await page.$eval('[data-testid="openquantum-result-panel"]', el => el.scrollWidth > el.clientWidth + 2), false);
    await page.screenshot({ path: `.scratch/agent-workspace/quantum-${config.lang}-${config.width}.png` });
    console.log(`PASS Cortex/Quantum UI ${config.lang}/${config.width}: application result GET, artifact provenance, no file import, no overflow or live-QPU claim`);
    await context.close();
  }
} finally { await browser.close(); }
