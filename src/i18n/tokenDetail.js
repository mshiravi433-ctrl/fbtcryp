import i18n from './index';

// Route-scoped research copy: do not grow the eager English first-paint bundle.
// A dedicated namespace also survives loading a language's base locale later.
export const tokenDetailCopy = {
  "en": {
    "workspace": {
      "label": "Chart workspace",
      "forecast": "Forecast",
      "risk": "AI risk",
      "riskUnavailable": "Contract-security scanning is not available for this asset or network. No scan does not mean low risk.",
      "riskScope": "Contract scan · {{symbol}} on {{chain}}. Covers this contract, not the native asset or the whole network.",
      "historyMethod": "Last observation per UTC date. Only the latest consecutive dates are measured; gaps are not filled. Today may be incomplete."
    },
    "compare": {
      "spread": "Return spread · A − B",
      "pp": "{{value}} pp",
      "method": "{{count}} shared UTC dates · last available observation each day. Missing dates are excluded, not interpolated. Volatility is withheld across gaps.",
      "rebasedNote": "Both lines start at 100 on the first shared UTC date. The chart compares relative movement, not token prices; raw prices stay in the tooltip.",
      "metrics": "Comparison metrics",
      "all": "All metrics",
      "market": "Market structure",
      "movement": "Price & risk"
    },
    "smartMoney": {
      "shareMethod": "Buy share of measured buy + sell USD. Inherits the evidence basis above; not proof of smart-wallet activity or a buy signal.",
      "readAt": "Report prepared"
    },
    "sessions": {
      "title": "Inside the observed moves",
      "counts": "{{up}} up · {{down}} down · {{flat}} flat out of {{total}} consecutive moves (flat: within ±0.05%).",
      "best": "Best observed move",
      "worst": "Worst observed move"
    }
  },
  "fa": {
    "workspace": {
      "label": "میز تحلیل توکن",
      "forecast": "پیش‌بینی",
      "risk": "ریسک AI",
      "riskUnavailable": "اسکن امنیت قرارداد برای این دارایی یا شبکه در دسترس نیست. نبود اسکن به معنی کم‌ریسک بودن نیست.",
      "riskScope": "اسکن قراردادِ {{symbol}} در {{chain}}؛ فقط همین قرارداد را پوشش می‌دهد، نه دارایی بومی یا کل شبکه.",
      "historyMethod": "آخرین مشاهدهٔ هر روز به وقت UTC؛ فقط روزهای متوالی اخیر بررسی می‌شوند و فاصله‌های خالی پر نمی‌شوند. دادهٔ امروز ممکن است کامل نباشد."
    },
    "compare": {
      "spread": "اختلاف بازده · A − B",
      "pp": "{{value}} واحد درصد",
      "method": "{{count}} تاریخ مشترک UTC · آخرین مشاهدهٔ هر روز. روزهای فاقد داده حذف می‌شوند، نه درون‌یابی. در صورت فاصلهٔ خالی، نوسان روزانه نمایش داده نمی‌شود.",
      "rebasedNote": "هر دو خط در اولین تاریخ مشترک UTC از ۱۰۰ شروع می‌شوند؛ مقایسهٔ حرکت نسبی است، نه قیمت توکن. قیمت اصلی در راهنمای نمودار باقی است.",
      "metrics": "معیارهای مقایسه",
      "all": "همهٔ معیارها",
      "market": "ساختار بازار",
      "movement": "قیمت و ریسک"
    },
    "smartMoney": {
      "shareMethod": "سهم خرید از مجموع دلارِ خرید و فروشِ اندازه‌گیری‌شده؛ با همان مبنای دادهٔ بالا. نه اثبات فعالیت کیف‌پول هوشمند، نه سیگنال خرید.",
      "readAt": "زمان تهیهٔ گزارش"
    },
    "sessions": {
      "title": "درون حرکت‌های ثبت‌شده",
      "counts": "{{up}} صعودی · {{down}} نزولی · {{flat}} خنثی از {{total}} تغییر متوالی (خنثی: در محدودهٔ ±۰٫۰۵٪).",
      "best": "بهترین تغییر ثبت‌شده",
      "worst": "بدترین تغییر ثبت‌شده"
    }
  },
  "ar": {
    "workspace": {
      "label": "مساحة تحليل الرمز",
      "forecast": "التوقع",
      "risk": "مخاطر AI",
      "riskUnavailable": "فحص أمان العقد غير متاح لهذا الأصل أو الشبكة. غياب الفحص لا يعني انخفاض المخاطر.",
      "riskScope": "فحص عقد {{symbol}} على {{chain}}. يغطي هذا العقد فقط، لا الأصل الأصلي أو الشبكة بأكملها.",
      "historyMethod": "آخر مشاهدة لكل يوم بتوقيت UTC. تُقاس أحدث الأيام المتتالية فقط ولا تُملأ الفجوات. قد تكون بيانات اليوم غير مكتملة."
    },
    "compare": {
      "spread": "فرق العائد · A − B",
      "pp": "{{value}} نقطة مئوية",
      "method": "{{count}} تواريخ UTC مشتركة · آخر مشاهدة يومية. تُستبعد التواريخ المفقودة دون استيفاء. لا يُعرض التذبذب اليومي عبر الفجوات.",
      "rebasedNote": "يبدأ الخطان من ١٠٠ في أول تاريخ UTC مشترك لمقارنة الحركة النسبية، لا أسعار الرموز. تبقى الأسعار الأصلية في تلميح الرسم.",
      "metrics": "معايير المقارنة",
      "all": "جميع المعايير",
      "market": "هيكل السوق",
      "movement": "السعر والمخاطر"
    },
    "smartMoney": {
      "shareMethod": "حصة الشراء من مجموع دولارات الشراء والبيع المقاسة، وفق أساس الأدلة أعلاه؛ ليست إثباتاً لنشاط محافظ ذكية أو إشارة شراء.",
      "readAt": "وقت إعداد التقرير"
    },
    "sessions": {
      "title": "داخل التحركات المرصودة",
      "counts": "{{up}} صعود · {{down}} هبوط · {{flat}} استقرار من {{total}} تحركات متتالية (استقرار ضمن ±٠٫٠٥٪).",
      "best": "أفضل تحرك مرصود",
      "worst": "أسوأ تحرك مرصود"
    }
  }
};
for (const [language, copy] of Object.entries(tokenDetailCopy)) {
  i18n.addResourceBundle(language, 'tokenDetail', copy, true, true);
}
