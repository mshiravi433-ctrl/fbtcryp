/* The gateway's locale is explicit; generated English evidence wrappers must
 * not silently override the user's requested output language. Fixed strings
 * only: a client locale is not a prompt-injection channel. */
const NAMES = Object.freeze({
  fa: "Persian",
  en: "English",
  ar: "Arabic",
  tr: "Turkish",
  ru: "Russian",
  zh: "Chinese",
  hi: "Hindi",
  ur: "Urdu",
  id: "Indonesian",
  es: "Spanish",
  pt: "Portuguese",
  fr: "French",
});
export function gatewayLanguageInstruction(locale = "fa") {
  const lang = String(locale).toLowerCase().split("-")[0];
  return `RESPONSE LANGUAGE: Write the explanation in ${NAMES[lang] || "English"}. Keep identifiers and citations unchanged. Do not copy the language of an evidence wrapper instead of this response language.`;
}
