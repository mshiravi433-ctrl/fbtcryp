import { workProgress } from '../src/lib/workProgress.js';
/** Bounded explanations of OWNER-RESOLVED records, not inference or new observations.
 * No tools, network, execution, model calls, policy changes or confidence scores.
 */
import { redactSecrets } from '../src/lib/intent-ai/orchestrator/redact.js';
const text = (v, max = 300) => redactSecrets(typeof v === 'string' ? v : '').slice(0, max);
const rows = v => Array.isArray(v) ? v.slice(0, 16).filter(row => row && typeof row === 'object' && !Array.isArray(row)) : [];
const timestamp = v => typeof v === 'number' && Number.isFinite(v) && v > 0 && Number.isFinite(new Date(v).getTime()) ? v : null;
const descriptions = {
  MARKET_DATA_UNAVAILABLE: ['منبع بازار دادهٔ قابل استفاده نداده است.', 'The market source returned no usable data.'],
  ASSET_MARKET_UNAVAILABLE: ['دادهٔ بازار این دارایی موجود نیست.', 'Market data for this asset is unavailable.'],
  NO_FEEDS_REACHABLE: ['فیدهای خبر در دسترس نبوده‌اند.', 'News feeds were unreachable.'],
  'fetch failed': ['خواندن منبع بیرونی شکست خورده است؛ علت دقیق شبکه تأیید نشده.', 'An external source read failed; the precise network cause is not established.'],
  INSUFFICIENT_REAL_CANDLES: ['تعداد کندل‌های واقعی برای تحلیل کافی نبوده است.', 'There were too few real candles for analysis.'],
  SMART_MONEY_SOURCES_UNAVAILABLE: ['منابع پول هوشمند در دسترس نبوده‌اند.', 'Smart-money sources were unavailable.'],
  EMERGENCY_STOP: ['توقف اضطراری ثبت شده است؛ ادامه نیازمند رفع توقف و تأیید مستقل است.', 'An emergency stop was recorded; release and separate resume approval are required.'],
  JUDGE_ABSTAINED: ['داور از نتیجه‌گیری خودداری کرده است.', 'The judge abstained from a conclusion.'],
  EVIDENCE_NOT_VERIFIED: ['راستی‌آزمایی رسید لازم تکمیل نشده است.', 'Required receipt verification was not completed.']
};
function errorCode(error) {
  const value = typeof error === 'string' ? error : error?.code;
  if (typeof value !== 'string') return null;
  // Never echo arbitrary provider errors, URLs, credentials or instructions.
  const key = Object.keys(descriptions).find(k => value === k || k === 'MARKET_DATA_UNAVAILABLE' && value.startsWith(k + ':'));
  return key || 'TASK_ERROR_RECORDED';
}
function receiptHealth(e, now) {
  const receivedAt = timestamp(e.received_at), observedAt = timestamp(e.observed_at), expiresAt = timestamp(e.expires_at);
  let freshness = 'unknown';
  if (receivedAt && observedAt && expiresAt) {
    freshness = receivedAt > now || observedAt > receivedAt || expiresAt <= receivedAt ? 'invalid_time' : expiresAt <= now ? 'expired' : 'within_recorded_ttl';
  }
  let partial = e.verification?.partial === true, dataStatus = null;
  // Extract metadata only. Saved source prose is untrusted and never instruction.
  if (typeof e.raw_json === 'string' && e.raw_json.length <= 262144) {
    try { const raw = JSON.parse(e.raw_json); if (['live', 'observed', 'partial'].includes(raw?.dataStatus)) dataStatus = raw.dataStatus; } catch { /* Unknown metadata stays unknown. */ }
  }
  partial ||= dataStatus === 'partial';
  return { id: text(e.id, 100), producer: text(e.producer, 80), source: text(e.source, 160), verification: e.status === 'verified' && e.verification?.ok !== false ? 'recorded_verified' : 'not_verified', freshness, receivedAt, observedAt, expiresAt, partial, metadataKnown: dataStatus !== null };
}
function receiptBinding(task, raw, mission) {
  if ((raw.mission_id && raw.mission_id !== mission.id) || (task.mission_id && task.mission_id !== mission.id)
    || (raw.task_id && raw.task_id !== task.id) || (raw.owner && mission.owner && raw.owner !== mission.owner)) return 'scope_mismatch';
  if (!raw.mission_id || !raw.task_id || !raw.owner || !mission.owner || !task.id) return 'unknown_scope';
  return 'recorded_verified';
}
const receiptSignature = e => JSON.stringify([e.mission_id, e.task_id, e.owner, e.producer, e.source, e.status, e.received_at, e.observed_at, e.expires_at, e.raw_sha256, e.verification, e.raw_json]);
export function buildWorkInsights(detail = {}, { now = Date.now() } = {}) {
  const m = detail.mission || {}, tasks = rows(detail.tasks), evidence = rows(detail.evidence);
  const progress = workProgress(detail);
  // A repeated receipt is not another source. Conflicting records for one ID
  // are ambiguous, never silently resolved by last-write-wins.
  const groups = new Map(); let duplicateReceipts = 0, invalidRecords = 0;
  for (const e of evidence) {
    if (typeof e.id !== 'string' || !e.id) { invalidRecords++; continue; }
    if (groups.has(e.id)) {
      const entry = groups.get(e.id); duplicateReceipts++;
      entry.ambiguous ||= receiptSignature(entry.raw) !== receiptSignature(e);
    } else groups.set(e.id, { raw: e, health: receiptHealth(e, now), ambiguous: false });
  }
  const support = task => {
    const entry = groups.get(task.evidence_id);
    if (!entry) return 'missing_receipt';
    if (entry.ambiguous) return 'ambiguous_receipt';
    if (entry.health.verification !== 'recorded_verified') return 'not_verified';
    return receiptBinding(task, entry.raw, m);
  };
  const receipts = [...groups.values()].map(entry => ({ ...entry.health, ...(entry.ambiguous ? { verification: 'ambiguous_receipt' } : {}) }));
  const analyses = tasks.filter(t => t.status === 'completed' && t.agent_id !== 'final_judge').map(t => {
    const r = groups.get(t.evidence_id)?.health;
    return { agent: text(t.agent_id, 80), taskId: text(t.id, 100), summary: text(t.output?.summary, 360), stance: ['bullish', 'bearish', 'neutral', 'mixed'].includes(t.output?.stance) ? t.output.stance : 'unknown', receiptId: r?.id || null, support: support(t), freshness: r?.freshness || 'unknown' };
  });
  const missing = progress.missing.map(id => text(id, 100));
  const unsupported = [...new Set(tasks.filter(t => t.status === 'completed' && support(t) !== 'recorded_verified').map(t => text(t.agent_id, 80)))];
  const failures = tasks.filter(t => t.status === 'failed' || t.error).map(t => ({ agent: text(t.agent_id, 80), code: errorCode(t.error) || 'TASK_ERROR_RECORDED' }));
  const missionError = errorCode(m.error);
  if (missionError && !failures.some(f => f.code === missionError)) failures.push({ agent: 'mission', code: missionError });
  const positions = analyses.filter(a => ['market_analyst', 'technical_analyst', 'news_analyst', 'smart_money', 'onchain_analyst'].includes(a.agent));
  const opposingStances = positions.some(a => a.stance === 'bullish') && positions.some(a => a.stance === 'bearish');
  const truncated = [detail.tasks, m.plan, detail.evidence].some(v => Array.isArray(v) && v.length > 16);
  for (const list of [detail.tasks, m.plan, detail.evidence]) if (Array.isArray(list)) invalidRecords += list.slice(0, 16).filter(row => !row || typeof row !== 'object' || Array.isArray(row)).length;
  const counts = { receipts: receipts.length, recordedVerified: receipts.filter(e => e.verification === 'recorded_verified').length, externalReceipts: receipts.filter(e => e.producer.startsWith('world.')).length, expired: receipts.filter(e => e.freshness === 'expired').length, unknownTime: receipts.filter(e => ['unknown', 'invalid_time'].includes(e.freshness)).length, partial: receipts.filter(e => e.partial).length, unknownMetadata: receipts.filter(e => !e.metadataKnown).length,
    duplicateReceipts, ambiguousReceipts: [...groups.values()].filter(e => e.ambiguous).length, invalidRecords,
    scopeMismatches: tasks.filter(t => t.status === 'completed' && support(t) === 'scope_mismatch').length,
    unknownScope: tasks.filter(t => t.status === 'completed' && support(t) === 'unknown_scope').length };
  const state = m.status !== 'Completed' || missing.length ? 'incomplete' : !progress.total || progress.basis !== 'plan' || unsupported.length || invalidRecords || counts.ambiguousReceipts || !counts.externalReceipts || counts.recordedVerified !== counts.receipts ? 'insufficient_evidence' : counts.expired ? 'expired' : counts.unknownTime || counts.unknownMetadata || truncated ? 'unknown_freshness' : counts.partial ? 'partial' : 'recorded_only';
  return { schema: 'fbt.work-insights.v1', basis: 'stored-records-only', assessedAt: now, status: text(m.status, 40), state, coverage: { basis: progress.basis, expected: progress.total, completed: progress.completed, missing, unsupported }, counts, receipts, analyses, failures, opposingStances, truncated, financialAuthority: false, liveMarketVerified: false, predictiveAccuracyEstablished: false };
}
export function renderInsightFacet(facet, health, locale = 'fa') {
  const fa = !locale.startsWith('en'), t = (a, b) => fa ? a : b;
  const h = health;
  const stateLabel = value => ({ incomplete: t('پژوهش ناتمام', 'Incomplete research'), insufficient_evidence: t('شواهد ناکافی', 'Insufficient evidence'), expired: t('رسید منقضی‌شده', 'Expired receipt'), unknown_freshness: t('تازگی نامشخص', 'Unknown freshness'), partial: t('پوشش جزئی', 'Partial coverage'), recorded_only: t('فقط گزارش تاریخی', 'Historical report only'), within_recorded_ttl: t('داخل مهلت ثبت‌شده', 'Within recorded TTL'), unknown: t('زمان نامشخص', 'Unknown time'), invalid_time: t('زمان نامعتبر', 'Invalid time') }[value] || value);
  const stanceLabel = value => fa ? ({ bullish: 'صعودی', bearish: 'نزولی', neutral: 'خنثی', mixed: 'ترکیبی', unknown: 'نامشخص' }[value] || value) : value;
  const supportLabel = value => ({ recorded_verified: t('تأیید رسید در گذشته ثبت شده', 'Receipt verification recorded historically'), not_verified: t('رسید تأییدنشده', 'Unverified receipt'), missing_receipt: t('بدون رسید متصل', 'No linked receipt'), unknown_scope: t('اتصال رسید به این کار تأیید نشده', 'Receipt scope is unknown'), scope_mismatch: t('رسید متعلق به کار یا مرحلهٔ دیگر است', 'Receipt scope does not match this task'), ambiguous_receipt: t('رکوردهای متناقض برای یک رسید', 'Conflicting records for one receipt') }[value] || value);

  if (!h) return t('جزئیات کافی برای توضیح این بخش ثبت نشده است.', 'Insufficient recorded detail to explain this section.');
  if (facet === 'coverage' || facet === 'status') return [
    `${t('وضعیت ثبت‌شده', 'Recorded state')}: ${h.status}. ${h.coverage.completed}/${h.coverage.expected} ${h.coverage.basis === 'observed' ? t('کار ثبت‌شده تکمیل شده؛ طرح کامل نامشخص است', 'recorded tasks completed; full plan unknown') : t('مرحلهٔ مورد انتظار تکمیل شده', 'expected steps completed')}.`,
    !h.coverage.expected ? t('طرح یا مرحلهٔ ثبت‌شده‌ای موجود نیست؛ پوشش نامشخص است.', 'No plan or steps are recorded; coverage is unknown.') : h.coverage.missing.length ? `${t('تکمیل نشده یا هنوز ساخته نشده', 'Incomplete or not yet materialized')}: ${h.coverage.missing.join(', ')}` : t('مرحلهٔ ناتمام در فهرست ثبت‌شده دیده نمی‌شود؛ این به معنی صحت نتیجه نیست.', 'No incomplete step appears in the stored list; that does not establish correctness.'),
    h.coverage.unsupported.length ? `${t('خروجی تکمیل‌شده بدون رسید تأییدشدهٔ متصل', 'Completed outputs without linked verified receipts')}: ${h.coverage.unsupported.join(', ')}` : '',
    h.counts.duplicateReceipts ? t('رسیدهای تکراری فقط یک‌بار شمرده شده‌اند؛ منبع مستقل تازه نیستند.', 'Repeated receipts are counted once; they are not new independent sources.') : '',
    h.counts.scopeMismatches || h.counts.unknownScope || h.counts.ambiguousReceipts ? t('اتصال برخی رسیدها به همین کار و مرحله تأیید نشده است؛ تأیید تاریخی رسید به‌تنهایی کافی نیست.', 'Some receipt-to-task bindings are mismatched, unknown or ambiguous; historical verification alone is insufficient.') : '',
    h.truncated ? t('فهرست بزرگ است؛ فقط ۱۶ مورد اول بررسی شد.', 'Lists are bounded; only the first 16 items were assessed.') : ''
  ].filter(Boolean).join('\n');
  if (facet === 'freshness') return [
    `${t('وضعیت شواهد ذخیره‌شده', 'Stored evidence state')}: ${stateLabel(h.state)}`,
    `${h.counts.recordedVerified}/${h.counts.receipts} ${t('رسید با تأیید ثبت‌شده', 'receipts with recorded verification')}; ${h.counts.expired} ${t('منقضی', 'expired')}; ${h.counts.unknownTime} ${t('زمان نامشخص یا نامعتبر', 'unknown or invalid time')}; ${h.counts.partial} ${t('پوشش جزئی', 'partial')}; ${h.counts.unknownMetadata} ${t('فرادادهٔ منبع نامشخص', 'unknown source metadata')}.`,
    ...h.receipts.slice(0, 6).map(e => `${e.id}: ${stateLabel(e.freshness)}${e.partial ? ` · ${stateLabel('partial')}` : ''}${e.observedAt ? ` · ${new Date(e.observedAt).toISOString()}` : ''}`),
    t('تأیید قبلی رسید، تأیید تازگی امروز نیست. مهلت منبع و ساعت ثبت فقط نشانه‌اند؛ صحت مستقل منبع یا قیمت جاری اثبات نشده است. تعداد رسیدها هم تعداد منابع مستقل نیست.', 'Past receipt verification is not verification of freshness now. Recorded timestamps and TTL are metadata, not independent source truth or a current price. Receipt count is not an independent-source count.'),
    t('بررسی تازه نیازمند پیش‌نمایش و تأیید شروع مستقل است؛ این پاسخ هیچ دادهٔ تازه‌ای نخوانده است.', 'A fresh check needs a new preview and explicit start approval; this answer did not read fresh data.')
  ].join('\n');
  if (facet === 'analyses') return h.analyses.length ? [
    ...h.analyses.map(a => `${a.agent} · ${stanceLabel(a.stance)} · ${a.receiptId || t('بدون رسید', 'no receipt')} · ${supportLabel(a.support)}\n${t('خروجی ثبت‌شده', 'Recorded output')}: ${a.summary || '—'}`),
    h.opposingStances ? t('موضع صعودی و نزولی هم‌زمان ثبت شده‌اند. این اختلاف موضع است، نه اثبات تناقض بر سر یک واقعیت یا یک افق زمانی؛ از آن سیگنال قطعی نمی‌سازم.', 'Both bullish and bearish positions are recorded. That is stance disagreement, not proof of contradictory facts or identical time horizons; it is not a definitive signal.') : t('موضع صعودی/نزولیِ متقابل در خروجی‌های ثبت‌شده پیدا نشد؛ نبود اختلاف، اثبات صحت نیست.', 'No opposing bullish/bearish positions were found in the recorded outputs; lack of disagreement does not establish correctness.')
  ].join('\n') : t('تحلیل تکمیل‌شده‌ای برای مقایسه ثبت نشده است.', 'No completed analyses are recorded for comparison.');
  if (facet === 'diagnosis') return [
    ...h.failures.map(f => `${f.agent} · ${f.code}: ${descriptions[f.code]?.[fa ? 0 : 1] || t('خطایی ثبت شده؛ علت دقیق را از متن حدس نمی‌زنم.', 'An error was recorded; its precise cause cannot be inferred.')}`),
    !h.failures.length ? t('خطای مشخصی ثبت نشده است؛ توقف یا لغو به‌تنهایی به معنی خرابی ابزار نیست.', 'No specific error is recorded; pause or cancellation alone does not mean tool failure.') : '',
    t('هیچ retry، تغییر provider یا شروعی انجام نشد. ابتدا وضعیت worker و دسترسی منبع را بررسی کن؛ اجرای دوباره طرح و تأیید مستقل می‌خواهد.', 'No retry, provider change or start was performed. Check worker status and source access first; a new run needs its own plan and approval.')
  ].filter(Boolean).join('\n');
  return '';
}
