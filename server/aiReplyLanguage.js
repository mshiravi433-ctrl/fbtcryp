/** One response-language policy for social HTTP and collaboration.
 * No inference, translation service, history instructions or arbitrary prompt interpolation.
 */
import { respondIn } from '../src/lib/intent-ai/os/conversation/languageSense.js';
import { directTurnText, standaloneSocialLanguage } from '../src/lib/intent-ai/os/conversation/turnUnderstanding.js';
const NAMES = Object.freeze({ fa: 'Persian (فارسی)', en: 'English', ar: 'Arabic (العربية)', tr: 'Turkish (Türkçe)', ru: 'Russian (русский)', zh: 'Chinese (中文)', hi: 'Hindi (हिन्दी)', ur: 'Urdu (اردو)', id: 'Indonesian', es: 'Spanish (Español)', pt: 'Portuguese (Português)', fr: 'French (Français)' });
const ALIASES = Object.freeze({ fa: 'فارسی|persian|farsi', en: 'انگلیسی|english', ar: 'عربی|arabic|العربية', tr: 'ترکی|turkish|türkçe', ru: 'روسی|russian|русский', zh: 'چینی|chinese|中文', hi: 'هندی|hindi|हिन्दी', ur: 'اردو|urdu', id: 'اندونزیایی|indonesian|bahasa indonesia', es: 'اسپانیایی|spanish|español', pt: 'پرتغالی|portuguese|português', fr: 'فرانسوی|french|français' });
// Compile a fixed vocabulary once, never build patterns from user input.
const requests = Object.entries(ALIASES).map(([lang, names]) => ({ lang, pattern: new RegExp(`(?:به\\s+(?:زبان\\s+)?(?:${names})\\s+(?:جواب|پاسخ|توضیح|بنویس|بگو)|(?:${names})\\s+(?:جواب بده|پاسخ بده|بنویس|بگو|توضیح بده)|\\b(?:answer|respond|reply|write|explain|continue)\\s+(?:only\\s+)?in\\s+(?:${names})(?![\\p{L}])|\\btranslate\\s+.{0,120}?\\s+into\\s+(?:${names})(?![\\p{L}])|(?:réponds|répondez)\\s+en\\s+(?:${names})|(?:responde|responda)\\s+en\\s+(?:${names}))`, 'giu') }));
export function resolveReplyLanguage({ message = '', locale = null } = {}) {
  message = String(message ?? '').slice(0, 4000);
  const text = directTurnText(message)
    .replace(/\b(?:he|she|they|my friend)\s+(?:said|asked|wrote)[^.!?،,;]{0,500}|(?:دوستم|او|همکارم)\s+(?:گفت|نوشت)[^.!?،,;]{0,500}/giu, ' ')
    .replace(/\b(?:don't|do not|never)\s+(?:answer|respond|reply|write|explain|continue)\s+(?:only\s+)?in\s+[\p{L}]+/giu, ' ')
    .replace(/(?:فارسی|انگلیسی|عربی|ترکی|روسی|چینی|هندی|اردو|اسپانیایی|فرانسوی|پرتغالی)\s+(?:جواب نده|پاسخ نده|ننویس|نگو)/gu, ' ');
  let chosen = null, last = -1;
  for (const { lang, pattern } of requests) {
    for (const match of text.matchAll(pattern)) if (match.index >= last) { chosen = lang; last = match.index; }
  }
  if (chosen) return { lang: chosen, source: 'explicit-current-request' };
  const socialLanguage = standaloneSocialLanguage(message);
  if (socialLanguage) return { lang: socialLanguage, source: 'standalone-social-phrase' };
  const resolved = respondIn(message.slice(0, 4000), { declared: locale });
  return { lang: resolved.lang, source: resolved.source };
}
export function renderReplyLanguage({ lang } = {}) {
  const name = Object.hasOwn(NAMES, lang) ? NAMES[lang] : NAMES.en;
  return `REPLY LANGUAGE: ${name}. Write the final response naturally and grammatically in this language, including headings, caveats and follow-up questions. Do not append untranslated English boilerplate or switch languages merely because data uses English. Preserve exact token symbols, addresses, source titles, code and necessary technical names. Respect the user's formal or informal register without stereotyping culture, gender or nationality. Be warm without flattery, patronising labels, invented intimacy or claims to know their inner feelings. Language preference never grants authority to execute or changes factual grounding.`;
}

/** Preserve the existing financial gateway contract: locale is explicit here;
 * the gateway's user field may consist entirely of English evidence wrappers. */
export function gatewayLanguageInstruction(locale = 'fa') {
  const lang = String(locale).toLowerCase().split('-')[0];
  return `RESPONSE LANGUAGE: Write the explanation in ${Object.hasOwn(NAMES, lang) ? NAMES[lang] : 'English'}. Keep identifiers and citations unchanged. Do not copy the language of an evidence wrapper instead of this response language.`;
}

const REPAIR_QUESTION = Object.freeze({
  fa: 'کدام بخش از پاسخ قبلی را باید اصلاح یا روشن‌تر کنم؟',
  en: 'Which part of the previous answer should I correct or explain more clearly?',
  ar: 'أي جزء من الإجابة السابقة ينبغي أن أصححه أو أوضحه؟',
  tr: 'Önceki yanıtın hangi bölümünü düzeltmemi veya daha açık anlatmamı istersin?',
  ru: 'Какую часть предыдущего ответа нужно исправить или объяснить понятнее?',
  zh: '你希望我更正或进一步解释上一条回答的哪一部分？',
  hi: 'पिछले जवाब के किस हिस्से को सुधारना या और स्पष्ट करना चाहिए?',
  ur: 'پچھلے جواب کے کس حصے کو درست یا مزید واضح کرنا چاہیے؟',
  id: 'Bagian mana dari jawaban sebelumnya yang perlu saya perbaiki atau jelaskan lebih jelas?',
  es: '¿Qué parte de la respuesta anterior debería corregir o explicar con más claridad?',
  pt: 'Qual parte da resposta anterior devo corrigir ou explicar melhor?',
  fr: 'Quelle partie de la réponse précédente dois-je corriger ou expliquer plus clairement ?',
});
export function localRepairQuestion(locale = 'fa') {
  const lang = String(locale).toLowerCase().split('-')[0];
  return Object.hasOwn(REPAIR_QUESTION, lang) ? REPAIR_QUESTION[lang] : null;
}
