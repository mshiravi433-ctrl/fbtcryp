import './GuidedDomainReport.css';
import { useEffect, useState } from 'react';
import { GuidedMiniChart } from './GuidedMiniChart.jsx';
export default function GuidedFuturesReport({ report, locale = 'en' }) {
  const f = report.futuresAnalysis, m = f.instrument, fa = locale.startsWith('fa'), say = (en, p) => fa ? p : en;
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(timer); }, []);
  const fresh = f.priceFresh && m.quoteAt && now - m.quoteAt <= 300000 && m.quoteAt <= now + 60000;
  const num = v => typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString(fa ? 'fa-IR' : 'en-US', { maximumFractionDigits: 6 }) : say('Unknown', 'نامشخص');
  return <div data-testid="guided-futures-report">
    <h3>{m.symbol} · {m.provider}</h3>
    <p>{say('Exact venue market ID', 'شناسهٔ بازار دقیق ارائه‌دهنده')}: <b>{m.instrumentId}</b></p>
    <section className="gfc-engine"><h4>{say('Venue price, liquidity & funding', 'قیمت، نقدشوندگی و فاندینگ محل معامله')}</h4>
      <p>{say('Reported mark / oracle price', 'قیمت مارک / اوراکل گزارش‌شده')}: {num(m.price)} {say('(quote units; not execution price)', '(واحد مظنه؛ نه قیمت اجرای سفارش)')}</p>
      <small>{fresh ? say('Fresh reported quote', 'قیمت گزارش‌شدهٔ تازه') : say('Quote freshness is not verified. Refresh before review.', 'تازگی قیمت تأیید نشده؛ پیش از بررسی دوباره دریافت کن.')} · {m.quoteAt ? new Date(m.quoteAt).toLocaleString(locale) : say('No quote time', 'زمان قیمت نامشخص')}</small>
      <p>{say('Open interest (USD)', 'بهرهٔ باز (دلار)')}: {num(m.openInterestUsd)} · {say('Volume (24h USD)', 'حجم (دلار، ۲۴ ساعت)')}: {num(m.volume24hUsd)}</p>
      <p>{say('Reported funding APR (%)', 'APR فاندینگ گزارش‌شده (درصد)')}: {num(m.fundingAprPct)} · {say('Spread (bps)', 'اسپرد (bps)')}: {num(m.spreadBps)}</p>
      <p>{m.fundingBasis}</p>{m.fundingRate != null && <p>{say('Raw next funding fraction; not APR', 'کسر خام فاندینگ بعدی؛ نه APR')}: {num(m.fundingRate)}</p>}
    </section>
    <section className="gfc-engine"><h4>{say('Selected venue history & local risk engine', 'تاریخچهٔ محل معامله و موتور ریسک محلی')}</h4>
      {f.history.length >= 2 ? <GuidedMiniChart chart={{ label: `${m.symbol} · ${m.provider}`, points: f.history }} label={say('Closed hourly candles · not a forecast', 'کندل‌های ساعتی بسته‌شده · نه پیش‌بینی')} /> : <p>{say('No matching verified candle history. No reference coin chart substituted.', 'تاریخچهٔ کندل معتبر منطبق موجود نیست؛ نمودار کوین مرجع جایگزین نشده است.')}</p>}
      <p>{say('Sample move / sampled drawdown', 'تغییر نمونه / بیشترین افت نمونه')}: {num(f.periodChangePct)}% / {num(f.drawdownPct)}%</p>
      <p>{say('Liquidation price', 'قیمت لیکویید')}: {say('Unknown: account collateral, maintenance margin and fees are required.', 'نامشخص: وثیقهٔ حساب، مارجین نگهداری و هزینه‌ها لازم است.')}</p>
    </section>
    <section className="gfc-engine"><h4>{say('Long & short profit/loss scenarios', 'سناریوهای سود و زیان لانگ و شورت')}</h4>
      <p>{say('Hypothetical margin / leverage', 'مارجین فرضی / اهرم')}: {num(f.margin)} USD / {num(f.leverage)}×</p>
      <p>{say('Linear exposure arithmetic only. Gross P&L before fees, funding, slippage and liquidation; not a prediction. A position may liquidate before a scenario price, and losses are not capped by this table.', 'فقط محاسبهٔ مواجههٔ خطی؛ سود/زیان ناخالص پیش از کارمزد، فاندینگ، لغزش و لیکوییدشدن است؛ نه پیش‌بینی. ممکن است موقعیت قبل از قیمت سناریو لیکویید شود؛ این جدول سقف زیان نیست.')}</p>
      {fresh && f.scenarios.length ? <div style={{ overflowX: 'auto' }}><table><thead><tr><th>{say('Price move', 'حرکت قیمت')}</th><th>{say('Long USD', 'لانگ، دلار')}</th><th>{say('Short USD', 'شورت، دلار')}</th></tr></thead><tbody>{f.scenarios.map(r => <tr key={r.move}><td>{num(r.move)}%</td><td>{num(r.longUsd)}</td><td>{num(r.shortUsd)}</td></tr>)}</tbody></table></div> : <p>{say('Scenario computation withheld until quote and leverage are valid.', 'محاسبهٔ سناریو تا تأیید قیمت و اهرم متوقف است.')}</p>}
    </section>
    <section className="gfc-engine"><h4>{say('Local opportunity engine & overall conclusion', 'موتور فرصت محلی و نتیجهٔ کلی')}</h4>
      <p><strong>{!fresh || f.verdict === 'ABSTAIN' ? say('Wait for evidence; neither side is endorsed.', 'منتظر شواهد بمان؛ هیچ جهتی تأیید نمی‌شود.') : say('Compare both sides conditionally; no entry signal is established.', 'دو جهت را مشروط مقایسه کن؛ سیگنال ورود اثبات نشده است.')}</strong></p>
      <p>{say('Opportunity readiness checks quote freshness, closed history, venue opening and leverage limits. It does not estimate win probability or expected net profit.', 'آمادگی فرصت از تازگی قیمت، تاریخچهٔ بسته‌شده، بازبودن بازار و سقف اهرم بررسی می‌شود؛ احتمال برد یا سود خالص مورد انتظار تخمین زده نمی‌شود.')}</p>
      <ul>{f.missing.map(code => <li key={code}>{{ FRESH_VENUE_QUOTE: say('Refresh exact venue price', 'قیمت دقیق ونوو را تازه کن'), RECENT_CLOSED_HISTORY: say('Obtain recent closed candles', 'کندل بسته‌شدهٔ تازه دریافت کن'), OPEN_MARKET: say('Verify market is open', 'بازبودن بازار را تأیید کن'), VALID_LEVERAGE: say('Choose leverage within venue limits', 'اهرم در سقف ونوو انتخاب کن'), NET_COSTS_AND_ACCOUNT_MARGIN: say('Verify all-in costs and account maintenance margin on the trading page', 'تمام هزینه‌ها و مارجین نگهداری حساب را در صفحه معامله بررسی کن') }[code]}</li>)}</ul>
    </section>
  </div>;
}
