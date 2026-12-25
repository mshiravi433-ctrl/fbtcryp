import { useEffect, useRef, useState } from 'react';
import { GuidedMiniChart } from './GuidedMiniChart.jsx';
import { buildPortfolioActions, requestPortfolioCommentary } from '../lib/intent-ai/portfolioResearch.js';
export default function PortfolioResearchSummary({ report: r, locale = 'en', sendCommentary }) {
  const fa = locale.startsWith('fa'), say = (en, p) => fa ? p : en, p = r.portfolio;
  const [tab, setTab] = useState('overview'), [consent, setConsent] = useState(false), [advice, setAdvice] = useState(null), [busy, setBusy] = useState(false);
  const generation = useRef(0);
  useEffect(() => { generation.current++; setConsent(false); setAdvice(null); setBusy(false); return () => { generation.current++; }; }, [r.id]);
  const n = v => typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString(fa ? 'fa-IR' : 'en-US', { maximumFractionDigits: 2 }) : '—';
  const assets = [...p.rows].sort((a,b)=>(b.valueUsd||0)-(a.valueUsd||0));
  const actions = r.localActions || buildPortfolioActions(r);
  const actionText = a => ({CONCENTRATION:say(`${a.asset} is ${n(a.weightPct)}% of the priced subset. Compare your target weight and stress-test a fall before changing allocation.`,`${a.asset} برابر ${n(a.weightPct)}٪ بخش قیمت‌دار است. وزن هدف خود را مقایسه کن و پیش از تغییر تخصیص، افت قیمت را شبیه‌سازی کن.`),COST_BASIS:say('Record verified purchase costs to measure your unrealized P&L; token price movement is not your profit.','برای محاسبهٔ سود و زیان باز، بهای خرید معتبر را تکمیل کن؛ حرکت قیمت توکن سود شما نیست.'),UNPRICED:say(`${n(a.count)} holdings lack a valid valuation; the displayed subtotal excludes them.`,`${n(a.count)} دارایی ارزش‌گذاری معتبر ندارد؛ جمع نمایشی آن‌ها را شامل نمی‌شود.`),DOWNSIDE:say(`${a.asset} is a measured downside contributor. Review liquidity, concentration and your time horizon, not an automatic sale.`,`${a.asset} در افت اندازه‌گیری‌شده سهم دارد. نقدشوندگی، تمرکز و افق زمانی‌ات را بررسی کن؛ دستور فروش نیست.`),ACCOUNT_ALERT:say('Review the measured lending/leverage account alerts before considering new exposure.','پیش از افزایش مواجهه، هشدارهای خوانده‌شدهٔ حساب وام/اهرم را بررسی کن.'),MONITOR_TARGETS:say('Compare observed weights with your own targets and monitor liquidity and fees.','وزن‌های مشاهده‌شده را با هدف خود مقایسه کن و نقدشوندگی و هزینه‌ها را زیر نظر بگیر.'),READ_WALLET:say('Connect your wallet or refresh its balances to begin account-specific analysis.','برای تحلیل شخصی، کیف پول را متصل کن یا موجودی آن را دوباره بخوان.')}[a.code]);
  const observations = r.observedValues || [], actual = observations.length >= 2;
  const points = actual ? observations : r.history?.points || [];
  const graphLabel = actual ? say('Observed wallet value · includes deposits and withdrawals; not investment return', 'ارزش مشاهده‌شدهٔ کیف پول · شامل واریز و برداشت؛ نه بازده سرمایه‌گذاری') : say('Historical reconstruction of current units · not actual account performance', 'بازسازی تاریخی تعداد فعلی دارایی‌ها · نه عملکرد واقعی حساب');
  const ask = async () => {const seq=++generation.current;setBusy(true);setAdvice(null);try {const result=await requestPortfolioCommentary(r,{consent,locale,send:sendCommentary});if(seq===generation.current)setAdvice(result);} catch(e){if(seq===generation.current)setAdvice({status:'unavailable',reason:e.message});} finally {if(seq===generation.current)setBusy(false);} };
  return <section className="prs" data-testid="portfolio-research-summary">
    <div className="prs-kpis">
      <div><small>{p.complete ? say('Observed wallet value', 'ارزش مشاهده‌شدهٔ کیف پول') : say('Priced subset only', 'فقط بخش قیمت‌دار')}</small><strong>{n(p.totalValueUsd ?? p.pricedSubtotalUsd)} USD</strong></div>
      <div><small>{say('Unrealized P&L · verified cost basis', 'سود و زیان باز · بهای خرید معتبر')}</small><strong>{n(p.pnlUsd)} USD</strong><small>{say('Cost coverage', 'پوشش بهای خرید')}: {n(p.costCoverage*100)}%</small></div>
      <div><small>{say('Realized P&L · verified ledger', 'سود و زیان محقق · دفتر معتبر')}</small><strong>{n(p.realizedPnlUsd)} USD</strong></div>
      <div><small>{say('Current mix price return · day / week', 'بازده قیمت ترکیب فعلی · روز / هفته')}</small><strong>{n(r.performance?.returns?.d1)}% / {n(r.performance?.returns?.d7)}%</strong><small>{say('Not your realized profit', 'نه سود تحقق‌یافتهٔ شما')}</small></div>
    </div>
    <div className="prs-tabs" role="tablist" aria-label={say('Portfolio research', 'پژوهش پرتفوی')}>
      {[['overview','Allocation & actions','ترکیب و اقدام بهتر'],['performance','Performance','عملکرد'],['opportunities','Opportunities','فرصت‌ها'],['providers','Analysts','تحلیل‌گرها']].map(([id,en,faText])=><button type="button" role="tab" id={`prs-tab-${r.id}-${id}`} aria-controls={`prs-panel-${r.id}`} aria-selected={tab===id} key={id} onClick={()=>setTab(id)}>{say(en,faText)}</button>)}
    </div>
    <div role="tabpanel" id={`prs-panel-${r.id}`} aria-labelledby={`prs-tab-${r.id}-${tab}`}>
    {tab==='overview' && <>
      <p>{p.complete ? say('Fresh supplied balances are valued. Each asset keeps its chain and contract identity.', 'موجودی تازهٔ ارائه‌شده ارزش‌گذاری شد؛ هویت شبکه و قرارداد هر دارایی حفظ می‌شود.') : say('This review covers the fresh, priced subset. Failed networks and unpriced assets do not erase successful reads or count as zero.', 'این بررسی زیرمجموعهٔ تازه و قیمت‌دار را پوشش می‌دهد. شبکهٔ ناموفق و دارایی بی‌قیمت، خوانش سالم را حذف نمی‌کند و صفر فرض نمی‌شود.')}</p>
      {assets.slice(0,8).map(a=><div className="prs-asset" key={a.key}><strong>{a.symbol} <small>{a.chainId}</small></strong><span>{n(a.valueUsd)} USD · {n(a.weightPct)}%</span><meter min="0" max="100" value={a.weightPct||0} aria-label={`${a.symbol} ${say('allocation','تخصیص')}`}/></div>)}
      <h4>{say('Internal engine · improvements for this wallet', 'موتور داخلی · بهبودهای همین کیف پول')}</h4><ul>{actions.map(a=><li key={a.code}>{actionText(a)}</li>)}</ul>
    </>}
    {tab==='performance' && <>
      {points.length>=2 ? <GuidedMiniChart chart={{label:graphLabel,points}} label="USD"/> : <p>{say('Not enough dated account observations or matching asset history to draw a chart. A first complete read starts a device-local value timeline.', 'مشاهدهٔ تاریخ‌دار حساب یا تاریخچهٔ منطبق کافی برای نمودار نیست. اولین خوانش کامل، ثبت محلی روند ارزش را در همین دستگاه آغاز می‌کند.')}</p>}
      <p>{say('Account value changes include cash flows. A reconstruction holds current quantities constant and does not show your purchase history.', 'تغییر ارزش حساب شامل جریان ورود و خروج است. بازسازی تاریخی، تعداد فعلی را ثابت فرض می‌کند و سابقهٔ خرید شما نیست.')}</p>
      <div className="frc-table"><table><thead><tr><th>{say('Asset','دارایی')}</th><th>{say('Day / week','روز / هفته')}</th><th>{say('Daily price contribution · USD','سهم حرکت قیمت روزانه · دلار')}</th></tr></thead><tbody>{(r.performance?.attribution||[]).slice(0,12).map((a,i)=><tr key={`${a.symbol}-${i}`}><td>{a.symbol}</td><td>{n(a.change1d)}% / {n(a.change7d)}%</td><td>{n(a.move1dUsd)}</td></tr>)}</tbody></table></div>
      <small>{say('Missing purchase lots do not become zero P&L. Full accounting is in the detailed evidence below.', 'نبود دفتر خرید به سود و زیان صفر تبدیل نمی‌شود. حسابداری تفصیلی در شواهد زیر است.')}</small>
    </>}
    {tab==='opportunities' && <>
      <h4>{say('Priorities for your observed allocation', 'اولویت‌های ترکیب مشاهده‌شدهٔ شما')}</h4><ul>{actions.map(a=><li key={a.code}>{actionText(a)}</li>)}</ul>
      <h4>{say('Public market candidates · not owned positions or buy signals', 'نامزدهای بازار عمومی · نه دارایی شما یا سیگنال خرید')}</h4>
      {(r.opportunities?.opportunities||[]).slice(0,4).map((o,i)=><p key={i}><b>{o.symbol||o.id||o.type}</b> · {say('Research liquidity, risk and entry/exit costs before considering this candidate.', 'پیش از بررسی این نامزد، نقدشوندگی، ریسک و هزینهٔ ورود و خروج را بسنج.')}</p>)}
      {!(r.opportunities?.opportunities||[]).length && <p>{say('No qualified public-market candidate returned. The wallet-specific improvements above still apply.', 'نامزد واجد شرایط از بازار عمومی بازنگشت؛ بهبودهای اختصاصی سبد در بالا همچنان قابل بررسی‌اند.')}</p>}
    </>}
    {tab==='providers' && <>
      <h4>{say('Internal analyst · measured findings', 'تحلیل‌گر داخلی · یافته‌های اندازه‌گیری‌شده')}</h4><ul>{actions.map(a=><li key={a.code}>{actionText(a)}</li>)}</ul>
      {r.advisory?.status==='observed' && <details><summary>{say('Public educational commentary','توضیح آموزشی عمومی')} · {r.advisory.provider}</summary><p>{r.advisory.text}</p></details>}
      <h4>{say('External review of this allocation · optional', 'بررسی خارجی همین ترکیب · اختیاری')}</h4>
      <label><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/>{say('I allow sharing the top asset symbols, percentage weights and whether evidence is complete with the configured AI provider. No wallet address, dollar balance, transactions or keys are sent.', 'اجازه می‌دهم نماد دارایی‌های اصلی، وزن درصدی و وضعیت کامل‌بودن شواهد به ارائه‌دهندهٔ هوش مصنوعی پیکربندی‌شده فرستاده شود. آدرس کیف پول، موجودی دلاری، تراکنش و کلید ارسال نمی‌شود.')}</label>
      <button type="button" disabled={!consent||busy||!assets.some(a=>a.valueUsd>0)} onClick={ask}>{busy?say('Requesting review…','درخواست بررسی…'):say('Request allocation review','درخواست بررسی ترکیب')}</button>
      {advice?.status==='observed' ? <div data-testid="portfolio-consented-advice"><b>{advice.provider}</b><p>{advice.text}</p><small>{say('One provider response; not independent consensus or execution authority.', 'پاسخ یک ارائه‌دهنده؛ نه اجماع مستقل یا اختیار اجرا.')}</small></div> : advice && <p role="status">{say('No verified external review was received. Local analysis and measured balances remain available; refresh an old report before retrying.', 'بررسی خارجی معتبر دریافت نشد. تحلیل محلی و موجودی اندازه‌گیری‌شده حفظ است؛ گزارش قدیمی را پیش از تلاش دوباره تازه کن.')}</p>}
    </>}
    </div>
  </section>;
}
