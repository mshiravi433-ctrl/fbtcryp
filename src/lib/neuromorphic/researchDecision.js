import { canUseKeeperReadiness } from '../keeperReadiness.js';

// Conservative, explicit research heuristics, NOT calibrated trading limits.
export const RESEARCH_DECISION_POLICY = Object.freeze({
  minProspective: 30, maxEce: 0.15, maxDisagreement: 0.20,
  minWeightEntropy: 0.5, minAgreement: 0.6, minProbabilityMargin: 0.05,
  maxPulseAgeMs: 300_000, maxCadenceMs: 7 * 86400_000
});
const unit = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1;
const time = n => typeof n === 'number' && Number.isFinite(n) && n > 0;
const integer = n => Number.isInteger(n) && n >= 0;

/** Models may inform a bounded hypothesis, never manufacture observations,
 * certify venue health or replace the fresh wallet-signing gate. No effects. */
export function evaluateResearchDecision({ report, lastPulse, symbol, targetSymbol = null, runtimeError = null, runtimeBusy = false, keeperReadiness = null, chainId = null, now = Date.now() } = {}) {
  const p = RESEARCH_DECISION_POLICY;
  const checks = [];
  const check = (code, passed) => checks.push({ code, passed: Boolean(passed) });
  const v = report?.prospectiveValidation;
  const d = report?.diversity;
  const probability = report?.consensus?.probability;
  check('RESEARCH_CONTRACT', report?.schema === 'fbt.neuromorphic.research-universes.v1'
    && report?.laws?.readOnly === true && report.laws.canExecute === false
    && report.laws.canSign === false && report.laws.canMoveFunds === false
    && report?.honesty?.syntheticDataUsed === false && report.honesty.lookaheadBars === 0);
  check('RESEARCH_RUNTIME_AVAILABLE', !runtimeError && runtimeBusy === false);
  check('PUBLIC_SOURCE_REQUIRED', lastPulse?.sourceMode === 'public-ohlc-read');
  check('FRESH_PULSE_REQUIRED', time(lastPulse?.at) && lastPulse.at <= now + 60_000 && now - lastPulse.at <= p.maxPulseAgeMs);
  check('MATCHING_RESEARCH_ASSET', typeof symbol === 'string' && /^[A-Z0-9]{2,8}$/.test(symbol)
    && report?.pendingAt?.symbol === symbol && lastPulse?.symbol === symbol
    && (targetSymbol == null || targetSymbol === symbol));
  check('CURRENT_PENDING_HORIZON', report?.pending === true && time(lastPulse?.cadenceMs)
    && lastPulse.cadenceMs <= p.maxCadenceMs && time(lastPulse?.to)
    && report?.pendingAt?.at === lastPulse.to && time(report?.pendingAt?.issuedAt)
    && report.pendingAt.issuedAt <= lastPulse.at && report.pendingAt.issuedAt >= lastPulse.to
    && lastPulse.to <= now + 60_000
    && now - lastPulse.to <= 1.5 * lastPulse.cadenceMs);
  check('RESOLVED_PROSPECTIVE_REQUIRED', v?.schema === 'fbt.prospective-validation.v1'
    && integer(v.resolved) && v.resolved >= p.minProspective && v.resolved <= report?.resolved);
  check('PROSPECTIVE_SKILL_REQUIRED', unit(v?.brier) && v.brier < 0.25);
  check('EQUAL_WEIGHT_CONTROL_REQUIRED', unit(v?.controlBrier) && unit(v?.brier) && v.brier <= v.controlBrier);
  check('CALIBRATION_REQUIRED', unit(v?.ece) && v.ece <= p.maxEce && integer(v?.calibrationWindow)
    && v.calibrationWindow >= p.minProspective && v.calibrationWindow <= v.resolved);
  check('MODEL_DIVERSITY_REQUIRED', integer(report?.population) && report.population >= 4 && report.population <= 32
    && integer(d?.distinctGenomes) && d.distinctGenomes >= 4 && d.distinctGenomes <= report.population
    && unit(d?.weightEntropy) && d.weightEntropy >= p.minWeightEntropy);
  check('DISAGREEMENT_LIMIT', unit(d?.meanDisagreement) && d.meanDisagreement <= p.maxDisagreement
    && unit(d?.agreement) && d.agreement >= p.minAgreement);
  check('NON_NEUTRAL_HYPOTHESIS', unit(probability) && probability > 0 && probability < 1
    && Math.abs(probability - 0.5) >= p.minProbabilityMargin);
  const reasons = checks.filter(c => !c.passed).map(c => c.code);
  const eligible = reasons.length === 0;
  const configurationReported = keeperReadiness == null ? null : canUseKeeperReadiness(keeperReadiness, chainId, now);
  return {
    schema: 'fbt.research-decision.v1', model: 'classical-ensemble-not-quantum-hardware',
    verdict: eligible ? 'CONDITIONAL_HYPOTHESIS' : 'ABSTAIN',
    reasons, checks,
    direction: eligible ? (probability > 0.5 ? 'UP' : 'DOWN') : null,
    modelProbability: eligible ? probability : null,
    horizonMs: time(lastPulse?.cadenceMs) ? lastPulse.cadenceMs : null,
    prospective: {
      resolved: integer(v?.resolved) ? v.resolved : 0,
      brier: unit(v?.brier) ? v.brier : null,
      controlBrier: unit(v?.controlBrier) ? v.controlBrier : null,
      ece: unit(v?.ece) ? v.ece : null
    },
    operations: { configurationReported, executionVerified: false, authorization: 'wallet-only',
      blocker: configurationReported === false ? 'KEEPER_CONFIGURATION_NOT_VERIFIED' : null },
    policy: p,
    caveats: ['shared-market-data-not-independent-sources', 'heuristic-thresholds-not-statistical-proof',
      'next-bar-direction-not-profit-probability', 'no-model-can-override-wallet-or-venue-checks'],
    canExecute: false, canSign: false, canMoveFunds: false, canRequestSignature: false
  };
}
