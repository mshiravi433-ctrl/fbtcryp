import GuidedResearchChecklist from "./GuidedResearchChecklist.jsx";
import { useEffect, useState } from 'react';
import { GuidedMiniChart } from './GuidedMiniChart.jsx';
import './GuidedPairReport.css';

export default function GuidedStockReport({ stock, report, locale = 'en' }) {
  const fa = locale.startsWith('fa'), say = (en, persian) => fa ? persian : en;
  const asset = stock.instrument;
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer); }, []);
  const quoteFresh = stock.priceFresh && asset.quoteAt != null && now - asset.quoteAt <= 300000 && asset.quoteAt <= now + 60000;
  const abstain = !quoteFresh || stock.verdict === 'ABSTAIN';
  const num = (n, digits = 2) => typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString(fa ? 'fa-IR' : 'en-US', { maximumFractionDigits: digits }) : '—';
  const percent = n => n == null ? say('Unknown', 'نامشخص') : `${n > 0 ? '+' : ''}${num(n)}${fa ? '٪' : '%'}`;
  const money = n => n == null ? say('Unavailable', 'ناموجود') : `${num(n, n < .01 ? 8 : 4)} ${asset.quoteCurrency}`;
  const time = at => at ? new Date(at).toLocaleString(fa ? 'fa-IR' : 'en-US') : say('Not reported', 'گزارش نشده');
  const type = {
    'equity-token': say('Equity token — not a direct company share', 'توکن سهامی؛ نه مالکیت مستقیم سهم شرکت'),
    'commodity-token': say('Commodity token — check the token unit', 'توکن کالایی؛ واحد هر توکن را بررسی کن'),
    'rwa-token': say('RWA token — issuer/backing dependent', 'توکن دارایی واقعی؛ وابسته به ناشر و پشتوانه'),
    'protocol-token': say('RWA sector/protocol token — not ownership of its underlying assets', 'توکن حوزه/پروتکل RWA؛ نه مالکیت دارایی‌های آن'),
    derivative: say('Derivative — not a token purchase or share ownership', 'ابزار مشتقه؛ نه خرید توکن یا مالکیت سهم'),
  }[asset.instrumentType];
  const chartScope = stock.historyScope === 'reference' ? say('Named reference history; NOT exact token execution history', 'تاریخچهٔ مرجع مشخص؛ نه تاریخچهٔ اجرای توکن انتخابی') : stock.sampleOnly ? say('Contract-matched token samples; observation dates not supplied', 'نمونه‌های توکن با تطبیق قرارداد؛ بدون تاریخ هر نمونه') : say('Selected venue instrument history', 'تاریخچهٔ همین ابزار در محل معامله');
  return <div className="gpr" data-testid="guided-stock-report">
    <div className="gpr-heading">
      <h3>{asset.symbol} · {asset.name}</h3>
      <p>{type}</p>
      <small>{asset.chainId} · {say('Unit', 'واحد')}: {asset.unit}</small>
    </div>
    <section className="gpr-section">
      <h4>{say('Price & history of the selected instrument', 'قیمت و تاریخچهٔ دارایی انتخاب‌شده')}</h4>
      <strong className="gpr-price">{money(asset.observedPrice)}</strong>
      <small> · {quoteFresh ? say('Fresh reported quote', 'قیمت گزارش‌شدهٔ تازه') : say('Not verified fresh; do not use as an execution quote', 'تازگی تأیید نشده؛ قیمت اجرا نیست')}</small>
      <div className="gpr-changes">
        <span>{say('Daily', 'روزانه')}: <b data-direction={Math.sign(stock.change24h || 0)}>{percent(quoteFresh ? stock.change24h : null)}</b></span>
        <span>{say('Weekly', 'هفتگی')}: <b data-direction={Math.sign(stock.change7d || 0)}>{percent(quoteFresh ? stock.change7d : null)}</b></span>
      </div>
      {stock.history.length >= 2 ? <GuidedMiniChart chart={{ label: asset.symbol, points: stock.history }} label={chartScope} /> : <p className="gpr-missing">{say('No verified history for this instrument. No unrelated token or synthetic chart is substituted.', 'تاریخچهٔ معتبر این ابزار در دسترس نیست؛ نمودار توکن دیگر یا خط ساختگی جایگزین نشده است.')}</p>}
      {stock.history.length >= 2 && <>
        <p>{say('Observed first-to-last move', 'تغییر از اولین تا آخرین نمونه')}: <b>{percent(stock.periodChangePct)}</b> · {stock.history.length} {say('samples', 'نمونه')}</p>
        <small>{stock.sampleOnly ? say('Sample order only; not exactly a daily/weekly return. No observation dates were invented.', 'محور افقی ترتیب نمونه است؛ بازده دقیق روزانه/هفتگی نیست و تاریخ نمونه‌ها حدس زده نشده.') : `${time(stock.history[0]?.t)} → ${time(stock.history.at(-1)?.t)}`}</small>
      </>}
      {stock.historyScope === 'venue' && <p>{say('Last closed day / week', 'تغییر آخرین روز / هفتهٔ بسته‌شده')}: {percent(stock.closedChange24h)} / {percent(stock.closedChange7d)} · {say('Historical closes, not the current rolling period.', 'قیمت‌های پایانی تاریخی؛ نه تغییر بازهٔ جاری.')}</p>}
      {stock.historyScope === 'reference' && <p>{say('Reference daily / weekly moves', 'تغییر روزانه / هفتگی مرجع')}: {percent(stock.referenceChange24h)} / {percent(stock.referenceChange7d)}. {say('Not the selected contract’s return.', 'بازده قرارداد انتخابی نیست.')}</p>}
      <p><small>{say('Quote time', 'زمان قیمت')}: {time(asset.quoteAt)} · {asset.source || say('Source unavailable', 'منبع نامشخص')}</small></p>
    </section>
    {stock.opportunity && <section className="gpr-section" data-testid="stock-opportunity-engine">
      <h4>{say('Local opportunity & risk engine', 'موتور فرصت و ریسک محلی')}</h4>
      <p>{say('Sample volatility per observation', 'نوسان نمونه به ازای هر مشاهده')}: {percent(stock.opportunity.sampleVolatilityPct)} · {say('Sampled downside', 'افت نمونه')}: {percent(stock.opportunity.drawdownPct)}</p>
      <p>{say('Descriptive sample statistics, not annualized volatility, a win probability or expected profit. Reference history does not verify the selected token.', 'آمار توصیفی نمونه؛ نه نوسان سالانه، احتمال برد یا سود مورد انتظار. تاریخچهٔ مرجع خود توکن انتخابی را تأیید نمی‌کند.')}</p>
      <p>{say('Research only: confirm executable exit liquidity, all-in costs, backing and redemption before considering purchase.', 'فقط پژوهش: پیش از فکرکردن به خرید، نقدینگی قابل‌اجرای خروج، تمام هزینه‌ها، پشتوانه و بازخرید را تأیید کن.')}</p>
    </section>}
    <section className="gpr-section">
      <h4>{say('Downside exposure & purchase conclusion', 'ریسک افت و نتیجه‌گیری برای خرید')}</h4>
      <small>{chartScope}</small>
      {stock.drawdownPct != null ? <div className="gpr-risk-row"><span>{say('Sampled maximum drawdown', 'بیشترین افت نمونه')}</span><meter min="0" max="100" low="10" high="25" optimum="0" value={stock.drawdownPct} aria-label={say('Historical downside', 'افت تاریخی')} /><b>{percent(-stock.drawdownPct)}</b></div> : <p>{say('Historical downside is unknown, not zero risk.', 'ریسک افت تاریخی نامشخص است؛ نه ریسک صفر.')}</p>}
      <p className={abstain ? 'gpr-missing' : ''}><strong>{abstain ? say('Wait for evidence.', 'فعلاً منتظر شواهد بمان.') : say('Conditional review, not a buy signal.', 'بررسی مشروط؛ نه سیگنال خرید.')}</strong> {abstain ? say('A fresh quote and enough history are not both verified. A purchase conclusion cannot be supported.', 'قیمت تازه و تاریخچهٔ کافی هم‌زمان تأیید نشده‌اند؛ نتیجهٔ قابل اتکایی برای خرید نداریم.') : stock.periodChangePct > 0 ? say('The observed sample rose, but momentum alone does not establish fair value or future upside. Compare the drawdown with the loss you can tolerate before considering entry.', 'نمونهٔ مشاهده‌شده رشد کرده، اما رشد گذشته به‌تنهایی ارزش منصفانه یا سود آینده را ثابت نمی‌کند. پیش از فکرکردن به ورود، افت نمونه را با توان تحمل ضررت مقایسه کن.') : say('The observed sample did not rise. A lower price is not proof of a bargain or a recovery; wait for evidence matching your investment thesis.', 'نمونهٔ مشاهده‌شده رشد نکرده است. افت قیمت دلیل ارزندگی یا بازگشت نیست؛ برای شواهد متناسب با فرض سرمایه‌گذاری‌ات صبر کن.')}</p>
      <p>{say('Verified pool liquidity', 'نقدینگی گزارش‌شدهٔ استخر')}: {asset.liquidityUsd == null ? say('Unknown', 'نامشخص') : `${num(asset.liquidityUsd)} USD`}. {say('Executable spread, all-in costs and fair valuation are not verified here.', 'اسپرد قابل‌اجرا، تمام هزینه‌ها و ارزش منصفانه اینجا تأیید نشده‌اند.')}</p>
      {asset.instrumentType === 'derivative' ? <p>{say('Leverage adds liquidation, funding and gap risk. A market quote or chart is not a recommendation to open a leveraged position.', 'اهرم ریسک لیکوییدشدن، فاندینگ و گپ را اضافه می‌کند. نمودار یا قیمت بازار توصیهٔ بازکردن موقعیت اهرمی نیست.')}</p> : <p>{say('Check issuer/custodian backing, redemption terms, transfer restrictions and freeze authority. A reference share or gold chart does not attest this token’s reserves or liquidity.', 'پشتوانهٔ ناشر/متولی، شرایط بازخرید، محدودیت انتقال و اختیار مسدودسازی را بررسی کن. نمودار سهم یا طلای مرجع، پشتوانه یا نقدینگی این توکن را تأیید نمی‌کند.')}</p>}
      {asset.marketOpen === false && <p className="gpr-missing">{say('The venue reports this market is closed.', 'محل معامله این بازار را بسته گزارش کرده است.')}</p>}
      <details><summary>{say('Conditional upside/downside per unit', 'سناریوی شرطی رشد/افت هر واحد')}</summary>
        <p>{say('Future profit/loss probability is unknown. These arbitrary −5%, 0%, +5% price shocks exclude fees, leverage and portfolio sizing; they are not a forecast.', 'احتمال سود یا ضرر آینده نامشخص است. شوک فرضی ۵٪−، صفر و ۵٪+ بدون هزینه، اهرم و اندازهٔ پرتفوی است؛ پیش‌بینی نیست.')}</p>
        {quoteFresh && stock.scenarios.length ? <table><thead><tr><th>{say('Assumed move', 'تغییر فرضی')}</th><th>{say('Price per unit', 'قیمت هر واحد')}</th></tr></thead><tbody>{stock.scenarios.map(row => <tr key={row.move}><td>{percent(row.move)}</td><td>{money(row.price)}</td></tr>)}</tbody></table> : <p>{say('No fresh price: no dollar scenario is fabricated.', 'قیمت تازه نداریم؛ سناریوی عددی ساخته نشده است.')}</p>}
      </details>
    </section>
    <GuidedResearchChecklist brief={report.researchBrief} locale={locale} />
    <section className="gpr-section">
      <h4>{say('Provider interpretation', 'جمع‌بندی ارائه‌دهنده')}</h4>
      {report.advisory?.external === true && !report.advisory.degraded ? <><small>{report.advisory.provider} · {say('One model, not consensus', 'یک مدل، نه اجماع')}</small><p style={{ whiteSpace: 'pre-wrap' }}>{report.advisory.text}</p></> : <p>{say('No verified external model interpretation was received. The conclusion above is FBT’s rule-based reading of this instrument’s evidence, not provider consensus.', 'تفسیر معتبر مدل خارجی دریافت نشد. نتیجهٔ بالا برداشت قاعده‌محور FBT از شواهد همین ابزار است، نه اجماع پروایدرها.')}</p>}
    </section>
    <details className="gpr-sources"><summary>{say('Identity, sources & limits', 'هویت، منابع و محدودیت‌ها')}</summary>
      <p dir="ltr">{asset.address || asset.mint || asset.instrumentId || asset.referenceId}</p>
      <p>{say('Reference identity', 'شناسهٔ مرجع')}: {asset.referenceId || '—'}</p>
      <p>{say('Sampled drawdown misses moves between observations. Chart history is not a security audit, investment edge or a guarantee of sale/redemption. Historical dates are shown even when a market is closed; they never refresh a stale quote.', 'افت نمونه، نوسان میان مشاهدات را نمی‌بیند. تاریخچه حسابرسی امنیت، مزیت سرمایه‌گذاری یا تضمین فروش/بازخرید نیست. تاریخ مشاهدات حتی در بازار بسته نمایش داده می‌شود؛ اما قیمت قدیمی را تازه نمی‌کند.')}</p>
      {(report.reads || []).map((row, i) => <p key={i}>{row.name} · {row.status}</p>)}
    </details>
  </div>;
}
