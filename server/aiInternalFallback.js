/* The offline rule path must never invent a market read, directional bias,
 * consensus, numeric confidence, on-chain flows, or completed execution. */
import { isConceptualQuestion } from "./aiQuestionShape.js";
const names = {
  persian: "fa",
  english: "en",
  arabic: "ar",
  turkish: "tr",
  russian: "ru",
  chinese: "zh",
  hindi: "hi",
  urdu: "ur",
  indonesian: "id",
  spanish: "es",
  portuguese: "pt",
  french: "fr",
};
const notices = {
  fa: "اتصال به مدل خارجی تأیید نشده است. این پاسخ قاعده‌محور داخلی است؛ تحلیل زنده بازار یا حساب و اجرای تراکنش انجام نشده است.",
  en: "No external model response is verified. This is an internal rule-based response; no live market/account analysis or transaction execution has been performed.",
  ar: "لم يتم التحقق من استجابة نموذج خارجي. هذا رد داخلي قائم على القواعد؛ لم يتم إجراء تحليل حي للسوق أو الحساب أو تنفيذ معاملة.",
  tr: "Harici bir model yanıtı doğrulanmadı. Bu, kurallara dayalı dahili bir yanıttır; canlı piyasa veya hesap analizi ya da işlem yürütme yapılmadı.",
  ru: "Ответ внешней модели не подтверждён. Это внутренний ответ на основе правил; анализ рынка или счёта в реальном времени и выполнение транзакций не проводились.",
  zh: "尚未验证外部模型的响应。这是内部规则回复；未进行实时市场或账户分析，也未执行交易。",
  hi: "बाहरी मॉडल की प्रतिक्रिया सत्यापित नहीं है। यह आंतरिक नियम-आधारित उत्तर है; वास्तविक समय में बाजार या खाते का विश्लेषण और लेनदेन निष्पादन नहीं हुआ है।",
  ur: "بیرونی ماڈل کے جواب کی تصدیق نہیں ہوئی۔ یہ داخلی اصولوں پر مبنی جواب ہے؛ براہ راست مارکیٹ یا اکاؤنٹ کا تجزیہ اور لین دین کا اجرا نہیں ہوا۔",
  id: "Respons model eksternal belum terverifikasi. Ini adalah respons internal berbasis aturan; analisis pasar atau akun secara langsung dan eksekusi transaksi belum dilakukan.",
  es: "No se ha verificado una respuesta de un modelo externo. Esta es una respuesta interna basada en reglas; no se ha realizado análisis en vivo del mercado o de la cuenta ni se ha ejecutado una transacción.",
  pt: "Nenhuma resposta de modelo externo foi verificada. Esta é uma resposta interna baseada em regras; não houve análise ao vivo do mercado ou da conta nem execução de transação.",
  fr: "Aucune réponse de modèle externe n’est vérifiée. Il s’agit d’une réponse interne fondée sur des règles ; aucune analyse en direct du marché ou du compte ni aucune exécution de transaction n’a été effectuée.",
};
export function internalFallback({
  system = "",
  user = "",
  json = false,
} = {}) {
  const explicit = String(system).match(
    /(?:explanation in|answer only in|answer in|write in)\s+(Persian|English|Arabic|Turkish|Russian|Chinese|Hindi|Urdu|Indonesian|Spanish|Portuguese|French)\b/i,
  );
  const lang = explicit
    ? names[explicit[1].toLowerCase()]
    : /[\u0600-\u06ff]/.test(user)
      ? "fa"
      : "en";
  let text = notices[lang];
  if (isConceptualQuestion(user) && ["fa", "en"].includes(lang)) {
    const fa = lang === "fa",
      concepts = [];
    if (/diversif|تنوع/u.test(String(user).toLowerCase()))
      concepts.push(
        fa
          ? "تنوع‌بخشی یعنی پخش مواجهه میان دارایی‌ها و منابع ریسک متفاوت؛ همبستگی بالا می‌تواند اثر آن را کم کند و زیان را حذف نمی‌کند."
          : "Diversification spreads exposure across different assets and risk sources; high correlations can reduce its benefit and it does not eliminate loss.",
      );
    if (/scenario|سناریو|فرضی/u.test(String(user).toLowerCase()))
      concepts.push(
        fa
          ? "سناریوی فرضی پیامد یک فرض مشخص را بررسی می‌کند، نه اینکه وقوع آن را پیش‌بینی یا احتمال آن را اثبات کند. برای محاسبه، ورودی و هزینه‌ها باید صریح باشند."
          : "A hypothetical scenario examines consequences of an explicit assumption; it does not predict that event or prove its probability. Inputs and costs must be explicit before calculation.",
      );
    if (/slippage|اسلیپیج|لغزش/u.test(String(user).toLowerCase()))
      concepts.push(
        fa
          ? "لغزش تفاوت نتیجه مورد انتظار و اجرای واقعی معامله است؛ نقدشوندگی، اندازه سفارش و تغییر قیمت بر آن اثر دارند."
          : "Slippage is the difference between the expected and actual execution outcome; liquidity, order size and price movement affect it.",
      );
    if (/impermanent|ناپایدار|ایمپرمننت/u.test(String(user).toLowerCase()))
      concepts.push(
        fa
          ? "زیان ناپایدار تفاوت ارزش پوزیشن تأمین نقدینگی با نگهداری همان دارایی‌های اولیه است. کارمزد و هزینه خروج باید جداگانه اندازه‌گیری شوند."
          : "Impermanent loss compares a liquidity position with holding the original assets; earned fees and exit costs must be measured separately.",
      );
    if (concepts.length) text += "\n\n" + concepts.join("\n");
  }
  if (!json) return text;
  return JSON.stringify({
    schema: "fbt.ai-internal-unavailable.v1",
    ok: false,
    status: "unavailable",
    source: "internal-rules",
    reason: "NO_VERIFIED_MODEL_OR_MARKET_DATA",
    language: lang,
    text,
    bias: null,
    confidence: null,
    headline: null,
    summary: text,
    technical: null,
    market: null,
    onchain: null,
    sentiment: null,
    conclusion: null,
    agree: null,
    disagree: null,
    range: null,
    drivers: [],
    risks: [],
    invalidation: null,
    canExecute: false,
    canSign: false,
  });
}
