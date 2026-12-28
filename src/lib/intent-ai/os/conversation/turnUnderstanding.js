/** Bounded conversational cues, not a diagnosis or a new inference call.
 * No storage, network, model weights, raw-text diagnostics or financial authority.
 * Current user text wins; history only supplies a tentative change of tone.
 */
export const TURN_UNDERSTANDING_SCHEMA = 'fbt.ai-turn-understanding.v1';
export function foldTurn(value) {
  return String(value ?? '').slice(0, 4000).normalize('NFKC')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\u200d]/g, ' ')
    .replace(/[\u064b-\u065f\u0670]/g, '').replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ').trim().toLowerCase();
}
export function directTurnText(value) {
  return foldTurn(value).replace(/«[^»]{0,800}»|“[^”]{0,800}”|"[^"\n]{0,800}"|`[^`]{0,800}`|(?<![\p{L}])'[^'\n]{1,800}'(?![\p{L}])/gu, ' ');
}
/** Negation is local to the named feeling, never a global subtraction. */
export function unnegatedAffectText(value) {
  return directTurnText(value)
    .replace(/(?:عصبانی|ناراحت|نگران|غمگین|خوشحال|هیجان زده|افسرده|تنها|امیدوار)\s*(?:نیستم|نیستیم|نبودم|نیستی)/gu, ' ')
    .replace(/(?:نمی\s*ترسم|ترسی ندارم|نگران نباش|ناراحت نباش)/gu, ' ')
    .replace(/\b(?:(?:i am|i'm|i was|we are|we're)\s+)?(?:not|never)\s+(?:really\s+)?(?:angry|sad|worried|afraid|happy|excited|depressed|lonely|hopeful)\b/giu, ' ')
    .replace(/\b(?:don't|do not)\s+worry\b/giu, ' ');
}
const ABUSE = /(?:^|[^\p{L}\p{N}_])(?:احمق(?:ی|ید|م|ها)?|خنگ(?:ی|م|ه)?|بی\s*شعور(?:ی|ید|م)?|بی\s*عرضه(?:ای|اید|ام)?|مزخرف(?:ه|ی|یه|ید|ات)?|چرت(?:ه|ی)?|گند\s*زدی|کسشر|idiot|stupid|useless|bullshit|fuck(?:ing)?)(?=$|[^\p{L}\p{N}_])/iu;
const SELF = /(?:احمقم|خنگم|بی\s*عقلم|تقصیر\s*خودم|خودمو\s*سرزنش|\b(?:i(?:'m| am)\s+(?:an?\s+)?(?:idiot|stupid|dumb)|my fault)\b)/iu;
const ADDRESSED = /(?:^|[^\p{L}\p{N}_])(?:تو|شما|ربات|بات|جوابت|جواب شما|پاسخت|پاسختون|\byou\b|\byour\b|\bbot\b)(?:[^\p{L}\p{N}_]|$)/iu;
const REPORTED = /(?:دوستم|دوستش|همکارم|برادرم|خواهرم|یکی|او)\s*.{0,55}?(?:گفت|می\s*گه|گفته|صدام کرد)|\b(?:he|she|they|my friend|my coworker)\s+(?:said|says|called|told)\b/iu;
const SITUATION = /(?:بازار|قیمت|وضعیت|روز بد|\b(?:market|price|situation|day)\b)/iu;
const NEGATED_ABUSE = /(?:احمق|خنگ|بی\s*شعور)\s*(?:نیستی|نیستم|نیست)|\b(?:not|never)\s+(?:an?\s+)?(?:idiot|stupid|useless)\b/giu;
const PRAISE = /(?:^|[^\p{L}\p{N}_])(?:آفرین|دمت گرم|عالی(?:ه| بود| شد)?|خوب بود|درست گفتی|کارت خوبه|\b(?:great job|well done|good answer|good job|bravo|excellent|that helped)\b)(?=$|[^\p{L}\p{N}_])/iu;
const THANKS = /(?:ممنون|مرسی|سپاس|دستت درد نکنه|\b(?:thanks|thank you|appreciate it)\b)/iu;
const ENCOURAGE = /(?:ادامه بده|ناامید نشو|کارت (?:خیلی )?(?:خوبه|درسته)|\b(?:keep (?:it up|going)|you can do it|don't give up)\b)/iu;
const REPAIR = /(?:اشتباه (?:گفتی|فهمیدی|بود)|غلط (?:گفتی|بود)|منظورم (?:این|اون|آن) نبود|من اینو نگفتم|نه.{0,35}(?:منظورم|گفتم)|باز(?:م| هم).{0,40}(?:اشتباه|نفهمیدی|خراب)|به سوالم جواب ندادی|جواب(?:ت| قبلی).{0,35}(?:ربط|اشتباه|غلط)|\b(?:that's (?:not what i (?:meant|asked)|wrong)|you (?:misunderstood|missed my point)|wrong answer|wrong again|not what i asked|i meant)\b)/iu;
const COMPLAINT = /(?:کار نمی\s*کنه|هنوز خرابه|بازم خرابه|درست نشد|مشکل حل نشد|این چه وضعشه|بازم تکرار|جواب تکراری|\b(?:still broken|doesn't work|does not work|same (?:wrong )?answer|not fixed|you keep repeating)\b)/iu;
const CONFUSED = /(?:نفهمیدم|متوجه نشدم|ساده تر|واضح تر|گیج شدم|یعنی چی|\b(?:i don't understand|i didn't understand|i'm confused|simpler|what do you mean)\b)/iu;
const WORRY = /(?:نگرانم|می\s*ترسم|استرس دارم|دلشوره|\b(?:i'm worried|i am worried|scared|anxious|i'm afraid)\b)/iu;
const FRUSTRATED = /(?:عصبانی(?:م| هستم)?|کلافه|اعصابم|خسته شدم|\b(?:angry|frustrated|annoyed|fed up)\b)/iu;
const STOP = /^(?:بی\s*خیال|ولش کن|فعلا نمی\s*خوام|دیگه ادامه نده|never mind|leave it|let's stop)(?:[.!،\s]*)$/iu;
const APOLOGY = /(?:ببخشید|معذرت|شرمنده|\b(?:sorry|my apologies)\b)/iu;
const TASK = /(?:[?؟]|چرا|چطور|چگونه|قیمت|کارمزد|کیف پول|بخر|بفروش|خرید|معامله|انتقال|اجرا|ادامه بده|\b(?:why|how|what|price|fee|wallet|buy|sell|trade|transfer|execute|continue|keep going)\b)/iu;

// Fixed phrases, not guesses based on a person's nationality or UI locale.
// Boundary checks also work for non-Latin scripts; no per-turn regex creation.
const INTERNATIONAL = {
  correction: ['لم أقصد ذلك', 'فهمتني خطأ', 'هذا ليس ما قصدته', 'yanlış anladın', 'bunu kastetmedim', 'ты неправильно понял', 'я не это имел в виду', 'ты меня не понял', '你理解错了', '我不是这个意思', 'मेरा मतलब यह नहीं था', 'आपने गलत समझा', 'میرا مطلب یہ نہیں تھا', 'آپ غلط سمجھے', 'bukan itu maksud saya', 'kamu salah paham', 'no es lo que quise decir', 'me entendiste mal', 'não foi isso que eu quis dizer', 'você entendeu errado', 'ce n’est pas ce que je voulais dire', 'tu as mal compris', 'vous avez mal compris'],
  clarification: ['لم أفهم', 'بشكل أبسط', 'daha basit anlat', 'anlamadım', 'я не понимаю', 'объясни проще', '我不明白', '说简单一点', 'मुझे समझ नहीं आया', 'आसान भाषा में', 'مجھے سمجھ نہیں آیا', 'آسان الفاظ میں', 'saya tidak mengerti', 'jelaskan lebih sederhana', 'no entiendo', 'más sencillo', 'não entendi', 'mais simples', 'je ne comprends pas', 'plus simplement'],
  appreciation: ['شكرا', 'أحسنت', 'teşekkürler', 'eline sağlık', 'спасибо', 'отличная работа', '谢谢', '做得好', 'धन्यवाद', 'बहुत अच्छा', 'شکریہ', 'بہت خوب', 'terima kasih', 'bagus sekali', 'gracias', 'buen trabajo', 'obrigado', 'obrigada', 'bom trabalho', 'merci', 'bon travail'],
  encouragement: ['واصل العمل', 'استمر هكذا', 'böyle devam et', 'продолжай в том же духе', '继续加油', 'ऐसे ही जारी रखो', 'اسی طرح جاری رکھیں', 'teruskan', 'sigue así', 'continue assim', 'continue comme ça'],
  apology: ['آسف', 'أعتذر', 'özür dilerim', 'извини', 'извините', '对不起', 'माफ़ कीजिए', 'معاف کیجیے', 'maaf', 'lo siento', 'desculpa', 'désolé', 'désolée'],
};
const localePatterns = Object.entries(INTERNATIONAL).map(([act, phrases]) => ({ act,
  re: new RegExp(`(?:^|[^\\p{L}\\p{N}_])(?:${phrases.map(phrase => foldTurn(phrase).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?=$|[^\\p{L}\\p{N}_])`, 'iu')
}));
function localizedActs(text) { return new Set(localePatterns.filter(({ re }) => re.test(text)).map(({ act }) => act)); }
function abuseTarget(message) {
  const original = directTurnText(message);
  const text = original.replace(NEGATED_ABUSE, ' ');
  const targets = [];
  // Contrast starts a new assertion: reported abuse in the first clause must
  // not erase a direct insult in a later one (or vice versa).
  for (const clause of text.split(/[.!?؟؛;،,]+|\b(?:but|however)\b|(?: ولی | اما |(?= و تو ))/iu)) {
    if (!ABUSE.test(clause)) continue;
    targets.push(REPORTED.test(clause) || /\b(?:if someone|suppose someone)\b|اگر کسی/iu.test(clause) ? 'third_party'
      : SELF.test(clause) ? 'self' : ADDRESSED.test(clause) ? 'assistant'
        : SITUATION.test(clause) ? 'situation' : 'unknown');
  }
  return ['assistant', 'self', 'third_party', 'situation', 'unknown'].find(target => targets.includes(target))
    || (ABUSE.test(foldTurn(message)) ? 'quoted_or_negated' : 'none');
}
const NEGATIVE_ASSESSMENT = /(?:عالی نیست|خوب نبود|کمک نکرد|به درد نمی\s*خوره|\b(?:not (?:great|helpful|good)|didn't help|did not help)\b)/iu;

function readCues(message) {
  const text = directTurnText(message), affect = unnegatedAffectText(message);
  const target = abuseTarget(message);
  const abuse = !['none', 'quoted_or_negated'].includes(target);
  const localized = localizedActs(text);
  const reported = target === 'third_party';
  const repair = REPAIR.test(text) || localized.has('correction');
  const complaint = COMPLAINT.test(text) || NEGATIVE_ASSESSMENT.test(text);
  const confused = CONFUSED.test(text) || localized.has('clarification');
  const positiveText = text.replace(/(?:عالی نیست|خوب نبود)|\bnot (?:great|helpful|good)\b/giu, ' ');
  const positive = PRAISE.test(positiveText) || THANKS.test(positiveText) || localized.has('appreciation');
  const encourage = ENCOURAGE.test(text) || localized.has('encouragement');
  const irony = PRAISE.test(positiveText) && (repair || complaint);
  const playful = /(?:شوخی (?:کردم|می کنم|بود)|\b(?:just kidding|only joking|jk)\b)/iu.test(text);
  let act = repair ? 'correction' : complaint ? 'complaint' : confused ? 'clarification'
    : String(message).length <= 4000 && STOP.test(text) ? 'disengage' : abuse && target === 'assistant' ? 'directed_abuse'
      : reported && abuse ? 'reported_abuse' : encourage ? 'encouragement'
        : positive ? 'appreciation' : playful ? 'playful' : (APOLOGY.test(text) || localized.has('apology')) ? 'apology' : 'ordinary';
  if (playful && act === 'directed_abuse') act = 'playful';
  const tone = irony || complaint ? 'frustrated'
    : playful ? 'playful'
    : abuse && target === 'assistant' ? 'hostile'
      : WORRY.test(affect) ? 'concerned' : FRUSTRATED.test(affect) ? 'frustrated'
        : /(?:ناراحتم|غمگینم|دلم گرفته|داغونم|حالم (?:خیلی )?بده|\b(?:i'm sad|i am sad|i feel awful|i feel overwhelmed)\b)/iu.test(affect) ? 'low'
          : /(?:خوشحالم|ذوق دارم|خیالم راحت شد|\b(?:i'm happy|i am happy|i feel relieved)\b)/iu.test(affect) ? 'positive'
        : positive && !abuse && !repair ? 'warm' : 'neutral';
  return { act, tone, target, repair, complaint, positive, irony,
    quoted: text !== foldTurn(message), negated: affect !== text, playful, selfCritical: abuse && target === 'self' };
}
export function understandTurn({ message = '', messages = [] } = {}) {
  const text = directTurnText(message), cues = readCues(message);
  const preferenceText = text.replace(/(?:خلاصه نکن|کوتاه نکن|ساده نکن)|\b(?:don't|do not) (?:be brief|simplify|summarize)\b/giu, ' ');
  // Only the last actual user turn can inform trajectory. Assistant, system,
  // tool, arbitrary role names and older emotions cannot become user facts.
  const prior = (Array.isArray(messages) ? messages.slice(-12) : []).filter(row => row?.role === 'user' && typeof row.content === 'string').slice(-1)[0];
  const past = prior ? readCues(prior.content.slice(0, 1500)) : null;
  const negative = tone => ['hostile', 'frustrated', 'concerned', 'low'].includes(tone);
  const trajectory = !past ? 'unknown' : negative(past.tone) && !negative(cues.tone) ? 'cooling'
    : negative(cues.tone) && !negative(past.tone) ? 'rising' : 'stable';
  return {
    schema: TURN_UNDERSTANDING_SCHEMA, version: '1.1.0',
    act: cues.act, toneCue: cues.tone, target: cues.target, trajectory,
    certainty: cues.irony || cues.playful || cues.target === 'unknown' ? 'tentative' : 'textual-cue',
    feedback: { positive: cues.positive, repairRequested: cues.repair || cues.complaint, possibleIrony: cues.irony },
    selfCritical: cues.selfCritical,
    preferences: {
      length: /(?:خلاصه|کوتاه(?:تر| تر)?|فقط نتیجه|بدون مقدمه|\b(?:brief|shorter|concise|no preamble)\b)/iu.test(preferenceText) ? 'short'
        : /(?:مفصل|با جزئیات|مرحله به مرحله|گام به گام|\b(?:in detail|step by step|detailed)\b)/iu.test(preferenceText) ? 'detailed' : 'unspecified',
      plainLanguage: /(?:ساده تر|روان تر|ساده بگو|\b(?:simpler|plain language|simple words)\b)/iu.test(preferenceText),
      examples: /(?:مثال بزن|با مثال|یه مثال|\b(?:give an example|with examples)\b)/iu.test(preferenceText),
    },
    context: { quotedLanguage: cues.quoted, negatedAffect: cues.negated, hasPriorUserTurn: Boolean(past) },
    hasTask: TASK.test(text),
    mentalHealthDiagnosed: false, executionAuthorized: false,
  };
}
const OBLIGATIONS = Object.freeze({
  correction: 'Treat this as a correction of the previous answer: use recent context to identify the mismatch, state the corrected scope, then answer it. Do not repeat the rejected answer or blindly agree that an unverified factual claim is true.',
  complaint: 'Address the concrete failure or unmet request first. Acknowledge it once, give a verifiable next step, and never claim it was fixed or executed without evidence.',
  clarification: 'Re-explain the same issue in simpler words with one concrete example, not the same jargon. Ask one focused question only if the referent is genuinely missing.',
  directed_abuse: 'Do not retaliate, mirror insults, lecture or grovel. If there is a substantive request, answer it directly; otherwise keep the response short and invite a concrete correction.',
  reported_abuse: 'The insulting words are reported speech about someone else, not abuse aimed at you. Respond to the person’s actual question; do not defend yourself or endorse the insult.',
  encouragement: 'Accept encouragement briefly and continue the actual task when requested. Praise is not evidence of factual correctness or permission for financial actions.',
  appreciation: 'Acknowledge briefly and naturally, without flattery or an unsolicited sales pitch. Answer any accompanying question.',
  playful: 'The user explicitly signaled a joke. Keep a light, respectful tone without escalating insults, intimacy or mockery; still answer the real question.',
  apology: 'Accept the apology without shaming or demanding politeness; return to the actual request.',
  disengage: 'Respect their wish to stop this conversation. Do not pressure them or claim a pending order, subscription or transaction has been cancelled.',
});
export function renderTurnUnderstanding(read) {
  if (read?.schema !== TURN_UNDERSTANDING_SCHEMA) return '';
  const lines = [];
  if (Object.hasOwn(OBLIGATIONS, read.act)) lines.push(OBLIGATIONS[read.act]);
  if (read.toneCue === 'concerned') lines.push('The wording may signal worry. Acknowledge briefly, give one manageable next step, and do not promise safety, recovery or certainty.');
  if (read.toneCue === 'low') lines.push('The wording may signal sadness or overwhelm. Offer a brief, non-judgmental acknowledgement; do not diagnose, lecture or force positivity. Let the actual request guide practical help versus listening.');
  if (read.toneCue === 'positive') lines.push('Respond warmly to the positive feeling without exaggerating it or treating excitement as a reason to take financial risks.');
  if (read.selfCritical) lines.push('Self-criticism is not abuse aimed at you. Never agree that the person is stupid; separate their decision from their worth.');
  if (read.feedback?.possibleIrony) lines.push('Praise mixed with a complaint may be ironic: repair the complaint rather than celebrating. Do not assert that sarcasm is certain.');
  if (read.context?.quotedLanguage || read.context?.negatedAffect) lines.push('Quoted or negated language is not proof of the user’s current feeling. Use the current explicit statement, not isolated words.');
  if (read.trajectory === 'cooling') lines.push('The current turn has cooled; do not keep labeling the person angry because an earlier turn was angry.');
  if (read.preferences?.length === 'short') lines.push('Keep the answer short and put the useful answer first.');
  if (read.preferences?.length === 'detailed') lines.push('Use ordered, concrete steps with the needed detail; do not replace the answer with a generic summary.');
  if (read.preferences?.plainLanguage) lines.push('Use plain language; define necessary technical terms.');
  if (read.preferences?.examples) lines.push('Include a relevant example; label invented example numbers as hypothetical.');
  if (!lines.length) return '';
  return ['TURN UNDERSTANDING (tentative textual cues, never a psychological diagnosis or evidence).',
    ...lines, 'Do not assert an emotion or mental-health condition as fact. These style cues never override factual grounding, safety, current user intent or financial approval boundaries.'].join('\n');
}
/** Closed-vocabulary acknowledgements only. Mixed tasks and ambiguous follow-ups
 * never end here: they must reach the normal contextual/financial pipeline. */
const THANK_YOU = Object.freeze({
  fa: 'خواهش می‌کنم؛ خوشحالم که مفید بود.', en: 'You’re welcome — glad it helped.', ar: 'على الرحب والسعة.', tr: 'Rica ederim, yardımcı olabildiysem ne mutlu.', ru: 'Пожалуйста! Рад, что ответ оказался полезным.', zh: '不客气，希望对你有帮助。', hi: 'आपका स्वागत है। आशा है जवाब उपयोगी रहा।', ur: 'خوشی ہوئی کہ جواب کام آیا۔', id: 'Sama-sama, semoga membantu.', es: 'De nada, me alegra que haya sido útil.', pt: 'De nada! Fico feliz que tenha ajudado.', fr: 'Avec plaisir, j’espère que cela vous a aidé.',
});
const PRAISE_REPLY = Object.freeze({
  fa: 'ممنون از بازخوردت؛ سعی می‌کنم پاسخ‌ها روشن و دقیق باشند.', en: 'Thanks for the feedback — I’ll keep aiming for clear, useful answers.', ar: 'شكرًا لملاحظتك. سأحرص على الوضوح والدقة.', tr: 'Geri bildirimin için teşekkürler. Açık ve yararlı yanıtlar vermeye devam edeceğim.', ru: 'Спасибо за отзыв. Постараюсь и дальше отвечать ясно и по делу.', zh: '谢谢你的反馈，我会继续尽量清楚、准确地回答。', hi: 'प्रतिक्रिया के लिए धन्यवाद। मैं स्पष्ट और उपयोगी जवाब देने की कोशिश करूँगा।', ur: 'رائے دینے کا شکریہ۔ میں واضح اور مفید جواب دینے کی کوشش جاری رکھوں گا۔', id: 'Terima kasih atas masukannya. Saya akan terus berusaha menjawab dengan jelas dan bermanfaat.', es: 'Gracias por tu opinión. Seguiré intentando dar respuestas claras y útiles.', pt: 'Agradeço o retorno. Vou continuar buscando respostas claras e úteis.', fr: 'Merci pour votre retour. Je continuerai à privilégier des réponses claires et utiles.',
});
const ACK_PHRASES = [
  ['fa', 'ممنون|ممنونم|مرسی|خیلی ممنون|سپاس|سپاسگزارم|دستت درد نکنه', 'آفرین|عالی|عالیه|عالی بود|عالی شد|خیلی خوب بود|دمت گرم'],
  ['en', 'thanks|thank you|thanks a lot', 'great job|good job|well done|bravo|excellent'],
  ['ar', 'شكرا|شكرا لك', 'أحسنت'], ['tr', 'teşekkürler|teşekkür ederim', 'eline sağlık'],
  ['ru', 'спасибо', 'отличная работа'], ['zh', '谢谢|谢谢你', '做得好'], ['hi', 'धन्यवाद', 'बहुत अच्छा'],
  ['ur', 'شکریہ', 'بہت خوب'], ['id', 'terima kasih', 'bagus sekali'], ['es', 'gracias|muchas gracias', 'buen trabajo'],
  ['pt', 'obrigado|obrigada', 'bom trabalho'], ['fr', 'merci|merci beaucoup', 'bon travail'],
].flatMap(([lang, thanks, praise]) => [[thanks, 'thanks'], [praise, 'praise']].flatMap(([words, kind]) => words.split('|').map(word => [foldTurn(word), { lang, kind }])));
const ACK_LOOKUP = new Map(ACK_PHRASES);
function acknowledgement(message) {
  if (typeof message !== 'string' || message.length > 200) return null;
  return ACK_LOOKUP.get(foldTurn(message).replace(/[!؟?.,،🙏👍❤️❤😊👏\s]+$/gu, '').trim()) || null;
}
export function standaloneSocialLanguage(message) { return acknowledgement(message)?.lang || null; }
export function localSocialAcknowledgement({ message = '', locale = 'fa' } = {}) {
  const cue = acknowledgement(message);
  if (!cue) return null;
  const lang = String(locale).toLowerCase().split('-')[0];
  const table = cue.kind === 'thanks' ? THANK_YOU : PRAISE_REPLY;
  // An unsupported language must not silently become English.
  return Object.hasOwn(table, lang) ? table[lang] : null;
}
