import React from 'react';
import '../styles/work-evidence-notice.css';

/** Recorded receipt integrity, never a live-source or model-accuracy score. */
export default function WorkEvidenceNotice({ insights, locale = 'fa' }) {
  if (!insights) return null;
  const fa = !locale.startsWith('en'), t = (a, b) => fa ? a : b;
  const counts = insights.counts || {}, coverage = insights.coverage || {};
  const labels = { incomplete: t('مراحل ناتمام', 'Incomplete steps'), insufficient_evidence: t('شواهد ناکافی', 'Insufficient evidence'), expired: t('رسید منقضی', 'Expired receipts'), unknown_freshness: t('تازگی نامشخص', 'Unknown freshness'), partial: t('پوشش جزئی', 'Partial coverage'), recorded_only: t('فقط گزارش تاریخی', 'Historical report only') };
  const bindingIssue = counts.scopeMismatches || counts.unknownScope || counts.ambiguousReceipts || counts.invalidRecords || coverage.unsupported?.length;
  return <section className="fbt-work-evidence" data-testid="work-evidence-health" aria-label={t('بازبینی شواهد ثبت‌شده', 'Stored evidence review')}>
    <h4>{t('بازبینی شواهد ثبت‌شده', 'Stored evidence review')}</h4>
    {labels[insights.state] && <strong>{labels[insights.state]}</strong>}
    <p>{t('رسیدهای یکتا با تأیید تاریخی', 'Unique receipts with recorded verification')}: {counts.recordedVerified ?? '—'}/{counts.receipts ?? '—'} · {t('منقضی', 'Expired')}: {counts.expired ?? '—'} · {t('زمان نامشخص', 'Unknown time')}: {counts.unknownTime ?? '—'}</p>
    {counts.duplicateReceipts > 0 && <p>{t('رسید تکراری؛ منبع تازه محسوب نشد', 'Repeated receipts; not counted as new sources')}: {counts.duplicateReceipts}</p>}
    {bindingIssue > 0 && <p>{t('اتصال برخی رسیدها به همین کار و مرحله معتبر یا مشخص نیست؛ از آن‌ها تأیید نتیجه نمی‌سازیم.', 'Some receipt-to-task bindings are invalid, unknown or ambiguous; they do not establish a supported conclusion.')}</p>}
    {insights.opposingStances && <p>{t('بین تحلیل‌های ثبت‌شده تعارض صعودی/نزولی وجود دارد.', 'Stored analyses contain opposing bullish/bearish positions.')}</p>}
    <small>{t('تکمیل مراحل، صحت شواهد نیست. این بازبینی از رسیدهای ذخیره‌شده است؛ بررسی تازهٔ بازار یا تضمین صحت نیست.', 'Completed steps are not evidence quality. This review uses stored receipts, not a fresh market check or a correctness guarantee.')}</small>
  </section>;
}
