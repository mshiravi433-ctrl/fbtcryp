#!/usr/bin/env node
/**
 * THE 41 PHASES THAT REACHED NO REASONING — now reached, from their own rows.
 *
 * `/api/ai/status` used to name 41 imported-by-a-backend-module phases that
 * reached no reasoning module. The cheap way to close that list is to import
 * `dataRead.js` into 41 files and call it a day, which produces a list that is
 * empty and a product that is unchanged. The other cheap way is a hard-coded
 * sentence: it reads as understanding until someone looks.
 *
 * What was actually done, and what this probe locks:
 *
 *   · the six modules the 41 phases hang off each READ their own rows — the
 *     plane inputs that were supplied, the stage-3 digests that came back, the
 *     fields the strategy frame holds, the owner's OS state, the lending
 *     adapters this deployment ships;
 *   · the reading is RECOMPUTED per call, so changing an input changes the
 *     verdict and the sentence, and this probe changes the input and checks
 *     that both move;
 *   · "proven" and "ready" are not interchangeable: a supplied input is
 *     readability, and the sentence must say so in the reader's language;
 *   · no adapter ever confers authority: `launchAllowed`/`live`/`operational`
 *     stay false, because a passed check is not a licence to go live;
 *   · an empty row set is `unmeasured` or `needs-input`, never "no gaps".
 *
 * Run: node test/phase-readings-wiring.test.mjs
 */
import { classifyPhaseCheck, readPhaseChecks } from '../server/ai/dataRead.js';
import { runLaterPhaseProbe } from '../server/intentLaterPhaseProbe.js';
import { readUpgrade8State } from '../server/intentOsUpgrade8.js';
import { readLendingAdapters } from '../server/fios/router.js';
import { collectPlaneInputs } from '../server/intentRuntimePlaneInputs.js';
import { runStage3Digest } from '../server/intentStage3Probe.js';
import { buildStrategyFrame } from '../server/aiStrategyFrame.js';
import { AI_COVERAGE as coverage } from '../server/ai/coverageSnapshot.js';

let pass = 0;
const fails = [];
const t = (name, ok) => { if (ok) pass += 1; else fails.push(name); };

const noAuthority = (reading) => {
  const a = reading?.authority || {};
  return a.launchAllowed === false && a.live === false && a.operational === false;
};

/* ---------------------------------------------------------------- semantics */
{
  const checks = [{ id: 'a', ok: true }, { id: 'b', ok: true }];
  const proven = readPhaseChecks({ source: 'x', checks, locale: 'en' });
  const ready = readPhaseChecks({ source: 'x', checks, locale: 'en', semantics: 'ready' });
  t('a passing check defaults to "proven"', proven.semantics === 'proven'
    && /proven/i.test(proven.summary));
  t('the same check can be read as "ready", and says so', ready.semantics === 'ready'
    && /readiness/i.test(ready.summary));
  t('ready and proven do not print the same sentence', proven.summary !== ready.summary);
  t('ready keeps the not-live caveat', /live/i.test(ready.caveat));

  for (const locale of ['fa', 'ar', 'en']) {
    const r = readPhaseChecks({ source: 'x', checks, locale, semantics: 'ready' });
    t(`${locale}: a ready reading has a summary`, typeof r.summary === 'string' && r.summary.length > 10);
    t(`${locale}: a ready reading has a falsifier`, Array.isArray(r.falsifiers) && r.falsifiers.length === 1);
    t(`${locale}: a ready reading carries no authority`, noAuthority(r));
  }
  /* Native digits only: a Persian sentence that prints "29" is a half-translation. */
  const ids = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta'];
  const fa = readPhaseChecks({ source: 'x', checks: checks.concat(ids.map((id) => ({ id, ok: false, input: true }))), locale: 'fa' });
  t('fa counts print native digits', /[۰-۹]/.test(fa.summary) && !/\d/.test(fa.summary));
}

