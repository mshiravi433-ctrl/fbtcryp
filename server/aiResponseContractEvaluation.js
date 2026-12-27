import { extractProviderFinalText, validateFinalOutput } from './aiFinalOutput.js';
const KINDS = new Set(['openai', 'gemini', 'anthropic', 'workersai', 'responses']);
export function evaluateResponseContract(corpus, { extract = extractProviderFinalText, validate = validateFinalOutput } = {}) {
  if (corpus?.schema !== 'fbt.response-contract-corpus.v1' || !/^\d+\.\d+\.\d+$/.test(corpus.version)
    || !Array.isArray(corpus.cases) || !corpus.cases.length || corpus.cases.length > 500) throw Error('INVALID_CORPUS');
  const ids = new Set();
  for (const row of corpus.cases) {
    if (!/^[a-z][a-z0-9-]{1,79}$/.test(row?.id) || ids.has(row.id) || !KINDS.has(row.kind)
      || !/^[a-z][a-z0-9-]{1,63}$/.test(row.group) || !row.raw || typeof row.raw !== 'object'
      || (typeof row.expectText === 'string') === (typeof row.expectError === 'string')
      || (row.json !== undefined && typeof row.json !== 'boolean')) throw Error('INVALID_CASE');
    ids.add(row.id);
  }
  const cases = corpus.cases.map(row => {
    let text = null, code = null;
    try { text = validate(extract(row.kind, row.raw), { json: row.json === true }); }
    catch (error) { code = String(error?.code || error?.message || 'UNEXPECTED_ERROR'); }
    const passed = row.expectError ? code === row.expectError : code === null && text === row.expectText;
    // Never copy arbitrary model content into a diagnostic report.
    return { id: row.id, group: row.group, passed, ...(passed ? {} : { code: 'GOLD_CONTRACT_MISMATCH' }) };
  });
  const groups = Object.create(null);
  for (const row of cases) { const group = groups[row.group] ||= { total: 0, passed: 0 }; group.total++; if (row.passed) group.passed++; }
  const passed = cases.filter(row => row.passed).length;
  return { schema: 'fbt.response-contract-evaluation.v1', corpusVersion: corpus.version,
    scope: 'offline-provider-contract-not-model-quality', total: cases.length, passed, failed: cases.length - passed,
    gatePassed: passed === cases.length, groups, cases,
    liveModelQualityMeasured: false, factualAccuracyEstablished: false, generalIntelligenceEstablished: false };
}
