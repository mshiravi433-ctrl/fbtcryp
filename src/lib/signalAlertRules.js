/**
 * SIGNAL ALERTS — the rules that decide whether a rule is worth arming
 * ====================================================================
 *
 * The alert sheet used to accept anything the user could type. Three
 * consequences, all of them the user's problem and none of them visible:
 *
 *   1. «price above 0» — every price is above zero, so the rule is true the
 *      instant it is saved. The first notification arrives before the sheet
 *      closes and teaches the user that alerts are noise.
 *   2. A confidence rule of 250% can never fire, and nothing says so.
 *   3. The list had no ceiling, so it grew until localStorage refused the
 *      write — and `write()` swallows that failure on purpose, so the last
 *      rule silently did not exist.
 *
 * This module is the validation the sheet needs, kept pure so it can be
 * measured without a DOM. It returns a CODE, never a boolean: the sheet has a
 * sentence for each refusal, and a silent no-op is what the old code did.
 *
 * The `current` reading is optional on purpose. Without it the rules still
 * validate shape and range; WITH it, a rule that is already true is refused.
 * A missing reading is never read as "not already true" — it simply means the
 * question cannot be asked yet, and `alertFiresNow` says so by returning
 * false only when it has a number to compare.
 */

export const ALERT_RULE_SCHEMA = 'fbt.signal-alert-rules.v1';

/** Hard ceiling on ACTIVE rules. Below the point where a storage write fails. */
export const ALERT_MAX_ACTIVE = 40;

export const ALERT_KIND_IDS = ['price', 'confidence', 'volume', 'whale', 'smartMoney', 'riskChange'];

export const ALERT_CONDITIONS = ['above', 'below'];

export const ALERT_ERRORS = Object.freeze({
  KIND_UNKNOWN: 'KIND_UNKNOWN',
  CONDITION_UNKNOWN: 'CONDITION_UNKNOWN',
  VALUE_REQUIRED: 'VALUE_REQUIRED',
  PRICE_NOT_POSITIVE: 'PRICE_NOT_POSITIVE',
  PERCENT_OUT_OF_RANGE: 'PERCENT_OUT_OF_RANGE',
  NEGATIVE_NOT_ALLOWED: 'NEGATIVE_NOT_ALLOWED',
  DUPLICATE: 'DUPLICATE',
  TOO_MANY: 'TOO_MANY',
  ALREADY_TRUE: 'ALREADY_TRUE'
});

/* Which reading feeds each kind. `whale` and `smartMoney` are net-flow rules,
   so they read the flow figure, not a percentage. */
const METRIC_BY_KIND = {
  price: ['price'],
  confidence: ['confidence'],
  volume: ['volumeTurnover', 'volume'],
  whale: ['whaleFlow', 'whaleNetUsd'],
  smartMoney: ['smartMoneyNet', 'smartMoneyNetUsd'],
  riskChange: ['riskScore', 'risk']
};

