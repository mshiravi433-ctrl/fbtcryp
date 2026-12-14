#!/usr/bin/env node
/**
 * Test runner:  npm test
 *
 * Three suites, all against the real source (no mocks of our own code):
 *
 *   1. boot      — builds the app as one classic script and boots it in jsdom
 *                  with every external host black-holed. This is the exact
 *                  condition that produced "it just spins forever".
 *   2. gate      — the four-part guide really does refuse to finish until all
 *                  four sections have been opened.
 *   3. flow      — first-launch order: onboarding → guide → app shell, plus
 *                  the replay path from Help.
 *
 * jsdom cannot execute ES modules, which is why each suite is pre-bundled with
 * Vite into a classic/SSR bundle first.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import './dca-execution-probe.mjs';
import './lending-engine-probe.mjs';
/* FBT Launch — the non-custodial token & liquidity launchpad: spec
   validation, capability bitmaps, the deterministic risk engine with its
   fatal gates, v1-zero fees, byte-exact calldata (one builder shared by app,
   API and SDK), the DRAFT→…→LIVE state machine with honest partial-failure
   reporting, and history sanitization. */
import './launch-probe.mjs';
/* Solana launch (Raydium LaunchLab, SHIPPED): the SPL token plan decoded
   byte-for-byte, the LaunchLab config PDA golden check, discriminator
   recomputation, the SDK-ported curve math with known answers, hand-decoded
   initializeV2/buyExactIn bytes, the two-signer assembly, named refusals,
   and the status door that ships only when every part is READY. No mainnet
   calls. */
import './launch-solana-probe.mjs';
/* Solana deeplink connect — the reported bug («فقط وارد کیف پول فانتوم میشه و
   هیچ صفحه تاییدی … نمیشود»): the connect request the wallet answers, with a
   SIMULATED wallet (a key pair that decrypts what we sent and seals a reply).
   Locks the round trip, the user-rejection path, the APK's native hand-over,
   the double delivery it guarantees, and the lease. No wallet, no network. */
import './solana-deeplink-probe.mjs';
/* The app's own notification tone («نوتیفیکیشن … یک آهنگ نوتیفیکیشن بزنه که
   خاص باشد»): the PCM in res/raw, its byte-for-byte reproducibility, the two
   channels created with it in MainActivity (alerts HIGH, so the notification
   really does drop in from the top), the manifest default FCM resolves to, the
   channel ids in server/fcm.js, and the local-notification path agreeing.
   A chain with one missing link is silent, so all of it is asserted. */
import './notification-sound-probe.mjs';
/* The notification DESIGN SYSTEM («دیزاین باید مثل نوار نوتیفیکیشن اندروید/آیفون
   باشد … و با سود و ضرر رنگ عوض کند»): one palette for the OS shade, the rendered
   artwork and the in-app bar; the tone resolved from P&L and bracket side; ONE
   card per order instead of one per stage; the artwork decoded and measured, not
   trusted; the banner route's validation and cache semantics; and the wiring of
   the bar, the Settings preview and the push bridge. */
import './notification-design-probe.mjs';
/* The Market dashboard and Intent OS scale up only at tablet/desktop widths,
   while the established mobile shell and page gutters remain pinned. */
import './responsive-layout-probe.mjs';
/*
 * ─── THE AI RISK ENGINE ────────────────────────────────────────────────────
 * «فقط درصد ریسک نباشد؛ قبل، حین و بعد از تصمیم خطرات را تشخیص بدهد.»
 * The arithmetic (ten families, the green gate, the seeded Monte-Carlo, the
 * stress scenarios, the pre-trade gate, the book snapshot) and the screen
 * (/risk mounted against a mocked wallet: a dot for an unmeasured cell, never
 * a zero). Imported ABOVE the Business probe for the reason in the note below.
 */
import './risk-engine-probe.mjs';

/*
 * NOTE ON ORDER — the two locale probes below are not interchangeable.
 * `test/business-locales-probe.mjs` ends with an unconditional
 * `process.exit(failures ? 1 : 0)`, so on success it ends the WHOLE process at
 * import time and every suite imported after it never runs. That is a
 * pre-existing quirk of that file (visible on `main` today: `node test/run.mjs`
 * stops right after "Business locale probe: PASS"); unblocking it re-enables
 * ~40 network-dependent probes that need a separate, connected run to verify.
 * Until then the Learn hub probe is imported ABOVE it so its checks actually
 * execute. Do not move this import below the Business one.
 */
import './learn-hub-locales-probe.mjs';
/* Explore › کشف: the Persian/English locale contract, the search + suggestion
   engine, and the redesigned card popup. Must sit above the Business probe for
   the same reason as the Learn hub one (see the note above). */
import './discover-redesign-probe.mjs';
/* Smart Money — the “Aurora Signal Desk” rebuild (2026-10-28): the glyph set,
   the seven-tab dock, the two window rails, every painted class resolving to a
   rule, the light-theme twin of each surface, no emoji, no backdrop-filter,
   RTL-safe alignment, real focus rings and honest «—» instead of a fabricated
   zero. Static source audit: the page mounts even when one of these is wrong,
   which is exactly why it needs its own probe. */
import './smart-money-redesign-probe.mjs';
/* «کپی تراکنش» + the token tab's activity rows + the control heights: the
   deep-link contract, the four surfaces that carry the button, and the layout
   rules that keep a 7-tab row and a 40px controls row honest. */
import './smart-money-copy-trade-probe.mjs';
/*
 * Copy-trade ↔ signal coherence, and the round-5 engines — imported as a
 * STATIC import for the reason spelled out at the top of this file: it ends
 * with its own `process.exit` on failure, and a module body's top-level
 * `await import()` runs only AFTER every static import in the graph, i.e.
 * after `business-locales-probe.mjs` has already exited the process on
 * success. That is how this probe first shipped silently green here while
 * passing standalone. It must sit above the Business import, like the Learn
 * hub and discover probes.
 */
import './signals-copy-trade-flow-probe.mjs';
/* i18n coverage can no longer drift: the repo owns a generator for
   `coverage.json` (scripts/sync-coverage.mjs) and CI runs its --check. This
   probe asserts the generator's math equals the shipped guard's, that drift is
   DETECTED with the exact numbers, and that a repair touches one file only.
   Placed above the Business import because that probe exits the process. */
import './i18n-coverage-sync-probe.mjs';
/* The documented operator variables for planes 32-49 actually drive their
   planes, and — just as strictly — do not bypass the checks that require a real
   EVENT (a dual-control rotation, an observed failover drill). Six producers
   emitted a shape their own evaluator rejects, so an operator following
   docs/OPERATING-PLANES-ACTIVATION.md got a silently blocked plane. Static
   import, above the Business probe: that one calls process.exit(0). */
import './intent-ai/operating-plane-env-wiring-probe.mjs';
/* This probe replaces globalThis.fetch with an Infisical stand-in. In-process,
   a concurrently-evaluating top-level-await probe would see that stand-in and
   fail its own call-count assertions (it did: a yield provider probe). A child
   process keeps the checks and isolates the boundary. */
execFileSync(process.execPath, ['test/intent-ai/secret-manager-infisical-probe.mjs'], {
  stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname
});
/* The evidence layer may not attest to itself. This probe runs a production
   child process and asserts that importing the evidence modules manufactures
   nothing — the process reported `21/21` and 41 "live" phases while contacting
   no provider, because three separate seeders wrote the evidence and then read
   it back. It also proves a real dual-operator request still lands, so this is
   removal of fiction, not of function. Child process for the same reason as
   the two above: it controls NODE_ENV/VERCEL_ENV exactly and must not leak
   those values into probes evaluating concurrently. */
execFileSync(process.execPath, ['test/intent-ai/self-attestation-probe.mjs'], {
  stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname
});
/* The secret manager's health is a MEASUREMENT, and something has to take it.
   Nothing did: `measure()` documented "called at boot and by the probe" and no
   caller existed, so a correctly configured deployment answered NOT_MEASURED
   forever and phase 8 could not become operational. This probe drives the real
   route and asserts the reading reaches the status report — and that a failed
   read takes the deployment back out. Child process: it stubs fetch. */
execFileSync(process.execPath, ['test/intent-ai/secret-manager-measurement-probe.mjs'], {
  stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname
});
/* THE 165-PHASE OVERSTATEMENT, AND WHY THIS PROBE EXISTS.
   `productArcStatus()` published 165 product arcs as `live: true` inside the
   same /activation response whose `live` was false and whose `evidence` was
   "0/21". Nothing had run: the "probe" behind it asked `existsSync` three
   questions. This probe pins the replacement — `unmeasured` until a probe for
   the phase actually ran here, `exercised` when one passed, and `live` only
   then. Child process: it seeds the shared evidence store, and a store write
   must not be visible to probes evaluating concurrently in this one. */
execFileSync(process.execPath, ['test/intent-ai/phase-execution-evidence-probe.mjs'], {
  stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname
});
/* The /business B2B console: every string it paints resolves in Persian and
   English, the tab and sub-tab labels resolve in all twelve locales, and the
   keys test/wiring.mjs also demands everywhere exist everywhere. It is the
   regression guard for «با وجود زبان فارسی بعضی جملاتش انگلیسیه» — the tab
   labels that were raw i18n keys, and «۲۴/۷» typed into a translation. */
import './business-locales-probe.mjs';
/* The shop's revenue wiring: the provider's margin over face value (and the
   lira-denominated trap that would turn it into a confident wrong number), the
   shareable deep link that carries a referral code back into this app, and the
   single brand slug shared by the outbound URL and the inbound link. */
/* This probe swaps globalThis.fetch while doing asynchronous provider reads.
 * Static ESM imports evaluate concurrently with other top-level-await probes,
 * so another probe can see its mocked fetch and make its call-count assertions
 * fail. A child process preserves the checks while isolating the boundary. */
execFileSync(process.execPath, ['test/shop-revenue-probe.mjs'], {
  stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname
});
/* Futures Engine v3: provider status derivation, the fee ceiling, the risk
   engine's liquidation model, the router's "never on FBT revenue" law, the
   tx state machine and the server encoder pinned to the SDK golden vectors. */
import './futures-engine-probe.mjs';
/* dYdX onboarding («اتصال dYdX → WALLET_RETURNED_UNSIGNED»): the wallet is
   moved to Ethereum before the chain-1 typed data is requested, the payload is
   the dydx.trade shape, the signature (hence the dYdX account) is unchanged,
   and every failure is named instead of «could not coalesce error». */
import './dydx-onboarding-probe.mjs';
/* Auto-orders that rest on a venue («سفارش خودکار روی ونووهای پرپتوال»): the
   dYdX argument tuples are checked against the PINNED SDK's own helpers,
   because a resting limit order used to throw 'timeInForce must be set if
   orderType is LIMIT' before anything was signed, and a stateful cancel used
   to throw over a goodTilBlock of undefined instead of 0. */
import './perp-venue-contract-probe.mjs';
/* Isolate the virtual clock from the other probes in this process. */
execFileSync(process.execPath, ['--test', 'test/dydx-wallet-return.test.mjs'], {
  stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname
});
/*
 * Ostium's market catalogue had exactly one door and one of them was locked:
 * every pairs query asked the builder gateway for `subgraphError: allow`
 * (copied from @ostium/builder-sdk 0.7.0), the strict gateway refused the
 * argument, and the whole market list — the Stocks «افق جهانی» tab and the
 * futures provider registry — read as "feed unavailable, trading disabled"
 * while /v1/prices on the same host stayed healthy. The probe pins the query
 * shape, the second door (a refused read is retried against the public
 * deployment the official python SDK reads), and that a catalogue is never
 * fabricated when both doors are shut. It stubs `fetch` for its whole run, so
 * like the two probes above it runs as a CHILD process.
 */
execFileSync(process.execPath, ['--test', 'test/ostium-subgraph-gateway.test.mjs'], {
  stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname
});
/*
 * THE TOKENIZED-STOCK RAIL ON /stocks — the rows that answer «تعداد توکنهای
 * صفحه سهام … خیلی کمه … اعداد را خیلی بیشتر کن». The universe comes from
 * SOMEONE ELSE'S list (Uniswap's default token list), which is exactly why the
 * rules that decide what gets shown and where the buy button goes are pinned
 * against real rows: wrong-chain rows, bad addresses, duplicated contracts and
 * chain-native symbols must be dropped rather than relabelled, a company
 * ticker may never be handed a chain token's logo, and the buy link has to be
 * the same /swap?chain=4663&from=USDG&toAddress=… contract an RWA row builds.
 * No network — it runs as a child process like the probes above so its fetch
 * and localStorage stubs cannot leak into the suites that follow.
 */
console.log('\n▸ checking the tokenized-stock universe…');
execFileSync(process.execPath, ['--test', 'test/stock-tokens.test.mjs'], {
  stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname
});
/* TP/SL planning, futures history, spot depth curve, the server proxy
   helpers and the signing guards: pure logic plus security mocks, no network. */
console.log('\n▸ checking TP/SL, futures history and spot depth…');
execFileSync(process.execPath, ['--test', 'test/tpsl-depth-history.test.mjs', 'test/season-activation.test.mjs'], {
  stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname
});
/* The two dYdX read routes, driven over HTTP with the indexer stubbed. */
execFileSync(process.execPath, ['--test', '--test-force-exit', 'test/tpsl-depth-history-server.test.mjs'], {
  stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname
});
/* The three new screens, rendered for real. vitest is the runner the other
   UI suites use; it is invoked as a child process for the same isolation. */
execFileSync('npx', ['vitest', 'run', 'test/tpsl-depth-history-ui.test.jsx'], {
  stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname
});
/* The central brain's turn probe: every §42 scenario (A–J) against the real
   engines with only the external boundary faked. It belongs in `npm test`
   because the failure it catches — a confident answer built on unread data — is a
   product failure, not a subsystem detail. The HTTP half is its own script
   (`npm run test:central-brain-http`) since it boots the whole 286-route server. */
import './intent-ai/ci-brain-turns-probe.mjs';
/* ETF + Gold (Alpha Vantage) — real provider with mocked fetch: normalise,
   rate-limit, stale-if-error, single-flight, secret non-leak, and the Central
   Brain module health matrix. HTTP contract lives in test:etf-gold-api.

   It runs as a CHILD process (like the FI OS probes above) for two reasons it
   shares with them: it replaces globalThis.fetch for its whole duration, and
   `npm test` imports every probe into ONE process, so a probe that swaps
   fetch cannot be allowed to swap it for the probes that run after it. */
let etfOk = false;
try {
  execFileSync(process.execPath, ['etf-gold-provider-probe.mjs'], {
    stdio: 'pipe',
    cwd: new URL('.', import.meta.url).pathname
  });
  etfOk = true;
} catch (err) {
  const tail = String(err?.stdout || '').split('\n').filter(Boolean).slice(-8).join('\n');
  if (tail) console.log(tail);
}
/* Console-printed here rather than via report(): `report` is defined further
   down, after the HTTP probes, and this runs at import time — forward-referencing
   a `const` that is still in its temporal dead zone is an early ReferenceError
   that would take the whole run down for a disconnected staging network that
   has nothing to do with the code under test. */
console.log(`── ETF + Gold provider (Alpha Vantage) ─────────────────────────────`);
console.log(`  ${etfOk ? '✓' : '✗'} ETF + Gold provider — all assertions passed`);
if (!etfOk) failed += 1;
/* Solana assets — the curated list is verified in ONE batched upstream request
   instead of one per mint. A CHILD process for the same reason as the probe
   above: it stubs globalThis.fetch to count requests, and a stubbed fetch left
   in place would silently hollow out every probe that runs after it. */
let solanaAssetsOk = false;
try {
  execFileSync(process.execPath, ['solana-assets-batch-probe.mjs'], {
    stdio: 'pipe',
    cwd: new URL('.', import.meta.url).pathname
  });
  solanaAssetsOk = true;
} catch (err) {
  const tail = String(err?.stdout || '').split('\n').filter(Boolean).slice(-10).join('\n');
  if (tail) console.log(tail);
}
console.log(`── Solana assets (batched upstream fetch) ──────────────────────────`);
console.log(`  ${solanaAssetsOk ? '✓' : '✗'} Solana assets — all assertions passed`);
if (!solanaAssetsOk) failed += 1;
/* Operations Center restoration: real monitor engine, conditional orders,
   opportunity engine, history store and the Operations catalog. */
import './intent-ai/ops-center-probe.mjs';
import './intent-ai/ops-i18n-probe.mjs';
/* Trust push — the four proofs the user-visible fixes are real: the agent
   creation draft loop («برام یک ایجنت بساز که …») and its monitor/automation
   payloads, the strategy card's fa presentation layer, the per-season thread
   snapshots that make switching options/tabs lossless, and the percent-drop
   guard semantics (auto-arm + drop-of-t% firing) on the real monitor engine. */
import './intent-ai/agent-factory-probe.mjs';
import './intent-ai/strategy-locales-probe.mjs';
import './intent-ai/thread-snapshot-probe.mjs';
import './intent-ai/monitor-percent-probe.mjs';
/*
 * Strategy brain — the layer that turns «۱۰ هزار دلار، ۱۵٪ در ۴ ماه، ریسک
 * متوسط» into a cross-module Portfolio Strategy instead of a link to one
 * venue: the goal spec, the 21-domain read under a host budget, the decision
 * between every module, the staged handoffs, and the monitoring/revision loop.
 */
import './intent-ai/strategy-brain-probe.mjs';
/*
 * Autonomy core — the layer that turns "the assistant links you to a page" into
 * "the assistant executes". Three suites, all against the real source:
 *
 *   execution  every venue (swap / lending / the fork-probed Base USDC pool /
 *              Solana perps / tokenised equities) reaches CONFIRMED only through
 *              a receipt, and a matched venue with no driver fails by name at
 *              that venue instead of silently falling through to the swapper —
 *              which is the exact bug behind «فقط میبره صفحه مورد نظر».
 *   engine     the goal compiler's arithmetic (2× in a year needs 100% APY, the
 *              best live rate is what it is) and the loop: protections before
 *              entries, one strategy object shared with the backtester, and a
 *              mode that cannot sign never reporting a fill.
 *   routes     every route the AI emits lands on a mounted route or an in-page
 *              target — the contract whose absence made «باز کن» a dead button.
 */
import './intent-ai/autonomy-execution-probe.mjs';
import './intent-ai/autonomy-engine-probe.mjs';
import './intent-ai/chat-route-contract-probe.mjs';
import './intent-ai/chat-capability-handoff-probe.mjs';
/* The pipeline seam the unit probes above cannot see: the goal compiler
   refuses rather than guesses, so a wiring gap UPSTREAM of it surfaces as
   "every goal card refuses". This drives the real chain — understandIntent →
   executeIntentTools → buildHumanResponse → planFromIntent — and fails if the
   live rates do not actually arrive at the compiler. */
import './intent-ai/goal-pipeline-probe.mjs';
/* The seam between the app's real trading primitives and the venue
   executors. browserDrivers.js was build-verified and never executed; if a
   method name drifts on either side every venue fails at runtime with
   VENUE_DRIVER_MISSING while the rest of the suite stays green, because
   autonomy-execution-probe drives the executors with fakes that already
   agree. This pins the real contract on both ends. */
import './intent-ai/autonomy-drivers-probe.mjs';
/* Upgrade 10 — the Financial OS layer: financial state, decision engine,
   council, guardians, permissions, kill switches, memory, scenarios, twin,
   monitoring and replanning. It belongs in `npm test` because the failures it
   catches — a recommendation with no evidence, an unread balance rendered as
   zero, a grant that survives a kill switch — are product failures. The HTTP
   half is its own script (`npm run test:upgrade10-http`) since it boots a
   server. */
import './intent-ai/upgrade10-financial-os-probe.mjs';
/* PHASE 1 — UNIFIED CORE COMPLETION (2026-12-02).
   The central OS probe already proves the pipeline, registry, confirmation
   gate and SAFE_STOP. This one covers the gaps found against the RUNNING
   server: §40 completeness that is both honest and achievable, §18 slot
   filling ("سواپ کن" → asks for amount, the next message completes the same
   order), §7 disclosed defaults, §35 owner isolation on intent reads, and the
   lending HAND-OFF reaching the real BFF builder. */
import './phase1-unified-core-probe.mjs';
/* Phase 2 — AI Brain 2.0: the ten capabilities, read live from the deployment,
   plus the honesty rules that stop the report from overstating it. */
import './phase2-brain-capabilities-probe.mjs';
/* Phase 0 remedies, moved out of Phase 7 because the exposure was live: the
   CORS allowlist (was reflective) and per-route budgets (was one shared
   window). Asserts both the strictness AND that curl, cron, localhost and
   previews still work — a security fix that breaks the app gets reverted. */
import './phase0-edge-policy-probe.mjs';
/* Phase 3 — Financial Intelligence: five P&L defects in the FIFO cost-basis
   engine, each of which produced a confident number from insufficient data
   (lost realized gains, a double-counted fee, a fabricated oversell profit,
   and unreachable DEPOSIT/WITHDRAWAL classification). */
import './phase3-pnl-accuracy-probe.mjs';
/* Phase 3, second half: the caveats reach a screen. Separate file because the
   first probe is pure arithmetic; this one is about what a user is told. */
import './phase3-pnl-disclosure-probe.mjs';
/* Phase 3: the UI_ONLY gaps state their own limits and the brain mirrors them. */
import './phase3-production-gaps-probe.mjs';
/* Serverless contract: what Vercel's lambda model does to this app. */
import './serverless-contract-probe.mjs';
/* Durability across those lambdas: an anti-duplicate lease on Upstash SET NX,
   a health cache every instance shares, and — just as strictly — the honest
   `durable: false` both return when there is no atomic backend to lean on. */
import './durable-central-state-probe.mjs';

/*
 * server/app.js reads its rate budgets at module load, and the FIRST probe
 * to import it wins for the whole process. Pin both here so the learning
 * probe can exercise its own dedicated limiter (a small budget that trips
 * fast) without the broad /api limiter 429ing the rest of the HTTP suites.
 */
