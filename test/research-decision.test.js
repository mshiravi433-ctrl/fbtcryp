import { expect, it } from 'vitest';
import { createResearchUniverses } from '../src/lib/neuromorphic/researchUniverses.js';
import { evaluateResearchDecision } from '../src/lib/neuromorphic/researchDecision.js';
const features = [.1, .2, .03, .04, .1, .2, -.1, .1];
const now = 1_800_000_000_000;
function strong() {
  return {
    now, symbol: 'BTC', targetSymbol: 'BTC',
    lastPulse: { symbol: 'BTC', sourceMode: 'public-ohlc-read', at: now - 500, to: now - 3600000, cadenceMs: 3600000 },
    report: {
      schema: 'fbt.neuromorphic.research-universes.v1', population: 12, resolved: 200,
      pending: true, pendingAt: { at: now - 3600000, issuedAt: now - 1000, symbol: 'BTC' },
      laws: { canExecute: false, canSign: false, canMoveFunds: false, readOnly: true },
      honesty: { syntheticDataUsed: false, lookaheadBars: 0 },
      prospectiveValidation: { schema: 'fbt.prospective-validation.v1', resolved: 40, brier: .18, controlBrier: .2, ece: .08, calibrationWindow: 40 },
      consensus: { probability: .7 }, diversity: { meanDisagreement: .08, agreement: .8, weightEntropy: .8, distinctGenomes: 12 }
    }
  };
}
it('only produces a conditional hypothesis, with no execution or signature authority', () => {
  const d = evaluateResearchDecision(strong());
  expect(d).toMatchObject({ verdict: 'CONDITIONAL_HYPOTHESIS', direction: 'UP', modelProbability: .7, canSign: false, canExecute: false, canMoveFunds: false, canRequestSignature: false });
  expect(d.reasons).toEqual([]);
});
it('a missing report abstains rather than inventing a quantum prediction', () => {
  expect(evaluateResearchDecision()).toMatchObject({ verdict: 'ABSTAIN', direction: null, modelProbability: null, model: 'classical-ensemble-not-quantum-hardware' });
});
it.each(['prospectiveValidation', 'diversity', 'laws', 'honesty', 'pendingAt'])('missing %s fails closed', key => {
  const input = strong(); delete input.report[key];
  expect(evaluateResearchDecision(input).verdict).toBe('ABSTAIN');
});
it('many historical wins and model votes cannot replace prospective validation', () => {
  const input = strong(); input.report.prospectiveValidation.resolved = 0;
  input.report.consensus.brier = .0001; input.report.evidence = { retrospective: 1000000 };
  expect(evaluateResearchDecision(input).reasons).toContain('RESOLVED_PROSPECTIVE_REQUIRED');
});
it.each(['provided-candles-unverified', 'synthetic', null])('refuses non-public sources: %s', source => {
  const input = strong(); input.lastPulse.sourceMode = source;
  expect(evaluateResearchDecision(input).reasons).toContain('PUBLIC_SOURCE_REQUIRED');
});
it.each([-300001, 60001])('rejects stale or future pulse time: %s', delta => {
  const input = strong(); input.lastPulse.at = now + delta;
  expect(evaluateResearchDecision(input).reasons).toContain('FRESH_PULSE_REQUIRED');
});
it('does not apply BTC research to an ETH order', () => {
  const input = strong(); input.targetSymbol = 'ETH';
  expect(evaluateResearchDecision(input).reasons).toContain('MATCHING_RESEARCH_ASSET');
});
it('does not use the future-aware oracle or legacy confidence as a shortcut', () => {
  const input = strong(), before = evaluateResearchDecision(input);
  input.report.oracle = { brier: 0, probability: .99 }; input.report.consensus.confidence = 1;
  expect(evaluateResearchDecision(input)).toEqual(before);
});
it.each([null, '0.1', .25, .4, NaN])('rejects invalid or non-skill Brier %s', brier => {
  const input = strong(); input.report.prospectiveValidation.brier = brier;
  expect(evaluateResearchDecision(input).reasons).toContain('PROSPECTIVE_SKILL_REQUIRED');
});
it('does not claim Hedge adds value when it underperforms equal weighting', () => {
  const input = strong(); input.report.prospectiveValidation.controlBrier = .1;
  expect(evaluateResearchDecision(input).reasons).toContain('EQUAL_WEIGHT_CONTROL_REQUIRED');
});
it('abstains on poor calibration and an undersized calibration window', () => {
  for (const patch of [{ ece: .3 }, { calibrationWindow: 2 }]) {
    const input = strong(); Object.assign(input.report.prospectiveValidation, patch);
    expect(evaluateResearchDecision(input).reasons).toContain('CALIBRATION_REQUIRED');
  }
});
it('high disagreement or concentrated weights blocks a directional hypothesis', () => {
  const input = strong(); input.report.diversity.meanDisagreement = .4; input.report.diversity.weightEntropy = .1;
  expect(evaluateResearchDecision(input).reasons).toEqual(expect.arrayContaining(['MODEL_DIVERSITY_REQUIRED', 'DISAGREEMENT_LIMIT']));
});
it('an old prediction or mismatched horizon abstains', () => {
  const input = strong(); input.lastPulse.to -= 86400000; input.report.pendingAt.at = input.lastPulse.to;
  expect(evaluateResearchDecision(input).reasons).toContain('CURRENT_PENDING_HORIZON');
});
it('configured keeper metadata never gives the research engine execution authority', () => {
  const input = strong(); input.chainId = 1;
  input.keeperReadiness = { phase: 'configured', canRequestSignature: true, chainKey: '1', checkedAt: now - 1000, expiresAt: now + 1000 };
  const d = evaluateResearchDecision(input);
  expect(d.operations.configurationReported).toBe(true);
  expect(d.canRequestSignature).toBe(false);
  input.keeperReadiness.expiresAt = now;
  expect(evaluateResearchDecision(input).operations.blocker).toBe('KEEPER_CONFIGURATION_NOT_VERIFIED');
});
it('classification is bound at prediction time, not supplied by the outcome caller', () => {
  const engine = createResearchUniverses();
  engine.observe({ features, at: 100, issuedAt: 101, evidenceClass: 'retrospective' });
  engine.resolve({ outcome: 1, at: 102, evidenceClass: 'prospective' });
  expect(engine.report().prospectiveValidation.resolved).toBe(0);
  engine.observe({ features, at: 200, issuedAt: 201, evidenceClass: 'prospective' });
  engine.resolve({ outcome: -1, at: 202, evidenceClass: 'retrospective' });
  expect(engine.report().prospectiveValidation.resolved).toBe(1);
});
it.each([100, 101, null])('outcomes not later than issuance do not count as prospective: %s', at => {
  const engine = createResearchUniverses(); engine.observe({ features, at: 100, issuedAt: 101 });
  engine.resolve({ outcome: 1, at });
  expect(engine.report().resolved).toBe(1);
  expect(engine.report().prospectiveValidation.resolved).toBe(0);
});
it('historical replay cannot label itself prospective, and its pending tail is unscored', () => {
  const engine = createResearchUniverses();
  const candles = Array.from({ length: 40 }, (_, i) => ({ t: 100000 + i * 1000, o: 100+i, h: 102+i, l: 99+i, c: 101+i }));
  engine.runPulse({ candles, symbol: 'BTC', receivedAt: 141000, evidenceClass: 'prospective' });
  expect(engine.report().evidence.retrospective).toBeGreaterThan(20);
  expect(engine.report().prospectiveValidation.resolved).toBe(0);
  expect(engine.report().pending).toBe(true);
});
it('persists and restores prospective scoring without upgrading old snapshots', () => {
  const engine = createResearchUniverses(); engine.observe({ features, at: 100, issuedAt: 101 }); engine.resolve({ outcome: 1, at: 102 });
  const snapshot = engine.toJSON(), clone = createResearchUniverses();
  expect(clone.restore(snapshot).ok).toBe(true);
  expect(clone.report().prospectiveValidation).toEqual(engine.report().prospectiveValidation);
  delete snapshot.prospectiveStats; delete snapshot.prospectiveTrace; delete snapshot.pendingEvidenceClass;
  clone.restore(snapshot);
  expect(clone.report().prospectiveValidation.resolved).toBe(0);
});
it('a tied outcome and reset never add validation evidence', () => {
  const engine = createResearchUniverses(); engine.observe({ features, issuedAt: 100 }); engine.resolve({ outcome: 0, at: 101 });
  expect(engine.report().prospectiveValidation.resolved).toBe(0);
  engine.observe({ features, issuedAt: 200 }); engine.resolve({ outcome: 1, at: 201 }); engine.reset();
  expect(engine.report().prospectiveValidation.resolved).toBe(0);
});

it.each([{runtimeError: 'READ_FAILED'}, {runtimeBusy: true}])('cannot promote an old hypothesis after runtime failure or during a new pulse', patch => {
  const input = {...strong(), ...patch};
  expect(evaluateResearchDecision(input).reasons).toContain('RESEARCH_RUNTIME_AVAILABLE');
});
