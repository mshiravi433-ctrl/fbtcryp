/** Small supervised paraphrase retriever. No network, persistence or execution.
 * Fitted only by the offline trainer; production never learns from chat.
 * Similarity is a retrieval score, NOT a probability or intelligence score.
 */
export const FOUNDATIONS_MODEL_SCHEMA = 'fbt.foundations.tfidf.v1';
export function normalizeFoundationText(text = '') {
  return String(text).normalize('NFKC').toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[\u200c\u200e\u200f]/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}
const STOP = new Set('what is are the a an of in to and does do how why can you explain me please about with difference between یعنی چی چیه چیست را رو و یا به از در برای لطفا بده توضیح چه چرا چگونه چطور'.split(' '));
function features(text) {
  const words = normalizeFoundationText(text).split(' ').filter((w) => w.length > 1 && !STOP.has(w));
  const counts = new Map();
  for (const word of words) {
    counts.set(`w:${word}`, (counts.get(`w:${word}`) || 0) + 1);
    const padded = `^${word}$`;
    for (let i = 0; i < padded.length - 2; i++) {
      const key = `c:${padded.slice(i, i + 3)}`;
      counts.set(key, (counts.get(key) || 0) + 0.3);
    }
  }
  return counts;
}
function vectorize(text, idf) {
  const out = {};
  let norm = 0;
  for (const [key, count] of features(text)) {
    if (!Object.hasOwn(idf, key)) continue;
    const weight = (1 + Math.log1p(count)) * idf[key] * (key.startsWith('c:') ? 0.3 : 1);
    out[key] = weight; norm += weight * weight;
  }
  norm = Math.sqrt(norm) || 1;
  for (const key of Object.keys(out)) out[key] = Number((out[key] / norm).toFixed(8));
  return out;
}
export function fitFoundationModel(corpus) {
  if (corpus?.schema !== 'fbt.foundations.training.v1' || !Array.isArray(corpus.examples) || !corpus.examples.length) throw new Error('INVALID_FOUNDATION_CORPUS');
  const seen = new Set(), df = new Map();
  for (const row of corpus.examples) {
    const normalized = normalizeFoundationText(row.text);
    if (!normalized || seen.has(normalized) || !/^[a-z][a-z-]+$/.test(row.label)) throw new Error('INVALID_FOUNDATION_EXAMPLE');
    seen.add(normalized);
    for (const key of features(row.text).keys()) df.set(key, (df.get(key) || 0) + 1);
  }
  const idf = Object.fromEntries([...df].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, count]) => [key, Number((1 + Math.log((corpus.examples.length + 1) / (count + 1))).toFixed(8))]));
  return { schema: FOUNDATIONS_MODEL_SCHEMA, version: corpus.version, trainingExamples: corpus.examples.length,
    minScore: 0.36, minMargin: 0.08, idf,
    examples: corpus.examples.map((row) => ({ label: row.label, vector: vectorize(row.text, idf) })) };
}
export function predictFoundation(text, model) {
  if (typeof text !== 'string' || text.length > 400 || model?.schema !== FOUNDATIONS_MODEL_SCHEMA) return { label: null, reason: 'invalid-input' };
  const query = vectorize(text, model.idf);
  const scores = new Map();
  for (const example of model.examples) {
    let score = 0;
    for (const [key, weight] of Object.entries(query)) score += weight * (example.vector[key] || 0);
    scores.set(example.label, Math.max(scores.get(example.label) || 0, score));
  }
  const ranked = [...scores].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const score = ranked[0]?.[1] || 0, margin = score - (ranked[1]?.[1] || 0);
  const label = score >= model.minScore && margin >= model.minMargin ? ranked[0][0] : null;
  return { label, score, margin, reason: label ? 'matched' : 'abstained' };
}
