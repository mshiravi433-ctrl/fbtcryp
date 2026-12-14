/** Learn only from independently re-read outcomes; every policy revision is reversible. */
import { verifyReceipt } from './evidence.js';
export function createLearningLoop({ store, adapters, minSamples = 10 }) {
  let running = false;
  async function tick() {
    if (running) return { evaluated: 0 };
    running = true;
    let evaluated = 0;
    try {
      store.expireForecasts();
      for (const p of store.duePredictions(5)) {
        if (store.getState('emergency-stop', false) || store.getState(`emergency-stop:${p.owner}`, false)) continue;
        try {
          const out = await adapters.readOutcome(p.instrument);
          const verification = verifyReceipt(out.evidence, { inspectRaw: out.inspectRaw });
          if (!verification.ok) continue;
          if (store.recordOutcome(p, out.evidence, verification, out.price)) evaluated++;
          const report = store.predictiveReport(p.owner);
          // Directional hit rate alone must never enable models or execution.
          // This release records a shadow recommendation, never applies it.
          if (report.evaluated >= minSamples) store.setState(`learning-shadow:${p.owner}`, {
            mode: 'shadow-only', samples: report.evaluated, brier: report.metrics.brier,
            brierSkillVsPrior: report.metrics.brierSkillVsPrior,
            recommendation: report.metrics.brierSkillVsPrior > 0 ? 'REVIEW_WITH_HELD_OUT_DATA' : 'KEEP_CURRENT_POLICY',
            policyApplied: false, financialAuthority: false,
          });
        } catch (error) {
          // A missing future price is not a wrong prediction. Keep it pending,
          // record the gap, and retry on a later scheduler tick.
          store.event(p.owner, 'learning.outcome.unavailable', { predictionId: p.id, code: String(error?.code || 'OUTCOME_UNAVAILABLE').slice(0, 80) }, p.mission_id);
        }
      }
      return { evaluated };
    } finally { running = false; }
  }
  function rollback(owner, version) {
    const row = store.db.prepare('SELECT * FROM policies WHERE owner=? AND version=?').get(owner, version);
    if (!row) { const e = new Error('POLICY_VERSION_NOT_FOUND'); e.status = 404; throw e; }
    return store.savePolicy(owner, JSON.parse(row.policy));
  }
  return { tick, rollback, summary: (owner) => ({ metrics: store.learningMetrics(owner), metricsScope: 'legacy-compatible-directional-receipts', predictive: store.predictiveReport(owner), adaptation: { mode: 'shadow-only', recommendation: store.getState(`learning-shadow:${owner}`, null) }, policy: store.policy(owner), minSamples, pending: store.db.prepare("SELECT count(*) n FROM predictions WHERE owner=? AND status='pending'").get(owner).n }) };
}