/** The number a kind compares against, or null when this reading cannot say. */
export function alertMetric(kind, current) {
  if (!current || typeof current !== 'object') return null;
  const keys = METRIC_BY_KIND[kind] || [];
  for (const key of keys) {
    const raw = current[key];
    const n = typeof raw === 'string' ? Number(raw) : raw;
    if (typeof n === 'number' && Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * Is this rule satisfied by the reading we hold right now?
 *
 * `false` means "not satisfied OR cannot be evaluated" — the two are the same
 * answer to "should I fire it?", and collapsing them is safe because the
 * evaluator upstream only fires on a real number anyway.
 */
export function alertFiresNow(alert, current) {
  if (!alert || !ALERT_CONDITIONS.includes(alert.condition)) return false;
  const metric = alertMetric(alert.kind, current);
  const value = Number(alert.value);
  if (metric == null || !Number.isFinite(value)) return false;
  return alert.condition === 'above' ? metric >= value : metric <= value;
}

/** Coerce what a text input holds into a number, or NaN. «۱٢» stays a string. */
export function parseAlertValue(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  const text = String(raw ?? '').trim().replace(/,/g, '');
  if (!text) return NaN;
  const n = Number(text);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Validate one draft. Returns `{ ok:true, value }` or `{ ok:false, code }`.
 *
 * @param {object}   args
 * @param {string}   args.kind        one of ALERT_KIND_IDS
 * @param {string}   args.condition   'above' | 'below'
 * @param {*}        args.value       what the input holds (string or number)
 * @param {object}   [args.current]   the live reading, when the page has one
 * @param {Array}    [args.existing]  the rules already stored
 * @param {number}   [args.max]       active-rule ceiling
 * @param {string}   [args.symbol]    the asset, for duplicate detection
 */
export function validateAlertDraft({
  kind, condition, value, current = null, existing = [], max = ALERT_MAX_ACTIVE, symbol = null
} = {}) {
  if (!ALERT_KIND_IDS.includes(kind)) return { ok: false, code: ALERT_ERRORS.KIND_UNKNOWN };
  if (!ALERT_CONDITIONS.includes(condition)) return { ok: false, code: ALERT_ERRORS.CONDITION_UNKNOWN };

  const v = parseAlertValue(value);
  if (!Number.isFinite(v)) return { ok: false, code: ALERT_ERRORS.VALUE_REQUIRED };

  if (kind === 'price' && !(v > 0)) return { ok: false, code: ALERT_ERRORS.PRICE_NOT_POSITIVE };
  if (kind === 'confidence' || kind === 'volume' || kind === 'riskChange') {
    if (v < 0 || v > 100) return { ok: false, code: ALERT_ERRORS.PERCENT_OUT_OF_RANGE };
  }
  if (kind === 'whale' || kind === 'smartMoney') {
    if (v < 0) return { ok: false, code: ALERT_ERRORS.NEGATIVE_NOT_ALLOWED };
  }

  const rows = Array.isArray(existing) ? existing : [];
  const active = rows.filter((a) => a && a.active !== false);
  if (active.length >= max) return { ok: false, code: ALERT_ERRORS.TOO_MANY, limit: max };

  const sameSymbol = active.filter((a) => !symbol
    || String(a?.symbol || '').toUpperCase() === String(symbol).toUpperCase());
  if (sameSymbol.some((a) => a.kind === kind && a.condition === condition && Number(a.value) === v)) {
    return { ok: false, code: ALERT_ERRORS.DUPLICATE };
  }

  if (alertFiresNow({ kind, condition, value: v }, current)) {
    return { ok: false, code: ALERT_ERRORS.ALREADY_TRUE };
  }

  return { ok: true, code: null, value: v };
}

/**
 * How far a draft is from its threshold, so the sheet can show the reading
 * the user is choosing against instead of asking them to guess it.
 *
 * `null` when either number is missing — a page whose market fetch has not
 * landed must not print «0% away» about a price it does not have. `reached`
 * is the same question `alertFiresNow` answers; it is returned here rather
 * than asked twice so the hint and the refusal can never disagree.
 */
export function alertDistance(kind, condition, value, current) {
  const metric = alertMetric(kind, current);
  const target = parseAlertValue(value);
  if (metric == null || !Number.isFinite(target)) return null;
  const reached = condition === 'above' ? metric >= target : metric <= target;
  /* A pegged asset can read exactly zero; dividing by it would print ∞. */
  const base = Math.abs(metric) || 1;
  return { metric, target, reached, gapPct: (Math.abs(target - metric) / base) * 100 };
}

/**
 * A rule that is already in the list but can never fire.
 *
 * The sheet refuses these now, but a row saved before it did still sits in
 * localStorage — «confidence above 250» from the days when nothing was
 * checked. Leaving it in the list, looking exactly like a working rule, is
 * the kind of silence this file exists to remove: the user waits for a
 * notification that cannot come.
 *
 * The bounds are the ones `validateAlertDraft` enforces (0..100 for the three
 * percentage kinds) and the one the market enforces (no price is negative),
 * not a guess about the engine's internals. `null` means "not provably dead",
 * which is the honest answer for a whale flow above 1 000 000 or a price with
 * no ceiling.
 */
export function alertLifeless(alert) {
  if (!alert) return null;
  const value = Number(alert.value);
  if (!Number.isFinite(value)) return null;
  const percent = alert.kind === 'confidence' || alert.kind === 'volume' || alert.kind === 'riskChange';
  if (percent && alert.condition === 'above' && value > 100) return 'RANGE';
  if (percent && alert.condition === 'below' && value < 0) return 'RANGE';
  if (alert.kind === 'price' && alert.condition === 'below' && value <= 0) return 'BELOW_ZERO';
  return null;
}

/**
 * The same check, said out loud for a screen reader and a sighted user.
 * `n` is interpolated where the sentence needs the ceiling.
 */
export function alertErrorKey(code) {
  switch (code) {
    case ALERT_ERRORS.VALUE_REQUIRED: return 'signals.intel.alert.err.value';
    /* Unreachable from the sheet (both fields are <select>s), but a caller
       passing a kind this build does not know must still get a sentence that
       is about the draft, not one that tells the user to type a number. */
    case ALERT_ERRORS.KIND_UNKNOWN:
    case ALERT_ERRORS.CONDITION_UNKNOWN: return 'signals.intel.alert.err.shape';
    case ALERT_ERRORS.PRICE_NOT_POSITIVE: return 'signals.intel.alert.err.price';
    case ALERT_ERRORS.PERCENT_OUT_OF_RANGE: return 'signals.intel.alert.err.range';
    case ALERT_ERRORS.NEGATIVE_NOT_ALLOWED: return 'signals.intel.alert.err.negative';
    case ALERT_ERRORS.DUPLICATE: return 'signals.intel.alert.err.duplicate';
    case ALERT_ERRORS.TOO_MANY: return 'signals.intel.alert.err.many';
    case ALERT_ERRORS.ALREADY_TRUE: return 'signals.intel.alert.err.already';
    default: return 'signals.intel.alert.err.value';
  }
}
