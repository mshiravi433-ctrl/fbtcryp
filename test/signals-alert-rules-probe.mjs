/**
 * SIGNAL ALERTS — the rules that decide whether a rule is worth arming
 * ------------------------------------------------------------------------
 * The alert sheet used to accept anything typed into it and then say nothing.
 * Three consequences, none of them visible in a screenshot:
 *
 *   1. «price above 0» — an empty field became `Number('') || 0`, every price
 *      is above zero, so the rule was true the instant it was saved. The first
 *      notification arrived before the sheet closed.
 *   2. A 250% confidence rule can never fire, and nothing said so.
 *   3. The list had no ceiling, so it grew until localStorage refused the
 *      write — and `write()` swallows that failure on purpose, so the last
 *      rule silently did not exist.
 *
 * This probe measures the validator that replaced the three half-checks:
 * every refusal code, the ceiling, the duplicate rule, and the one case that
 * needs a live reading — a rule that is ALREADY TRUE. It also pins the two
 * things a pure function cannot prove on its own: that every refusal code has
 * a real sentence in every shipped locale (not a raw key), and that the page
 * actually renders that sentence and hands the sheet a reading to compare
 * against.
 *
 * Pure Node — no DOM, no network, no bundler.
 */
import { readFileSync } from 'node:fs';
import {
  ALERT_ERRORS, ALERT_MAX_ACTIVE, ALERT_KIND_IDS, ALERT_RULE_SCHEMA,
  validateAlertDraft, alertFiresNow, alertMetric, alertDistance, alertLifeless, parseAlertValue, alertErrorKey
} from '../src/lib/signalAlertRules.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const LOCALES = ['en', 'fa', 'ar'];
const locale = Object.fromEntries(LOCALES.map((l) => [l, JSON.parse(read(`src/i18n/locales/${l}.json`))]));
const at = (obj, dotted) => dotted.split('.').reduce((o, k) => o?.[k], obj);

const draft = (over = {}) => ({ kind: 'price', condition: 'above', value: '70000', ...over });
const codeOf = (over) => {
  const v = validateAlertDraft(draft(over));
  return v.ok ? 'ok' : v.code;
};

/** `n` active rules for one symbol — enough to reach the ceiling. */
const rules = (n, over = {}) => Array.from({ length: n }, (_, i) => ({
  id: `r${i}`, symbol: 'BTC', kind: 'price', condition: 'above', value: 10_000 + i, active: true, ...over
}));

