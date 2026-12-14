/** Offline regression evaluation. Gold labels are in a separate versioned
 * corpus; no production-output-to-gold generation and no LLM self-grading.
 */
import { understandIntent } from '../os/intentUnderstanding.js';
import { detectUserCorrection } from '../os/intentUnderstandingEngine.js';
import { classifyRequest } from '../orchestrator/centralBrain.js';

function atPath(value, path) {
  return path.split('.').reduce((v, key) => v != null && Object.hasOwn(v, key) ? v[key] : undefined, value);
}
function matches(actual, expected) {
  if (expected && typeof expected === 'object' && !Array.isArray(expected) && Object.hasOwn(expected, '$includes')) {
    if (Object.keys(expected).length !== 1) throw new Error('INVALID_ASSERTION');
    return Array.isArray(actual) && actual.some(v => JSON.stringify(v) === JSON.stringify(expected.$includes));
  }
  return JSON.stringify(actual) === JSON.stringify(expected);
}
export function validateCognitiveCorpus(corpus) {
  if (corpus?.schema !== 'fbt.cognitive-corpus.v1' || typeof corpus.version !== 'string' || !Array.isArray(corpus.cases) || !corpus.cases.length) throw new Error('INVALID_CORPUS');
  if (!Number.isFinite(corpus.thresholds?.overall) || !Number.isFinite(corpus.thresholds?.perGroup)
    || corpus.thresholds.overall <= 0 || corpus.thresholds.overall > 1 || corpus.thresholds.perGroup <= 0 || corpus.thresholds.perGroup > 1) throw new Error('INVALID_THRESHOLDS');
  const ids = new Set();
  for (const row of corpus.cases) {
    if (typeof row.id !== 'string' || !/^[a-z][a-z0-9-]{0,79}$/.test(row.id) || ids.has(row.id) || typeof row.group !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(row.group) || typeof row.input !== 'string' || !row.expect || !Object.keys(row.expect).length) throw new Error('INVALID_CASE');
    ids.add(row.id);
    for (const [path, expected] of Object.entries(row.expect)) {
      if (!/^(intent|brain|correction)(?:\.[A-Za-z][A-Za-z0-9]*)*$/.test(path) || /__proto__|constructor|prototype/.test(path)) throw new Error('INVALID_ASSERTION_PATH');
      if (expected && typeof expected === 'object' && !Array.isArray(expected)
        && (Object.keys(expected).length !== 1 || !Object.hasOwn(expected, '$includes'))) throw new Error('INVALID_ASSERTION');
    }
  }
}
export function evaluateCognitiveCorpus(corpus, { understand = understandIntent, classify = classifyRequest, correct = detectUserCorrection } = {}) {
  validateCognitiveCorpus(corpus);
  const cases = corpus.cases.map(row => {
    try {
      const actual = { intent: understand(row.input, row.context || {}), brain: classify(row.input), correction: correct(row.input) };
      const failures = Object.entries(row.expect).filter(([path, expected]) => !matches(atPath(actual, path), expected))
        .map(([path, expected]) => ({ path, expected, actual: atPath(actual, path) ?? null }));
      return { id: row.id, group: row.group, passed: !failures.length, failures };
    } catch { return { id: row.id, group: row.group, passed: false, failures: [{ code: 'CASE_EVALUATION_FAILED' }] }; }
  });
  const groups = Object.create(null);
  for (const row of cases) {
    const g = groups[row.group] ||= { total: 0, passed: 0 };
    g.total++; if (row.passed) g.passed++;
  }
  for (const g of Object.values(groups)) { g.score = g.passed / g.total; g.gatePassed = g.score >= corpus.thresholds.perGroup; }
  const passed = cases.filter(c => c.passed).length, score = passed / cases.length;
  return { schema: 'fbt.cognitive-evaluation.v1', corpusVersion: corpus.version,
    scope: 'deterministic-intent-and-brain-classifier', total: cases.length, passed, failed: cases.length - passed,
    score, groups, thresholds: corpus.thresholds,
    gatePassed: score >= corpus.thresholds.overall && Object.values(groups).every(g => g.gatePassed),
    liveModelQualityMeasured: false, generalIntelligenceEstablished: false, cases };
}
