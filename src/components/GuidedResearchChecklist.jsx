import { useEffect, useState } from 'react';

const checks = {
  IDENTITY_MISMATCH: ['هویت دارایی را دوباره انتخاب و با شبکه و قرارداد تطبیق بده.', 'Reselect the instrument and verify its network and contract identity.'],
  REFRESH_PRICES: ['قیمت همین دارایی‌های انتخابی را با زمان معتبر دوباره دریافت کن.', 'Refresh these selected instruments’ prices with verified quote times.'],
  LOAD_HISTORY: ['برای همین دارایی تاریخچهٔ معتبر و کافی دریافت کن؛ نمودار دارایی دیگر جایگزین نیست.', 'Obtain enough verified history for this instrument; another asset’s chart is not a substitute.'],
  REFRESH_HISTORY: ['تاریخچهٔ تازه‌تری بگیر؛ نمونهٔ قدیمی مبنای ارزیابی فعلی نیست.', 'Refresh the history; an aged sample is not a current assessment.'],
  DATED_HISTORY_REQUIRED: ['تاریخ هر نمونه لازم است؛ از نمودار بدون تاریخ، بازده دقیق روزانه یا هفتگی نتیجه نگیر.', 'Obtain observation dates before interpreting undated samples as daily or weekly returns.'],
  REFRESH_ROUTE: ['در صفحهٔ معامله، مسیر و مقدار خروجی را دوباره نرخ‌گیری کن؛ پیش‌فاکتور تازه تأیید نشده است.', 'Requote the route and received units on the trading page; a fresh route is not verified.'],
  MARKET_CLOSED: ['بازار بسته گزارش شده است؛ پس از بازگشایی دوباره قیمت و هزینهٔ ورود را بررسی کن.', 'The venue reports this market closed; recheck prices and entry costs after reopening.'],
  VERIFY_COSTS: ['قبل از هر تصمیم، گس، لغزش و تمام هزینه‌های مسیر را در صفحهٔ اجرا بررسی کن.', 'Check gas, slippage and all route costs on the execution page before any decision.'],
};
export default function GuidedResearchChecklist({ brief, locale = 'en' }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!brief) return;
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [brief]);
  if (!brief) return null;
  const fa = locale.startsWith('fa'), say = (en, persian) => fa ? persian : en;
  const expired = typeof brief.validUntil === 'number' && now >= brief.validUntil;
  const items = [...new Set([...(expired ? ['REFRESH_PRICES'] : []), ...(brief.checks || [])])].filter(code => checks[code]);
  return <section className="gpr-section" data-testid="guided-research-checklist">
    <h4>{say('What would strengthen this conclusion?', 'برای نتیجهٔ قوی‌تر چه چیزی لازم است؟')}</h4>
    {(expired || brief.verdict === 'ABSTAIN') && <p className="gpr-missing">{expired ? say('This snapshot needs refreshing. Re-run the analysis before relying on a current conclusion.', 'این snapshot نیاز به تازه‌سازی دارد؛ پیش از اتکا به نتیجهٔ فعلی، تحلیل را دوباره اجرا کن.') : say('The available evidence does not yet support a directional conclusion.', 'شواهد فعلی هنوز از نتیجه‌گیری جهت‌دار پشتیبانی نمی‌کنند.')}</p>}
    {items.length ? <ul>{items.map(code => <li key={code}>{checks[code][fa ? 0 : 1]}</li>)}</ul> : <p>{say('No listed data gap remains at this snapshot. This is not approval to trade or a fair-value assessment.', 'در این snapshot کمبود فهرست‌شده‌ای باقی نمانده؛ این تأیید معامله یا ارزیابی ارزش منصفانه نیست.')}</p>}
    <small>{say('History and sampled drawdown inform interpretation only. They do not raise the current-evidence score, predict returns or authorize execution.', 'تاریخچه و افت نمونه فقط به تفسیر کمک می‌کنند؛ امتیاز شواهد فعلی را بالا نمی‌برند، بازده را پیش‌بینی نمی‌کنند و مجوز اجرا نیستند.')}</small>
  </section>;
}