export default function run() {
  const rows = [];
  const t = (name, ok) => rows.push([name, Boolean(ok)]);

  t('the schema is named so a stored rule can be recognised later',
    ALERT_RULE_SCHEMA === 'fbt.signal-alert-rules.v1');
  t('the page and the validator agree on which kinds exist',
    ALERT_KIND_IDS.length === 6 && ALERT_KINDS_INCLUDE_STORE);

  /* ── shape refusals ──────────────────────────────────────────────────── */
  t('an unknown kind is refused, not coerced to price', codeOf({ kind: 'mysteryKind' }) === ALERT_ERRORS.KIND_UNKNOWN);
  t('an unknown condition is refused', codeOf({ condition: 'around' }) === ALERT_ERRORS.CONDITION_UNKNOWN);
  t('an empty field asks for a value — it never becomes «above 0»',
    codeOf({ value: '' }) === ALERT_ERRORS.VALUE_REQUIRED
    && codeOf({ value: '   ' }) === ALERT_ERRORS.VALUE_REQUIRED
    && codeOf({ value: 'abc' }) === ALERT_ERRORS.VALUE_REQUIRED
    && codeOf({ value: undefined }) === ALERT_ERRORS.VALUE_REQUIRED);
  t('the value parser accepts a grouped number and rejects prose',
    parseAlertValue('65,000') === 65_000 && parseAlertValue(' 75000 ') === 75_000
    && Number.isNaN(parseAlertValue('6 5')) && Number.isNaN(parseAlertValue(''))
    && Number.isNaN(parseAlertValue('..')));

  /* ── range refusals ──────────────────────────────────────────────────── */
  t('a price of zero or less is refused as a price',
    codeOf({ value: '0' }) === ALERT_ERRORS.PRICE_NOT_POSITIVE
    && codeOf({ value: '-5' }) === ALERT_ERRORS.PRICE_NOT_POSITIVE);
  t('a percentage above 100 or below 0 is refused (it could never fire)',
    codeOf({ kind: 'confidence', value: '250' }) === ALERT_ERRORS.PERCENT_OUT_OF_RANGE
    && codeOf({ kind: 'volume', value: '101' }) === ALERT_ERRORS.PERCENT_OUT_OF_RANGE
    && codeOf({ kind: 'riskChange', value: '-1' }) === ALERT_ERRORS.PERCENT_OUT_OF_RANGE);
  t('a flow threshold cannot be negative',
    codeOf({ kind: 'whale', value: '-3' }) === ALERT_ERRORS.NEGATIVE_NOT_ALLOWED
    && codeOf({ kind: 'smartMoney', value: '-1' }) === ALERT_ERRORS.NEGATIVE_NOT_ALLOWED);
  t('a valid draft passes and carries the number it parsed',
    (() => { const v = validateAlertDraft(draft({ value: '75,000' })); return v.ok && v.value === 75_000; })());

  /* ── duplicates and the ceiling ──────────────────────────────────────── */
  t('the same rule for the same asset is a duplicate',
    codeOf({ existing: [{ id: 'x', symbol: 'btc', kind: 'price', condition: 'above', value: 70_000, active: true }], symbol: 'BTC' })
      === ALERT_ERRORS.DUPLICATE);
  t('the same rule for a DIFFERENT asset is allowed',
    codeOf({ existing: [{ id: 'x', symbol: 'ETH', kind: 'price', condition: 'above', value: 70_000, active: true }], symbol: 'BTC' }) === 'ok');
  t(`the list is capped at ${ALERT_MAX_ACTIVE} active rules — the point where a write still lands`,
    codeOf({ existing: rules(ALERT_MAX_ACTIVE), symbol: 'BTC' }) === ALERT_ERRORS.TOO_MANY
    && codeOf({ existing: rules(ALERT_MAX_ACTIVE - 1), symbol: 'BTC' }) === 'ok');
  t('rules the user switched off do not count against the cap',
    codeOf({ existing: rules(ALERT_MAX_ACTIVE, { active: false }), symbol: 'BTC' }) === 'ok');
  t('a shapeless stored row cannot block a new rule',
    codeOf({ existing: [{}, null, { id: 'y' }], symbol: 'BTC' }) === 'ok');

  /* ── the reading: only a REAL number can make a rule "already true" ──── */
  t('a rule above the current price is not already true',
    codeOf({ value: '70000', current: { price: 65_000 } }) === 'ok');
  t('a rule that today’s reading already satisfies is refused',
    codeOf({ value: '1000', current: { price: 65_000 } }) === ALERT_ERRORS.ALREADY_TRUE
    && codeOf({ kind: 'confidence', condition: 'above', value: '90', current: { confidence: 91 } }) === ALERT_ERRORS.ALREADY_TRUE);
  /*
   * The important half. Without a reading the question cannot be asked, and
   * "cannot ask" must never be answered as "already true" — that would refuse
   * every rule on a page whose market fetch failed, which is exactly when a
   * user arms one.
   */
  t('no reading means the question is not asked — never read as already true',
    codeOf({ value: '1000', current: null }) === 'ok'
    && codeOf({ value: '1000', current: {} }) === 'ok'
    && codeOf({ value: '1000', current: { price: null } }) === 'ok'
    && codeOf({ value: '1000', current: { price: 'n/a' } }) === 'ok');
  t('a numeric string from the API is still a reading',
    codeOf({ value: '1000', current: { price: '65000' } }) === ALERT_ERRORS.ALREADY_TRUE);
  t('the metric a kind reads is the one that kind is about',
    alertMetric('price', { price: 1 }) === 1
    && alertMetric('volume', { volumeTurnover: 12 }) === 12
    && alertMetric('riskChange', { riskScore: 44 }) === 44
    && alertMetric('price', null) === null);
  t('alertFiresNow covers both directions and says false without a number',
    alertFiresNow({ kind: 'price', condition: 'below', value: 70_000 }, { price: 65_000 }) === true
    && alertFiresNow({ kind: 'price', condition: 'below', value: 60_000 }, { price: 65_000 }) === false
    && alertFiresNow({ kind: 'price', condition: 'above', value: 1 }, null) === false);

  /* ── what the sheet shows while the user types ───────────────────────── */
  t('the distance to a rule is measured against the live reading',
    (() => {
      const d = alertDistance('price', 'above', '71500', { price: 65_000 });
      return d && Math.abs(d.gapPct - 10) < 1e-9 && d.reached === false && d.metric === 65_000;
    })());
  t('a threshold the reading already satisfies is reported as reached, not as a distance',
    (() => {
      const d = alertDistance('price', 'above', '1000', { price: 65_000 });
      return d && d.reached === true;
    })()
    && alertDistance('price', 'below', '65000', { price: 65_000 })?.reached === true);
  t('no reading means no hint — never «0% away» about a price we do not have',
    alertDistance('price', 'above', '71500', null) === null
    && alertDistance('price', 'above', '', { price: 65_000 }) === null
    && alertDistance('price', 'above', 'abc', { price: 65_000 }) === null);
  t('a pegged asset reading exactly zero cannot make the distance infinite',
    Number.isFinite(alertDistance('price', 'above', '2', { price: 0 })?.gapPct ?? 0));

  /* ── a rule that is already stored and can never fire ────────────────── */
  t('a stored rule outside the 0–100 range is provably dead',
    'RANGE' === alertLifeless({ kind: 'confidence', condition: 'above', value: 250 })
    && 'RANGE' === alertLifeless({ kind: 'riskChange', condition: 'below', value: -1 })
    && 'RANGE' === alertLifeless({ kind: 'volume', condition: 'above', value: 101 }));
  t('a «price below zero» rule is dead too — no market prints a negative price',
    'BELOW_ZERO' === alertLifeless({ kind: 'price', condition: 'below', value: 0 }));
  t('a reachable rule is not called dead, and neither is one we cannot judge',
    alertLifeless({ kind: 'price', condition: 'above', value: 71_500 }) === null
    && alertLifeless({ kind: 'whale', condition: 'above', value: 1_000_000 }) === null
    && alertLifeless({ kind: 'confidence', condition: 'above', value: 95 }) === null
    && alertLifeless(null) === null
    && alertLifeless({ kind: 'price', condition: 'above', value: 'abc' }) === null);
  t('both «never» sentences exist in en, fa and ar',
    ['range', 'belowZero'].every((k) => LOCALES.every((l) => {
      const v = at(locale[l], `signals.intel.alert.never.${k}`);
      return typeof v === 'string' && v.trim().length > 12;
    })));

  /* ── every refusal has a sentence, in every locale we ship ───────────── */
  const codes = Object.values(ALERT_ERRORS);
  /*
   * KIND_UNKNOWN and CONDITION_UNKNOWN are unreachable from the sheet — both
   * fields are <select>s — so they share one sentence about the draft rather
   * than borrowing «type a number», which would be the wrong advice. The
   * codes a user CAN reach must each have their own sentence: two refusals
   * that print the same line cannot tell the user which one to fix.
   */
  const reachable = ['VALUE_REQUIRED', 'PRICE_NOT_POSITIVE', 'PERCENT_OUT_OF_RANGE',
    'NEGATIVE_NOT_ALLOWED', 'DUPLICATE', 'TOO_MANY', 'ALREADY_TRUE'];
  t('every reachable refusal has its own message key',
    reachable.every((c) => typeof alertErrorKey(ALERT_ERRORS[c]) === 'string'
      && alertErrorKey(ALERT_ERRORS[c]).startsWith('signals.intel.alert.err.'))
    && new Set(reachable.map((c) => alertErrorKey(ALERT_ERRORS[c]))).size === reachable.length);
  t('every refusal sentence exists in en, fa and ar — no raw key can reach a screen',
    codes.every((c) => LOCALES.every((l) => {
      const v = at(locale[l], alertErrorKey(c));
      return typeof v === 'string' && v.trim().length > 8;
    })));
  t('the Persian and Arabic refusals are translated, not English with a Persian label',
    ['value', 'price', 'range', 'already'].every((k) => {
      const en = at(locale.en, `signals.intel.alert.err.${k}`);
      return at(locale.fa, `signals.intel.alert.err.${k}`) !== en
        && at(locale.ar, `signals.intel.alert.err.${k}`) !== en
        && /[\u0600-\u06FF]/.test(at(locale.fa, `signals.intel.alert.err.${k}`));
    }));
  t('the ceiling sentence interpolates the real ceiling, not a second constant',
    at(locale.en, 'signals.intel.alert.err.many').includes('{{n}}'));

  /* ── the page and the store actually use it ──────────────────────────── */
  const page = read('src/pages/Signals.jsx');
  const storeSrc = read('src/lib/signalStore.js');
  t('the sheet validates before it arms', /validateAlertDraft\(\{/.test(page) && /readAlerts\(\)/.test(page));
  t('the sheet shows the refusal with role="alert"', /className="sic-alert-err" role="alert"/.test(page));
  t('the sheet passes a live reading, so "already true" can be answered',
    /current=\{[^}]*alertFor/.test(page) && /current\b/.test(page.slice(page.indexOf('function AlertSheet'), page.indexOf('function AlertSheet') + 600)));
  t('the «empty field becomes above 0» line is gone',
    !/Number\(value\) \|\| 0/.test(page.slice(page.indexOf('function AlertSheet'), page.indexOf('function AlertSheet') + 9000)));
  t('the store validates too — the sheet is not the only caller',
    /validateAlertDraft/.test(storeSrc) && /ALERT_ERRORS\.DUPLICATE/.test(storeSrc));

  return rows;
}

/*
 * The page keeps its own label list for the six kinds. It is a display list,
 * and the validator is the authority; a kind added to one and not the other
 * would render a rule the user cannot arm. `signalStore.ALERT_KINDS` is the
 * third copy, read here as source because importing it pulls the whole store
 * (and `signalEngine`) into a probe that only needs a string array.
 */
const storeKinds = /export const ALERT_KINDS = \[([^\]]+)\]/.exec(read('src/lib/signalStore.js'));
const ALERT_KINDS_INCLUDE_STORE = Boolean(storeKinds)
  && storeKinds[1].split(',').map((s) => s.trim().replace(/['"]/g, '')).filter(Boolean).join(',')
    === ALERT_KIND_IDS.join(',');
