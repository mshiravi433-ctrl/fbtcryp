import { useEffect, useState } from 'react';
import { evaluateResearchDecision } from '../../lib/neuromorphic/researchDecision.js';
import { useResearchUniverses } from '../../lib/neuromorphic/useResearchUniverses.js';

const REASONS = {
  RESEARCH_RUNTIME_AVAILABLE: ['پالس جدید در حال اجراست یا آخرین خواندن شکست خورده است؛ نتیجهٔ قدیمی ارتقا نمی‌یابد.', 'A pulse is running or the latest read failed; an older result is not promoted.'],
  RESEARCH_CONTRACT: ['گزارش معتبر و فقط‌خواندنی پژوهش لازم است.', 'A valid read-only research report is required.'],
  PUBLIC_SOURCE_REQUIRED: ['منبع باید خواندن OHLC عمومی باشد؛ دادهٔ تزریقی یا بازیابی‌شده شاهد زنده نیست.', 'A public OHLC read is required; supplied or restored data is not live evidence.'],
  FRESH_PULSE_REQUIRED: ['پالس تازه لازم است؛ پژوهش به‌صورت خودکار شروع نمی‌شود.', 'A fresh pulse is needed; research does not start automatically.'],
  MATCHING_RESEARCH_ASSET: ['نماد پژوهش، پیش‌بینی و دارایی انتخابی باید دقیقاً یکی باشند.', 'Research, pending prediction and selected asset must match exactly.'],
  CURRENT_PENDING_HORIZON: ['پیش‌بینی معطل با زمان و افق معتبر لازم است.', 'A pending prediction with a valid time and horizon is required.'],
  RESOLVED_PROSPECTIVE_REQUIRED: ['حداقل ۳۰ پیش‌بینی آینده‌نگرِ حل‌شده لازم است؛ تمرین تاریخی شمرده نمی‌شود.', 'At least 30 resolved prospective predictions are required; historical replay does not count.'],
  PROSPECTIVE_SKILL_REQUIRED: ['امتیاز آینده‌نگر باید از مبنای سکهٔ منصف بهتر باشد.', 'Prospective scoring must beat the fair-coin baseline.'],
  EQUAL_WEIGHT_CONTROL_REQUIRED: ['برتری نسبت به کنترل هم‌وزن هنوز دیده نشده است.', 'The equal-weight control comparison is missing or unfavorable.'],
  CALIBRATION_REQUIRED: ['پنجرهٔ کافی و خطای کالیبراسیون قابل‌قبول لازم است.', 'An adequate calibration window and acceptable error are required.'],
  MODEL_DIVERSITY_REQUIRED: ['تنوع و توزیع وزن کافی بین مدل‌ها لازم است.', 'Adequate model diversity and weight distribution are required.'],
  DISAGREEMENT_LIMIT: ['اختلاف‌نظر مدل‌ها یا نبود سنجش آن مانع جمع‌بندی جهت‌دار است.', 'Model disagreement or missing disagreement measurements prevent a directional hypothesis.'],
  NON_NEUTRAL_HYPOTHESIS: ['احتمال معتبر با فاصلهٔ کافی از بی‌طرفی وجود ندارد.', 'No valid probability sufficiently far from neutral is available.']
};

export function ResearchDecisionPanel({ runtime = {}, keeperReadiness = null, chainId = null, targetSymbol = null, locale = 'en' }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(id); }, []);
  const fa = String(locale).startsWith('fa');
  const decision = evaluateResearchDecision({ report: runtime.report, lastPulse: runtime.lastPulse,
    symbol: runtime.symbol, runtimeError: runtime.error, runtimeBusy: Boolean(runtime.running || runtime.evolving), keeperReadiness, chainId, targetSymbol, now });
  const n = decision.prospective;
  return <section className="card stack" style={{ padding: 12, gap: 8, overflowWrap: 'anywhere' }} dir={fa ? 'rtl' : 'ltr'} data-testid="research-decision" data-verdict={decision.verdict}>
    <strong>{fa ? 'پل پژوهش و تصمیم‌گیری' : 'Research-to-decision bridge'}</strong>
    <p style={{ margin: 0 }}>{fa
      ? 'این جمعیت مدل کلاسیک است، نه سخت‌افزار کوانتومی. توافق چند مدل روی یک فید، چند منبع مستقل محسوب نمی‌شود.'
      : 'This is a classical model ensemble, not quantum hardware. Models agreeing on one feed do not count as independent sources.'}</p>
    <p role="status" style={{ margin: 0 }}>{decision.verdict === 'ABSTAIN'
      ? (fa ? 'امتناع از جمع‌بندی جهت‌دار: شواهد کافی نیست.' : 'Abstaining from a directional hypothesis: evidence is insufficient.')
      : (fa ? `فرضیهٔ پژوهشی مشروط: ${decision.direction === 'UP' ? 'صعود' : 'نزول'} کندل بعدی؛ نه دستور معامله.` : `Conditional research hypothesis: next-bar ${decision.direction.toLowerCase()}; not a trade instruction.`)}</p>
    <p className="faint" style={{ margin: 0 }}>{fa ? 'آینده‌نگر حل‌شده / Brier / کنترل هم‌وزن' : 'Resolved prospective / Brier / equal-weight control'}: {n.resolved} / {n.brier == null ? '—' : n.brier.toFixed(4)} / {n.controlBrier == null ? '—' : n.controlBrier.toFixed(4)}</p>
    {decision.modelProbability != null && <p style={{ margin: 0 }}>{fa ? 'احتمال مدل برای صعود کندل بعدی؛ نه احتمال سود' : 'Model next-bar up probability; not profit probability'}: {(100 * decision.modelProbability).toFixed(1)}%</p>}
    {decision.horizonMs != null && <small>{fa ? 'افق کندل پژوهش، ساعت' : 'Research bar horizon, hours'}: {(decision.horizonMs / 3600000).toFixed(2)}</small>}
    {decision.reasons.length > 0 && <details><summary>{fa ? `دلایل توقف (${decision.reasons.length})` : `Abstention reasons (${decision.reasons.length})`}</summary><ul>{decision.reasons.map(code => <li key={code}>{REASONS[code]?.[fa ? 0 : 1]}</li>)}</ul></details>}
    {keeperReadiness != null && <p style={{ margin: 0 }}>{decision.operations.configurationReported
      ? (fa ? 'تنظیمات سفارش گزارش شده؛ پژوهش اتصال ونوو، قیمت قابل‌اجرا یا مجوز امضا را تأیید نمی‌کند.' : 'Order configuration was reported; research does not verify venue health, executable prices or signing permission.')
      : (fa ? 'تنظیمات سفارش قابل تأیید نیست؛ قدرت مدل این مانع را رفع نمی‌کند.' : 'Order configuration is not verified; model strength cannot remove this blocker.')}</p>}
    <small>{fa ? 'آستانه‌ها محافظه‌کارانه و ابتکاری‌اند، نه اثبات آماری یا سوددهی. این لایه هرگز امضا، اجرا یا جابه‌جایی دارایی را مجاز نمی‌کند.' : 'Thresholds are conservative heuristics, not statistical or profitability proof. This layer never authorizes signing, execution or fund movement.'}</small>
  </section>;
}

export default function ConnectedResearchDecision(props) {
  const runtime = useResearchUniverses();
  return <ResearchDecisionPanel {...props} runtime={runtime} />;
}
