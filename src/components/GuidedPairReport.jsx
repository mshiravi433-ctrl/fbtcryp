import GuidedResearchChecklist from "./GuidedResearchChecklist.jsx";
import { GuidedMiniChart } from './GuidedMiniChart.jsx';
import './GuidedPairReport.css';

export default function GuidedPairReport({ pair, report, catalog, locale = 'en' }) {
  const fa = locale.startsWith('fa');
  const say = (en, persian) => fa ? persian : en;
  const num = (n, digits = 2) => typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString(fa ? 'fa-IR' : 'en-US', { maximumFractionDigits: digits }) : '—';
  const pct = n => n == null ? say('Unknown', 'نامشخص') : `${n > 0 ? '+' : ''}${num(n)}${fa ? '٪' : '%'}`;
  const usd = n => n == null ? say('Unknown', 'نامشخص') : `$${num(n, n !== 0 && Math.abs(n) < 0.01 ? 8 : 2)}`;
  const time = at => at ? new Date(at).toLocaleString(fa ? 'fa-IR' : 'en-US') : say('Unknown time', 'زمان نامشخص');
  const chainName = chain => catalog?.chains?.find(row => String(row.id) === String(chain))?.name || chain;
  const [from, to] = pair.assets;
  const bridge = pair.category === 'bridge';
  const missing = pair.assets.some(asset => asset.price == null || !asset.points.length) || !pair.quote;
  return <div className="gpr" data-testid="guided-pair-report">
    <header className="gpr-heading">
      <h3>{say(bridge ? 'Bridge decision brief' : 'Swap decision brief', bridge ? 'تحلیل همین پل' : 'تحلیل همین سواپ')}</h3>
      <p dir="ltr">{pair.amount} {from.symbol} → {to.symbol}</p>
      <small>{chainName(pair.fromChain)} → {chainName(pair.toChain)}</small>
    </header>
    <div className="gpr-assets">
      {pair.assets.map((asset, index) => <section className="gpr-asset" key={index} aria-label={`${asset.symbol} ${index === 0 ? say('input token', 'توکن ورودی') : say('output token', 'توکن دریافتی')}`}>
        <h4>{index === 0 ? say('You give', 'توکن اول؛ پرداختی') : say('You receive', 'توکن دوم؛ دریافتی')} · {asset.symbol}</h4>
        <strong className="gpr-price">{usd(asset.price)}</strong>
        <div className="gpr-changes">
          <span>{say('Daily', 'روزانه')} <b data-direction={Math.sign(asset.change24h || 0)}>{pct(asset.change24h)}</b></span>
          <span>{say('Weekly', 'هفتگی')} <b data-direction={Math.sign(asset.change7d || 0)}>{pct(asset.change7d)}</b></span>
        </div>
        {asset.points.length >= 2 ? <GuidedMiniChart chart={{ label: `${asset.symbol} / USD`, points: asset.points }} label={say('Observed history · up to 30 days', 'تاریخچهٔ مشاهده‌شده · حداکثر ۳۰ روز')} /> : <p className="gpr-missing">{say('Verified chart unavailable. No synthetic line is drawn.', 'نمودار معتبر در دسترس نیست؛ خط ساختگی نمایش داده نمی‌شود.')}</p>}
        <p>{asset.change7d == null ? say('No verified weekly trend is available.', 'روند هفتگی معتبر در دسترس نیست.') : asset.change7d > 0 ? say('Up over the observed week; this does not predict next week.', 'در هفتهٔ مشاهده‌شده رشد داشته؛ این پیش‌بینی هفتهٔ آینده نیست.') : asset.change7d < 0 ? say('Down over the observed week; recovery is not assured.', 'در هفتهٔ مشاهده‌شده افت داشته؛ بازگشت قیمت تضمین‌شده نیست.') : say('The reported weekly change is zero; depeg and contract risks still exist.', 'تغییر هفتگی گزارش‌شده صفر است؛ ریسک دی‌پگ و قرارداد همچنان وجود دارد.')}</p>
        <small>{say('Price observation', 'زمان قیمت')}: {time(asset.priceAt)}<br />{say('Chart ends', 'پایان نمودار')}: {time(asset.chartAt)}</small>
      </section>)}
    </div>
    <section className="gpr-section" aria-label={say('Pair risk chart', 'نمودار ریسک جفت')}>
      <h4>{say('Risk exposure of this pair', 'ریسک این جفت و تحمل افت')}</h4>
      <p>{say('Largest peak-to-trough decline in the loaded sample. Historical downside, not a safety score or loss probability.', 'بیشترین افت از قله در نمونهٔ خوانده‌شده؛ معیار افت تاریخی است، نه امتیاز امنیت یا احتمال ضرر.')}</p>
      {pair.assets.map((asset, index) => <div className="gpr-risk-row" key={index}>
        <span>{asset.symbol} · {num(asset.historyDays, 1)} {say('days', 'روز')}</span>
        {asset.maxDrawdown != null ? <><meter min="0" max="100" low="10" high="25" optimum="0" value={asset.maxDrawdown} aria-label={`${asset.symbol} ${say('sample drawdown', 'افت نمونه')}`} /><b>{pct(-asset.maxDrawdown)}</b></> : <b>{say('Insufficient history', 'تاریخچه ناکافی')}</b>}
      </div>)}
      <p>{pair.comparableRisk && from.maxDrawdown != null && to.maxDrawdown != null ? to.maxDrawdown > from.maxDrawdown ? say('The destination asset had a larger sampled drawdown. Switching increases this observed downside exposure.', 'دارایی مقصد در نمونه افت بیشتری داشته؛ تبدیل، مواجهه با این افت مشاهده‌شده را بیشتر می‌کند.') : say('The destination asset did not have a larger sampled drawdown. This does not establish lower future or contract risk.', 'دارایی مقصد در نمونه افت بیشتری نداشته؛ این به معنی ریسک کمتر آینده یا قرارداد نیست.') : say('Not enough matched evidence to rank the pair’s market risk.', 'شواهد کافی برای مقایسهٔ ریسک بازار این دو دارایی نداریم.')}</p>
      <details><summary>{say('Execution risk & personal tolerance', 'ریسک اجرا و تحمل افت شخصی')}</summary>
      <p>{say('Before continuing, consider whether you can tolerate a repeat of the destination drawdown. Your personal risk tolerance has not been assessed.', 'پیش از ادامه بررسی کن توان تحمل تکرار افت مقصد را داری یا نه. میزان ریسک‌پذیری شخصی تو ارزیابی نشده است.')}</p>
      <ul>
        <li>{say('Execution: slippage, pool liquidity, token transfer restrictions and contract safety are not independently verified by these reference prices.', 'اجرا: لغزش، نقدینگی استخر، محدودیت انتقال توکن و امنیت قرارداد با این قیمت‌های مرجع تأیید مستقل نشده‌اند.')}</li>
        <li>{bridge ? say('Bridge: additional relayer/bridge contract risk, delayed settlement, wrapped-asset backing and destination gas. Moving the same asset between networks creates no yield.', 'پل: ریسک افزودهٔ رله و قرارداد پل، تأخیر تسویه، پشتوانهٔ دارایی رپ‌شده و گس مقصد. انتقال همان دارایی بین شبکه‌ها سود ایجاد نمی‌کند.') : say('Swap: you give up the source asset’s future performance and take on the destination asset’s exposure. Keep network gas available.', 'سواپ: از عملکرد آیندهٔ دارایی مبدأ صرف‌نظر می‌کنی و در معرض دارایی مقصد قرار می‌گیری. گس شبکه را نگه دار.')}</li>
      </ul>
      </details>
    </section>
    <section className="gpr-section">
      <h4>{say('Potential upside / downside — conditional, not a forecast', 'سود و زیان احتمالی؛ سناریوی شرطی، نه پیش‌بینی')}</h4>
      <p>{say('Future loss probability: unknown. No calibrated predictive model has been run for this pair.', 'احتمال ضرر آینده: نامشخص. مدل پیش‌بینی کالیبره‌شده‌ای برای این جفت اجرا نشده است.')}</p>
      {pair.scenarios.length ? <>
        <details><summary>{say('Stress assumptions · excludes unquoted fees', 'فرض‌های سناریو · بدون هزینه‌های گزارش‌نشده')}</summary><p>{say('Sensitivity to a −5%, 0%, +5% destination move, with the source USD price held unchanged. Uses indicative received units; excludes any fees not already in the quote and future exit costs. These are arbitrary stress assumptions, not expected returns or a time-horizon forecast.', 'حساسیت به تغییر فرضی ۵٪−، صفر و ۵٪+ مقصد، با قیمت دلاری ثابت مبدأ. مبنا مقدار دریافتی تخمینی است؛ کارمزدهای خارج از پیش‌فاکتور و هزینهٔ خروج آینده لحاظ نشده‌اند. این‌ها فرض تنش‌اند، نه بازده موردانتظار یا پیش‌بینی در بازهٔ زمانی معین.')}</p></details>
        <table><thead><tr><th>{say('Destination move', 'تغییر مقصد')}</th><th>{say('Received value', 'ارزش دریافتی')}</th><th>{say('Difference vs input', 'اختلاف با ورودی')}</th></tr></thead><tbody>{pair.scenarios.map(row => <tr key={row.move}><td>{pct(row.move)}</td><td>{usd(row.valueUsd)}</td><td data-direction={Math.sign(row.differenceUsd)}>{usd(row.differenceUsd)}</td></tr>)}</tbody></table>
      </> : <p className="gpr-missing">{say('A valid indicative output and fresh USD prices for both tokens are needed to compute dollar scenarios. No profit amount is invented.', 'برای محاسبهٔ سناریوی دلاری، خروجی تخمینی معتبر و قیمت دلاری تازهٔ هر دو توکن لازم است؛ عدد سود حدس زده نمی‌شود.')}</p>}
    </section>
    <GuidedResearchChecklist brief={report.researchBrief} locale={locale} />
    <section className="gpr-section">
      <h4>{say('Route/provider conclusion', 'جمع‌بندی مسیر و ارائه‌دهندگان')}</h4>
      {pair.quote ? <><p>{pair.quote.provider} · {say('Indicative output', 'خروجی تخمینی')}: <b>{num(pair.quote.output, 8)} {to.symbol}</b></p><p>{say('Quote time', 'زمان پیش‌فاکتور')}: {time(pair.quote.quoteAt)}{pair.quote.reportedCostUsd != null ? ` · ${say('Reported route cost', 'هزینهٔ گزارش‌شدهٔ مسیر')}: ${usd(pair.quote.reportedCostUsd)}` : ''}</p></> : <p>{say('No valid route quote was received. Provider preference, net output and all-in cost remain unknown.', 'پیش‌فاکتور معتبر مسیر دریافت نشد. برتری ارائه‌دهنده، خروجی خالص و هزینهٔ کل نامشخص‌اند.')}</p>}
      <p>{say('This is the returned route, not a provider investment recommendation or a verified multi-provider consensus. The execution page must compare/requote current routes and costs.', 'این مسیرِ برگشتی است، نه توصیهٔ سرمایه‌گذاری ارائه‌دهنده یا اجماع تأییدشدهٔ چند پروایدر. صفحهٔ اجرا باید مسیرها و هزینه‌های فعلی را دوباره بررسی کند.')}</p>
      {missing && <p className="gpr-missing">{say('Evidence is incomplete: no evidence-backed proceed / avoid recommendation is available.', 'شواهد ناقص است؛ توصیهٔ مستند برای انجام یا اجتناب از معامله نداریم.')}</p>}
      {report.advisory?.external === true && !report.advisory.degraded ? <details><summary>{say('One model’s interpretation of this pair', 'تفسیر یک مدل از همین جفت')} · {report.advisory.provider}</summary><p style={{ whiteSpace: 'pre-wrap' }}>{report.advisory.text}</p><small>{say('Not independent evidence or consensus.', 'شاهد مستقل یا اجماع نیست.')}</small></details> : <small>{say('No verified external provider commentary was received. The comparison above is an FBT rule-based interpretation.', 'جمع‌بندی معتبر مدل خارجی دریافت نشد؛ مقایسهٔ بالا تفسیر قاعده‌محور FBT است.')}</small>}
    </section>
    <details className="gpr-sources"><summary>{say('Sources, identities & limits', 'منابع، هویت توکن‌ها و محدودیت‌ها')}</summary>
      {pair.assets.map((asset, i) => <p key={i}>{asset.symbol} · {chainName(asset.chain)} · {asset.referenceId || say('No reference mapping', 'بدون نگاشت مرجع')}<br /><small dir="ltr">{asset.address || say('Native asset', 'دارایی بومی')}</small><br />{asset.source || say('Price unavailable', 'قیمت ناموجود')}</p>)}
      <p>{say('Charts are reference USD markets, not the exact selected contract/DEX pool. Wrapped or bridged assets can diverge from their reference. Sampled history may miss intraperiod losses. No independent contract audit or all-in fee attestation is provided.', 'نمودارها بازار مرجع دلاری‌اند، نه قرارداد انتخاب‌شده یا استخر دقیق DEX. دارایی رپ‌شده یا بریج‌شده می‌تواند از مرجع فاصله بگیرد. نمونهٔ تاریخی ممکن است افت‌های میان‌دوره‌ای را نشان ندهد. حسابرسی مستقل قرارداد یا تأیید تمام هزینه‌ها ارائه نشده است.')}</p>
      {(report.reads || []).map((row, i) => <p key={i}>{row.name} · {row.status}{row.code ? ` · ${row.code}` : ''}</p>)}
    </details>
  </div>;
}
