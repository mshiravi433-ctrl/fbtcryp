/**
 * PHASE 3 (second half) — THE P&L CAVEATS REACH A SCREEN
 * ===========================================================================
 * Phase 3's first half fixed the arithmetic and taught the engine to say what
 * it does not know: `incomplete`, `oversold[]`, `realizedTotal: null` when a
 * sale had no price. None of that reached a user, because the only P&L surface
 * (`WalletPnl`) is fed by `buildIntelligence()` — a DIFFERENT, simpler path
 * that never touches the Phase-3 engine. So the engine was right and the screen
 * was still confidently wrong.
 *
 * This probe tests the middle layer that closes that gap:
 * `src/lib/wallet-engine/pnlDisclosure.js`, plus its attachment to
 * `analyzePortfolio()` and the two surfaces that render it.
 *
 * ─── WHAT IS ACTUALLY ASSERTED ──────────────────────────────────────────────
 * Not "a function returns an object". The claims that matter are:
 *
 *   1. A CAVEAT IS NEVER INVENTED. A fully-priced portfolio must come back
 *      `complete: true` with NO notes — otherwise the disclosure becomes noise
 *      and users learn to ignore it, which is how a real warning gets missed.
 *
 *   2. A MISSING NUMBER IS NEVER PRINTED AS ZERO. `realizedFigure()` must
 *      refuse to show a value when a sale had no price. This is the exact bug
 *      D1/D2 described, one layer up.
 *
 *   3. SEVERITY IS HONEST. An oversell outranks an unpriced holding: both cost
 *      trust, but only one means the books do not balance.
 *
 *   4. THE SURFACES READ IT. A pure module nobody renders is the same dead end
 *      as an engine nobody reads. The last section greps the two components for
 *      the disclosure, because a passing unit test on an unrendered module
 *      proves nothing about what the user sees.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  describePnlDisclosure,
  realizedFigure,
  DISCLOSURE_SEVERITY,
  PNL_DISCLOSURE_SCHEMA
} from '../src/lib/wallet-engine/pnlDisclosure.js';
import { analyzePortfolio } from '../src/lib/wallet-engine/portfolioEngine.js';
import { applyTrade, computePnl, makeLot } from '../src/lib/wallet-engine/costBasisEngine.js';

const HERE = dirname(fileURLToPath(import.meta.url));

let pass = 0;
let fail = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    pass += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    fail += 1;
    failures.push({ name, message: err.message });
    console.log(`  ✗ ${name}`);
    console.log(`      ${String(err.message).split('\n')[0].slice(0, 220)}`);
  }
}

const buy = (lots, asset, amount, priceUsd, feeUsd = 0) => applyTrade(lots, { kind: 'BUY', asset, amount, priceUsd, feeUsd });
const sell = (lots, asset, amount, priceUsd, feeUsd = 0) => applyTrade(lots, { kind: 'SELL', asset, amount, priceUsd, feeUsd });

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§D-1 · A clean portfolio is silently clean');
{
  const clean = computePnl(
    [makeLot({ asset: 'BTC', amount: 1, priceUsd: 100, ts: 1 })],
    { BTC: 150 },
    []
  );
  const d = describePnlDisclosure(clean);

  check('a fully-priced portfolio is complete', () => {
    assert.equal(d.complete, true, `expected complete, got notes: ${JSON.stringify(d.notes)}`);
    assert.equal(d.severity, DISCLOSURE_SEVERITY.NONE);
    assert.equal(d.notes.length, 0);
  });

  check('a complete result has NO headline sentence', () => {
    assert.equal(d.headline, null, 'silence is the correct disclosure for a backed number');
  });

  check('realized is known and shown', () => {
    const f = realizedFigure(clean);
    assert.equal(f.show, true);
    assert.equal(f.value, 0, 'zero realized on no sales is a real zero, not an unknown');
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§D-2 · A missing sale price is never printed as zero');
{
  const b = buy([], 'BTC', 1, 100);
  /* An unpriced sale: `priceUsd: null` is what an imported/failed-fill row looks
     like. The engine records it and refuses to total. */
  const s = applyTrade(b.lots, { kind: 'SELL', asset: 'BTC', amount: 1, priceUsd: null });
  const pnl = computePnl(s.lots, {}, [s.event]);
  const d = describePnlDisclosure(pnl);

  check('the engine itself flagged the result incomplete', () => {
    assert.equal(pnl.incomplete, true, 'precondition: the engine must know this is incomplete');
  });

  check('realizedTotal is null, not 0', () => {
    assert.equal(pnl.realizedTotal, null);
  });

  check('the disclosure names the unpriced sale exactly once', () => {
    assert.equal(d.counts.unpricedSales, 1);
    assert.equal(d.missing.includes('UNPRICED_SALE'), true);
    assert.equal(d.complete, false);
  });

  check('realizedFigure REFUSES to render a value', () => {
    const f = realizedFigure(pnl);
    assert.equal(f.show, false, 'a screen must not print a realized total it cannot back');
    assert.equal(f.value, null);
    assert.equal(f.reason, 'UNPRICED_SALE');
  });

  check('the Persian headline says «نامشخص» rather than a number', () => {
    assert.match(d.headline, /نامشخص/);
    assert.doesNotMatch(d.headline, /\d+\s*دلار/, 'no dollar figure may appear in the unpriced-sale note');
  });

  check('the English reading says "unknown", not "zero"', () => {
    const en = describePnlDisclosure(pnl, { locale: 'en' });
    assert.match(en.headline, /unknown/i);
    assert.match(en.headline, /not zero/i);
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§D-3 · An oversell is an INTEGRITY problem, not a rounding note');
{
  const b = buy([], 'SOL', 1, 100);
  const s = applyTrade(b.lots, { kind: 'SELL', asset: 'SOL', amount: 5, priceUsd: 200 });
  const pnl = computePnl(s.lots, {}, [s.event]);
  const d = describePnlDisclosure(pnl);

  check('the engine recorded the shortfall', () => {
    assert.equal(pnl.oversold.length, 1);
    assert.equal(pnl.oversold[0].asset, 'SOL');
  });

  check('severity is INTEGRITY', () => {
    assert.equal(d.severity, DISCLOSURE_SEVERITY.INTEGRITY);
  });

  check('the note names the asset', () => {
    assert.deepEqual(d.notes.find((n) => n.code === 'OVERSOLD').assets, ['SOL']);
    assert.equal(d.missing.includes('OVERSOLD'), true);
  });

  check('realized profit was NOT inflated by the oversold units', () => {
    /* D4: selling 5 while holding 1 must not compute proceeds on 5. 1 unit at
       200 with cost 100 is +100; the old engine said +900. */
    assert.equal(pnl.realizedTotal, 100);
    assert.equal(realizedFigure(pnl).show, true, 'a known number must still show — the caveat is separate');
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§D-4 · Severity ranks the facts, not the count');
{
  const withBoth = describePnlDisclosure({
    positions: [{ unrealizedPnl: null }],
    oversold: [{ asset: 'BTC', amount: 2 }],
    incomplete: true
  });
  check('an oversell outranks a missing cost basis', () => {
    assert.equal(withBoth.severity, DISCLOSURE_SEVERITY.INTEGRITY);
    assert.equal(withBoth.notes.length, 2, 'both must still be listed — ranking is not filtering');
  });

  const partial = describePnlDisclosure({ positions: [{ unrealizedPnl: null }] });
  check('a missing cost basis alone is PARTIAL', () => {
    assert.equal(partial.severity, DISCLOSURE_SEVERITY.PARTIAL);
    assert.equal(partial.complete, false);
  });

  check('caller-supplied unvalued holdings are disclosed', () => {
    const d = describePnlDisclosure({}, { unvaluedHoldings: 3 });
    assert.equal(d.counts.unvaluedHoldings, 3);
    assert.equal(d.missing.includes('UNPRICED_HOLDING'), true);
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§D-5 · The engine’s result carries its own caveats');
{
  check('analyzePortfolio attaches a disclosure', () => {
    const r = analyzePortfolio([makeLot({ asset: 'BTC', amount: 1, priceUsd: 100 })], { BTC: 150 }, []);
    assert.ok(r.disclosure, 'the result must carry the disclosure so a caller cannot forget it');
    assert.equal(r.disclosure.schema, PNL_DISCLOSURE_SCHEMA);
    assert.equal(r.disclosure.complete, true);
  });

  check('an incomplete engine result yields an incomplete disclosure', () => {
    const b = buy([], 'ETH', 2, 50);
    const s = applyTrade(b.lots, { kind: 'SELL', asset: 'ETH', amount: 1, priceUsd: null });
    const r = analyzePortfolio(s.lots, {}, [s.event]);
    assert.equal(r.incomplete, true);
    assert.equal(r.disclosure.complete, false);
    assert.equal(r.disclosure.counts.unpricedSales, 1);
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§D-6 · The surfaces actually read it');
{
  /*
   * A pure module that nothing renders is the same dead end as an engine that
   * nothing reads — that is precisely how Phase 3's first half stopped being
   * visible. These assertions are structural on purpose: they fail if someone
   * removes the wiring, which a unit test on the module alone would not catch.
   */
  const card = readFileSync(join(HERE, '../src/components/WalletPnl.jsx'), 'utf8');
  check('WalletPnl imports the disclosure and renders its notes', () => {
    assert.match(card, /describePnlDisclosure|realizedFigure/, 'the card must consult the disclosure');
    assert.match(card, /oversold|notes/i, 'the card must render the notes, not just import them');
  });

  check('WalletPnl refuses to print an unrealized total it cannot back', () => {
    assert.match(card, /canShowUnrealized|hasAnyCost|—/, 'the existing "no fake zeros" behaviour must survive');
  });

  const chat = readFileSync(join(HERE, '../server/central/adapters.js'), 'utf8');
  check('the brain adapter carries P&L caveats into its answer', () => {
    assert.match(chat, /disclosure|oversold|incomplete/, 'the central brain must not drop the caveats either');
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log(`\n${pass}/${pass + fail} passed`);
if (fail) {
  console.log('\nFAILURES:');
  for (const f of failures) console.log(`  · ${f.name}\n    ${f.message}`);
  process.exit(1);
}
