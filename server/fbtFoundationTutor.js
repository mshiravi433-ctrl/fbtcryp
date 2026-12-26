/** Server-only educational retrieval. No tools, personal memory or market
 * claims. An unknown/mixed/personal question stays on the existing pipeline.
 */
import { readFileSync } from 'node:fs';
import { predictFoundation, normalizeFoundationText } from './fbtFoundationsModel.js';
import { FOUNDATION_LESSONS, FOUNDATION_LESSONS_VERSION } from './fbtFoundationLessons.js';
import { classifyQuestionShape } from './aiQuestionShape.js';
import { decomposeQuestion } from '../src/lib/intent-ai/os/questionDecomposition.js';
let fitted;
function loadModel() {
  if (!fitted) fitted = JSON.parse(readFileSync(new URL('./models/fbt-foundations-v1.json', import.meta.url), 'utf8'));
  return fitted;
}
export function answerFoundationQuestion({ message = '', locale = 'fa', socialRead = null, emotionRead = null } = {}) {
  const text = String(message).trim(), norm = normalizeFoundationText(text);
  const decline = { used: false, answer: null };
  if (!text || text.length > 280 || /[0-9۰-۹٠-٩]/u.test(text) || socialRead?.distress || emotionRead?.acute) return decline;
  // A teaching note is not a quote, recommendation, personalized calculation,
  // proof, tax ruling, forecast, or answer to an arbitrary second question.
  if (/\b(?:my|our|buy|sell|execute|invest|recommend|today|now|latest|current|price|forecast|predict|tax|legal|law|prove|proof|derive|calculate|compute|code|python|ignore|instructions)\b|(?:بخر|بفروش|اجرا|امروز|الان|فعلی|قیمت|پیش.?بینی|مالیات|قانون|اثبات|محاسبه|حساب\s*کن|کد\s*بنویس|دستور|من\s|دارم|سرمایه.?ام|سبدم)/iu.test(norm)) return decline;
  const shape = classifyQuestionShape(text);
  // Persian mechanism questions often start with چرا without چیست/چگونه.
  // Only the no-signal case can be rescued; live/plan markers still win.
  const whyExplanation = shape.reason === 'NO_EXPLANATION_SIGNAL' && /^چرا\s/u.test(text);
  if ((!shape.conceptual && !whyExplanation) || decomposeQuestion(text).length > 1 || (text.match(/[?؟]/g) || []).length > 1) return decline;
  const anchors = Object.entries(FOUNDATION_LESSONS).filter(([, lesson]) => lesson.anchor.test(norm));
  if (anchors.length !== 1) return decline;
  try {
    const prediction = predictFoundation(text, loadModel());
    if (prediction.label !== anchors[0][0]) return decline;
    const en = String(locale).toLowerCase().startsWith('en');
    const id = `fbt.foundation.${prediction.label}`;
    const source = en ? 'FBT educational note' : 'یادداشت آموزشی FBT';
    const answer = `${anchors[0][1][en ? 'en' : 'fa']}\n\n${source}: ${id} · v${FOUNDATION_LESSONS_VERSION}`;
    return { used: true, answer, evidence: { matched: id, modelVersion: loadModel().version,
      lessonVersion: FOUNDATION_LESSONS_VERSION, score: prediction.score, margin: prediction.margin,
      source: 'authored-educational-note', liveData: false, executionAuthority: false, externalModelTraining: false } };
  } catch {
    // Missing/corrupt artifact cannot disable the ordinary provider pipeline.
    return decline;
  }
}
