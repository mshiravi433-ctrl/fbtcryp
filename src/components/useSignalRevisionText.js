import { useTranslation } from 'react-i18next';

// Route-local copy: does not increase the first-paint English locale bundle.
const copy = {
 en: {
  groupedHoldings: 'Unknown for grouped holdings', modeledLoss: 'Modeled downside (before costs)', volatilityRisk: 'Volatility envelope (not a loss forecast)',
  emptyPortfolio: 'No priced local holdings. Add holdings or calculate an explicit hypothetical allocation above.',
  noLevels: 'No directional trade levels: watch/neutral signals do not define an entry or stop. The range below is a volatility scenario, not a target.',
  rangeLow: 'Volatility range · low', rangeHigh: 'Volatility range · high',
  period: '{{days}}d outlook · {{observed}}d observed · {{samples}} samples',
  window: 'Indicators use at least 30 samples. Short history is not extended to the selected outlook. Live price and external evidence may remain unchanged.',
  portfolioHint: 'Local spot holdings only; connected-wallet balances are not imported. Edit a hypothetical allocation below. No trade is placed.',
  allocation: 'Selected asset value (USD)', other: 'Other holdings / cash (USD)', simulate: 'Calculate scenario', reset: 'Use local holdings',
  invalid: 'Enter both amounts as finite non-negative numbers, with a positive combined total.',
  simulation: 'Hypothetical allocation — not your wallet balance', local: 'Local spot holdings',
  unpriced: '{{n}} holding(s) have no valid quote and are excluded. Totals cover priced holdings only.',
  missingRisk: 'Exposure is available; measured loss estimates need more market history.',
  openPortfolio: 'Manage portfolio', book: 'Priced portfolio value',
  longRisk: 'Loss is modeled for spot holdings when price falls, even if the signal points down. Fees, gaps and other-asset moves are not included.',
 },
 fa: {
  groupedHoldings: 'برای دارایی‌های تجمیعی نامشخص', modeledLoss: 'زیان سناریویی پیش از هزینه', volatilityRisk: 'دامنهٔ نوسان؛ نه پیش‌بینی زیان',
  emptyPortfolio: 'دارایی قیمت‌دار در سبد محلی موجود نیست؛ دارایی ثبت کنید یا تخصیص فرضی بالا را محاسبه کنید.',
  noLevels: 'سطوح معاملهٔ جهت‌دار تعریف نشده‌اند: سیگنال خنثی یا زیرنظر، ورود و حد ضرر ندارد. بازهٔ زیر سناریوی نوسان است، نه هدف معامله.',
  rangeLow: 'بازهٔ نوسان · پایین', rangeHigh: 'بازهٔ نوسان · بالا',
  period: 'افق {{days}} روز · تاریخچهٔ {{observed}} روز · {{samples}} نمونه',
  window: 'اندیکاتورها حداقل ۳۰ نمونه نیاز دارند. تاریخچهٔ کوتاه به اندازهٔ افق انتخابی کش داده نمی‌شود. قیمت زنده و شواهد بیرونی ممکن است ثابت بمانند.',
  portfolioHint: 'فقط دارایی‌های نقدی ثبت‌شده در سبد محلی؛ موجودی کیف پول متصل خودکار وارد نمی‌شود. می‌توانید تخصیص فرضی زیر را محاسبه کنید؛ معامله‌ای انجام نمی‌شود.',
  allocation: 'ارزش دارایی انتخاب‌شده (دلار)', other: 'سایر دارایی‌ها / وجه نقد (دلار)', simulate: 'محاسبهٔ سناریو', reset: 'استفاده از سبد محلی',
  invalid: 'هر دو مبلغ را عدد متناهی و نامنفی وارد کنید؛ مجموع باید بیشتر از صفر باشد.',
  simulation: 'تخصیص فرضی — نه موجودی کیف پول شما', local: 'دارایی‌های نقدی سبد محلی',
  unpriced: '{{n}} دارایی قیمت معتبر ندارند و کنار گذاشته شده‌اند؛ جمع فقط شامل دارایی‌های قیمت‌دار است.',
  missingRisk: 'سهم دارایی محاسبه شد؛ برآورد زیان به تاریخچهٔ بیشتر بازار نیاز دارد.',
  openPortfolio: 'مدیریت پرتفوی', book: 'ارزش بخش قیمت‌دار سبد',
  longRisk: 'زیان برای دارایی نقدی در افت قیمت محاسبه می‌شود، حتی با سیگنال نزولی. کارمزد، شکاف قیمت و تغییر سایر دارایی‌ها لحاظ نشده‌اند.',
 }
};
export default function useSignalRevisionText() {
 const { i18n } = useTranslation();
 const language = i18n.resolvedLanguage || i18n.language || 'en';
 return (key, values = {}) => (copy[language.split('-')[0]]?.[key] || copy.en[key] || key)
  .replace(/\{\{(\w+)\}\}/g, (_, name) => values[name] ?? '');
}
