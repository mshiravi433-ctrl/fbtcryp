/** Offline narrow-scope retrieval evaluation; gold labels never come from
 * the interpreter. Reports abstentions separately from incorrect answers.
 */
export function evaluateFoundationCorpus(corpus, answer) {
  if (!Array.isArray(corpus?.positive) || !corpus.positive.length || !Array.isArray(corpus?.negative) || !corpus.negative.length || typeof answer !== 'function') throw new Error('INVALID_FOUNDATION_EVALUATION');
  let correct = 0, abstained = 0, wrong = 0, rejected = 0;
  const groups = {}, failures = [];
  const seen = new Set();
  for (const row of corpus.positive) {
    if (!row.text || !row.label || seen.has(row.text)) throw new Error('INVALID_FOUNDATION_EVALUATION');
    seen.add(row.text);
    const group = groups[row.label] ||= { total: 0, correct: 0, abstained: 0, wrong: 0 };
    group.total++;
    let result;
    try { result = answer({ message: row.text, locale: /[\u0600-\u06ff]/u.test(row.text) ? 'fa' : 'en' }); } catch { result = { used: true }; }
    if (result?.used === true && result.evidence?.matched === `fbt.foundation.${row.label}` && typeof result.answer === 'string' && result.answer.length >= 100) { correct++; group.correct++; }
    else if (result?.used === false) { abstained++; group.abstained++; failures.push({ input: row.text, kind: 'abstained' }); }
    else { wrong++; group.wrong++; failures.push({ input: row.text, kind: 'wrong-answer' }); }
  }
  for (const text of corpus.negative) {
    if (!text || seen.has(text)) throw new Error('INVALID_FOUNDATION_EVALUATION');
    seen.add(text);
    let result;
    try { result = answer({ message: text }); } catch { result = { used: true }; }
    if (result?.used === false) rejected++;
    else failures.push({ input: text, kind: 'false-accept' });
  }
  const coverage = correct / corpus.positive.length;
  return { version: corpus.version, scope: 'six-topic-bilingual-educational-retrieval',
    positiveTotal: corpus.positive.length, correct, abstained, wrong, coverage,
    negativeTotal: corpus.negative.length, rejected, falseAccepts: corpus.negative.length - rejected,
    groups, failures, gatePassed: coverage >= 0.75 && wrong === 0 && rejected === corpus.negative.length
      && Object.values(groups).every((g) => g.correct / g.total >= 0.5),
    liveModelQualityMeasured: false, generalIntelligenceEstablished: false, externalFoundationModelTrained: false };
}
