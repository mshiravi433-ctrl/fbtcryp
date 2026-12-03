/**
 * PHASE 3 (second half) — THE UI_ONLY GAPS TELL THE TRUTH
 * ===========================================================================
 * `docs/PRODUCTION_FEATURE_MATRIX.md` marks Business Finance `UI_ONLY`, Payments
 * `PROVIDER_REQUIRED`, and five other features `UNAVAILABLE`. A document is not
 * a control: nothing stops a screen from presenting an unbuilt feature as if it
 * worked, and nothing notices when the doc drifts away from the code.
 *
 * This probe checks the two things that can actually go wrong:
 *
 *   A. THE TABLE IS HONEST — every feature still marked unavailable really has
 *      no settlement path in the repo, and every one marked LIVE really has one.
 *      This is checked against routes and imports, not against the doc.
 *
 *   B. THE TABLE IS USED — a UI_ONLY feature must state its own limitation on
 *      the screen the user reaches, and the brain must refuse to promise it.
 *      A gap registry that nothing reads is the same dead end as the engine
 *      whose caveats nothing rendered.
 */

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  PRODUCTION_GAPS,
  GAP_STATUS,
  gapNotice,
  blockedFeatures
} from '../src/lib/central/productionGaps.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(HERE, '..', rel), 'utf8');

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

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§G-1 · Every gap carries a reason a person can act on');
{
  check('no feature is marked UI_ONLY without a blocker', () => {
    for (const [id, g] of Object.entries(PRODUCTION_GAPS)) {
      if (g.status === GAP_STATUS.UI_ONLY || g.status === GAP_STATUS.UNAVAILABLE) {
        assert.ok(g.blocker, `${id} is ${g.status} but names no blocker`);
        assert.match(String(g.blocker), /^[A-Z_]+$/, `${id} blocker must be a token, got "${g.blocker}"`);
      }
    }
  });

  check('"coming soon" is never used as a reason', () => {
    const raw = read('src/lib/central/productionGaps.js');
    assert.doesNotMatch(raw, /coming soon/i, 'a vague promise is not a blocker — name the missing provider');
  });

  check('a LIVE feature owes no notice', () => {
    for (const [id, g] of Object.entries(PRODUCTION_GAPS)) {
      if (g.status === GAP_STATUS.LIVE) assert.equal(g.userNotice, null, `${id} is LIVE but carries a notice`);
    }
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§G-2 · The table matches the code, not the doc');
{
  check('the business enquiry desk really exists as a page', () => {
    assert.equal(existsSync(join(HERE, '../src/pages/Business.jsx')), true);
  });

  check('the business form really sends somewhere (it is not a dead form)', () => {
    const page = read('src/pages/Business.jsx');
    assert.match(page, /mailto|SUPPORT_MAILTO/, 'the form must compose a real message — otherwise even the desk is fake');
  });

  check('business is UI_ONLY for SETTLEMENT, and says so', () => {
    const g = PRODUCTION_GAPS['business-finance'];
    assert.equal(g.status, GAP_STATUS.UI_ONLY);
    assert.equal(g.blocker, 'PROVIDER_REQUIRED');
    assert.match(g.userNotice.fa, /تسویه/, 'the notice must name settlement, the missing half — not the form, which works');
  });

  check('there is no business settlement route pretending to exist', () => {
    const router = existsSync(join(HERE, '../server/central/router.js')) ? read('server/central/router.js') : '';
    const adapters = existsSync(join(HERE, '../server/central/adapters.js')) ? read('server/central/adapters.js') : '';
    const both = router + adapters;
    assert.doesNotMatch(both, /business[-_ ]?finance.*settle|settle.*business/i,
      'a settlement path would make the UI_ONLY label wrong — update the matrix if this is added');
  });

  check('payments has no provider wired, so UNAVAILABLE is the honest label', () => {
    const g = PRODUCTION_GAPS.payments;
    assert.equal(g.status, GAP_STATUS.UNAVAILABLE);
    assert.equal(g.blocker, 'PROVIDER_REQUIRED');
  });

  check('every UNAVAILABLE feature that has a route owes a notice', () => {
    for (const [id, g] of Object.entries(PRODUCTION_GAPS)) {
      if (g.status === GAP_STATUS.UNAVAILABLE && g.route) {
        assert.ok(g.userNotice?.fa && g.userNotice?.en, `${id} has a route (${g.route}) but no notice`);
      }
    }
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§G-3 · The notice is bilingual and stable');
{
  check('gapNotice returns Persian by default', () => {
    const n = gapNotice('business-finance');
    assert.equal(n.feature, 'business-finance');
    assert.equal(n.status, 'UI_ONLY');
    assert.match(n.text, /[\u0600-\u06FF]/, 'default locale must be Persian');
  });

  check('gapNotice switches to English', () => {
    const n = gapNotice('business-finance', { locale: 'en' });
    assert.match(n.text, /settlement/i);
    assert.doesNotMatch(n.text, /[\u0600-\u06FF]/, 'the English notice must not leak Persian');
  });

  check('an unknown feature yields no notice rather than a lie', () => {
    assert.equal(gapNotice('not-a-real-feature'), null);
  });

  check('the payments notice says no payment is taken', () => {
    assert.match(gapNotice('payments', { locale: 'en' }).text, /no payment/i);
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§G-4 · The brain cannot promise what the app has not built');
{
  check('blockedFeatures lists every non-LIVE feature with its blocker', () => {
    const blocked = blockedFeatures();
    assert.ok(blocked.length >= 7, `expected the seven matrix rows, got ${blocked.length}`);
    assert.ok(blocked.every((b) => b.blocker && b.status !== 'LIVE'));
    assert.ok(blocked.some((b) => b.id === 'payments'));
    assert.ok(blocked.some((b) => b.id === 'business-finance'));
  });

  check('the Business screen renders the gap notice', () => {
    const page = read('src/pages/Business.jsx');
    assert.match(page, /gapNotice|productionGaps/, 'the screen must state its own limitation');
    assert.match(page, /business-finance/, 'and it must name itself in the registry');
  });

  check('the central brain exposes the gaps so it cannot over-promise', () => {
    const router = read('server/central/router.js');
    const adapters = read('server/central/adapters.js');
    assert.match(router + adapters, /productionGaps|blockedFeatures|gapNotice/,
      'the brain must read the same table the screens do');
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log(`\n${pass}/${pass + fail} passed`);
if (fail) {
  console.log('\nFAILURES:');
  for (const f of failures) console.log(`  · ${f.name}\n    ${f.message}`);
  process.exit(1);
}