process.env.RATE_LIMIT = process.env.RATE_LIMIT || '100000';
process.env.LEARNING_EVENT_RATE_LIMIT = process.env.LEARNING_EVENT_RATE_LIMIT || '3';
/*
 * The sandbox operator (server/intentSandboxOps.js + intentSandboxEvidence.js)
 * self-attests the 21 evidence kinds in dev/preview, which would defeat the
 * fail-closed probes below ("no evidence → no launch"). The suite measures
 * the deployment-independent property, so the sandbox is pinned OFF for the
 * whole run; the real gate lives on the gate function itself (NODE_ENV=test
 * also disables it), and the settings dashboard marks sandbox mode clearly.
 */
process.env.INTENT_AI_SANDBOX_EVIDENCE = process.env.INTENT_AI_SANDBOX_EVIDENCE || '0';
/* Same pin for open mode (server/intentPhaseStatus.js): the suite measures the
   strict fail-closed property, so the shipped open default is off for the
   whole run. test/intent-ai/open-mode-default-probe.mjs proves the default
   itself by toggling the flag around a blocked scan. */
process.env.INTENT_OS_OPEN_MODE = process.env.INTENT_OS_OPEN_MODE || '0';
/* Same pin for full activation (server/intentPlaneAttestations.js): the suite
   measures the strict fail-closed property, so the shipped dev/preview
   activation default is off for the whole run. The phase-status probe lifts
   this pin locally (and restores it) to prove the owner-activated release. */
process.env.INTENT_OS_ACTIVATION = process.env.INTENT_OS_ACTIVATION || '0';
/* The Verified Intelligence index heals itself on read in production (it
   runs a bounded on-chain refresh when stale). Every HTTP probe in this run is
   offline and deterministic, so reads stay read-only here; the self-healing
   path is exercised with mocked explorers in smart-money-live-index-probe. */
process.env.SM_ONDEMAND_INDEX = process.env.SM_ONDEMAND_INDEX || '0';
/*
 * The same trap, one budget over: the intent probe walks the full
 * claim/dispute/adjudication/cross-chain lifecycle and exceeds the
 * production settlement budget of 20/min — which it raises to 100 BEFORE
 * importing server/app.js. Now that the calm probe (0d) boots the shared
 * app earlier in the process, the budget must be pinned HERE or whichever
 * probe imports app.js first decides it for everyone.
 */
process.env.INTENT_SETTLEMENT_RATE_LIMIT = process.env.INTENT_SETTLEMENT_RATE_LIMIT || '100';
/*
 * The same module-load trap, one door over. `/api/intents/v1/observations` caps
 * its budget with `INTENT_OBSERVATION_RATE_LIMIT` (default 30), captured when
 * server/app.js is first imported — and by the time the observation probe runs,
 * earlier suites in this process have already spent part of the shared
 * `req.ip` bucket on real loopback requests. The probe then gets 429 where it
 * expects 401/400, and reports fourteen failures that have nothing to do with
 * the endpoint (it passes standalone and in a fresh import).
 *
 * The cap still has to be small enough that the probe can prove it EXISTS — it
 * loops 40 times looking for a 429 — so this is raised, not disabled.
 */
process.env.INTENT_OBSERVATION_RATE_LIMIT = process.env.INTENT_OBSERVATION_RATE_LIMIT || '60';

/*
 * ─── THE PROCESS BOUNDARY THE PROBES SHARE ─────────────────────────────────
 *
 * `npm test` imports most probes into ONE process, and a number of them stub
 * `globalThis.fetch` to count requests. Several already run in a child process
 * for exactly that reason, and the two most recent leaks were fixed at the
 * source (test/market-visuals-probe.mjs restored while a concurrent call was
 * still running). But "every probe in this repository, forever, restores fetch
 * perfectly even when a test throws" is not a property a shared process can
 * rely on — it is a property that is one `throw` away from silently hollowing
 * out every HTTP suite after it. Two suites (execution observation, learning
 * API) were failing ten to fifteen assertions each in the full run and passing
 * standalone for precisely this reason.
 *
 * So the runner, which owns the process, keeps the real fetch and puts it back
 * before each suite that makes real loopback calls. A leaked stub then costs
 * one suite's worth of confusion instead of the rest of the run.
 */
const NATIVE_FETCH = globalThis.fetch;
const restoreFetch = () => { globalThis.fetch = NATIVE_FETCH; };
/*
 * Same module-load trap, one door over: server/app.js captures the Telegram
 * bot token ONCE and hands it to the auth middleware, so whichever probe
 * imports app.js first decides whether an authenticated request is even
 * possible for the rest of the process. The ecosystem-registry probe needs to
 * prove that its write routes reject withdrawFunds/automaticExecution FOR AN
 * AUTHENTICATED CALLER (an anonymous 401 would prove nothing), so a throwaway
 * token is pinned here and the probe signs real initData with it. It is not a
 * secret and never leaves the process: nothing in the suite starts the bot.
 *
 * The pinned value carries a DELIBERATE trailing newline: env stores smuggle
 * exactly this byte into real secrets, and the suite must prove the server
 * trims it (the probes sign with the clean token, the way Telegram would).
 */
process.env.TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '0000000000:test-only-token-not-a-real-bot\n';
/*
 * Registry writes have their own, much smaller budget than the broad /api one
 * (12/min in production). The probe walks every write route to prove none of
 * them 404s, which is more requests than a real caller makes in a minute, so
 * the budget is raised just enough to let the walk through — and the probe
 * then bursts past it on an isolated key to prove the limiter still bites.
 */
process.env.ECOSYSTEM_WRITE_RATE_LIMIT = process.env.ECOSYSTEM_WRITE_RATE_LIMIT || '25';

const npx = (args) => execFileSync('npx', args, { stdio: ['ignore', 'pipe', 'pipe'] });

/*
 * The shipped-bundle builds must measure what actually ships. Several
 * intent-ai probes set process.env.NODE_ENV = 'test' in-process (so server
 * modules take their fail-closed paths), and execFileSync forwards the whole
 * environment — which makes vite compile a DEVELOPMENT React bundle
 * (plugin-react keys the JSX transform off NODE_ENV) while the IIFE config's
 * define pins `production` in the code, crashing the blackout boot test with
 * "jsxDEV is not a function" and inflating the first-paint budget to the dev
 * artifact. Vercel builds with NODE_ENV=production, and vite itself defaults
 * to production for `build`, so strip the inherited value for the builds
 * that write the shipped `dist/` (boot checks, first-paint budget, and the
 * arcade/speculation chunk scans). The gate/flow/screens suites intentionally
 * keep the inherited value: they need react.development for act().
 */
/*
 * Both ship builds run with a raised V8 heap. Measured on a 4 GB box: the
 * single-file IIFE build OOMs at Node's default ~1.95 GB limit (exit 134,
 * SIGABRT inside JsonParser) because src/i18n/index.js pulls every locale JSON
 * in through import.meta.glob, and a lib/IIFE output has to inline all of them
 * (~1.9 MB of JSON) rather than emit a chunk per file. It finished at 3 GB,
 * which is what is set here. Raise this number, not the locale glob.
 */
const SHIP_NODE_OPTIONS = '--max-old-space-size=3072';
/*
 * Escape hatch for the in-suite dist/ builds (see the arcade block below).
 * A 3 GB child peaks around 2.6 GB RSS; by the time the runner reaches that
 * block it is itself holding ~1 GB of jsdom, bundle strings and asset lists,
 * so on a 4 GB box the kernel kills the child mid-build — `status: 137`,
 * every assertion before it already green. FBT_TEST_BUILD_HEAP lets such a
 * box lower the CHILD heap without changing the default for a roomier one.
 * The build genuinely needs well above Node's ~1.95 GB default, so do not
 * point this at anything near that.
 */
const BUILD_NODE_OPTIONS = process.env.FBT_TEST_BUILD_HEAP || SHIP_NODE_OPTIONS;
/*
 * `npxShip` honours the same escape hatch. It used to hardcode
 * SHIP_NODE_OPTIONS, so on a 4 GB box the two builds it runs — the shipped
 * static bundle and the jsdom IIFE bundle, both of which happen while this
 * runner is already holding ~1 GB — were killed by the kernel (`status: 137`,
 * every assertion before them already green) with no way to lower the child
 * heap. The default is unchanged; only the documented override now reaches the
 * child that needs it.
 */
const npxShip = (args) => {
  const env = { ...process.env };
  delete env.NODE_ENV;
  env.NODE_OPTIONS = [env.NODE_OPTIONS, BUILD_NODE_OPTIONS].filter(Boolean).join(' ');
  return execFileSync('npx', args, { stdio: ['ignore', 'pipe', 'pipe'], env });
};

/** jsdom lacks a handful of globals React and framer-motion expect. */
function installDom(html = '<!doctype html><html><body><div id="r"></div></body></html>') {
  const dom = new JSDOM(html, { url: 'https://localhost/', pretendToBeVisual: true });
  const w = dom.window;
  global.window = w;
  global.document = w.document;
  /* JSDOM does not implement scrollIntoView, and at least one mounted screen
     (Farm's tab rail) calls it on mount — without the stub the mount test
     reports a React error that says nothing about the screen itself. Same
     approach the vitest farm suites already use. */
  if (!w.Element.prototype.scrollIntoView) w.Element.prototype.scrollIntoView = function () {};
  for (const k of ['HTMLElement', 'Element', 'localStorage', 'CustomEvent', 'Node', 'SVGElement', 'Event', 'MutationObserver',
    /* jsdom exposes these on the window only; a probe that dispatches a real
       click (the Smart Money desk does) needs the constructor in scope. */
    'MouseEvent', 'KeyboardEvent', 'PointerEvent']) {
    if (w[k]) global[k] = w[k];
  }
  for (const k of ['requestAnimationFrame', 'cancelAnimationFrame', 'getComputedStyle']) {
    if (w[k]) global[k] = w[k].bind(w);
  }
  global.matchMedia = w.matchMedia
    ? w.matchMedia.bind(w)
    : () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  Object.defineProperty(global, 'navigator', { value: w.navigator, configurable: true });
  global.IS_REACT_ACT_ENVIRONMENT = true;
  return dom;
}

/* Declared before the HTTP probes import: the ETF provider probe (injected
   above, at import time) accounts for its own result and must be allowed to
   add to the same failure counter. */
let failed = 0;
let skipped = 0;
const report = (suite, rows) => {
  console.log(`\n── ${suite} ─────────────────────────────`);
  for (const row of rows) {
    const [name, ok] = Array.isArray(row) ? row : [row?.name, row?.ok];
    if (!ok) failed += 1;
    console.log(`  ${ok ? '✓' : '✗'} ${name}`);
  }
};

/*
 * LIVE ROBINHOOD STOCK RAIL — the read-only external-health probe. It checks
 * the deployed /api/stock-prices route and a fresh loadStockTokenUniverse()
 * result. Exit 77 is a visible SKIP when the API server or upstream network is
 * unavailable; it is not reported as a green assertion.
 */
console.log('\n▸ probing live Robinhood stock prices + universe health…');
{
  const live = spawnSync(process.execPath, ['test/stock-prices-live-probe.mjs'], {
    cwd: new URL('..', import.meta.url).pathname,
    encoding: 'utf8',
    timeout: 60_000
  });
  if (live.stdout) process.stdout.write(live.stdout);
  if (live.stderr) process.stderr.write(live.stderr);
  if (live.status === 77) {
    skipped += 1;
    console.log('── Robinhood stock live probe ────────────────────────────────────');
    console.log('  ⏭ SKIP — not counted as a PASS; provide a reachable API and token-list network to verify it.');
  } else {
    report('Robinhood stock live probe', [[
      live.status === 0
        ? 'fresh external token universe + live contract prices + named API errors'
        : `live probe failed${live.error ? `: ${live.error.message}` : ` (exit ${live.status ?? 'unknown'})`}`,
      live.status === 0
    ]]);
  }
}

/* Market feed regression: isolate the mocked HTTP provider boundary so this
   test cannot replace fetch under other probes in the main process. */
let marketProviderOk = false;
try {
  execFileSync(process.execPath, ['test/market-provider-fallback-probe.mjs'], {
    stdio: 'pipe', cwd: new URL('..', import.meta.url).pathname
  });
  marketProviderOk = true;
} catch (err) {
  const tail = String(err?.stdout || '').split('\n').filter(Boolean).slice(-8).join('\n');
  if (tail) console.log(tail);
}
/* Same isolation for the visual-enrichment layer (it mocks fetch too). */
/*
 * ISOLATED, for the same reason the activity-tab probe is: this one stubs
 * `globalThis.fetch`. It now restores it correctly (see the depth counter in
 * the file), but the isolation is what makes that a correctness detail rather
 * than something every later HTTP suite depends on. A child process cannot
 * leak anything into this one.
 */
let marketVisualsOk = false;
try {
  execFileSync(process.execPath, ['test/market-visuals-probe.mjs'], {
    stdio: 'pipe', cwd: new URL('..', import.meta.url).pathname
  });
  marketVisualsOk = true;
} catch (err) {
  const tail = String(err?.stdout || '').split('\n').filter(Boolean).slice(-8).join('\n');
  if (tail) console.log(tail);
}
/* And the client-side bulk rescue, which mocks fetch on its own too. */
let marketRescueOk = false;
try {
  execFileSync(process.execPath, ['test/market-visuals-rescue-probe.mjs'], {
    stdio: 'pipe', cwd: new URL('..', import.meta.url).pathname
  });
  marketRescueOk = true;
} catch (err) {
  const tail = String(err?.stdout || '').split('\n').filter(Boolean).slice(-8).join('\n');
  if (tail) console.log(tail);
}
console.log(`── Market provider failover ───────────────────────────────────────`);
console.log(`  ${marketProviderOk ? '✓' : '✗'} live CoinLore failover — 403 recovery, schema and safe offline boundary`);
console.log(`  ${marketVisualsOk ? '✓' : '✗'} fallback visuals — every row covered, budgeted, memory-first, honest gaps`);
console.log(`  ${marketRescueOk ? '✓' : '✗'} client bulk rescue — all-row logos + sparklines, numbers untouched`);
if (!marketProviderOk) failed += 1;
if (!marketVisualsOk) failed += 1;
if (!marketRescueOk) failed += 1;

/* Capital flows + macro top-up: the three keyless desks behind the News →
   هوشمندی flow/profit cards (CoinGecko market-cap deltas, DefiLlama stablecoin
   supply, SEC EDGAR reported profit) and the keyless-FRED/Alpha-Vantage top-up
   that fills «شاخص سهام» and «منحنی بازده آمریکا». It mocks fetch for its whole
   duration, so it runs isolated like the market probes above. */
let capitalFlowsOk = false;
try {
  execFileSync(process.execPath, ['test/capital-flows-probe.mjs'], {
    stdio: 'pipe', cwd: new URL('..', import.meta.url).pathname
  });
  capitalFlowsOk = true;
} catch (err) {
  const tail = String(err?.stdout || '').split('\n').filter(Boolean).slice(-8).join('\n');
  if (tail) console.log(tail);
}
console.log(`── Capital flows & macro desks ────────────────────────────────────`);
console.log(`  ${capitalFlowsOk ? '✓' : '✗'} flow ranking honesty — real gains/losses only, quarter-only profit, isolated source failures`);
console.log(`  ${capitalFlowsOk ? '✓' : '✗'} macro top-up — keyless FRED CSV, budgeted Alpha Vantage last, no fabricated quote`);
if (!capitalFlowsOk) failed += 1;

// Silence React's act() advice and framer-motion's SSR useLayoutEffect notice;
// neither indicates a problem and both drown out real output.
const realError = console.error;
console.error = (...a) => {
  const s = String(a[0] ?? '');
  if (s.includes('useLayoutEffect') || s.includes('act(')) return;
  realError(...a);
};

/* ------------------------------ 0. intent OS client logic ------------------- */
/* Pure logic suite first: the intent compiler, normalizer, memory store and
   solver capabilities. Fast to run, no bundler or DOM needed. */
console.log('▸ probing the intent compiler (pure logic, no DOM)…');
{
  const { default: runIntent } = await import('./intent-probe.mjs');
  report('intent compiler', await runIntent());
}

/* Telegram Mini App login verification: genuine initData must verify even
   when the stored bot token carries a trailing newline or padding spaces
   (the classic env-store poisoning that presents as BAD_SIGNATURE), while
   forged hashes, tampered fields and wrong tokens still fail closed. */
console.log('▸ probing Telegram initData verification (token normalization)…');
{
  const { default: runTelegramAuth } = await import('./telegram-auth-probe.mjs');
  report('telegram auth', await runTelegramAuth());
}

/* --------------------- 0a. intent execution core v2 ------------------------ */
/* Pure logic, no DOM and no network: the lifecycle state machine, the exact
   RPC preflight (against a mock provider), the deterministic route policy and
   the recovery table. These are the modules that stand between "the user
   approved this" and "the wallet signed that", so they run early and fast. */
console.log('▸ probing the intent lifecycle state machine…');
{
  const { default: runLifecycle } = await import('./intent-lifecycle-probe.mjs');
  report('intent lifecycle', await runLifecycle());
}

console.log('▸ probing the exact RPC preflight simulation (mock provider, no network)…');
{
  const { default: runSimulation } = await import('./intent-simulation-probe.mjs');
  report('intent simulation', await runSimulation());
}

console.log('▸ probing deterministic route scoring v2…');
{
  const { default: runRoutePolicy } = await import('./intent-route-policy-probe.mjs');
  report('intent route policy', await runRoutePolicy());
}

console.log('▸ probing the recovery engine…');
{
  const { default: runRecovery } = await import('./intent-recovery-probe.mjs');
  report('intent recovery', await runRecovery());
}

console.log('▸ probing the cross-chain ATOMIC swap (HTLC) boundary…');
{
  const { default: runAtomicSwap } = await import('./intent-atomic-swap-probe.mjs');
  report('intent atomic swap', await runAtomicSwap());
}

console.log('▸ probing actual output extraction from receipt logs…');
{
  const { default: runReceipt } = await import('./intent-receipt-probe.mjs');
  report('intent receipt output', await runReceipt());
}

console.log('▸ probing replaced-transaction tracking…');
{
  const { default: runReplacement } = await import('./intent-replacement-probe.mjs');
  report('intent replacement tracking', await runReplacement());
}

/* --------------------- 0a-1b. anchor fail-safe boundary -------------------- */
/* Pure logic with an injected fake RPC: the optional Phase 6 on-chain anchors
   must stay strictly additive. Config parsing is fail-closed, every RPC /
   receipt / event / confirmation failure is a typed refusal, a failed anchor
   NEVER invalidates the signed auction close, and duplicate submits converge
   on one stored record instead of conflicting documents. */
console.log('▸ probing the anchor fail-safe boundary (fake RPC, no network)…');
{
  const { default: runAnchors } = await import('./intent-anchor-probe.mjs');
  report('intent anchor fail-safe', await runAnchors());
}

/* --------------------- 0a-2. wallet risk / verification helpers ----------- */
/* Pure logic, no DOM and no network: recipient risk classification, gas
   estimates that return null (never zero) when the fee feed is missing, the
   WC-style chain gate, cross-chain asset grouping and the security score. */
console.log('▸ probing the wallet risk / verification helpers…');
{
  const { default: runRisk } = await import('./wallet-risk-probe.mjs');
  report('wallet risk helpers', await runRisk());
}

/* --------------------- 0a-2b. Explore / Security intel contract ------------ */
/**
 * The intelligence stack (Explore + Security Center) ships one honesty
 * contract across three layers — server scoring, route payloads, browser UI.
 * This probe pins it offline: the scoring engine's exact table (including
 * "null, not 100" for no evidence), the no-block rule enforced as key-shape
 * and copy checks, a client-path→registered-route map so no button can call
 * an endpoint that does not exist, and EN/FA locale coverage for every new
 * string the pages render.
 */
console.log('▸ probing the explore / security intel contract…');
{
  const { default: runIntel } = await import('./explore-security-probe.mjs');
  report('explore / security probe', await runIntel());
}

/* --------------------- 0a-3. FBT Intent AI — Phase 1 Foundation ---------- */
/* Pure logic, no DOM and no network: intent parser, permission levels,
   policy model, Guardian, Strategy Agent, Execution Orchestrator, Draft
   Orders, Human↔AI session, Social Protocol, Stickers, and Audit log.
   Every safety property from the master spec is locked here. */
console.log('▸ probing FBT Intent AI — Phase 1 Foundation (parser · permissions · guardian · agents · audit)…');
{
  const { default: runIntentAI } = await import('./intent-ai/intent-ai-foundation-probe.mjs');
  report('intent-ai phase-1 foundation', await runIntentAI());
}

/* Pure logic, no DOM and no network: intent UNDERSTANDING, measured. The
   parser is the only place natural language enters the system, so this scores
   it against 43 realistic utterances in Persian, English and Arabic — vague
   goals, relative amounts, localised asset names, typos, conjugated verbs,
   recurring buys and questions that must NOT become orders — and fails if the
   recovered-field share drops below the recorded floor. It also locks the
   planner's guarantees: a vague ask still yields a reviewable plan, every
   assumption it had to make is stated, weights sum to 100%, and nothing it
   produces is auto-executed. */
console.log('▸ probing FBT Intent AI — understanding & planning (43-utterance corpus)…');
{
  const { default: runUnderstanding } = await import('./intent-ai/intent-understanding-probe.mjs');
  report('intent-ai understanding & planning', await runUnderstanding());
}