/* ------------------------------------------------------------ one bucket each */
{
  /* The defect this locks: a check that was `ok` AND a third party's fact fell
     in no bucket, so the parts of the reading did not add up to its total. */
  t('an ok third-party check is third-party, not proven',
    classifyPhaseCheck({ ok: true, thirdParty: true }) === 'third-party');
  t('an ok check is proven', classifyPhaseCheck({ ok: true }) === 'proven');
  t('a missing user input is a wait, not a blocker',
    classifyPhaseCheck({ ok: false, input: true }) === 'needs-input');
  t('our own break is blocked', classifyPhaseCheck({ ok: false }) === 'blocked');

  const probe = await runLaterPhaseProbe({ locale: 'en' });
  const digits = (v) => Number(String(v).replace(/[^0-9۰-۹]/g, '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))));
  const c = probe.reading.counts;
  t('the reading adds up: proven + blocked + third-party + needs-input + unverifiable = total',
    digits(c.proven) + digits(c.blocked) + digits(c.thirdParty) + digits(c.missingInput)
      + digits(c.unverifiable || '0') === digits(c.total));
  const bandTotals = Object.values(probe.reading.bands)
    .reduce((acc, b) => ({ total: acc.total + b.total, proven: acc.proven + b.proven,
      thirdParty: acc.thirdParty + b.thirdParty, blocked: acc.blocked + b.blocked }),
    { total: 0, proven: 0, thirdParty: 0, blocked: 0 });
  const bandNeeds = Object.values(probe.reading.bands).reduce((n, b) => n + (b.needsInput || 0), 0);
  t('the bands agree with the counts', bandTotals.total === digits(c.total)
    && bandTotals.proven === digits(c.proven)
    && bandTotals.thirdParty === digits(c.thirdParty)
    && bandTotals.blocked === digits(c.blocked)
    && bandNeeds === digits(c.missingInput));
  t('the later-phase probe still grants no launch', probe.reading.authority.launchAllowed === false);
  /* 36 checks are not 100 phases. The reading has to SAY how much of the board
     it sees, or a reader will assume the rest is covered. */
  const cov = probe.reading.coverage;
  t('the reading reports how many registered phases it sees',
    cov && cov.examinedPhases > 0 && cov.registeredPhases >= cov.examinedPhases);
  t('measured + surveyed + unexamined accounts for every registered phase',
    cov.examinedPhases + (cov.structuralPhases || 0) + cov.unexaminedPhases === cov.registeredPhases);
  t('the gap is a falsifier line, not an inference',
    probe.reading.falsifiers.some((f) => /agent-marketplace-trust|فاز|phase/i.test(f)));
  t('the verdict falsifier is still there alongside it', probe.reading.falsifiers.length >= 2);
}

/* ------------------------------------------------------------- plane inputs */
{
  const off = collectPlaneInputs({ mode: 'off' });
  t('a plane set that is off is unmeasured, not healthy', off.reading.verdict === 'unmeasured');
  t('an unmeasured plane set says so instead of going quiet',
    typeof off.reading.summary === 'string' && /اندازه‌گیری‌نشده/.test(off.reading.summary));
  t('an unmeasured plane set grants no authority', noAuthority(off.reading));

  const selfAttested = collectPlaneInputs({ mode: 'sandbox' });
  t('supplied planes are not reported as blocked', selfAttested.reading.verdict !== 'blocked');
  t('supplied planes count as ready', selfAttested.reading.semantics === 'ready');
  const totalDigits = String(selfAttested.reading.counts.total).replace(/[^0-9۰-۹]/g, '');
  t('the plane count is not zero when planes are supplied', totalDigits !== '' && totalDigits !== '۰');
  t('a plane reading confers no authority', noAuthority(selfAttested.reading));
}

/* -------------------------------------------------------------- stage 3 digest */
{
  const digest = await runStage3Digest({ locale: 'en' });
  t('the stage-3 digest carries a reading', Boolean(digest.reading));
  t('stage-3 work by third parties is not called our proof', digest.reading.verdict === 'third-party');
  t('stage-3 readings confer no authority', noAuthority(digest.reading));
  t('the stage-3 reading names what it cannot prove',
    Number(String(digest.reading.counts.thirdParty).replace(/[^0-9۰-۹]/g, '').replace(/[۰-۹]/g,
      (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))) > 0);
}

/* ------------------------------------------------------------ strategy frame */
{
  const empty = buildStrategyFrame({ context: {}, message: 'go' });
  t('an empty strategy context asks for inputs instead of failing',
    empty.reading.verdict === 'needs-input');
  t('the missing inputs are named', /capital/.test(empty.reading.summary));
  t('a needs-input reading is not a blocker', empty.reading.counts.blocked === '۰'
    || Number(empty.reading.counts.blocked) === 0);

  const full = buildStrategyFrame({
    context: { capital: 1000, risk: 'low', horizonDays: 7, goal: 'grow' },
    message: 'go'
  });
  t('a populated strategy context is read, not assumed', full.reading.verdict !== 'unmeasured');
  t('the strategy frame reading is readiness, not proof', full.reading.semantics === 'ready');
  t('a strategy reading confers no authority', noAuthority(full.reading));
}

/* ------------------------------------------------------------------ os state */
{
  const empty = readUpgrade8State({});
  t('a fresh OS record asks for input instead of reading as broken',
    empty.verdict === 'needs-input');
  t('an empty record does not claim to be ready', empty.counts.proven !== empty.counts.total);

  const running = readUpgrade8State({
    conversations: { a: 1 }, intents: { a: 1 }, goals: { a: 1 }, tasks: { a: 1 }, questions: {}
  });
  t('a running OS record reads as ready', running.verdict === 'proven' && running.semantics === 'ready');
  t('and still says readiness is not proof', /آماده/.test(running.summary)
    && !/اثبات شد؛ هیچ/.test(running.summary));

  const stalled = readUpgrade8State({
    conversations: { a: 1 }, intents: { a: 1 }, goals: { a: 1 }, tasks: {}, questions: {}
  });
  t('goals with no task are a gap the raw state cannot see', stalled.verdict === 'needs-input'
    && /tasks/.test(stalled.summary));
}

/* ------------------------------------------------------------------- lending */
{
  const two = readLendingAdapters([{ protocol: 'aave-v3' }, { protocol: 'morpho' }]);
  t('shipped adapters read as ready', two.verdict === 'proven' && two.counts.total === two.counts.proven + '');
  t('a nameless adapter is not counted as ready',
    readLendingAdapters([{ protocol: 'aave-v3' }, {}]).verdict === 'partial');
  t('no adapters is unmeasured, not "no lending gaps"', readLendingAdapters([]).verdict === 'unmeasured');
}

/* ------------------------------------------------- the backlog, from the snapshot */
{
  t('no backend phase is left without a reasoning path',
    Array.isArray(coverage.backendWithoutReasoning) && coverage.backendWithoutReasoning.length === 0);
  t('every backend phase that is live also reaches reasoning',
    coverage.counts.reachingReasoning >= coverage.counts.onBackendPath);
  t('the snapshot still publishes a measurement date', Boolean(coverage.measuredAt));
}

/* ---------------------------------------------------------------------- out */
for (const f of fails) console.log(`  ✗ ${f}`);
console.log(`phase readings wired to their rows: ${pass}/${pass + fails.length} assertions passed`);
if (fails.length) process.exitCode = 1;
