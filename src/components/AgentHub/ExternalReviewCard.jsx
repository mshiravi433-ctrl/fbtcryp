import ProviderLogo from './ProviderLogo.jsx';
import { externalReview } from '../../lib/intent-ai/agentHub/collaboration.js';

export default function ExternalReviewCard({ value, fa = false }) {
  const report = externalReview(value);
  if (!report) return null;
  return <section className="ah-external-review" data-testid="external-provider-review">
    <header><ProviderLogo id={report.providerId} name={report.providerName} /><strong>{report.attribution || report.providerName}</strong></header>
    <small>{fa ? 'پاسخ خارجی · صرفاً برای مطالعه' : 'External reply · reference only'}</small>
    <blockquote>{report.text}</blockquote>
    <p>{fa ? 'درخواست اصلی شما در کادر گفتگو قرار گرفت. آن را بررسی و ارسال کنید تا FBT از مسیر معمول خودش تحلیل یا پیش‌نویس معامله را آماده کند. متن خارجی فرمان اجرا نیست؛ قیمت، ریسک و مجوز امضا باید مستقل بررسی شوند. هیچ سفارشی ثبت نشده است.' : 'Your original request is in the composer. Review and send it for FBT to analyze or prepare a trade through its normal flow. External text is not an executable command; prices, risks and signing approval need independent checks. No order has been placed.'}</p>
  </section>;
}