console.log('▸ probing FBT Intent AI — Persian alef folding in short answers…');
{
  const { spawnSync } = await import('node:child_process');
  const alef = spawnSync(process.execPath, [new URL('./intent-ai/upgrade6-short-answer-alef-probe.mjs', import.meta.url).pathname], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const alefOk = alef.status === 0;
  report('intent-ai short-answer alef', [[`upgrade6 alef probe${alefOk ? '' : ` — ${(alef.stderr || alef.stdout || '').trim().split('\n').slice(-1)[0]}`}`, alefOk]]);
}

console.log('▸ probing FBT Intent OS — follow-up resume (اره / pending page-open)…');
{
  const { default: followRows } = await import('./intent-ai/upgrade6-followup-resume-probe.mjs');
  if (Array.isArray(followRows)) report('intent-os follow-up resume', followRows);
}

/* UPGRADE 7 — deep intent, planner/graph, agent cross-check, freshness,
   no-hallucination, safety pipeline, monitoring, prediction. Three probes:
   the DoD suite, the 52 golden conversations replayed through the real
   understanding path, and the §45 regression guard proving Upgrades 1–6 and
   the UI are untouched. */
console.log('▸ probing FBT Intent OS — Upgrade 7 intelligence…');
{
  const { default: u7 } = await import('./intent-ai/upgrade7-intelligence-probe.mjs');
  if (Array.isArray(u7)) report('intent-os upgrade 7 intelligence', u7);
  const { default: golden } = await import('./intent-ai/upgrade7-golden-conversations-probe.mjs');
  if (Array.isArray(golden)) report('intent-os upgrade 7 golden conversations', golden);
  const { default: regression } = await import('./intent-ai/upgrade7-regression-probe.mjs');
  if (Array.isArray(regression)) report('intent-os upgrade 7 regression', regression);
  const { default: phase2 } = await import('./intent-ai/upgrade7-phase2-surface-probe.mjs');
  if (Array.isArray(phase2)) report('intent-os upgrade 7 phase 2 surface', phase2);
}

/* Pure logic + source wiring, no DOM and no network: the product limits
   (400k total / 5k per tx / 60% goal / 30 days) enforced with a friendly
   warning, the step-by-step guided chat flow, the visible two-agent
   routing with chat execution, the multi-step continuation, and the UI
   wiring for the interactive confirmation screen, countdown, examples
   accordion, external-agent info modal and dvh chat layout. */
console.log('▸ probing FBT Intent AI — guided flow, product limits & interactive confirmation UI…');
{
  const { default: runGuidedFlow } = await import('./intent-ai/guided-flow-limits-probe.mjs');
  report('intent-ai guided flow & limits', await runGuidedFlow());
}

/* Deep market analysis chat, local tx history and the preparation gate:
   the parser's full asset list, the pending→live analysis enrichment, the
   localStorage receipt record, and the proof that preparation (quote/draft)
   is never gated to L3 while execution always is. */
console.log('▸ probing FBT Intent AI — market analysis chat, local tx history & preparation gate…');
{
  const { default: runMarketChat } = await import('./intent-ai/market-chat-history-probe.mjs');
  report('intent-ai market chat & history', await runMarketChat());
}

console.log('▸ probing FBT Intent AI — Phase 2 Controlled Execution…');
{
  const { default: runGate } = await import('./intent-ai/phase2-confirmation-gate-probe.mjs');
  report('intent-ai phase-2 confirmation gate', await runGate());
  const { default: runRisk } = await import('./intent-ai/phase2-risk-engine-probe.mjs');
  report('intent-ai phase-2 risk engine', await runRisk());
  const { default: runSk } = await import('./intent-ai/phase2-session-key-probe.mjs');
  report('intent-ai phase-2 session keys', await runSk());
  const { default: runFail } = await import('./intent-ai/phase2-fail-closed-probe.mjs');
  report('intent-ai phase-2 fail-closed', await runFail());
  const { default: runE2e } = await import('./intent-ai/phase2-e2e-probe.mjs');
  report('intent-ai phase-2 e2e', await runE2e());
}

console.log('▸ probing FBT Intent AI — Phase 3 Multi-Agent Ecosystem…');
{
  const { default: runCap } = await import('./intent-ai/phase3-capability-token-probe.mjs');
  report('intent-ai phase-3 capability token', await runCap());
  const { default: runDir } = await import('./intent-ai/phase3-directory-probe.mjs');
  report('intent-ai phase-3 agent directory', await runDir());
  const { default: runMa } = await import('./intent-ai/phase3-multi-agent-probe.mjs');
  report('intent-ai phase-3 multi-agent', await runMa());
  const { default: runLearn } = await import('./intent-ai/phase3-learning-optin-probe.mjs');
  report('intent-ai phase-3 learning opt-in', await runLearn());
  const { default: runFail3 } = await import('./intent-ai/phase3-fail-closed-probe.mjs');
  report('intent-ai phase-3 fail-closed', await runFail3());
}

console.log('▸ probing FBT Intent AI — Phase 4 Agent Scoring & Specialist Marketplace…');
{
  const { default: runSc } = await import('./intent-ai/phase4-scoring-probe.mjs');
  report('intent-ai phase-4 agent scoring', await runSc());
  const { default: runMk } = await import('./intent-ai/phase4-marketplace-probe.mjs');
  report('intent-ai phase-4 specialist marketplace', await runMk());
  const { default: runFail4 } = await import('./intent-ai/phase4-fail-closed-probe.mjs');
  report('intent-ai phase-4 fail-closed', await runFail4());
}

console.log('▸ probing FBT Intent AI — Phase 5 Local-First Adaptive Learning…');
{
  const { default: runMem } = await import('./intent-ai/phase5-adaptive-memory-probe.mjs');
  report('intent-ai phase-5 adaptive memory', await runMem());
  const { default: runRef } = await import('./intent-ai/phase5-refine-probe.mjs');
  report('intent-ai phase-5 strategy refine', await runRef());
  const { default: runConf } = await import('./intent-ai/phase5-confidential-probe.mjs');
  report('intent-ai phase-5 confidential collab', await runConf());
}

console.log('▸ probing FBT Intent AI — Phase 6 Live Adapter Wiring (honest, fail-closed)…');
{
  const { default: runLive } = await import('./intent-ai/phase6-live-wiring-probe.mjs');
  report('intent-ai phase-6 live wiring', await runLive());
  const { default: runUnav } = await import('./intent-ai/phase6-unavailable-honest-probe.mjs');
  report('intent-ai phase-6 unavailable honest', await runUnav());
}

console.log('▸ probing FBT Intent AI — Phase 7 Product UI, i18n & Honest Activation…');
{
  const { default: run7 } = await import('./intent-ai/phase7-ui-i18n-probe.mjs');
  report('intent-ai phase-7 ui/i18n/activation', await run7());
}

console.log('▸ probing FBT Intent AI — Phase 8 Production Activation & Secret Boundary…');
{
  const { default: run8 } = await import('./intent-ai/phase8-activation-probe.mjs');
  report('intent-ai phase-8 activation/secret boundary', await run8());
}

console.log('▸ probing FBT Intent AI — Phase 9 Intent OS contracts…');
{
  const { default: run9 } = await import('./intent-ai/phase9-intent-os-probe.mjs');
  report('intent-ai phase-9 intent OS', await run9());
}

/* Phase 10 is a fail-closed contract probe. It runs as a standalone module so
 * it can also be invoked directly with `npm run test:phase10`; importing it
 * here keeps the normal test command from silently skipping the trust plane. */
console.log('▸ probing FBT Intent AI — Phase 10 External Agent trust plane…');
await import('./intent-ai/phase10-agent-trust-probe.mjs');

/* The official specification phases 11–20 are imported into the normal test
 * command as well as exposed as individual npm scripts. Their probes use
 * injected doubles only for deterministic boundaries; the runtime status still
 * stays unavailable unless real provider/evidence is present. */
const laterPhaseProbes = [
  [11, './intent-ai/phase11-strategy-competition-probe.mjs'],
  [12, './intent-ai/phase12-smart-wallet-policy-probe.mjs'],
  [13, './intent-ai/phase13-live-recurring-probe.mjs'],
  [14, './intent-ai/phase14-genome-memory-probe.mjs'],
  [15, './intent-ai/phase15-external-runtime-probe.mjs'],
  [16, './intent-ai/phase16-adapter-activation-probe.mjs'],
  [17, './intent-ai/phase17-onchain-policy-probe.mjs'],
  [18, './intent-ai/phase18-observability-proof-probe.mjs'],
  [19, './intent-ai/phase19-security-compliance-probe.mjs'],
  [20, './intent-ai/phase20-launch-governance-probe.mjs'],
  [21, './intent-ai/phase21-operational-activation-probe.mjs'],
  [22, './intent-ai/phase22-registry-ca-ops-probe.mjs'],
  [23, './intent-ai/phase23-sandbox-mesh-probe.mjs'],
  [24, './intent-ai/phase24-sim-monitor-ops-probe.mjs'],
  [25, './intent-ai/phase25-signer-guardian-ops-probe.mjs'],
  [26, './intent-ai/phase26-venue-federation-probe.mjs'],
  [27, './intent-ai/phase27-rpc-policy-ops-probe.mjs'],
  [28, './intent-ai/phase28-audit-dr-ops-probe.mjs'],
  [29, './intent-ai/phase29-assurance-network-probe.mjs'],
  [30, './intent-ai/phase30-launch-control-plane-probe.mjs'],
  [31, './intent-ai/phase31-incident-command-probe.mjs'],
  [32, './intent-ai/phase32-secret-rotation-probe.mjs'],
  [33, './intent-ai/phase33-failover-capacity-probe.mjs'],
  [34, './intent-ai/phase34-abuse-rate-limits-probe.mjs'],
  [35, './intent-ai/phase35-public-disclosure-probe.mjs'],
  [36, './intent-ai/phase36-residency-hold-probe.mjs'],
  [37, './intent-ai/phase37-dependency-attestation-probe.mjs'],
  [38, './intent-ai/phase38-continuous-verification-probe.mjs'],
  [39, './intent-ai/phase39-gameday-rehearsal-probe.mjs'],
  [40, './intent-ai/phase40-sustainment-governance-probe.mjs'],
  [41, './intent-ai/phase41-release-train-probe.mjs'],
  [42, './intent-ai/phase42-break-glass-probe.mjs'],
  [43, './intent-ai/phase43-cost-kill-spend-probe.mjs'],
  [44, './intent-ai/phase44-workforce-access-probe.mjs'],
  [45, './intent-ai/phase45-telemetry-integrity-probe.mjs'],
  [46, './intent-ai/phase46-model-supply-probe.mjs'],
  [47, './intent-ai/phase47-agent-fleet-probe.mjs'],
  [48, './intent-ai/phase48-capital-bond-probe.mjs'],
  [49, './intent-ai/phase49-regulatory-reporting-probe.mjs'],
  [50, './intent-ai/phase50-program-control-probe.mjs'],
  /* Arc A — real execution (phases 51-57). */
  [51, './intent-ai/phase51-wallet-signing-probe.mjs'],
  [52, './intent-ai/phase52-live-quote-probe.mjs'],
  [53, './intent-ai/phase53-broadcast-tracking-probe.mjs'],
  [54, './intent-ai/phase54-bridge-execution-probe.mjs'],
  [55, './intent-ai/phase55-mev-shield-probe.mjs'],
  [56, './intent-ai/phase56-receipt-taxonomy-probe.mjs'],
  [57, './intent-ai/phase57-live-dca-probe.mjs'],
  [58, './intent-ai/phase58-live-market-regime-probe.mjs'],
  [59, './intent-ai/phase59-alert-proposals-probe.mjs'],
  [60, './intent-ai/phase60-live-why-probe.mjs'],
  [61, './intent-ai/phase61-live-goal-progress-probe.mjs'],
  [62, './intent-ai/phase62-honest-backtest-probe.mjs'],
  [80, './intent-ai/phase80-adaptive-risk-probe.mjs'],
  [81, './intent-ai/phase81-asset-screening-probe.mjs'],
  [82, './intent-ai/phase82-address-shield-probe.mjs'],
  [83, './intent-ai/phase83-approval-hygiene-probe.mjs'],
  [84, './intent-ai/phase84-simulation-gate-probe.mjs'],
  [63, './intent-ai/phase63-session-persistence-probe.mjs'],
  [64, './intent-ai/phase64-cross-device-probe.mjs'],
  [65, './intent-ai/phase65-portfolio-ledger-probe.mjs'],
  [66, './intent-ai/phase66-consented-memory-probe.mjs'],
  [67, './intent-ai/phase67-notifications-probe.mjs'],
  [68, './intent-ai/phase68-access-recovery-probe.mjs'],
  [75, './intent-ai/phase75-onchain-receipt-probe.mjs'],
  [76, './intent-ai/phase76-audit-timeline-probe.mjs'],
  [77, './intent-ai/phase77-terms-diff-probe.mjs'],
  [78, './intent-ai/phase78-third-party-verification-probe.mjs'],
  [79, './intent-ai/phase79-bug-bounty-probe.mjs'],
  [69, './intent-ai/phase69-agent-protocol-v2-probe.mjs'],
  [70, './intent-ai/phase70-agent-escrow-probe.mjs'],
  [71, './intent-ai/phase71-agent-sandbox-probe.mjs'],
  [72, './intent-ai/phase72-agent-dispute-probe.mjs'],
  [73, './intent-ai/phase73-live-venue-routing-probe.mjs'],
  [74, './intent-ai/phase74-live-marketplace-probe.mjs'],
  [85, './intent-ai/phase85-regional-edge-probe.mjs'],
  [86, './intent-ai/phase86-parser-locale-parity-probe.mjs'],
  [87, './intent-ai/phase87-regional-compliance-probe.mjs'],
  [88, './intent-ai/phase88-fiat-ramp-boundary-probe.mjs'],
  [89, './intent-ai/phase89-intent-chaos-probe.mjs'],
  [90, './intent-ai/phase90-fee-integrity-probe.mjs'],
  [91, './intent-ai/phase91-plan-governance-probe.mjs'],
  [92, './intent-ai/phase92-data-lifecycle-probe.mjs'],
  [93, './intent-ai/phase93-accessibility-probe.mjs'],
  [94, './intent-ai/phase94-offline-queue-probe.mjs'],
  /* Arc I — governance and closing (phases 95-100). */
  [95, './intent-ai/phase95-public-api-probe.mjs'],
  [96, './intent-ai/phase96-param-governance-probe.mjs'],
  [97, './intent-ai/phase97-gradual-autonomy-probe.mjs'],
  [98, './intent-ai/phase98-human-oversight-probe.mjs'],
  [99, './intent-ai/phase99-long-term-survival-probe.mjs'],
  [100, './intent-ai/phase100-user-sovereignty-probe.mjs'],
  /* Phases 151–200 share one bounded-autonomy control-plane probe. */
  [151, './intent-ai/phase151-autonomous-recovery-probe.mjs']
];
for (const [phase, probe] of laterPhaseProbes) {
  console.log(`▸ probing FBT Intent AI — Phase ${phase} contract…`);
  const module = await import(probe);
  if (Array.isArray(module.default)) report(`intent-ai phase-${phase}`, module.default);
}

/*
 * Arc K — the control rail and whether it can be operated (phases 141-142).
 *
 * These two are run as child processes rather than imported, because they
 * self-execute and report through their exit code instead of exporting rows.
 * They were also NOT part of `npm test` until now, which is how a control
 * could be deleted from one screen and never rebuilt on another while every
 * imported probe stayed green. Phase 142 exists for exactly that regression:
 * it asserts the gate is reachable from a screen, not merely that the state
 * machine works when called directly.
 */
const RAIL_PROBES = [
  [141, './intent-ai/phase141-rail-layout-probe.mjs'],
  [142, './intent-ai/phase142-reachability-probe.mjs']
];
for (const [phase, probe] of RAIL_PROBES) {
  console.log(`▸ probing FBT Intent AI — Phase ${phase} contract…`);
  let ok = false;
  let detail = '';
  try {
    const out = execFileSync(process.execPath, [new URL(probe, import.meta.url).pathname], {
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8'
    });
    ok = true;
    detail = String(out).trim().split('\n').slice(-1)[0].slice(0, 80);
  } catch (error) {
    detail = String(error?.stdout || error?.message || '').trim().split('\n').slice(-1)[0].slice(0, 160);
  }
  report(`intent-ai phase-${phase}`, [[`phase ${phase} passes${detail ? ` — ${detail}` : ''}`, ok]]);
}
console.log('▸ probing FBT Intent AI — draft → transaction bridge…');
{
  const { default: bridgeResults } = await import('./intent-ai/draft-transaction-bridge-probe.mjs');
  if (Array.isArray(bridgeResults)) report('intent-ai draft-transaction-bridge', bridgeResults);
  const { default: upgradeResults } = await import('./intent-ai/phase201-207-upgrade-probe.mjs');
  if (Array.isArray(upgradeResults)) report('intent-ai phase 201-207 upgrades', upgradeResults);
}

console.log('▸ probing FBT Intent OS — human layer · pending resume · receipt-gated execution…');
{
  const { default: humanRows } = await import('./intent-ai/intent-os-human-layer-probe.mjs');
  if (Array.isArray(humanRows)) report('intent-os human layer', humanRows);
}

console.log('▸ probing FBT Intent AI — lending review (live reads · fail-closed review · FARM is not Aave)…');
{
  const { default: lendingReviewRows } = await import('./intent-ai/lending-review-probe.mjs');
  if (Array.isArray(lendingReviewRows)) report('intent-ai lending review', lendingReviewRows);
}

console.log('▸ probing FBT Intent OS — execution flow (context → resolve → ONE confirmation → confirm-by-id)…');
{
  const { default: flowRows } = await import('./intent-ai/intent-os-execution-flow-probe.mjs');
  if (Array.isArray(flowRows)) report('intent-os execution flow', flowRows);
  const { default: confirmRows } = await import('./intent-ai/intent-os-confirm-http-probe.mjs');
  if (Array.isArray(confirmRows)) report('intent-os confirm (http)', confirmRows);
}

console.log('▸ probing AI strengthening — constitution · bound approvals · bull/bear/judge · reflection · point-in-time · BM25 · loop guard…');
{
  const { default: strengthRows } = await import('./intent-ai/ai-strengthening-probe.mjs');
  if (Array.isArray(strengthRows)) report('ai strengthening', strengthRows);
}

console.log('▸ probing FBT Intent OS — execution-first system prompt contract (v2.0)…');
{
  const { default: contractRows } = await import('./intent-ai/execution-first-v2-probe.mjs');
  if (Array.isArray(contractRows)) report('intent-os execution-first v2.0', contractRows);
}

console.log('▸ probing the Financial OS — Financial Goals (engine · storage · API · wiring)…');
{
  const { default: goalRows } = await import('./financial-goals-probe.mjs');
  if (Array.isArray(goalRows)) report('financial goals', goalRows);
}

console.log('▸ probing the Financial OS — Goal Engine (outlook · probability · what-if · simulator · health · evidence)…');
{
  const { default: engineRows } = await import('./financial-goal-engine-probe.mjs');
  if (Array.isArray(engineRows)) report('financial goal engine', engineRows);
}

console.log('▸ probing FBT Rewards — engine (idempotency · verification · levels · missions · referral · claim)…');
{
  const { default: rewardRows } = await import('./rewards-engine-probe.mjs');
  if (Array.isArray(rewardRows)) report('rewards engine', rewardRows);
}

console.log('▸ probing FBT Rewards — HTTP API (/api/v1/rewards)…');
{
  const { default: apiRows } = await import('./rewards-api-probe.mjs');
  if (Array.isArray(apiRows)) report('rewards API', apiRows);
}

console.log('▸ probing FBT Intent AI — authoritative status routes…');
console.log('▸ probing the free Upstash durable-store fallback…');
{
  const module = await import('./upstash-store-probe.mjs');
  if (Array.isArray(module.default)) report('upstash durable store', module.default);
}

await import('./intent-ai/phase-status-probe.mjs');
/* Who owes each piece of evidence: a row leaves `third-party` only when every
   token is ours AND the measurement actually ran. */
console.log('▸ probing phase closure (who owes each required-evidence token)…');
{
  const { default: rows } = await import('./phase-closure-probe.mjs');
  if (Array.isArray(rows)) report('phase closure (evidence ownership)', rows);
}
await import('./intent-ai/open-mode-default-probe.mjs');
// Other API probes have already spent requests from the *same* localhost IP
// in this process. Isolate the multi-turn chat contract so the production
// AI rate limiter does not turn its third assertion into a synthetic 429.
execFileSync(process.execPath, ['test/intent-ai/rich-objective-probe.mjs'], {
  stdio: 'inherit', env: { ...process.env, RATE_LIMIT: '100000', AI_RATE_LIMIT: '50' }
});

/* Phase 213 — the AI quality bar: 1,000+ deterministic intent cases against the
   real classifier, plus the dead-deployment honesty sweep. */
console.log('▸ probing FBT Intent AI — quality corpus (1,037 cases + honesty sweep)…');
await import('./intent-ai/quality-corpus-probe.mjs');

console.log('▸ probing FBT Intent AI — operational drills (backup/restore · rollback · sandbox · policy)…');
{
  const { default: opsRows } = await import('./intent-ai/ops-drill-probe.mjs');
  if (Array.isArray(opsRows)) report('intent-ai ops drills', opsRows);
}

console.log('▸ probing FBT Intent AI — stage 3 (signer · guardian · broker · bridge · review intake)…');
{
  const { default: stage3Rows } = await import('./intent-ai/stage3-probe.mjs');
  if (Array.isArray(stage3Rows)) report('intent-ai stage 3', stage3Rows);
}

console.log('▸ probing FBT Intent AI — later-phase 31–100 (in-process work, honest third-party gaps)…');
{
  const { default: laterRows } = await import('./intent-ai/later-phase-probe.mjs');
  if (Array.isArray(laterRows)) report('intent-ai later-phase', laterRows);
}

/* ------------------------------ 0b. WalletConnect stack ---------------------- */
/* The whole wallet-connect stack (src/lib/wc/), against the real source with
   only the external boundary faked: sockets, fetch, storage, window and the
   AppKit modal object. One suite, because the flow is one object graph — the
   old per-file probes (uri hygiene, deep links, storage, chain, relay, wallets,
   appkit reconcile, health) locked the same contract in ten places and drifted
   apart whenever one of them moved. */
console.log('▸ probing the WalletConnect stack (pairing, hand-off, relay, storage)…');
{
  const { default: runWcStack } = await import('./walletconnect-stack-probe.mjs');
  report('WalletConnect stack', await runWcStack());
}

/* 0b₁. The APK's SECOND hand-off: a signing request inside the Android app.
   «تو سایت درست کار میکنه ولی تو اپ اندروید موقع امضا میگه اتصال برقرار نیست»
   — the relay socket a backgrounded WebView keeps is dead while still
   reporting `connected`, and the SDK opens the wallet with the requestId
   before the relay has the request. Driven against a fake relayer and a fake
   window: the bounded proof-of-socket, the gate that holds the link until the
   ack, the package-scoped launch, and every fail-open path. */
console.log('▸ probing the WalletConnect request hand-off (APK: proved socket, gated launch)…');
{
  const { run: runRequestHandoff } = await import('./wc-request-handoff-probe.mjs');
  report('WalletConnect request hand-off', await runRequestHandoff());
}

console.log('▸ probing WalletConnect return routing, permissions and balance races…');
{
  const { run } = await import('./wc-connection-correctness-probe.mjs');
  report('WalletConnect connection correctness', await run());
}

/* 0b₃. The ONE verdict, and the Solana layer next to it.
   `src/lib/wc/diagnostics.js` answers the question the report has been asking
   since the first «Invalid domain»: WHICH of the eight things is wrong. The
   probe drives it with faked sockets/fetch and asserts every code it can
   produce, then runs the unified Solana layer (`src/lib/solana/walletLayer.js`)
   against a stubbed window provider — detection, capabilities, the seven-method
   API, and the honest UNSUPPORTED answers on transports that cannot do a thing.
   It also locks the two facts that must never come back: a metadata url that
   disagrees with the page origin, and a WalletConnect pairing handed to
   same-tab navigation. No network, no wallet. */
console.log('▸ probing the wallet diagnostics verdict and the Solana layer…');
{
  const { run: runDiagnostics } = await import('./wallet-diagnostics-probe.mjs');
  report('wallet diagnostics + Solana layer', await runDiagnostics());
}

/* 0b₂ WAS the email-routing probe — the «email tap opens the WalletConnect
   wallet list» hijack, locked against the real AppKit singletons. It went with
   the surface it diagnosed: the email/social embedded wallet was removed on
   2026-09-18, so there is no second AppKit instance left to fight the
   WalletConnect one over `noAdapters` / `manualWCControl`. The removal itself
   is locked in §9 of the stack probe above. */

/* ------------------------------ 0d. calm music (HTTP + filters) ------------ */
/* Real HTTP against the real route with a stubbed archive.org: the bug was
   an empty catalogue being cached for six hours while the panel rendered
   nothing. Locks both ends of that failure. */
console.log('▸ probing the calm music endpoint and filters…');
{
  const { default: calmRows } = await import('./calm-probe.mjs');
  report('calm music', calmRows);
}

/* --------------------- 0d2. Solana price (the 2026-08 outage) ------------- */
/* Real HTTP against the real Solana routes with both upstreams stubbed. The
   bug: OpenOcean's Solana endpoint moved behind a whitelist, so keyless
   server calls were refused and the client read that as a dead network — no
   price, on every user network, no matter how often it refreshed. The server
   half proves the refusal passes through, the key is attached server-side,
   and status/readiness report honestly; the client half (Vite-bundled, like
   units) proves the error tags and the Jupiter fallback that keep the screen
   alive without a key. */
console.log('▸ probing the Solana price path (OpenOcean whitelist + Jupiter fallback)…');
{
  const { default: solanaServerRows } = await import('./solana-price-probe.mjs');
  report('solana price (server: key, status, fallback proxy)', solanaServerRows);
  npx(['vite', 'build', '-c', 'test/vite.solana-client.mjs', '--logLevel', 'error']);
  const { default: solanaClientRows } = await import('./.out/solana-client/solana-client-probe.js');
  report('solana price (client: error tags, Jupiter fallback)', solanaClientRows);
}

/* --------------------------- 0d₂. P2P market proxy -------------------------- */
/*
 * The /buy + /p2p directory became an in-app market over Hodl Hodl. The whole
 * contract — the side inversion, both payment-method shapes, min/max, the
 * env-only referral, the parameter allow-list, honest 429/503 mapping, stale
 * serving, and the BIP-173/350 address validator — is exercised end to end
 * over real HTTP with the upstream stubbed. A regression in any of them was
 * precisely a bug that very nearly shipped.
 */
console.log('▸ probing the P2P market proxy (side mapping · allow-list · referrals · bech32)…');
{
  const { default: p2pRows } = await import('./p2p-market-probe.mjs');
  report('P2P market (server: proxy contract)', await p2pRows);
}

/* ------------------------ 0d₂. Buy / Sell safety gateway ------------------- */
console.log('▸ probing the Buy / Sell provider safety gateway…');
{
  const { default: buySellRows } = await import('./buy-sell-probe.mjs');
  report('Buy / Sell gateway (fail-closed provider contract)', buySellRows);
}

/* ------------------------- 0d₃. Internal BTC wallet ------------------------- */
/*
 * The BIP-84 leg on the same seed: derivation pinned to the official BIP-84
 * vector, the BIP-143 P2WPKH signature reproduced byte-for-byte from the
 * BIP's own example, the all-UTXO builder's failure modes, and the /api/btc
 * proxy contract (checksum allow-list before any egress, integer sats,
 * honest 429/503/502 — never 500).
 */
console.log('▸ probing the internal BTC wallet (BIP-84 · BIP-143 · /api/btc proxy)…');
{
  const { default: btcRows } = await import('./btc-wallet-probe.mjs');
  report('BTC wallet (BIP-84 · BIP-143 · proxy)', btcRows);
}

/* ------------------------------ 0e. safe refresh ---------------------------- */
/* The refresh contract: single-flight, guard-respecting, storage-untouching. */
console.log('▸ probing the safe-refresh contract…');
{
  const { default: refreshRows } = await import('./refresh-probe.mjs');
  report('safe refresh', refreshRows);
}

/* ------------------------------ 0f. signals page --------------------------- */
/*
 * The enhanced Signals page (asset tabs, market regime chip, completed signal
 * card, derivatives layer, on-chain row, Create Intent) is verified in three
 * ways against the real code: the Solana on-chain module is fail-closed (no
 * key ⇒ { configured:false }, a key never leaks, an empty upstream nulls its
 * metrics); the signal card hides every data-less section rather than showing
 * an empty box; and the JSX carries no hardcoded fa/ar. Pure logic + source
 * read, no bundler or DOM.
 */
console.log('▸ probing the Signals page (fail-closed + no hardcoded fa/ar)…');
{
  const { default: signalsRows } = await import('./signals-probe.mjs');
  report('signals page', await signalsRows());
}

/* ------------------------- 0f₂. signal intelligence ------------------------ */
/*
 * Phase 3 signal engine: deterministic + fail-closed client engine, the
 * server evidence sanitizer (no wallet/key/seed can reach an AI), the honest
 * local explanation path when no provider answers, Solana early-token
 * scoring, the real-outcome learning loop, alert cooldowns, watchlist and
 * the portfolio consent gate. Bundled with Vite for the same reason as the
 * unit suite (extensionless imports + import.meta.env in client modules).
 */
console.log('▸ probing signal intelligence (deterministic · fail-closed · no fabricated stats)…');
npx(['vite', 'build', '-c', 'test/vite.signalintel.mjs', '--logLevel', 'error']);
{
  const { default: signalIntelRows } = await import('./.out/signalintel/signals-intel-probe.js');
  report('signal intelligence', await signalIntelRows());
}

/*
 * The alert rules the sheet now enforces. Pure Node, so no bundling: every
 * refusal code (a zero price, a 250% rule, a negative flow, a duplicate, an
 * already-true rule, the ceiling), the one case that needs a live reading, and
 * the promise that each refusal resolves to a real sentence in en/fa/ar rather
 * than to a raw `signals.intel.alert.err.*` key on a phone.
 */
console.log('▸ probing signal alert rules (refusals with reasons · ceiling · locale coverage)…');
{
  const { default: alertRuleRows } = await import('./signals-alert-rules-probe.mjs');
  report('signal alert rules', alertRuleRows());
}

/*
 * Behaviour read + CPU contract. Pure Node, so no bundling: the engine half
 * proves «رفتارشناسی توکن» is measured and deterministic, and the second half
 * reads the page/AI-client/hook SOURCE to pin the poll clocks and the
 * "ask the AI only when its answer can change" rules — the exact edits that
 * would otherwise silently restore a per-tick invocation.
 */
console.log('▸ probing token behaviour + the signal page CPU contract…');
{
  const { default: behaviorRows } = await import('./signals-behavior-cpu-probe.mjs');
  report('signal behaviour + CPU budget', await behaviorRows());
}

/* The practice-trade page and the token detail sheet («گس و شبکه انتخابی») in
   light theme. Same discipline as the AI probe: real stylesheets in import
   order, WCAG contrast measured from computed style — the light theme shipped
   a dark-gradient portfolio strip carrying light-theme text at 1.06:1, and a
   Send/Swap button pair whose white fill sat on a white sheet at 1.16:1. */
console.log('\n▸ measuring the trade + token-sheet surface in light and dark…');
{
  const { default: tradeThemeRows } = await import('./trade-light-theme-probe.mjs');
  report('trade + token sheet theme', tradeThemeRows);
}

/* The stocks page → «سهام توکنیزه» (equity) SWAP banner in light and dark.
   The flip card it replaced painted its two faces over each other on iPhone
   (3D geometry) and was reported as «خیلی بزرگه و شلوغه»; it is now two
   horizontal slides inside one animated glass box. The 2026-09-25 pass
   removed the «left and right buttons» — the two indicator dots were
   <button>s that the global 44px tap-target rule inflated into grey discs
   over the subtitle. The probe locks all of it in: no 3D geometry, one track
   + two 50% slides, the slides the ONLY buttons (indicator = inert spans,
   no «go» arrow), the RTL shift mirrored, every animation compositor-only
   and paused on the hidden slide, every surface and text bound to an app
   token, and the composited text-over-aurora surfaces clearing WCAG AA in
   dark, light AND the pre-paint light fallback. */
console.log('\n▸ measuring the stocks swap banner (equity tab) in light and dark…');
{
  const { default: swapBannerRows } = await import('./stocks-swap-banner-probe.mjs');
  report('stocks swap banner theme', swapBannerRows);
}

/* The tokenized-equity list and the per-row / gold history analysis.
   Reported: «تعداد سهام توکنیزه خیلی کمه، باید خیلی بیشار» · «هیچ گزینه‌ای برای
   اینکه ببینیم در گذشته چه شده نیست» · «تحلیل مثل RWA باشد، در باکس بازشونده
   برای هر توکن» · «در طلا هم گذشته چه میگوید، در باکس طلای جمع شونده و مدرن».

   It runs in-process with no bundling: everything it asserts about is either
   pure arithmetic in src/lib or source text, so it needs neither jsdom nor
   Vite. The part it spends the most assertions on is the honest one — the gold
   panel it replaces read its series through `useChart`, which falls back to
   `offlineChart()`, which SYNTHESISES a random walk for any id it does not
   know, and it does not know pax-gold. A failed request therefore produced an
   invented series and the panel reported support levels about prices that never
   existed. The new fetch path is pinned here so that cannot come back. */
console.log('\n▸ probing equity list + per-row and gold history analysis…');
{
  const { default: equityAnalysisRows } = await import('./equity-analysis-probe.mjs');
  report('equity + gold history analysis', equityAnalysisRows);
}
console.log('\n▸ testing sparse/fallback tokenized equity charts…');
execFileSync(process.execPath, ['--test', 'test/equity-chart-windowed.test.mjs'], {
  stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname
});

/* App ↔ site parity. The website and the packaged Android app are one bundle
   built by two pipelines, which is how a fix lands on one and not the other:
   the API origin, the LI.FI fee wallet, and the wording of a quote failure.
   Covers the five networks the owner named by hand (Monad, zkSync Era,
   Scroll, Mantle, Robinhood Chain) end to end through the server allowlist. */
console.log('\n▸ probing app ↔ site parity (api base · LI.FI fee · networks)…');
{
  const { default: parityRows } = await import('./app-network-parity-probe.mjs');
  report('app ↔ site parity', parityRows);
}

/* Network capability parity: the three features the owner reported missing on
   the eight newer networks — AI token analysis, private relay + MEV risk +
   protection, and gasless swap. Pins the client and server copies of each
   capability map to each other and to the swap registry, so a network added
   later cannot land without them. */
console.log('\n▸ probing network capability parity (AI scan · MEV · gasless)…');
{
  const { default: capRows } = await import('./network-capability-parity-probe.mjs');
  report('network capability parity', capRows);
}

/* ------------------------------ 1. units -------------------------------- */
/* Pure logic first: it is the fastest suite and the one whose failures point
   most precisely at a cause. Bundled with Vite so extensionless imports and
   `import.meta.env` resolve exactly as they do in the app. */
console.log('▸ building unit suite…');
npx(['vite', 'build', '-c', 'test/vite.units.mjs', '--logLevel', 'error']);
installDom();
const { default: runUnits } = await import('./.out/units/units.js');
report('units (tokens · payout · faq · news)', await runUnits());

/* ---------------------- 1b. the connect sheet, mounted -------------------- */
/* Pure logic cannot catch a surface that fails to render. The sheet is where
   every wallet report starts, so it is mounted for real: all four transports,
   the QR encoder and the health panel in one DOM. */
console.log('\n▸ building the connect-sheet mount suite…');
npx(['vite', 'build', '-c', 'test/vite.wcsheet.mjs', '--logLevel', 'error']);
installDom();
const { run: runWcSheet } = await import('./.out/wcsheet/wallet-connect-sheet-probe.js');
report('connect sheet (mounted)', await runWcSheet(document.getElementById('r')));

/* ------------------------------- 1. boot -------------------------------- */
/* The repository intentionally does not track dist/. Build the shipped static
   bundle here so `npm test` is self-contained in a fresh clone rather than
   depending on somebody having run `npm run build` first. */
if (process.env.FBT_TEST_PREBUILT === '1') {
  // On a 4 GB host the runner plus Rollup can exceed physical memory even
  // though EACH build succeeds alone. For that case, first build the STORE
  // variant into dist (`VITE_ENABLE_SPECULATION=false npm run build`), then run
  // `NODE_OPTIONS=--max-old-space-size=3072 npx vite build -c test/vite.iife.mjs`.
  // Build VITE_ENABLE_SPECULATION=false and true with --outDir
  // test/.out/store-ci and test/.out/spec-ci respectively, using the same heap;
  // finally run FBT_TEST_PREBUILT=1 npm test. This opt-in never pretends missing
  // artifacts are a green build; the operator must rebuild after source edits.
  for (const file of ['dist/index.html', 'test/.out/iife/app.js']) {
    if (!existsSync(file)) throw new Error(`FBT_TEST_PREBUILT requires ${file}; build it first`);
  }
  console.log('▸ using explicitly prebuilt app bundles (not rebuilding in runner)…');
} else {
  console.log('▸ building shipped static bundle for boot checks…');
  npxShip(['vite', 'build', '--logLevel', 'error']);
  /*
   * The jsdom bundle is built by esbuild, not by a Rollup IIFE build.
   *
   * `vite build -c test/vite.iife.mjs` could never succeed: the Kronos worker
   * is registered through `new Worker(new URL(..., import.meta.url))` and
   * dynamically imports onnxruntime-web, so Vite always code-splits it and
   * Rollup refuses an IIFE chunk; and even with the worker stubbed, rendering
   * 6,749 modules into one chunk exhausted this box's heap. `scripts/
   * build-jsdom-bundle.mjs` carries the full reasoning and does the same job in
   * ~4 s. Nobody saw the old build fail because this runner used to exit early
   * (see the note on business-locales-probe below).
   */
  console.log('▸ building app as a classic script for jsdom…');
  execFileSync(process.execPath, ['scripts/build-jsdom-bundle.mjs'], { stdio: 'inherit' });
  /* The static half of boot-e2e reads dist/index.html, and the reference block
     in it is injected by gen-landing — not by the vite build. Without this the
     three reference-block assertions fail on a checkout that was never
     post-processed, which is every fresh clone. */
  console.log('▸ post-processing the shipped document (home hub)…');
  execFileSync(process.execPath, ['scripts/gen-landing.mjs'], { stdio: 'ignore' });
}
console.log('▸ running boot test with all external hosts unreachable…');
const bootRows = (await import('./boot-e2e.mjs')).default;
report('boot under a dead network', bootRows);

/* ------------------------------- 2. gate -------------------------------- */
console.log('\n▸ building guide-gate suite…');
npx(['vite', 'build', '-c', 'test/vite.gate.mjs', '--logLevel', 'error']);
installDom();
const { run: runGate } = await import('./.out/gate/guide-gate.js');
report('guide gate', await runGate(document.getElementById('r')));

/* ------------------------------- 3. flow -------------------------------- */
console.log('\n▸ building first-launch-flow suite…');
npx(['vite', 'build', '-c', 'test/vite.flow.mjs', '--logLevel', 'error']);
installDom();
const { run: runFlow } = await import('./.out/flow/first-launch-flow.js');
report('first-launch flow', await runFlow(document.getElementById('r')));

/* ------------------------------ 4. screens ------------------------------- */
/* Lazy routes fail silently: a broken import in News or Swap does not break
   the build and does not break the boot test either — it breaks for whoever
   taps that tab. Mount each one directly. */
console.log('\n▸ building screen smoke suite…');
npx(['vite', 'build', '-c', 'test/vite.screens.mjs', '--logLevel', 'error']);
installDom();
const { run: runScreens } = await import('./.out/screens/screens.js');
report('screen smoke (all 12 languages)', await runScreens(document.getElementById('r')));

/* ------------ 4a₀. the launchpad page, mounted and looked at ------------- */
/*
 * Reported: «صفحه لانچ میگه با مشکل برخورد و نمیاره» — the /launch route landed
 * on the crash card and never painted.
 *
 * Nothing in this file could have caught it. `launch-probe.mjs` and
 * `launch-solana-probe.mjs` lock the launch MODULE — validation, bitmaps, the
 * risk engine, calldata bytes, the state machine — and every one of those was
 * correct and green while the page was dead. The defect lived in the component:
 * a `useState` binding read from a dependency array ~400 lines above the state
 * declaration, which throws `ReferenceError: Cannot access 'balanceInfo'
 * before initialization` on every render, in dev and in production alike.
 * `screens.jsx` — the suite whose stated job is "mount every routed screen" —
 * did not list /launch, so a lazy route that threw on mount stayed invisible.
 *
 * This mounts the REAL page under the REAL providers in StrictMode, inside
 * RouteBoundary exactly as App.jsx does, and asserts the wizard PAINTED (hero,
 * five steps, the chain grid, the network section) rather than merely that
 * nothing threw. It then sweeps the hostile shapes of `/api/launch/config` —
 * dead, HTML error page, bare primitives, a registry that is not a list, rows
 * that are not chain descriptors — because that registry REPLACES the built-in
 * chain defaults and a malformed one used to reach state and take the page down
 * the same way. `npm run test:launch-page` runs it on its own.
 */
console.log('\n▸ building the launchpad page crash-hunt suite…');
npx(['vite', 'build', '-c', 'test/vite.launchhunt.mjs', '--logLevel', 'error']);
installDom();
const { run: runLaunchPage } = await import('./.out/launchhunt/launch-crash-hunt-probe.js');
report('launchpad page (mounts · paints · survives a malformed registry)', await runLaunchPage(document.getElementById('r')));

/* -------- 4a. unified Buy / Sell surface is mounted by the screens suite --- */
/* The former language-gated CEX tab suite was deleted with that CEX adapter.
   `test/screens.jsx` now mounts BuySellPanel through its native Buy page. */

/* ------------- 4a₂. the Buy / Sell wizard, driven like a user -------------- */
/*
 * The screens suite proves the panel MOUNTS. It cannot prove the panel can be
 * COMPLETED, which is what was reported: «صفحه خرید و فروش دکمه بعدی و تایید
 * ندارد فقط دکمه قبلی دارد» — the last screen offered only "Back", its real
 * call to action was buried below the fold and, in the tracked flow, disabled
 * for a reason nothing on screen stated (an empty country field).
 *
 * Greps could not catch it: every literal and locale key was present. So the
 * real panel is walked amount -> wallet -> asset -> review in BOTH provider
 * states, asserting on the rendered controls at every step and pressing the
 * primary action through the guided hand-off and the quote -> order -> confirm
 * chain. Network and external opener are stubbed; nothing reaches a provider.
 */
console.log('\n▸ building the Buy / Sell wizard interaction suite…');
npx(['vite', 'build', '-c', 'test/vite.buysellwizard.mjs', '--logLevel', 'error']);
installDom();
const { run: runBuySellWizard } = await import('./.out/buysellwizard/buy-sell-wizard-probe.js');
report('Buy / Sell wizard (every step keeps a back AND a forward action)', await runBuySellWizard(document.getElementById('r')));

/* ------------- 4a₃. the settings hub, driven like a user ------------------ */
/*
 * Settings was rebuilt as a hub: one tile per section, every control of a
 * section moved behind that tile into a popup. Greps cannot see what that
 * rearrangement breaks — a tile that renders but opens nothing, a popup whose
 * chips read correctly and write nothing, two sheets stacked so Escape closes
 * both, a <button> nested in a <button> that a browser un-nests and the avatar
 * silently vanishes. All of those look right in a source diff.
 *
 * So the real screen is mounted and walked: every tile is opened, the state of
 * each choice is read from the store, from <html data-theme/data-accent>, from
 * localStorage and from the notification settings file, and each popup is
 * closed again to prove the dialog count returns to what the screen should
 * show. `npm run test:settings-hub` runs it on its own.
 */
console.log('\n▸ building the settings hub interaction suite…');
npx(['vite', 'build', '-c', 'test/vite.settings-hub.mjs', '--logLevel', 'error']);
installDom();
const { run: runSettingsHub } = await import('./.out/settingshub/settings-hub-probe.js');
report('Settings hub (tiles, popups and every store write)', await runSettingsHub(document.getElementById('r')));

/* --------------------- 4b. coin detail under real data -------------------- */
/*
 * The screen suite mounts `<CoinDetail />` with NO id, which takes the
 * not-found branch and exercises almost nothing — analyze(), VerdictPanel,
 * HistoryPanel and CandleChart are all skipped.
 *
 * That gap is why «بعضی اوقات ... کرش میکنه» could be reported while the suite
 * stayed green. This mounts the page against sixteen real response shapes in
 * both chart modes, and asserts the route boundary recovers from the actual
 * cause: a lazy chunk that fails to load after a deploy.
 */
console.log('\n▸ building coin-detail data suite…');
npx(['vite', 'build', '-c', 'test/vite.coindetail.mjs', '--logLevel', 'error']);
installDom();
const { run: runCoinDetail } = await import('./.out/coindetail/coindetail-probe.js');
report('coin detail (real data shapes · chunk recovery)', await runCoinDetail(document.getElementById('r')));

/* -------------------- 4b₁. the stale-chunk RELOAD LOOP --------------------- */
/*
 * The case above cannot express: it throws inside the boundary's first render,
 * so the boundary never commits. The wallet-page report — «میزنه نسخه جدید
 * منتشر شد، رفرش میشه، دوباره همین پیام، همش پشت سرهم» — is a loop across
 * whole DOCUMENT loads, and only a probe that simulates document loads can see
 * it. It belongs in `npm test` because the regression that caused it is four
 * lines of lifecycle code in a file everybody edits.
 */
console.log('\n▸ building stale-chunk loop suite…');
npx(['vite', 'build', '-c', 'test/vite.stalechunk.mjs', '--logLevel', 'error']);
installDom();
const { run: runStaleChunk } = await import('./.out/stalechunk/stale-chunk-loop-probe.js');
report('stale chunk reload loop (per-route, paint-cleared guard)', await runStaleChunk(document.getElementById('r')));

/* -------------------- 4b₂. signals page under real data ------------------- */
/*
 * The same gap, one screen over — and this one was not intermittent.
 *
 * The screens suite mounts `<Signals />` and asserts on the FIRST paint, before
 * any poll resolves. With no coins there are no cards, so `SignalCard` was
 * never constructed while the suite stayed green. It read `t` from its props,
 * no call site passed one, and the first card to render threw
 * `TypeError: t is not a function` into RouteBoundary: «صفحه سیگنال میزنه به
 * مشکل خورد». Both tabs, every language, every asset.
 *
 * This mounts the page against real response shapes (live, dead pulse, a 429
 * object, an HTML body, empty, flat, nulls, string-typed numbers), WAITS for
 * the polls, and asserts a card actually rendered — because "no error" is
 * worthless on a screen that can also pass by painting nothing. It then drives
 * the Solana tab, the horizon switch, the alert sheet and the multi-AI "why",
 * and audits every dynamic i18n key the page can build against the real locale
 * files, which is how the missing `class.strongBuy` / `early.momentumDecel` /
 * `source.offline` labels were found.
 */
console.log('\n▸ building the Signals-page data suite…');
npx(['vite', 'build', '-c', 'test/vite.signalspage.mjs', '--logLevel', 'error']);
installDom();
const { run: runSignalsPage } = await import('./.out/signalspage/signals-page-probe.js');
report('signals page (real data · cards · sheets · every dynamic key)', await runSignalsPage(document.getElementById('r')));

/* ------------------ 4b₃. Signals token picker, both tabs ---------------------- */
/*
 * The reported crash «سیگنال با انتخاب توکن هم اصلی و هم سولنا کرش میشه، اپ و
 * سایت، میگه مشکلی پیش اومده». signals-page-probe clicks the Solana tab, the
 * horizon switch, the alert sheet and the Why modal — but never opens the
 * token picker and chooses a DIFFERENT asset, which is the interaction that
 * took the whole screen to RouteBoundary.
 *
 * This mounts the page, opens the picker and selects another token on the
 * global tab AND the Solana tab (and back again), waits for the re-analysis,
 * and asserts the page survived and the new card rendered — once with clean
 * local state, once with CORRUPTED watchlist/alert/history rows already in
 * localStorage, because a real phone is not a fresh jsdom. It also pins the
 * trend-chart header: the oversized 📈 line-chart glyph is gone, the header
 * carries exactly ONE tiny direction arrow, and the full-width chart CSS can
 * never match the small header marks again.
 */
console.log('\n▸ building the Signals token-picker suite…');
npx(['vite', 'build', '-c', 'test/vite.signalspicker.mjs', '--logLevel', 'error']);
installDom();
const { run: runSignalsPicker } = await import('./.out/signalspicker/signals-token-picker-probe.js');
report('signals token picker (both tabs · crash isolation · one tiny arrow)', await runSignalsPicker(document.getElementById('r')));

/* Adversarial data-shape sweep across the same selection flow: sixteen
   real-world upstream shapes (string numbers, null sparklines, flat and
   one-point series, tiny PEPE prices, drifted pulse/smart-money/perp rows)
   each mounted and token-switched; none may reach the route boundary. */
console.log('\n▸ building the Signals selection fuzz suite…');
npx(['vite', 'build', '-c', 'test/vite.signalsfuzz.mjs', '--logLevel', 'error']);
installDom();
const { run: runSignalsFuzz } = await import('./.out/signalsfuzz/signals-select-fuzz-probe.js');
report('signals selection fuzz (16 hostile shapes · no route crash)', await runSignalsFuzz(document.getElementById('r')));

/* ------------------ 4b₄. Signals crash hunt ------------------------------- */
/*
 * The report, AFTER the page already had safeCalc + SectionGuard everywhere:
 *   «در صفحه سیگنال هنوز وقتی میزنی گاهی میزنه مشکلی پیش امده، دوباره
 *    امتحان کنید»
 *
 * The suites above pass — so this one feeds the shapes none of them did:
 * the smart-money overview whose tokenActivity arrives as a truthy
 * NON-iterable (an object / number / boolean — what a stale CDN entry or a
 * proxy hands back, since s-maxage=60 + stale-while-revalidate=300 serve old
 * payloads for minutes), whole endpoints resolving to bare primitives
 * (pulse/chart/global/coin/brief/outlook/why as 42, "x", []…), a pulse whose
 * NESTED fields are primitives, primitive-branched Solana intel — and it
 * taps through the picker, both tabs, Why, watch, the alert sheet, the
 * detail tabs and the horizon switch ON TOP of that data, plus a
 * taps-during-poll-landing race, because «گاهی» is a race, not a shape.
 *
 * This is the suite that caught the bare `for…of` over `sm.tokenActivity`
 * throwing «is not iterable» in the page BODY — outside every SectionGuard,
 * straight into RouteBoundary, the reported crash card.
 */
console.log('\n▸ building the Signals crash-hunt suite…');
npx(['vite', 'build', '-c', 'test/vite.crashhunt.mjs', '--logLevel', 'error']);
installDom();
const { run: runSignalsCrashHunt } = await import('./.out/crashhunt/signals-crash-hunt-probe.js');
report('signals crash hunt (33 hostile shapes + tap sweep · no route crash)', await runSignalsCrashHunt(document.getElementById('r')));

/* ------------------ 4b-2. Global-intelligence CROSS tab, in Persian ----------- */
/*
 * The «تحلیل کراس» fix, asserted on the RENDERED Persian screen rather than on
 * the server payload: the class chart and the per-class readings are ONE card,
 * every outlook criterion carries its own up/down marker in Persian (neutral is
 * grey, not unmarked), the two duplicated analysis boxes are merged into a
 * single «تحلیل سیستمی» of measured lines, the global-economy leader cards are
 * built from the instruments the pass actually read, and no emoji or Latin
 * percent fragment survives inside a Persian box.
 *
 * Its fixture is produced by the REAL analyzeCrossAsset() engine, so it also
 * pins the server→screen contract (narrativeLines, nameFa, evidenceFa,
 * macro.indicators) — a server that stops shipping them fails here.
 */
console.log('\n▸ building the cross-tab (Persian) suite…');
npx(['vite', 'build', '-c', 'test/vite.crosstab.mjs', '--logLevel', 'error']);
installDom();
const { run: runCrossTab } = await import('./.out/crosstab/cross-tab-probe.js');
report('cross tab (Persian · one card · per-line analysis · real leaders)', await runCrossTab(document.getElementById('r')));

/* ------------------ 4b-3. Token-page smart-money card ------------------------- */
/*
 * The per-token smart-money block: the 4h/24h/week rail used to sit inside the
 * card title's flex line and overflow its box on a phone. It is now its own
 * full-width grid row, the whole block is a disclosure collapsed by default on
 * the token page, and the identity line prints only what the server read back
 * (never a zero invented for an unread pair).
 */
console.log('\n▸ building the token smart-money suite…');
npx(['vite', 'build', '-c', 'test/vite.tokensmartmoney.mjs', '--logLevel', 'error']);
installDom();
const { run: runTokenSmartMoney } = await import('./.out/tokensmartmoney/token-smart-money-probe.js');
report('token smart-money card (collapse · rail fit · real identity)', await runTokenSmartMoney(document.getElementById('r')));

/* ------------------ 4b-4. Smart Money desk, mounted --------------------------- */
/*
 * The overview rebuild (2026-10-28) is a surface-and-type pass, but a page can
 * be source-perfect and still be broken in the hand: a glyph map with a missing
 * component renders an empty tab, a rail can look right and never refetch, and
 * a tab can mount an empty fragment. This suite mounts the real page against
 * the real payload shapes and taps through all seven tabs, three windows and
 * the alert rows in Persian.
 */
console.log('\n▸ building the Smart Money desk suite…');
npx(['vite', 'build', '-c', 'test/vite.smartmoney.mjs', '--logLevel', 'error']);
installDom();
const { run: runSmartDesk } = await import('./.out/smartmoney/smart-money-desk-probe.js');
report('smart money desk (7 tabs · 3 windows · honest numbers)', await runSmartDesk(document.getElementById('r')));

/* Exact-contract monitor draft handoff; legacy PRICE remains available. */
console.log('\n▸ building the verified Smart Money monitor form suite…');
npx(['vite', 'build', '-c', 'test/vite.intentmonitor.mjs', '--logLevel', 'error']);
installDom();
const { run: runIntentSmMonitor } = await import('./.out/intentmonitor/intent-sm-monitor-probe.js');
report('Intent verified Smart Money monitor form', await runIntentSmMonitor(document.getElementById('r')));

/* ------------------ 4c. Intent AI panel, driven like a user ------------------ */
/*
 * Every intent-ai probe so far tests the LOGIC. None of them can catch the
 * wiring bug the user actually reported: «the Confirm and Reauthorize
 * buttons do not work» — an onClick nobody wired, a state flag nobody
 * sets, a handler that silently returns. Source-level greps prove a
 * literal exists somewhere in the file; they cannot prove the button
 * does anything when pressed.
 *
 * So this mounts the REAL panel and drives it through the keyboard:
 * greeting + task chips, a guided-flow quick reply, the interactive
 * confirmation screen with an over-limit edit (warning + blocked
 * confirm), the final confirm that runs the real executeConfirmed path,
 * REAUTHORIZE re-opening the gate, a timed goal's live countdown, the
 * examples accordion, and the external-agent info modal. The network is
 * dead on purpose — the panel must work with discovery unavailable.
 */
console.log('\n▸ building intent-ai panel interaction suite…');
npx(['vite', 'build', '-c', 'test/vite.intentai.mjs', '--logLevel', 'error']);
installDom();
const { run: runIntentAIPanel } = await import('./.out/intentai/intent-ai-panel-probe.js');
report('intent AI panel (guided flow · interactive confirm · real execution)', await runIntentAIPanel(document.getElementById('r')));

/*
 * The two autonomy cards, RENDERED. The screens suite proves IntentAIUnified
 * mounts; it cannot reach these cards, because they only appear once a message
 * carries a goalRequest / autonomyRequest. A throw in either one would take
 * the whole chat screen down the first time a user asked «سودم دو برابر شود»,
 * which is the feature this layer exists for — so both are mounted with a
 * real compiled plan and a real engine, and their buttons are clicked.
 */
console.log('\n▸ building autonomy cards suite…');
npx(['vite', 'build', '-c', 'test/vite.autonomycards.mjs', '--logLevel', 'error']);
installDom();
const { run: runAutonomyCards } = await import('./.out/autonomycards/autonomy-cards-probe.js');
report('autonomy cards (goal plan · automation loop, mounted and clicked)', await runAutonomyCards(document.getElementById('r')));

/*
 * The reported dead button: «می‌زنم مرکز عملیات و گزینه باز کردن را می‌زنم کار
 * نمی‌کنه». The human layer emitted /intent?tab=ops, the chat navigated there,
 * and the page never read location.search — the URL changed and the screen
 * did not. chat-route-contract pins the RESOLVER; only mounting the real page
 * at that URL can prove the wiring behind it.
 */
console.log('\n▸ building ops hand-off suite…');
npx(['vite', 'build', '-c', 'test/vite.opshandoff.mjs', '--logLevel', 'error']);
installDom();
const { run: runOpsHandoff } = await import('./.out/opshandoff/ops-handoff-probe.js');
report('ops hand-off (/intent?tab=ops opens the real operations panel)', await runOpsHandoff(document.getElementById('r')));

/* Keep context-bound option clicks, localized canonical plans and real pause
 * controls in the default regression gate. A child process isolates the
 * upstream fixtures/DOM and releases the large chat module between suites. */
execFileSync('npm', ['run', 'test:intent-os-repair'], {
  stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname
});


/*
 * Typing a goal into the REAL page must produce a goal card. Every link is
 * covered elsewhere — the parser, the human layer, the compiler, the card —
 * but the glue lives in IntentAIUnified, and that is exactly where this branch
 * kept finding bugs: logic correct, wiring broken, invisible to every unit
 * probe. This one found a self-cancelling effect that left the card spinning
 * forever.
 */
console.log('\n▸ building goal chat suite…');
npx(['vite', 'build', '-c', 'test/vite.goalchat.mjs', '--logLevel', 'error']);
installDom();
const { run: runGoalChat } = await import('./.out/goalchat/goal-chat-probe.js');
report('goal chat («سودم ۲ برابر شود» produces a real plan card)', await runGoalChat(document.getElementById('r')));

/* ------------------- 4b2. Phase 201-207 upgrades (mounted) ------------------- */
/*
 * Everything the owner reported on #/intent-ai, driven as a user: the visible
 * AI-to-AI conversation, the mission strip, the section links, the teach /
 * recall memory, the points integration, and the REAL broadcast path with a
 * stub EIP-1193 wallet plus a stub broadcast bridge (the real one runs the
 * same quote -> approval -> swap path the swap screen uses, and is covered by
 * its own logic probe).
 */
console.log('\n▸ building the intent AI upgrade suite…');
npx(['vite', 'build', '-c', 'test/vite.intentai2.mjs', '--logLevel', 'error']);
installDom();
const { run: runIntentAIUpgrade } = await import('./.out/intentai2/phase201-ai-panel-upgrade-probe.js');
report('intent AI upgrade (AI dialogue · teach memory · points · real broadcast)', await runIntentAIUpgrade(document.getElementById('r')));


/* ------------- 4b3. the AI page as a Command Center (mounted) ------------- */
/*
 * The redesign brief for #/intent-ai was three claims, two of them negative:
 * seventeen agents work, FIVE things are shown, and the assistant never trades
 * by itself. A grep cannot prove a negative about a UI, so this mounts the real
 * panel and looks: the ask box is the only composer, the quick actions are the
 * five surfaces, the agent roster sits behind a closed disclosure, ⚙ AI control
 * writes the caps the firewall reads, an automation is stored as a plan to
 * confirm, a stop taken after a plan is built kills its Approve button on the
 * same paint — and the stub signer is never called by any of it.
 */
console.log('\n▸ building the AI command-deck suite…');
npx(['vite', 'build', '-c', 'test/vite.intentai3.mjs', '--logLevel', 'error']);
installDom();
const { run: runCommandDeck } = await import('./.out/intentai3/phase209-command-deck-probe.js');
report('intent AI command deck (five surfaces · AI control · automations · approve signs nothing)', await runCommandDeck(document.getElementById('r')));


/* ------------------- 4c. Intent OS page wiring (mounted) ------------------- */
/*
 * The Loan → compile SAME_TOKEN report, the tab-wiring report and the dead
 * AI-panel hand-off button are all INTERACTION bugs: an onClick nobody wired,
 * state read once when it must follow the URL, a hand-off built for a screen
 * that cannot review it. No pure-logic probe can see any of them, so this
 * mounts the REAL /intent page (in the REAL router shape — Routes keyed by
 * pathname, exactly like AnimatedRoutes) and drives it:
 *
 *   · the Loan supply & borrow hand-offs compile into reviewable plans
 *   · the real Loan page (asset → amount → confirm sheet) drives the hand-off
 *   · every one of the nine tabs switches and renders its real surface
 *   · URL-driven tab changes land even when the page does not remount
 *   · a dead network yields the honest catalog error state + a working Retry
 *   · a compiled swap walks the review gate into the swap screen
 *   · the AI chat's "open in swap screen" button exists and routes the draft
 */
/* ------------------- 4c0. the loan screen, to the last step --------------- */
/*
 * Reported (fa): «صفحه وام باید ۱۰۰٪ در همان صفحه کامل شود» — the screen used
 * to hand a deposit to Intent OS, which executes nothing, so nothing was ever
 * supplied. It now talks to the Aave V3 pool itself, and the only way to prove
 * that is to drive it with a wallet: a stub EIP-1193 provider and a stubbed
 * JSON-RPC chain, then decode the calldata the app actually signed
 * (approve → supply → withdraw) and check the amounts, the beneficiary and
 * the receipt against what the review sheet promised.
 */
console.log('\n▸ building the loan execution suite…');
npx(['vite', 'build', '-c', 'test/vite.loan.mjs', '--logLevel', 'error']);
installDom();
const { run: runLoanExecution } = await import('./.out/loan/loan-execution-probe.js');
report('loan screen (live pool reads · signed supply/withdraw · no hand-off)', await runLoanExecution(document.getElementById('r')));


console.log('\n▸ building Intent OS wiring suite…');
npx(['vite', 'build', '-c', 'test/vite.intentos.mjs', '--logLevel', 'error']);
installDom();
const { run: runIntentOSWiring } = await import('./.out/intentos/intentos-wiring-probe.js');
report('Intent OS wiring (loan hand-off · tabs · URL sync · AI draft hand-off)', await runIntentOSWiring(document.getElementById('r')));


/* ------------------- 4c1. the Futures → On-Chain tab, end to end ---------- */
/*
 * Futures Engine v3: the third Futures tab talks only to /api/v1/futures.
 * The probe stubs that BFF (registry, markets, quote, prepare, execute,
 * verify) plus an EIP-1193 wallet, and checks that every value the tab shows
 * (provider status, fee breakdown, risk verdict, positions) is the backend's
 * number, that the READ_ONLY / UNAVAILABLE states render honestly with no
 * trade button, that the confirmation preview gates the signature, that the
 * calldata the wallet is asked to sign is the backend's unsigned tx byte for
 * byte, that a USER_REJECTED signature is never retried, and that the Persian
 * tab strip carries the three labels in the right order.
 */
console.log('\n▸ building the Futures on-chain suite…');
npx(['vite', 'build', '-c', 'test/vite.futures.mjs', '--logLevel', 'error']);
installDom();
const { run: runFuturesOnchain } = await import('./.out/futures/futures-onchain-probe.js');
report('futures on-chain tab (backend truth · read-only states · confirm gate · signed calldata · fa)', await runFuturesOnchain(document.getElementById('r')));


/* ------------------- 4c2. Intent AI → the Activity tab -------------------- */
/*
 * «فعالیت‌ها» crashed with the route-level error card («این صفحه به مشکل
 * خورد») for anyone who had ever created a DCA/limit order, because the order
 * row rendered `o.fromToken` — an OBJECT — straight into JSX. The AI page has
 * no internal error boundary, so the render throw took the whole route down
 * and the tab never opened. The probe seeds the real stored shape (an object
 * token, exactly what createOrder writes) plus a legacy string order, a
 * season and an operation, and clicks the tab: the labels must render as
 * symbols, the legacy row must keep working, and no error may escape.
 */
console.log('\n▸ building the Intent AI activity suite…');
npx(['vite', 'build', '-c', 'test/vite.activity-tab.mjs', '--logLevel', 'error']);
// This existing probe intentionally replaces globalThis.fetch with a
// rejecting stub and does not restore it. Isolate the probe, unchanged, so
// later HTTP suites use Node's real loopback fetch rather than that stub.
let activityTabOk = true;
try {
  execFileSync(process.execPath, ['test/run-one-probe.mjs', './.out/activity-tab/activity-tab-orders-probe.js'], { stdio: 'inherit' });
} catch { activityTabOk = false; }
report('intent-ai activity tab (object-token orders · seasons · operations)', [['isolated activity assertions', activityTabOk]]);


/* --------------------------- 5. store-safe build -------------------------- */
/*
 * Two separate guarantees are checked here, and they are not the same thing:
 *
 *   A. THE ARCADE IS GONE FROM EVERY BUILD. It used to be a flag
 *      (VITE_ENABLE_GAMES) that store builds left off and the website turned
 *      on. It is now deleted from the repository, so the correct assertion is
 *      no longer "the default build excludes it" — it is "no build can
 *      include it, because there is nothing to include". A flag check would
 *      pass forever while someone re-added a Play route.
 *
 *   B. THE SPECULATION SCREENS ARE STILL A WORKING FLAG. Off for stores, on
 *      for the website. A flag nobody can turn on is a deletion with extra
 *      steps, so the opt-in is asserted to really emit its chunks.
 *
 * Asserting on the EMITTED FILENAMES rather than on the source is what caught
 * the original bug: reading the flag from import.meta.env left Rollup unable
 * to prove the lazy import was dead, so a 22KB Play chunk shipped even with
 * games "disabled".
 */
console.log('\n▸ verifying the arcade is absent and the speculation flag works…');
{
  const { readdirSync, rmSync, existsSync, readFileSync } = await import('node:fs');
  const rows = [];
  const gameChunk = /^(Play|Crash|Dice|Mines|Wheel|CoinFlip)/i;
  const specChunk = /^(Predict|Perp|Invest)/i;
  const prebuiltShip = process.env.FBT_TEST_PREBUILT === '1';
  const storeAssetsDir = prebuiltShip ? 'test/.out/store-ci/assets' : 'dist/assets';
  const specAssetsDir = prebuiltShip ? 'test/.out/spec-ci/assets' : 'dist/assets';
  if (prebuiltShip && (!existsSync(storeAssetsDir) || !existsSync(specAssetsDir))) {
    throw new Error('FBT_TEST_PREBUILT requires store-ci and spec-ci Vite builds; build both after source edits');
  }

  /* ---- A. deleted, not flagged ---- */
  for (const gone of [
    'src/pages/Play.jsx',
    'src/games',
    'src/lib/fairness.js',
    'src/hooks/useFairSession.js'
  ]) {
    rows.push([`${gone} is deleted from the repo`, !existsSync(gone)]);
  }

  if (!prebuiltShip) {
    rmSync('dist', { recursive: true, force: true });
    const env = { ...process.env, VITE_ENABLE_SPECULATION: 'false', NODE_OPTIONS: BUILD_NODE_OPTIONS };
    delete env.NODE_ENV;
    execFileSync('npx', ['vite', 'build', '--logLevel', 'error'], {
      stdio: ['ignore', 'pipe', 'pipe'], env
    });
  }
  const defaultAssets = existsSync(storeAssetsDir) ? readdirSync(storeAssetsDir) : [];
  rows.push(['store build emits no arcade chunk', !defaultAssets.some((f) => gameChunk.test(f))]);
  rows.push(['store build emits no speculation chunk when explicitly disabled', !defaultAssets.some((f) => specChunk.test(f))]);
  rows.push(['store build still produced a bundle', defaultAssets.length > 5]);

  /* ---- B. the speculation opt-in still works, and still has no games ---- */
  if (!prebuiltShip) {
    rmSync('dist', { recursive: true, force: true });
    const env = { ...process.env, VITE_ENABLE_SPECULATION: 'true', NODE_OPTIONS: BUILD_NODE_OPTIONS };
    delete env.NODE_ENV;
    execFileSync('npx', ['vite', 'build', '--logLevel', 'error'], {
      stdio: ['ignore', 'pipe', 'pipe'], env
    });
  }
  const fullAssets = existsSync(specAssetsDir) ? readdirSync(specAssetsDir) : [];
  rows.push([
    'VITE_ENABLE_SPECULATION=true does emit those screens',
    fullAssets.some((f) => specChunk.test(f))
  ]);
  /*
   * The point the owner made: the website build is the one a first-time user
   * and Google both see. Whatever else it turns on, it must never bring the
   * arcade back.
   */
  rows.push(['the full build STILL has no arcade chunk', !fullAssets.some((f) => gameChunk.test(f))]);

  /*
   * And the arcade VOCABULARY must be gone from the full build too, not just
   * its chunks — the locale JSON is inlined by Rollup, which is exactly how
   * "removed" screens kept shipping their words last time.
   */
  {
    const text = fullAssets
      .filter((f) => f.endsWith('.js'))
      .map((f) => readFileSync(`${specAssetsDir}/${f}`, 'utf8'))
      .join('\n');
    const arcadeWords = ['gambling-style', 'house edge', 'Provably fair', 'قمار'];
    const found = arcadeWords.filter((w) => text.includes(w));
    rows.push([
      `the full build ships no arcade vocabulary${found.length ? ` — found: ${found.join(', ')}` : ''}`,
      found.length === 0
    ]);
    rows.push(['there was actually a full bundle to scan', text.length > 100000]);
  }

  // Leave dist/ in the store-safe state. In prebuilt mode it was never
  // removed; verify the actual store-ci output below, not a stale dist copy.
  if (!prebuiltShip) {
    rmSync('dist', { recursive: true, force: true });
    const env = { ...process.env, VITE_ENABLE_SPECULATION: 'false' };
    delete env.NODE_ENV;
    execFileSync('npx', ['vite', 'build', '--logLevel', 'error'], { stdio: ['ignore', 'pipe', 'pipe'], env });
  }

  /*
   * ─── THE VOCABULARY A CONTENT FILTER ACTUALLY SEES ────────────────────────
   * APKPure rejected ir.fbt.swap with "Not involve illegal sensitive words."
   *
   * Removing the ROUTES was not enough, and finding that out the slow way is
   * the reason this check exists. The speculation screens were gated and no
   * Predict/Perp/Invest chunk was emitted — but the WORDS were still in the
   * bundle, because the locale files are static imports and Rollup inlines
   * the whole JSON. A runtime `delete` cannot touch them.
   *
   * A filter scans strings, not call graphs. So this greps the BUILT OUTPUT,
   * in every language, for the vocabulary that gets a crypto app rejected.
   * Checking the source would miss exactly the case that bit us.
   */
  {
    const banned = [
      // English
      'Price prediction', 'Call the next candle', 'Perpetuals',
      'Leveraged futures', 'fixed-term yield', 'gambling-style', 'house edge',
      // Persian and Arabic equivalents — a filter reads these too, and the
      // Persian chunk was the last one still dirty after everything else
      // looked clean.
      'پیش‌بینی قیمت', 'قمار', 'اهرم', 'المضاربة'
    ];

    const assetDir = storeAssetsDir;
    const files = existsSync(assetDir) ? readdirSync(assetDir) : [];
    const text = files
      .filter((f) => f.endsWith('.js'))
      .map((f) => readFileSync(`${assetDir}/${f}`, 'utf8'))
      .join('\n');

    /*
     * MATCH THE WORD — UNLESS THE SENTENCE IS DENYING IT.
     *
     * `text.includes('اهرم')` fires on «اهرم، ضرر را به همان سرعت سود چند
     * برابر می‌کند» (a leverage WARNING) and on «این موتور ریسک است، نه …
     * پیش‌بینی قیمت» (the app telling the user it does NOT predict prices).
     * Those sentences are the opposite of the problem this check exists for,
     * and a check that flags them can only be satisfied by deleting safety
     * copy — which would be a worse app and a dishonest test.
     *
     * What the store filter actually objects to is MARKETING vocabulary: a
     * page offering price predictions or promoting leverage. So a hit only
     * counts when the term is not preceded, within the same sentence, by a
     * negation or by the disclaimer frame the copy uses.
     */
    const DENIAL_BEFORE = /(?:\bnot\b|\bnever\b|\bno\b|\bwithout\b|\bnor\b|نه|نیست|بدون|هیچ|نمی)[^.!?\n]{0,60}$/i;
    const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isUsedAsClaim = (source, word) => {
      const re = new RegExp(escape(word), 'g');
      let hit;
      while ((hit = re.exec(source)) !== null) {
        /* The sentence this occurrence sits in, up to the occurrence. */
        const from = Math.max(
          source.lastIndexOf('.', hit.index),
          source.lastIndexOf('\n', hit.index),
          source.lastIndexOf('!', hit.index),
          source.lastIndexOf('?', hit.index)
        );
        const lead = source.slice(from + 1, hit.index);
        if (!DENIAL_BEFORE.test(lead)) return true;
      }
      return false;
    };
    const found = banned.filter((w) => isUsedAsClaim(text, w));
    rows.push([
      `the store build ships none of the flagged vocabulary${found.length ? ` — found: ${found.join(', ')}` : ''}`,
      found.length === 0
    ]);
    // If the bundle were empty this would pass vacuously.
    rows.push(['there was actually a bundle to scan', text.length > 100000]);
  }

  report('store-safe build', rows);
}

/*
 * THE LOCKFILE GUARD'S OWN TESTS, inside `npm test`.
 *
 * ci/lock-platform-guard.mjs is the reason `npm ci` survives a Linux runner at
 * all: package-lock.json records fsevents (a macOS-only package, nested under the
 * shrinkwrapped ganache entry) as REQUIRED, and npm treats a required dependency
 * it cannot install on this platform as a fatal EBADPLATFORM. Its failure mode is
 * therefore not a red test — it is an APK that silently stops being built, on a
 * run whose only symptom is "Process completed with exit code 1".
 *
 * A check that only runs when someone remembers to point `node --test` at a
 * specific file is a check that will not have run by the time the release page is
 * empty. So the guard's tests are invoked from the same command a person types
 * before pushing, and the exit code is what decides ✓/✗ — no parsing of colours,
 * no assumptions about the reporter.
 */
console.log('\n▸ verifying the lockfile platform guard…');
{
  const rows = [];
  const { readFileSync } = await import('node:fs');
  const runGuardTests = () => {
    try {
      const out = execFileSync(
        process.execPath,
        ['--test', 'test/ci-lockfile-platform-guard.test.mjs'],
        { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }
      );
      return { ok: true, out };
    } catch (e) {
      return { ok: false, out: `${e.stdout || ''}${e.stderr || ''}${e.message || ''}` };
    }
  };
  const t = runGuardTests();
  const passed = (t.out.match(/^ok \d+ -/gm) || []).length;
  const notPassed = (t.out.match(/^not ok \d+ -/gm) || []).length;
  // A green run whose reporter changed shape must not read as a broken guard, so
  // the count is asserted against the file's own declarations as well.
  const declared = (readFileSync('test/ci-lockfile-platform-guard.test.mjs', 'utf8').match(/^test\(/gm) || []).length;
  rows.push(['the guard tests run green under node --test', t.ok && notPassed === 0]);
  rows.push([`all of them are counted, none silently skipped (${passed} passed, ${declared} declared)`, passed >= 6 && notPassed === 0 && declared >= 6]);

  const check = (() => {
    try {
      execFileSync(process.execPath, ['ci/lock-platform-guard.mjs', '--check'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        encoding: 'utf8',
      });
      return { ok: true, out: '' };
    } catch (e) {
      return { ok: false, out: `${e.stdout || ''}${e.stderr || ''}` };
    }
  })();
  // The assertion that actually protects the build: main's own lockfile must pass
  // the mode CI runs before `npm ci`.
  rows.push(['package-lock.json passes --check on this platform' + (check.ok ? '' : ` — ${check.out.trim().split('\n')[0]}`), check.ok]);
  report('lockfile platform guard', rows);
}

/*
 * STACKING ORDER — a modal must never open behind the thing that opened it.
 *
 * Real bug this catches: the onboarding stage is `position: fixed; z-index:
 * 95`, while the Sheet backdrop was 60 and the sheet 61. So tapping "Terms of
 * Service" on the onboarding terms step mounted the dialog UNDERNEATH the
 * onboarding screen. It rendered, it locked body scroll, it was simply
 * invisible — indistinguishable from a dead button, and invisible to a test
 * that only asserts the element exists.
 *
 * jsdom does not composite, so no render test can catch this. Reading the
 * declared z-index out of the stylesheet can.
 */
/*
 * LAZY LOCALES.
 *
 * All twelve locale files (508 KB) used to be static imports in
 * src/i18n/index.js, so every one of them shipped in the entry chunk and a
 * Persian user downloaded eleven languages they will never see before the
 * first frame could paint. They are dynamic now — which introduces a new way
 * to break: a language that fails to load silently, leaving raw keys or the
 * wrong language on screen. This asserts the switch really works.
 */
/*
 * BODY SCROLL LOCK.
 *
 * The old implementation snapshotted body.style.overflow on lock and restored
 * that snapshot on unlock. With two overlapping modals (SendSheet opening
 * QrScanner) the inner lock snapshots 'hidden', so if the unlocks run in any
 * order other than strict reverse the last one restores 'hidden' and the page
 * can never scroll again until reload. React does not guarantee sibling
 * unmount order, so that ordering could not be relied on.
 */
console.log('\n▸ checking body scroll lock…');
{
  npx(['vite', 'build', '-c', 'test/vite.scrolllock.mjs', '--logLevel', 'error']);
  installDom();
  const { run: runLock } = await import('./.out/scrolllock/scrolllock-probe.js');
  report('scroll lock', await runLock());
}

/*
 * Wiring audit — pure file analysis, no bundler or DOM needed, so it runs
 * first and fails fast. Catches the class of bug where everything renders and
 * the build is green but a button does nothing or shows a raw key.
 */
console.log('\n▸ auditing wiring (keys · routes · dead files)…');
{
  const { default: runWiring } = await import('./wiring.mjs');
  report('wiring', runWiring());
}

/*
 * Bridge + notification validation — the two reported honesty bugs:
 * «بیت کویین ۴۰ درصد رشد کرد که در واقعیت ۴ دهم» (a price alert manufactured
 * from an offline-snapshot↔live mix) and «گاهی استرینگ هست» / «نبود موجودی»
 * (machine codes and wallet prose pasted onto translated screens). Runs the
 * REAL priceAlerts guards (esbuild-bundled, since it imports './notify'
 * extensionless) and the REAL bridgeErrors door over the en/fa/ar
 * dictionaries: every thrown code has a key, known codes never render as
 * codes, unmapped codes keep the code inside a translated generic, prose
 * becomes evidence instead of the headline, and offline/stale/ceiling
 * baselines re-arm silently while genuine moves still alert.
 *
 * Cheap and pure (no server, no bundler beyond one esbuild pass), so it sits
 * with the wiring audit BEFORE the HTTP suites — on a box where a later
 * suite's environment-specific crash kills the runner, this class of bug
 * still gets its signal.
 */
console.log('\n▸ probing bridge error localisation + price-alert validation…');
{
  const bridgeNotifyRows = (await import('./bridge-notify-validation-probe.mjs')).default;
  report('bridge + notification validation', bridgeNotifyRows);
}

/*
 * The /intent AI surface in BOTH themes. wiring.mjs pins the stylesheet text
 * that fixes «در تم روشن استایل هوش مصنوعی بخصوص باکس‌ها خیلی زشته»; this probe
 * resolves the real cascade in jsdom and MEASURES the contrast, because the
 * bug was never a missing rule — it was two stylesheets disagreeing about
 * specificity, which only a computed style can show. It also asserts the dark
 * theme is unchanged, so the light theme cannot be "fixed" by dulling both.
 */
console.log('\n▸ measuring the AI surface in light and dark…');
{
  const { default: aiThemeRows } = await import('./ai-light-theme-probe.mjs');
  report('AI surface theme', aiThemeRows);
}

/* Real HTTP coverage for registry discovery, signature authentication,
   immutable nonce admission, and public inclusion evidence. */
console.log('\n▸ probing the signed solver commitment API…');
{
  // This lifecycle probe must install ephemeral solver keys BEFORE app.js is
  // imported. Earlier HTTP probes have already imported it (and used the same
  // IP's auction budgets); reusing their module instance invalidates the keys
  // and can turn a missing close into a misleading TypeError downstream.
  const marker = '__FBT_TEST_ROWS__';
  const output = execFileSync(process.execPath, ['--input-type=module', '-e',
    `const {default:rows}=await import('./test/intent-api-probe.mjs'); console.log('${marker}'+JSON.stringify(rows));`
  ], { env: { ...process.env, RATE_LIMIT: '100000' }, encoding: 'utf8', maxBuffer: 5_000_000 });
  const at = output.lastIndexOf(marker);
  if (at < 0) throw new Error('intent-api-probe returned no result rows');
  report('intent commitment API', JSON.parse(output.slice(at + marker.length).trim()));
}

/* Real HTTP + module coverage for the authenticated agent/strategy registry:
   ownership, the honest live/unavailable split, the read-side fail-closed pass
   and — the point of the suite — write routes that refuse withdrawFunds,
   executeWithoutUser and automatic execution for an AUTHENTICATED caller. */
console.log('\n▸ probing the authenticated ecosystem registry\u2026');
{
  // Server/auth modules cache fixture configuration on first import. Earlier
  // probes deliberately change it; a fresh process keeps this HTTP suite's
  // signed-identity fixture coherent (158/158 on main and this branch).
  // Return every original assertion to report(), not just an exit-code check.
  const marker = '__ECOSYSTEM_REGISTRY_ROWS__';
  const output = execFileSync(process.execPath, ['--input-type=module', '-e',
    `const {default: rows} = await import('./test/ecosystem-registry-probe.mjs'); console.log('${marker}' + JSON.stringify(rows));`
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], cwd: new URL('..', import.meta.url).pathname });
  const result = output.split('\n').find((line) => line.startsWith(marker));
  if (!result) throw new Error('Ecosystem registry probe did not return its assertions');
  report('ecosystem registry', JSON.parse(result.slice(marker.length)));
}

/* Real HTTP + strict-validation coverage for privacy-safe execution
   observation: opt-in enforcement, unknown/address/tx-hash/free-text
   rejection, fail-closed storage, and the honest capabilities block. */
console.log('\n▸ probing privacy-safe intent execution observation…');
{
  /*
   * A LEAKED `fetch` STUB POISONS EVERY LATER HTTP PROBE.
   *
   * This suite makes real requests to a real listening server, so it fails
   * wholesale (14 assertions) if any earlier probe left `globalThis.fetch`
   * replaced — which `test/market-visuals-probe.mjs` did: two overlapping
   * `withFetch()` calls meant the first to finish restored the real fetch
   * while the second was still running, and the last one to finish decided
   * what every later suite saw. That is fixed at the source, and this note
   * records the symptom so the next occurrence is not mistaken for fourteen
   * independent bugs in the endpoint.
   */
  restoreFetch();
  const observationRows = (await import('./intent-observation-probe.mjs')).default;
  report('intent execution observation', observationRows);
}

console.log('\n▸ probing the execution-observation empirical trainer…');
{
  const execObsRows = (await import('./exec-observation-model-probe.mjs')).default;
  report('execution-observation model', execObsRows);
}

/* Real HTTP + module coverage for the shared cross-chain engine: LI.FI
   normalisation, multi-route ranking, the lifecycle state machine (no fake
   COMPLETED), the ledger/history, the health endpoint, and the wiring proof
   that the Bridge page and the Intent OS «میان‌زنجیره‌ای» tab run through ONE
   service. The provider is stubbed at the network boundary only. */
console.log('\n▸ probing the shared cross-chain engine (quotes · routes · execution · history)…');
{
  const crossChainRows = (await import('./cross-chain-probe.mjs')).default;
  report('cross-chain', crossChainRows);
}

/* Real HTTP coverage for the learning core: opt-in enforcement (401), the
   dedicated event rate limiter (429), the in-memory params hot path (<1 ms),
   and the honest not-configured shapes when Blob is off. */
console.log('\n▸ probing the learning telemetry API…');
{
  restoreFetch();
  const learningApiRows = (await import('./learning-api-probe.mjs')).default;
  report('learning telemetry API', learningApiRows);
}

/* Real HTTP coverage for the lending BFF: the build-only guarantee (no signer
   in the backend), the contract-address allowlist, idempotency headers and
   the circuit breaker's read-only ladder — asserted over the wire. */
console.log('\n▸ probing the lending BFF (read-only gates · idempotency · allowlist)…');
{
  const lendingRows = (await import('./lending-bff-probe.mjs')).default;
  report('lending BFF', lendingRows);
}

/* Real HTTP coverage for the futures BFF: the provider registry's six-word
   status vocabulary, no CEX, honest UNAVAILABLE when the venue feed is down,
   Idempotency-Key + wallet gates on every write route, server-side fee truth
   and the unsigned/allowlisted invariants of anything /prepare returns. */
console.log('\n▸ probing the futures BFF (registry · fee truth · idempotency · unsigned)…');
{
  const futuresRows = (await import('./futures-bff-probe.mjs')).default;
  report('futures BFF', futuresRows);
}

/*
 * Native notification probe — runs the REAL notify.js with `Notification`
 * deleted and Capacitor injected, which is the one environment shape that
 * exists on the APK and can never occur in jsdom or a browser. This is the
 * suite that catches "Settings crashes on the phone but not on the web".
 *
 * It installs its own DOM per case, so it must run before anything that
 * depends on the shared jsdom set up by installDom().
 */
console.log('\n▸ probing notifications with no web Notification API…');
{
  const { default: runNative } = await import('./native-notify-probe.mjs');
  report('native notifications', await runNative());
}

/*
 * ORDER-WATCH → PUSH DELIVERY PROBE.
 *
 * The server-side watcher that fires auto-order alerts with the app closed.
 * Real bug: the daily cron ran runWatchCycle() with NO send callback, so a
 * triggered order hit `send(...)` where send was undefined, threw, was
 * caught, and the alert was silently dropped. This runs the real watch.js
 * against a stubbed price feed and asserts delivery only happens when a send
 * callback is wired, so the fix (and the wiring.mjs check) cannot regress.
 */
console.log('\n▸ probing order-watch push delivery…');
{
  const { default: runWatchPush } = await import('./watch-push-probe.mjs');
  report('order-watch → push', await runWatchPush());
}

/*
 * SMART MONEY intelligence layer — engines, registry discipline, fail-closed
 * data sources, the full /api/v1/smart-money/* surface, watchlist persistence
 * and the detect → alert → push-notification cycle.
 */
console.log('\n▸ probing the Smart Money intelligence layer…');
{
  const rows = (await import('./smart-money-probe.mjs')).default;
  report('smart money', rows);
}

/*
 * SMART MONEY — the LIVE direction. The probe above proves the layer fails
 * closed when upstreams are dark; this one proves data actually FLOWS when
 * they answer (mocked upstreams, real modules): ingestion → labelling →
 * aggregation → HTTP routes report dataStatus 'live' with non-zero metrics,
 * and the price fallback chain (CoinGecko → CryptoCompare → Coinbase →
 * stablecoin peg) keeps whale events priced through a market-data outage.
 */
console.log('\n▸ probing the Smart Money live pipeline…');
{
  const rows = (await import('./smart-money-live-probe.mjs')).default;
  report('smart money live pipeline', rows);
}

/* SMART MONEY → INTENT OS, the connector. Both halves existed and were
 * tested; the wire between them did not, so «اگر اسمارت مانی اتریوم را انباشت
 * کرد خبر بده» was answered with «type a threshold instead» and the one
 * function documented to handle it was orphaned and Persian-blind. This probe
 * drives the sentence through the router, the evidence gate and the DRAFT,
 * and then hands the result to the real server validator — the gate that makes
 * the rest mean anything, since a Smart Money monitor without a contract is
 * refused with BAD_SM_TARGET. */
console.log('\n▸ probing Smart Money → Intent OS alerts (the missing connector)…');
{
  const rows = (await import('./smart-money-intent-monitor-probe.mjs')).default;
  report('smart money → intent os', rows);
}

/* Verified receipts, profitability qualification, shared consensus gate and
 * Intent/Opportunity handoffs run in a separate process to isolate the
 * monitor/watchlist test store from the rest of the suite. */
console.log('\n▸ probing verified Smart Money → Intent OS…');
{
  let ok = false;
  try {
    execFileSync(process.execPath, ['test/smart-money-intelligence-probe.mjs'], {
      stdio: 'pipe', cwd: new URL('..', import.meta.url).pathname
    });
    ok = true;
  } catch (err) {
    console.log(String(err?.stderr || err?.stdout || err).slice(-1500));
  }
  report('verified Smart Money → Intent OS', [['paired swaps, clustering, alerts and Opportunity Engine', ok]]);
}

/* «هوش تأییدشده به داده‌های واقعی وصل نیست» — the verified index must be
 * reachable by real wallets, discoverable from live chain data and able to
 * rebuild itself on read. Separate process: it resets the shared store. */
console.log('\n▸ probing Verified Intelligence live index…');
{
  let ok = false;
  try {
    execFileSync(process.execPath, ['test/smart-money-live-index-probe.mjs'], {
      stdio: 'pipe', cwd: new URL('..', import.meta.url).pathname
    });
    ok = true;
  } catch (err) {
    console.log(String(err?.stderr || err?.stdout || err).slice(-1500));
  }
  report('Verified Intelligence live index', [['real-wallet qualification, live discovery, observed layer, self-healing read', ok]]);
}

/* Upgrade 2026-10-25: the fabricated seed must stay gone and momentum /
 * breadth must stay derived from the same verified receipts — trend words
 * only when the previous window was provably sampled. */
console.log('\n▸ probing Smart Money upgrade (no-seed, momentum, breadth)…');
{
  let ok = false;
  try {
    execFileSync(process.execPath, ['test/smart-money-upgrade-probe.mjs'], {
      stdio: 'pipe', cwd: new URL('..', import.meta.url).pathname
    });
    ok = true;
  } catch (err) {
    console.log(String(err?.stderr || err?.stdout || err).slice(-1500));
  }
  report('Smart Money upgrade', [['empty index stays honest, momentum/breadth from verified swaps only', ok]]);
}

/* Phase 2 (2026-10-25): momentum-transition alerts, de-duplicated capital
 * efficiency, qualified-first index retention. */
console.log('\n▸ probing Smart Money phase 2 (alerts, score factor, retention)…');
{
  let ok = false;
  try {
    execFileSync(process.execPath, ['test/smart-money-phase2-probe.mjs'], {
      stdio: 'pipe', cwd: new URL('..', import.meta.url).pathname
    });
    ok = true;
  } catch (err) {
    console.log(String(err?.stderr || err?.stdout || err).slice(-1500));
  }
  report('Smart Money phase 2', [['MOMENTUM_REVERSAL fires on transition only, efficiency anchored at 30d, qualified retained under cap', ok]]);
}

/* Phase 3 (2026-10-25): native-quote EVM observations priced only from an
 * hourly-or-finer point near the transaction, plus Solana swaps decoded
 * from wallet-owned token-balance deltas. The phase-3 observations
 * themselves do not vote; explicit phase-4 promotion is probed separately. */
console.log('\n▸ probing Smart Money phase 3 (native quote, Solana decoder, no-vote boundary)…');
{
  let ok = false;
  try {
    execFileSync(process.execPath, ['test/smart-money-phase3-probe.mjs'], {
      stdio: 'pipe', cwd: new URL('..', import.meta.url).pathname
    });
    ok = true;
  } catch (err) {
    console.log(String(err?.stderr || err?.stdout || err).slice(-1500));
  }
  report('Smart Money phase 3', [['native/Solana observations are decoded honestly and do not vote without explicit promotion', ok]]);
}

/* Phase 4 (2026-10-25): all-or-nothing promotion of hourly-priced native
 * quotes into the unified verified FIFO ledger, persisted-row revalidation,
 * Solana cursor pagination and instruction-corroborated shadow readiness. */
console.log('\n▸ probing Smart Money phase 4 (native promotion, Solana shadow gate)…');
{
  let ok = false;
  try {
    execFileSync(process.execPath, ['test/smart-money-phase4-probe.mjs'], {
      stdio: 'pipe', cwd: new URL('..', import.meta.url).pathname
    });
    ok = true;
  } catch (err) {
    console.log(String(err?.stderr || err?.stdout || err).slice(-1500));
  }
  report('Smart Money phase 4', [['native promotion is unified and revalidatable; Solana can be shadow-ready without voting', ok]]);
}

/* Phase 5 (2026-10-25): licensed real-mainnet Solana transaction replay,
 * raw-unit shadow-FIFO/current-balance reconciliation, and a default-off
 * verified-promotion gate that stays closed on partial 1/12 coverage. */
console.log('\n▸ probing Smart Money phase 5 (Solana real replay, shadow FIFO, promotion gate)…');
{
  let ok = false;
  try {
    execFileSync(process.execPath, ['test/smart-money-phase5-probe.mjs'], {
      stdio: 'inherit', env: { ...process.env, SM_SOLANA_VERIFIED_PROMOTION: '0' }
    });
    ok = true;
  } catch (err) {
    console.log(String(err?.stderr || err?.stdout || err).slice(-1500));
  }
  report('Smart Money phase 5', [['real Solana replay is pinned, shadow FIFO reconciles exactly, and partial replay cannot promote', ok]]);
}

/* Phase 6 — wire-format base64 coroutine + parser + promotion still blocked */
console.log('\n▸ probing Smart Money phase 6 (wire base64 fixtures, parser regression, promotion gate)…');
{
  let ok6 = false;
  try {
    execFileSync(process.execPath, ['test/smart-money-phase6-probe.mjs'], {
      stdio: 'inherit', env: { ...process.env, SM_SOLANA_VERIFIED_PROMOTION: '0' }
    });
    ok6 = true;
  } catch (err) {
    console.log(String(err?.stderr || err?.stdout || err).slice(-1500));
  }
  report('Smart Money phase 6', [['wire base64 fixtures replay, parser reconstructs signatures, and verified promotion stays blocked', ok6]]);
}

/* Phases 7–8: Solana flows remain behind the replay admission gate while the
 * verified consensus/index preserves base58 case and hourly native prices
 * stitch long ranges only when every bounded chunk is present. */
console.log('\n▸ probing Smart Money phases 7–8 (chain-aware consensus, hourly chunks)…');
{
  let ok78 = false;
  try {
    execFileSync(process.execPath, ['test/smart-money-phase7-8-probe.mjs'], {
      stdio: 'inherit', env: { ...process.env, SM_SOLANA_VERIFIED_PROMOTION: '0' }
    });
    ok78 = true;
  } catch (err) {
    console.log(String(err?.stderr || err?.stdout || err).slice(-1500));
  }
  report('Smart Money phases 7–8', [['chain-aware verified admission + complete hourly chunk pricing', ok78]]);
}

/*
 * QR CAMERA LIFECYCLE.
 *
 * Wiring check #32 proves the dependency array was written correctly. It
 * cannot prove the camera stays alive across a re-render — that is a runtime
 * property. This drives the real component with an instrumented getUserMedia
 * and counts opens and stops.
 */
/*
 * The bottom nav's geometry. The raised centre button must sit BETWEEN the
 * second and third tab; a refactor that moves it out of the map would leave
 * it rendering correctly at the wrong end of the row.
 */
/*
 * Multi-aggregator quoting must not be slower than single-aggregator quoting.
 * Measured, not assumed — see the probe's header.
 */
console.log('\n▸ timing the multi-aggregator quote race…');
{
  const { default: runRace } = await import('./quote-race-probe.mjs');
  report('quote race', await runRace());
}

/*
 * zkSync Era (324) + Scroll (534352) — «هیچ توکنی از این دو شبکه کار نمیده».
 * Replays the 2026-09-15 PRODUCTION evidence (LI.FI quotes with our 70 bps
 * fee echo; Kyber 404; OpenOcean Cloudflare-blocked) through the real
 * getQuote/fee-gate/classifier path, so a regression that puts «مسیری بین
 * این دو توکن وجود ندارد» back on those two chains fails CI rather than
 * reaching the user again.
 */
console.log('\n▸ proving zkSync + Scroll swap quotes via LI.FI…');
{
  const { default: runZkScr } = await import('./zkscroll-lifi-probe.mjs');
  report('zkSync/Scroll LI.FI quotes', await runZkScr());
}

/*
 * The five 2026-09 networks — Monad/Mantle/Scroll/zkSync/Robinhood — that
 * became «سواپ Mon Mint Scr Zk Hood خراب شده». Same replay approach as zkscroll
 * above but widened to ALL five chains AND the server allowlist, because the
 * regression class on those chains is a chain id missing from one of the three
 * lockstep lists (client LI.FI set, derived execution plan, server allowlist).
 * A dropped id means the LI.FI route dies with CHAIN_UNSUPPORTED and the screen
 * answered «مسیر بین این دو توکن پیدا نکردم» on chains whose liquidity is
 * fine.
 */
console.log('\n▸ proving the five-chain LI.FI swap path (client + server)…');
{
  const { default: runFive } = await import('./fivechain-swap-probe.mjs');
  report('five-network LI.FI swap path', await runFive());
}

/*
 * LI.FI's RESPONSE SHAPE — the bug the two probes above could not see.
 *
 * Both replays feed bodies that carry top-level `fee` + `integratorFees`,
 * which the real API does not return. The gate required exactly those fields,
 * so it rejected every live quote as FEE_NOT_APPLIED while the stubbed probes
 * stayed green — a test suite agreeing with the bug. This probe uses bodies
 * shaped from LI.FI's published `@lifi/types` (no top-level `fee`; the wallet
 * on `feeSplit.recipients[].walletAddress`) and pins the integrator-id ladder,
 * including the case this repo has already been through once: the portal
 * registered `fbtswap`, not `fbt-swap`.
 */
console.log('\n▸ proving LI.FI quotes are read in the shape LI.FI returns…');
{
  const { default: runShape } = await import('./lifi-response-shape-probe.mjs');
  report('LI.FI response shape', await runShape());
}

/*
 * The wallet panel. Its geometry broke twice from class-cascade conflicts, so
 * the structure is now asserted rather than assumed.
 */
/*
 * The Start screen's backdrop. Its sizing broke in a way that only shows on a
 * real viewport, so the probe asserts what jsdom CAN see: the elements exist,
 * and the twinkle is desynchronised per star.
 */
console.log('\n▸ checking the start screen backdrop…');
{
  npx(['vite', 'build', '-c', 'test/vite.splash.mjs', '--logLevel', 'error']);
  // Earlier mounted suites replace DOM globals and cache framer-motion's
  // browser detection. A fresh process tests the actual Splash, not stale
  // module state from a different jsdom document (standalone: 6/6).
  let splashOk = true;
  try {
    execFileSync(process.execPath, ['test/run-one-probe.mjs', './.out/splash/splash-probe.js'], { stdio: 'inherit' });
  } catch { splashOk = false; }
  report('start screen', [['isolated backdrop and start-button assertions', splashOk]]);
}

console.log('\n▸ checking the wallet panel…');
{
  npx(['vite', 'build', '-c', 'test/vite.wallet.mjs', '--logLevel', 'error']);
  installDom();
  const { run: runWallet } = await import('./.out/wallet/wallet-probe.js');
  const host = document.createElement('div');
  document.body.appendChild(host);
  report('wallet panel', await runWallet(host));
}

/*
 * The wallet command center (Smart Wallet 2.0) renders only after a wallet is
 * CONNECTED, which the wallet panel probe above cannot reach — it mounts the
 * page in the disconnected empty state. This drives each new component
 * directly with representative props and asserts the honest states.
 */
console.log('\n▸ checking the wallet command center components…');
{
  npx(['vite', 'build', '-c', 'test/vite.wcc.mjs', '--logLevel', 'error']);
  installDom();
  const { run: runWcc } = await import('./.out/wcc/wallet-command-center-probe.js');
  const host = document.createElement('div');
  document.body.appendChild(host);
  report('wallet command center', await runWcc(host));
}

console.log('\n▸ checking the bottom nav layout…');
{
  npx(['vite', 'build', '-c', 'test/vite.nav.mjs', '--logLevel', 'error']);
  installDom();
  const { run: runNav } = await import('./.out/nav/nav-probe.js');
  const host = document.createElement('div');
  document.body.appendChild(host);
  report('bottom nav', await runNav(host));
}

console.log('\n▸ checking the QR camera survives re-renders…');
{
  npx(['vite', 'build', '-c', 'test/vite.qr.mjs', '--logLevel', 'error']);
  installDom();
  const { run: runQr } = await import('./.out/qr/qr-camera-probe.js');
  const host = document.createElement('div');
  document.body.appendChild(host);
  report('qr camera', await runQr(host));
}

console.log('\n▸ checking lazy locale loading…');
{
  npx(['vite', 'build', '-c', 'test/vite.i18n.mjs', '--logLevel', 'error']);
  installDom();
  const { run: runI18n } = await import('./.out/i18n/i18n-probe.js');
  report('lazy locales', await runI18n());
}

/*
 * THE BUY / SELL WIZARD'S ACTION ROW IS A FLEX ROW OF `.btn`s.
 *
 * Reported (repeatedly): «قیمت در تب خرید یا فروش می‌زنه دکمه مرحله بعدی نیست
 * و وقت دکمه قبلی بزرگ‌تر میشه» — after typing an amount there is no Next
 * button, and Back grows to fill the row.
 *
 * Measured in a real browser before the fix, at 390px: Back 332px wide, Next
 * 44px — collapsed to just its chevron and then cropped by the card's
 * `overflow: hidden`. Invisible to the jsdom wizard probe, which asserts on
 * `disabled` and text content and has no layout engine at all, so both halves
 * of the complaint were structurally "fine" while being unusable on screen.
 *
 * The cause is the flexbox trap already documented for `.btn-row` in
 * index.css: `.btn { width: 100% }` becomes each item's `flex-basis: auto`,
 * so a `flex: 0 0 auto` sibling reserves the WHOLE row and refuses to shrink,
 * leaving negative free space that `flex-grow` cannot distribute.
 *
 * This asserts the shape of the rule rather than the rendering, so it runs in
 * the normal suite: neither child may keep `width:100%` as its basis, Back
 * must be allowed to shrink, and Next must grow from a zero basis.
 */
console.log('\n▸ checking the Buy / Sell wizard action row…');
{
  const { readFileSync } = await import('node:fs');
  /* Comments are stripped first: these rules are heavily commented, and an
     inline `/* … *​/` between two declarations otherwise hides the one after
     it from a regex that expects `;` then whitespace. */
  const css = readFileSync('src/styles/buy-sell.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

  /*
   * MERGE the declarations, do not take the last block wholesale.
   *
   * "Last rule wins" is only true PER PROPERTY. This returned the last block
   * that mentions `.bsw-next`, which is a `@media (prefers-reduced-motion)`
   * override carrying nothing but `transition: none` — so `flex`, `width` and
   * `min-width` all read as absent, and six checks reported the layout as
   * broken when the base rule is exactly right (`flex: 1 1 0; width: auto`).
   *
   * Declarations are merged in source order instead, later values overriding
   * earlier ones property by property, which is what a browser does for the
   * unconditional rules.
   */
  const bodyOf = (selector) => {
    const re = new RegExp(`\\${selector}\\s*(?:,[^{]*)?\\{([^}]*)\\}`, 'g');
    const merged = new Map();
    let m;
    while ((m = re.exec(css))) {
      for (const part of m[1].split(';')) {
        const idx = part.indexOf(':');
        if (idx === -1) continue;
        const prop = part.slice(0, idx).trim().toLowerCase();
        const value = part.slice(idx + 1).trim();
        if (prop) merged.set(prop, value);
      }
    }
    return [...merged.entries()].map(([k, v]) => `${k}: ${v}`).join('; ');
  };
  const decl = (body, prop) => {
    const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i').exec(body);
    return m ? m[1].trim() : null;
  };
  /* `flex: a b c` shorthand → the three longhands it sets. */
  const flexOf = (body) => {
    const raw = decl(body, 'flex');
    if (!raw) return null;
    const parts = raw.split(/\s+/);
    if (parts.length === 1) return { grow: Number(parts[0]), shrink: 1, basis: '0%' };
    if (parts.length === 2) return { grow: Number(parts[0]), shrink: Number(parts[1]), basis: '0%' };
    return { grow: Number(parts[0]), shrink: Number(parts[1]), basis: parts[2] };
  };
  /* A basis of `auto` inside a row of `.btn`s resolves to width:100%, unless
     the rule explicitly re-declares width. That is the whole bug. */
  const basisIsFullRow = (body) => {
    const f = flexOf(body);
    if (!f) return true;                       /* no flex at all → auto basis */
    if (!/auto/i.test(String(f.basis))) return false;
    return !/^auto$/i.test(String(decl(body, 'width') || ''));
  };

  const next = bodyOf('.bsw-next');
  const back = bodyOf('.bsw-back');
  const nextFlex = flexOf(next);
  const backFlex = flexOf(back);

  report('Buy / Sell wizard action row (Next is not squeezed out)', [
    ['both wizard nav buttons are styled', Boolean(next) && Boolean(back)],
    ['Next does not inherit width:100% as its flex-basis', !basisIsFullRow(next)],
    ['Back does not reserve the whole row as its flex-basis', !basisIsFullRow(back)],
    ['Next grows into the free space', Boolean(nextFlex) && nextFlex.grow >= 1],
    ['Back is allowed to shrink rather than crushing Next', Boolean(backFlex) && backFlex.shrink >= 1],
    ['Back still keeps a real tap target', /min-width:\s*\d/.test(back)],
    ['Next may wrap its label instead of collapsing to the icon', /white-space:\s*normal/.test(next)]
  ]);
}

console.log('\n▸ checking modal stacking order…');
{
  const { readFileSync } = await import('node:fs');
  const css = readFileSync('src/index.css', 'utf8');

  // Last declaration wins in CSS, so take the final value for each selector.
  const zOf = (selector) => {
    const re = new RegExp(`\\${selector}\\s*(?:,[^{]*)?\\{([^}]*)\\}`, 'g');
    let m, last = null;
    while ((m = re.exec(css))) {
      const z = /z-index:\s*(-?\d+)/.exec(m[1]);
      if (z) last = Number(z[1]);
    }
    return last;
  };

  const sheetLayer = zOf('.sheet-layer');
  const sheetBackdrop = zOf('.sheet-backdrop');
  const moreLayer = zOf('.more-layer');
  const onb = zOf('.onb-stage');
  const guide = zOf('.guide-stage');
  const welcome = zOf('.welcome-stage') ?? onb;

  const topStage = Math.max(onb ?? 0, guide ?? 0, welcome ?? 0);

  report('modal stacking', [
    ['every z-index was found', [sheetLayer, sheetBackdrop, moreLayer, onb, guide].every((v) => typeof v === 'number')],
    [`sheet backdrop (${sheetBackdrop}) is above the top stage (${topStage})`, sheetBackdrop > topStage],
    [`sheet layer (${sheetLayer}) is above the top stage (${topStage})`, sheetLayer > topStage],
    ['sheet panel sits above its own backdrop', sheetLayer > sheetBackdrop],
    [`more drawer (${moreLayer}) is above the top stage (${topStage})`, moreLayer > topStage],
    ['more drawer sits above the shared backdrop', moreLayer > sheetBackdrop]
  ]);
}

/*
 * NO STYLESHEET MAY REFERENCE A CUSTOM PROPERTY THAT IS NEVER DEFINED.
 *
 * Reported: «در صفحه تنظیمات در تم روشن برای نوتفیکیشن پروفایل جملات مخفیه
 * اما تم تاریک درسته» — in the light theme the profile notification popup's
 * text was invisible; the dark theme was fine.
 *
 * Cause: `.profile-badge-pop` painted itself with
 * `var(--bg-1, rgba(10,12,20,.97))`, and `--bg-1` is not defined ANYWHERE in
 * the project. The fallback therefore won in BOTH themes and the panel was
 * always near-black, while `--text-1` correctly flipped to near-black under
 * the light theme. Measured before the fix: title #0d1020 on #0a0c14 =
 * 1.03:1, i.e. black on black. Two more rules had the same dangling token.
 *
 * A fallback is what made this survive review: the CSS is perfectly valid,
 * the browser reports no error, and the rule looks theme-aware because it
 * mentions a variable. Only checking that the variable EXISTS catches it.
 *
 * So: every `var(--x)` used in a stylesheet must be declared by some rule in
 * that same set of stylesheets. Tokens that are set from JavaScript are
 * listed as known-dynamic.
 */
console.log('\n▸ checking themed surfaces resolve in BOTH themes…');
{
  const { readFileSync, readdirSync } = await import('node:fs');
  const files = ['src/index.css', ...readdirSync('src/styles').filter((f) => f.endsWith('.css')).map((f) => `src/styles/${f}`)];
  const all = files.map((f) => readFileSync(f, 'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');

  /* Declared anywhere in the stylesheets: `--name:` inside some rule. */
  const declared = new Set([...all.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  /* Tokens set from JS/JSX (inline style objects, setProperty) are legitimate. */
  const fromJs = new Set(
    [...readdirSync('src', { recursive: true })
      .filter((f) => /\.(jsx|js)$/.test(String(f)))
      .map((f) => { try { return readFileSync(`src/${f}`, 'utf8'); } catch { return ''; } })
      .join('\n')
      .matchAll(/['"`]?(--[\w-]+)['"`]?\s*:/g)].map((m) => m[1])
  );

  /* A surface that paints an opaque PANEL must use a token the light theme
     re-declares — otherwise the box keeps its dark-theme colour while the
     text on it flips, which is exactly how the popup went black-on-black.
     These are the tokens both `:root` and `:root[data-theme='light']` set. */
  const lightBlock = /:root\[data-theme=['"]light['"]\]\s*\{([^}]*)\}/.exec(all)?.[1] || '';
  const themedTokens = new Set([...lightBlock.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));

  /* Every rule body that belongs to the notification popup.
     `@keyframes` (and any other nested at-rule) has an extra brace level that
     desynchronises a flat rule scan and silently swallows the rules after it,
     so those blocks are removed before the scan. */
  const flat = all.replace(/@(?:keyframes|media|supports|layer)[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  /* Scan `selector { body }` pairs. The selector must NOT be anchored on the
     previous rule's `}` — a global match consumes that brace, which makes
     every second rule invisible (that is how `.profile-badge-pop` itself was
     being missed while its neighbours matched). */
  const popRules = [...flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({ sel: m[1].trim(), body: m[2] }))
    .filter((r) => r.sel.includes('profile-badge'));
  const popCss = popRules.map((r) => r.body).join(';');
  const popTokens = [...popCss.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]);
  const popDangling = [...new Set(popTokens)].filter((n) => !declared.has(n) && !fromJs.has(n));

  /* The popup's own panel fill, and the round step markers that carried the
     same dangling token, must all be theme-aware. The base `.profile-badge-pop`
     rule is the unprefixed one — a `:root[data-theme='light'] …` override is a
     different rule and must not be mistaken for it. */
  const popPanel = popRules.find((r) => r.sel === '.profile-badge-pop');
  const panelBg = /background:\s*var\(\s*(--[\w-]+)/.exec(popPanel?.body || '')?.[1] || null;
  const bsw = readFileSync('src/styles/buy-sell.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  /* Both circular markers: the wizard stepper and the order timeline. */
  const markerBg = [
    /\.bsw-stepper button > span\s*\{([^}]*)\}/,
    /\.buy-sell-timeline li > span\s*\{([^}]*)\}/
  ].map((re) => /background:\s*var\(\s*(--[\w-]+)/.exec(re.exec(bsw)?.[1] || '')?.[1]).filter(Boolean);

  report('themed surfaces (an undefined token silently keeps the dark colour)', [
    ['the stylesheets and the light-theme block were read', declared.size > 20 && themedTokens.size > 5],
    /* The exact token from the report, pinned so it cannot come back. */
    ['--bg-1 is no longer referenced anywhere', !/var\(\s*--bg-1\s*[,)]/.test(all)],
    [
      popDangling.length === 0
        ? 'every token the notification popup uses is actually declared'
        : `popup references undefined tokens: ${popDangling.join(', ')}`,
      popDangling.length === 0
    ],
    ['the popup panel is painted from a token', Boolean(panelBg)],
    [`the popup panel token (${panelBg}) is re-declared by the light theme`, themedTokens.has(panelBg)],
    ["the round step markers are painted from a token", markerBg.length >= 2],
    [
      "those marker tokens are re-declared by the light theme",
      markerBg.length >= 2 && markerBg.every((tk) => themedTokens.has(tk))
    ]
  ]);
}

/*
 * LIGHT-THEME CONTRAST.
 *
 * Real bug: the palette is neon, designed to glow against black. On a white
 * card the same colours measured 1.33-1.79:1 against their own background,
 * where WCAG AA wants 4.5:1 for text — so promo banners rendered as
 * near-invisible text on near-white. Nothing was broken structurally, which
 * is why it survived: only a colour measurement catches it.
 */
console.log('\n▸ measuring light-theme contrast…');
{
  const { readFileSync } = await import('node:fs');
  const ad = readFileSync('src/components/AdBanner.jsx', 'utf8');

  const relLum = (hex) => {
    const h = hex.replace('#', '');
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    const f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => {
    const [la, lb] = [relLum(a), relLum(b)];
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };

  // Pull every `inks: [...]` pair out of the slot table.
  const inks = [...ad.matchAll(/inks:\s*\['(#[0-9a-fA-F]{6})',\s*'(#[0-9a-fA-F]{6})'\]/g)];
  const rows = [];
  rows.push(['every slot defines a readable ink pair', inks.length === 6]);

  for (const [, a] of inks) {
    const r = ratio(a, '#ffffff');
    rows.push([`ink ${a} reaches AA on white (${r.toFixed(2)}:1)`, r >= 4.5]);
  }

  // And the neon originals must still be the ones used for the dark theme,
  // otherwise we have "fixed" light mode by dulling both.
  const hues = [...ad.matchAll(/hues:\s*\['(#[0-9a-fA-F]{6})'/g)].map((m) => m[1]);
  rows.push(['dark theme keeps the neon hues', hues.includes('#00e5ff') && hues.includes('#00ff9d')]);

  report('light-theme contrast', rows);
}

/* --------------------------- ecosystem safety --------------------------- */
{
  const { validateAgent, validateStrategy, validateIntentGraph } = await import('../server/ecosystemSchemas.js');
  report('ecosystem safety schemas', [
    ['agent with withdrawal permission is rejected', !validateAgent({ schema: 'fbt.agent.v1', id: 'x-agent', permissions: { withdrawFunds: true }, supportedChains: [], executionMode: 'manual' }).ok],
    ['agent automatic execution is rejected', !validateAgent({ schema: 'fbt.agent.v1', id: 'x-agent', permissions: { executeWithoutUser: true }, supportedChains: [], executionMode: 'manual' }).ok],
    ['strategy automatic execution is rejected', !validateStrategy({ schema: 'fbt.strategy.v1', id: 'x-strategy', policy: { maxAmountUsd: 10, maxSlippageBps: 50, allowedChains: [1] }, action: { automaticExecution: true } }).ok],
    ['strategy requires bounded policy', !validateStrategy({ schema: 'fbt.strategy.v1', id: 'x-strategy', policy: { allowedChains: [] } }).ok],
    ['cyclic intent graph is rejected', !validateIntentGraph({ schema: 'fbt.intent-graph.v1', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }] }).ok],
    ['valid graph is accepted', validateIntentGraph({ schema: 'fbt.intent-graph.v1', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] }).ok]
  ]);
  const { validateProject, createSandboxProject } = await import('../src/lib/developerProjects.js');
  const storage = { value: null, getItem() { return this.value; }, setItem(_k, v) { this.value = v; } };
  const created = createSandboxProject({ name: 'Demo', environment: 'sandbox', scopes: ['read_network'] }, storage);
  report('sandbox project boundary', [
    ['mainnet project is rejected', !validateProject({ name: 'x', environment: 'mainnet', scopes: ['read_network'] }).ok],
    ['project without scope is rejected', !validateProject({ name: 'x', environment: 'sandbox', scopes: [] }).ok],
    ['sandbox draft is local and created', created.ok && created.project.ownerRef === 'local-device'],
    ['draft has no key or signer fields', created.ok && !('apiKey' in created.project) && !('signer' in created.project)]
  ]);
  /*
   * The catalog TABS are wired to the real endpoint and stay read-only.
   * Static assertions, because the failure they guard against is a future
   * edit: an "install", "run" or "enable" button on a listing would turn a
   * self-reported directory into an execution surface, and the honesty note
   * printed next to it into a lie.
   */
  const { readFileSync: readSrc } = await import('node:fs');
  const intentOsSource = readSrc('src/pages/IntentOS.jsx', 'utf8');
  const catalogClient = readSrc('src/lib/ecosystemCatalog.js', 'utf8');
  const localeFiles = ['en', 'fa', 'ar'].map((code) => JSON.parse(readSrc(`src/i18n/locales/${code}.json`, 'utf8')));
  const catalogKeys = [
    ['agents', 'loading'], ['agents', 'errorTitle'], ['agents', 'total'], ['agents', 'unverified'],
    ['agents', 'listNote'], ['agents', 'emptyLiveBody'], ['strategies', 'loading'], ['strategies', 'maxAmount'],
    ['strategies', 'maxSlippage'], ['strategies', 'trigger'], ['strategies', 'listNote'], ['strategies', 'emptyLiveBody'],
    ['catalog', 'certified'], ['catalog', 'certifiedBy'], ['catalog', 'observed'], ['catalog', 'noReputation'],
    ['catalog', 'showEvidence'], ['catalog', 'evidenceNone'], ['catalog', 'issuedBy'], ['catalog', 'openEvidence']
  ];
  /*
   * The developer/reviewer consoles are the first screens that can CHANGE
   * registry state, so the static checks here are about what they must never
   * grow: a client-side trust decision, a write from the public catalog
   * module, or a control that runs a listing.
   */
  const consoleClient = readSrc('src/lib/developerConsole.js', 'utf8');
  const devConsole = readSrc('src/components/DeveloperConsole.jsx', 'utf8');
  const reviewerConsole = readSrc('src/components/ReviewerConsole.jsx', 'utf8');
  const session = readSrc('src/lib/telegramSession.js', 'utf8');
  report('developer + reviewer console', [
    ['the console sends the signed initData, never initDataUnsafe',
      /x-telegram-init-data/.test(session)
        /* comments explain WHY initDataUnsafe is refused; the code must not use it */
        && !/initDataUnsafe/.test(session.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, ''))],
    ['no session means no request instead of a guaranteed 401',
      /if \(!headers\) return \{ ok: false, code: 'AUTH_REQUIRED'/.test(consoleClient)],
    ['every mutation carries a fresh idempotency key', /'idempotency-key': idempotencyKey\(\)/.test(consoleClient)],
    ['the console never posts a status, permission or verification field',
      !/status:\s*'(published|submitted)'/.test(consoleClient) && !/verification:/.test(consoleClient) && !/withdrawFunds/.test(consoleClient)],
    ['lifecycle moves go through the server state machine', /moveListing\(type, row\.id/.test(devConsole)],
    ['the console has no run, execute or sign control',
      !/(execute|runListing|signListing|withdraw)\s*\(/i.test(devConsole)],
    ['a published-but-invisible listing explains itself', /blockedReason/.test(devConsole)],
    ['a refused write shows a translated operational hint under the code',
      /dev\.console\.hint\./.test(devConsole)
      && localeFiles.every((locale) => ['REGISTRY_STORE_UNAVAILABLE', 'CERTIFIER_NOT_CONFIGURED', 'CERTIFIER_NOT_AUTHORIZED', '_default']
        .every((key) => typeof locale?.dev?.console?.hint?.[key] === 'string' && locale.dev.console.hint[key].length > 0))],
    ['the reviewer console renders nothing for a non-reviewer',
      /if \(!status\.isCertifier\) return null;/.test(reviewerConsole)],
    ['the setup card appears only while no reviewer is configured',
      /if \(!status\.configured\) \{/.test(reviewerConsole)],
    ['the reviewer console requires checkable evidence', /evidenceHint/.test(reviewerConsole) && /buildEvidence/.test(reviewerConsole)],
    ['evidence is only accepted as an https link or a sha256 digest',
      /\[a-f0-9\]\{64\}/.test(consoleClient) && /sha256/.test(consoleClient)],
    ['console copy is translated in en, fa and ar',
      localeFiles.every((locale) => ['title', 'signedOut', 'refused', 'listings'].every((key) => typeof locale?.dev?.console?.[key] === 'string')
        && ['title', 'body', 'evidenceHint'].every((key) => typeof locale?.dev?.review?.[key] === 'string'))],
    ['the consoles hold no hardcoded Persian or Arabic string',
      !/[\u0600-\u06ff]/.test(devConsole) && !/[\u0600-\u06ff]/.test(reviewerConsole)]
  ]);

  report('ecosystem catalog UI', [
    ['the agents/strategies tabs fetch the real catalog', /fetchCatalog\(/.test(intentOsSource) && /TAB_CATALOG/.test(intentOsSource)],
    ['listings render through the read-only catalog section', /<CatalogSection/.test(intentOsSource)],
    ['an unavailable registry still shows the honest empty state', /state === 'unavailable'/.test(intentOsSource) && /emptyBody/.test(intentOsSource)],
    ['a live but empty registry says something different from unavailable', /emptyLiveBody/.test(intentOsSource)],
    ['no listing carries an execute, sign or install control',
      !/(onClick|onSubmit)=\{[^}]*(execute|runStrategy|signListing|install|enableAgent)/i.test(intentOsSource)],
    ['the catalog client never writes', !/method:\s*'(POST|PUT|PATCH|DELETE)'/.test(catalogClient)],
    ['the catalog client derives verified from a server-issued certification',
      /status !== 'certified'/.test(catalogClient) && /verified: Boolean\(certified\)/.test(catalogClient)],
    ['the catalog client drops an under-sampled reputation', /sampleSize < 5/.test(catalogClient)],
    ['the certified badge is rendered from the derived certification only',
      /entry\.certification/.test(intentOsSource) && /catalog\.certifiedBy/.test(intentOsSource)],
    ['an uncertified listing still renders as unverified', /\$\{ns\}\.unverified/.test(intentOsSource)],
    ['the catalog pages with the server cursor instead of inventing one',
      /cursor=\$\{encodeURIComponent\(cursor\)\}/.test(catalogClient) && /onLoadMore/.test(intentOsSource)],
    ['a failed page keeps the rows already on screen', /pageError/.test(intentOsSource)],
    ['an operator with no reviewer configured is shown the exact fix',
      /setupTitle/.test(reviewerConsole) && /status\.callerId/.test(reviewerConsole)],
    ['a badge can be checked: the card opens the certification evidence',
      /fetchCertifications/.test(intentOsSource) && /EvidenceDrawer/.test(intentOsSource)],
    ['evidence links are proved https before they are rendered',
      /httpsOnly/.test(catalogClient) && /protocol === 'https:'/.test(catalogClient)],
    ['an evidence link opens with noreferrer and noopener', /rel="noreferrer noopener"/.test(intentOsSource)],
    ['catalog copy is translated in en, fa and ar',
      localeFiles.every((locale) => catalogKeys.every(([group, key]) => typeof locale?.intentOS?.[group]?.[key] === 'string'))],
    ['the catalog page holds no hardcoded Persian or Arabic string',
      !/[\u0600-\u06ff]/.test(intentOsSource)]
  ]);
  const { validatePortfolioAgent, validateRevenueEvent, validateCertification, reputationRelationship } = await import('../server/phase2Schemas.js');
  report('phase 2/3 fail-closed schemas', [
    ['portfolio agent cannot withdraw', !validatePortfolioAgent({ schema: 'fbt.portfolio-agent.v1', allocations: [{ asset: 'ETH' }], permissions: { withdrawFunds: true }, rebalance: { maxTradeUsd: 10, maxSlippageBps: 50 } }).ok],
    ['portfolio agent requires approval mode', validatePortfolioAgent({ schema: 'fbt.portfolio-agent.v1', allocations: [{ asset: 'ETH' }], permissions: {}, rebalance: { maxTradeUsd: 10, maxSlippageBps: 50 } }).value?.rebalance.mode === 'approval_required'],
    ['revenue is unavailable without accounting', validateRevenueEvent({ schema: 'fbt.revenue-event.v1', projectId: 'p', status: 'unavailable' }).ok],
    ['active certification requires evidence array', !validateCertification({ schema: 'fbt.certification.v1', subjectId: 'a', certificationType: 'api_verified', issuer: 'fbt', issuedAt: 1, status: 'active' }).ok],
    ['small reputation samples are insufficient', reputationRelationship({ sampleSize: 2 }).status === 'insufficient_data']
  ]);
}

/* ------------------------------ FBT Financial Intelligence OS ------------------- */
/* Batches 1–7 (server/fios + /api/ai). Each probe runs as a CHILD process: the
   probe decides its own success (exit 0) and keeps its env (rate limits, the
   autonomy flag flip) away from this shared process, and the API probe's
   server/app.js boot cannot influence any other suite's module state. */
for (const [suite, file] of [
  ['FI OS core (batches 1–4)', 'fios/fios-core-probe.mjs'],
  ['FI OS autonomy (batch 5)', 'fios/fios-autonomy-probe.mjs'],
  ['FI OS council/agents/learning (batch 6)', 'fios/fios-intelligence-probe.mjs'],
  ['FI OS API over real HTTP (batch 7)', 'fios/fios-api-probe.mjs'],
  ['FI OS cross-asset intelligence (phase 211.2)', 'fios/cross-asset-probe.mjs'],
  ['FI OS Financial Intelligence Brain (phase 210)', 'intent-ai/phase210-financial-brain-probe.mjs'],
  ['FI OS Cross-Chain Route Intelligence (phase 214)', 'intent-ai/route-intelligence-probe.mjs'],
  ['FI OS Traditional Assets Decision (phase 215)', 'intent-ai/traditional-assets-probe.mjs'],
  /* Phase 217 — «اگر طلا ۵٪ اصلاح کرد و BTC بالای X بود، ۱۰٪ سرمایه را به طلا
     اختصاص بده»: RWA / stocks / forex / commodities as the SUBJECT of an
     intent. A child process, like the suites above: it owns its exit code. */
  ['FI OS Cross-Asset Conditional Allocation (phase 217)', 'intent-ai/conditional-allocation-probe.mjs'],
  ['FI OS Lending Adapters (phase 216)', 'intent-ai/lending-adapters-probe.mjs'],
  /* UPGRADE 13 — conversational depth: the pleasantry/report split in twelve
     languages, the economic brief built from real payloads only, the provider
     ladder that replaces «I don't know», and dictation that never auto-sends.
     A child process, like the suites above: it owns its exit code. */
  ['FBT Intent OS conversation depth (Upgrade 13)', 'intent-ai/upgrade13-conversation-depth-probe.mjs']
]) {
  console.log(`▸ ${suite}…`);
  try {
    execFileSync(process.execPath, [file], { stdio: 'pipe', cwd: new URL('.', import.meta.url).pathname });
    report(suite, [[`${suite} — all assertions passed`, true]]);
  } catch (err) {
    const tail = String(err?.stdout || '').split('\n').filter(Boolean).slice(-8).join('\n');
    if (tail) console.log(tail);
    report(suite, [[`${suite} FAILED (see output)`, false]]);
  }
}

/* ------------------------- Execution sources & outage fallback ------------------ */
/* Layer-1 acceptance test of the revenue rail (docs/REVENUE-RAIL-COMPLETION-FA.md):
   the per-chain executor table is true, and a KyberSwap outage still yields a
   fee-carrying quote via OpenOcean — including the dynamic-promotion path for
   a slow second opinion. Runs as a CHILD process for the same reason as the
   FI OS probes: it replaces globalThis.fetch for the duration. */
console.log('▸ Execution sources & Kyber-outage fallback…');
try {
  execFileSync(process.execPath, ['execution-sources-probe.mjs'], {
    stdio: 'pipe',
    cwd: new URL('.', import.meta.url).pathname
  });
  report('execution sources & outage fallback', [
    ['per-chain executor table + outage fallback — all assertions passed', true]
  ]);
} catch (err) {
  const tail = String(err?.stdout || '').split('\n').filter(Boolean).slice(-8).join('\n');
  if (tail) console.log(tail);
  report('execution sources & outage fallback', [
    ['execution sources & outage fallback FAILED (see output)', false]
  ]);
}

/* ------------------------- Fee mode per-chain (§2.1) --------------------- */
/* Locks down the per-chain FeeRouter map: a BSC-only deployment must never
   disable the fee-carrying aggregator path on the other 15 chains. Runs as a
   CHILD process: it spawns import-time env scenarios of its own. */
console.log('▸ Fee mode per-chain (VITE_FEE_ROUTERS)…');
try {
  execFileSync(process.execPath, ['fee-mode-perchain-probe.mjs'], {
    stdio: 'pipe',
    cwd: new URL('.', import.meta.url).pathname
  });
  report('fee mode per-chain', [
    ['per-chain fee routing — all assertions passed', true]
  ]);
} catch (err) {
  const tail = String(err?.stdout || '').split('\n').filter(Boolean).slice(-8).join('\n');
  if (tail) console.log(tail);
  report('fee mode per-chain', [
    ['fee mode per-chain FAILED (see output)', false]
  ]);
}

/* --------------------- FeeRouter status for the AI ---------------------- */
/* The AI surfaces (Intent AI tool feeRouter.status, fbt-mcp tool
   fbt_get_fee_router_status) both point at GET /api/fees/router-status.
   This probe proves the connection end to end: the honest default report,
   the live on-chain read against a stub RPC, the NOT_DEPLOYED/UNREACHABLE
   honesty paths, the real HTTP route and both AI registrations. Runs as a
   CHILD process: it spawns import-time env scenarios of its own. */
console.log('▸ FeeRouter status for the AI…');
try {
  execFileSync(process.execPath, ['fee-router-status-probe.mjs'], {
    stdio: 'pipe',
    cwd: new URL('.', import.meta.url).pathname
  });
  report('feerouter status for the AI', [
    ['FeeRouter connected for the AI — all assertions passed', true]
  ]);
} catch (err) {
  const tail = String(err?.stdout || '').split('\n').filter(Boolean).slice(-8).join('\n');
  if (tail) console.log(tail);
  report('feerouter status for the AI', [
    ['feerouter status for the AI FAILED (see output)', false]
  ]);
}

console.log(failed
  ? `\n${failed} FAILED${skipped ? ` · ${skipped} SKIPPED (not verified)` : ''}\n`
  : skipped
    ? `\nAll runnable suites passed; ${skipped} suite(s) SKIPPED (not verified).\n`
    : '\nAll suites passed.\n');
process.exit(failed ? 1 : 0);
