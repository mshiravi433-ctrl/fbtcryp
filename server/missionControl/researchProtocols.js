/** Fixed offline protocols only. No user code, URLs, model or wallet access. */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const sha = x => createHash('sha256').update(x).digest('hex');
const root = new URL('../../', import.meta.url);
const registry = Object.freeze({
  'cognitive-regression-v1': { corpus: 'test/fixtures/fbt-cognitive-v1.json', files: ['src/lib/intent-ai/evaluation/cognitiveBenchmark.js', 'src/lib/intent-ai/os/intentUnderstanding.js', 'src/lib/intent-ai/os/intentUnderstandingEngine.js', 'src/lib/intent-ai/orchestrator/centralBrain.js'] },
  'predictive-ledger-v1': { corpus: 'test/fixtures/fbt-predictive-v1.json', files: ['scripts/lib/predictiveReplay.mjs', 'server/missionControl/predictionLedger.js', 'server/missionControl/predictiveMetrics.js', 'server/missionControl/store.js'] }
});
const refuse = code => { throw Object.assign(new Error(code), { code, status: 400 }); };
export function researchProtocol(id) {
  if (!Object.hasOwn(registry, id)) refuse('RESEARCH_PROTOCOL_NOT_ALLOWED');
  const p = registry[id], corpusText = readFileSync(new URL(p.corpus, root));
  if (corpusText.length > 262144) refuse('RESEARCH_CORPUS_TOO_LARGE');
  const corpus = JSON.parse(corpusText);
  if (!Array.isArray(corpus.cases) || corpus.cases.length > 1000) refuse('RESEARCH_CASE_BUDGET_EXCEEDED');
  return { schema: 'fbt.research-protocol.v1', id, version: 1, corpusSha256: sha(corpusText), corpusVersion: corpus.version,
    nodeMajor: Number(process.versions.node.split('.')[0]),
    codeHashes: Object.fromEntries([...p.files, 'package-lock.json'].map(path => [path, sha(readFileSync(new URL(path, root)))])),
    runnerSha256: sha(readFileSync(new URL('./researchProtocols.js', import.meta.url))),
    maxCases: 1000, modelBudgetUsd: 0, independentHoldout: false, financialAuthority: false, generalIntelligenceEstablished: false };
}
export async function runResearchProtocol(manifest) {
  if (!manifest || JSON.stringify(researchProtocol(manifest.id)) !== JSON.stringify(manifest)) refuse('RESEARCH_PROTOCOL_DRIFT');
  const p = registry[manifest.id], corpus = JSON.parse(readFileSync(new URL(p.corpus, root), 'utf8'));
  let summary;
  if (manifest.id === 'cognitive-regression-v1') {
    const { evaluateCognitiveCorpus } = await import('../../src/lib/intent-ai/evaluation/cognitiveBenchmark.js');
    const report = evaluateCognitiveCorpus(corpus);
    summary = { total: report.total, passed: report.passed, groups: report.groups, gatePassed: report.gatePassed };
  } else {
    const { runPredictiveReplay } = await import('../../scripts/lib/predictiveReplay.mjs');
    const report = runPredictiveReplay(corpus);
    summary = { total: report.cases.length, passed: report.cases.filter(c => c.passed).length,
      registered: report.predictive.registered, evaluated: report.predictive.evaluated, expired: report.predictive.expired,
      metrics: report.predictive.metrics, gatePassed: report.gatePassed };
  }
  if (JSON.stringify(researchProtocol(manifest.id)) !== JSON.stringify(manifest)) refuse('RESEARCH_PROTOCOL_DRIFT');
  return { schema: 'fbt.research-result.v1', protocol: manifest, summary, summarySha256: sha(JSON.stringify(summary)),
    nodeVersion: process.versions.node, evaluatedAt: Date.now(), interpretation: 'development-regression-not-independent-quality-evidence',
    financialAuthority: false, generalIntelligenceEstablished: false, policyApplied: false };
}
export const researchProtocolIds = () => Object.keys(registry);
