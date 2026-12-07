import ConnectedResearchDecision from '../ai/ResearchDecisionPanel.jsx';

const COPY = {
  en: {
    title: 'Conditional-order configuration',
    checking: 'Checking this server before a wallet request…',
    configured: 'Configuration reported — venue connectivity and execution are not verified.',
    blocked: 'Conditional orders are not configured on this server.',
    unavailable: 'Configuration could not be verified. Signing stays disabled; retry the check.',
    jupiter: 'The server operator must configure Jupiter API access. Never send an API key or wallet secret in chat.',
    unsupported: 'This network is not reported as supported by this server.',
    fee: 'Reported platform fee', noFee: 'No Jupiter referral fee account is configured; this does not mean the transaction is free.',
    checked: 'Configuration checked at', refresh: 'Check again',
    caution: 'You still choose the tokens, amount, minimum received and expiry, then confirm in your wallet. No fill is promised. Network, approval and venue fees may apply.',
    legacy: 'Jupiter Trigger V1 is a legacy integration. Input funds may be locked in an order account until execution or cancellation.'
  },
  fa: {
    title: 'پیکربندی سفارش شرطی',
    checking: 'بررسی این سرور پیش از درخواست از کیف‌پول…',
    configured: 'تنظیمات گزارش شد؛ اتصال ونوو و اجرای سفارش هنوز تأیید نشده‌اند.',
    blocked: 'سفارش شرطی روی این سرور پیکربندی نشده است.',
    unavailable: 'تنظیمات قابل تأیید نیست؛ امضا غیرفعال می‌ماند. بررسی را تکرار کنید.',
    jupiter: 'مدیر سرور باید دسترسی API ژوپیتر را تنظیم کند. کلید API یا اطلاعات محرمانهٔ کیف‌پول را در چت نفرستید.',
    unsupported: 'این شبکه در فهرست پشتیبانی اعلام‌شدهٔ سرور نیست.',
    fee: 'کارمزد گزارش‌شدهٔ پلتفرم', noFee: 'حساب کارمزد ارجاع ژوپیتر تنظیم نشده است؛ این به معنی رایگان‌بودن تراکنش نیست.',
    checked: 'زمان بررسی تنظیمات', refresh: 'بررسی دوباره',
    caution: 'توکن‌ها، مقدار، حداقل دریافتی و انقضا را خودتان انتخاب و در کیف‌پول تأیید می‌کنید. پرشدن سفارش وعده داده نمی‌شود. هزینهٔ شبکه، مجوز و سرویس ممکن است جداگانه اعمال شود.',
    legacy: 'اتصال Jupiter Trigger V1 قدیمی است. دارایی ورودی ممکن است تا اجرا یا لغو در حساب سفارش قفل شود.'
  }
};

export default function KeeperReadiness({ state, refresh, chainId, targetSymbol = null, locale = 'en' }) {
  const fa = String(locale).startsWith('fa');
  const c = COPY[fa ? 'fa' : 'en'];
  const phase = state?.phase || 'checking';
  return (
    <section className="card stack" style={{ padding: 12, gap: 8, overflowWrap: 'anywhere' }} aria-label={c.title} data-testid="keeper-readiness" data-state={phase} dir={fa ? 'rtl' : 'ltr'}>
      <strong>{c.title}</strong>
      <p className={phase === 'configured' ? 'faint' : 'ord-warn'} role="status" style={{ margin: 0 }}>{c[phase] || c.unavailable}</p>
      {state?.reason === 'JUPITER_NOT_CONFIGURED' && <p style={{ margin: 0 }}>{c.jupiter}</p>}
      {state?.reason === 'UNSUPPORTED_CHAIN' && <p style={{ margin: 0 }}>{c.unsupported}</p>}
      {phase === 'configured' && <>
        <p className="faint" style={{ margin: 0 }}>{state.platformFeeBps == null ? c.noFee : `${c.fee}: ${(state.platformFeeBps / 100).toFixed(2)}%`}</p>
        <small>{c.checked}: {new Date(state.checkedAt).toLocaleTimeString(fa ? 'fa-IR' : 'en-GB')}</small>
      </>}
      <p className="faint" style={{ margin: 0 }}>{c.caution}</p>
      {chainId === 'solana' && <p className="faint" style={{ margin: 0 }}>{c.legacy}</p>}
      <ConnectedResearchDecision keeperReadiness={state} chainId={chainId} targetSymbol={targetSymbol} locale={locale} />
      <button type="button" className="btn btn-ghost btn-sm" onClick={refresh}>{c.refresh}</button>
    </section>
  );
}
