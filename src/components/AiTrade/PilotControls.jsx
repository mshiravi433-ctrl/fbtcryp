import { useState } from 'react';

export const PILOT_MESSAGES = Object.freeze({
  PILOT_CONSENT_REQUIRED: 'پذیرش ریسک و تأیید هر سفارش لازم است.',
  PILOT_SCOPE_INVALID: 'حساب و شبکهٔ پایلوت معتبر نیست.',
  PILOT_LIMITS_INVALID: 'بودجه باید حداقل برابر سقف هر سفارش باشد؛ تعداد تلاش روزانه از ۱ تا ۳ است.',
  PILOT_REARM_REQUIRED: 'ابتدا در «سقف‌ها» حدود پایلوت را ثبت کن؛ تغییر حساب، شبکه یا قوانین ثبت دوباره می‌خواهد.',
  PILOT_TICKET_CHANGED: 'حساب، شبکه یا حدود نسبت به پیشنهاد بررسی‌شده تغییر کرده است؛ تحلیل و تأیید تازه لازم است.',
  PILOT_PRICE_MOVED: 'قیمت بیش از ۰٫۵٪ نسبت به پیشنهاد تغییر کرده است؛ تحلیل تازه بگیر. سقف قیمت بی‌صدا جابه‌جا نمی‌شود.',
  PILOT_ACCOUNT_STALE: 'خواندن حساب کهنه شده است؛ پیش از سفارش دوباره بررسی کن.',
  PILOT_EXPIRED: 'مهلت ۳۰ دقیقه‌ای پایلوت تمام شد؛ حدود را دوباره بررسی و ثبت کن.',
  PILOT_AGENT_INVALID: 'کلید اصلی حساب پذیرفته نیست؛ فقط API wallet مجزا و مجاز را استفاده کن.',
  PILOT_AGENT_NOT_AUTHORIZED: 'مجوز معتبر این agent برای حساب انتخاب‌شده در شبکهٔ انتخاب‌شده تأیید نشد.',
  PILOT_AUTHORITY_UNAVAILABLE: 'مجوز agent یا سفارش‌های باز قابل تأیید نیست؛ ورود جدید مسدود شد.',
  PILOT_COLLATERAL_UNKNOWN_OR_LOW: 'وثیقهٔ آزاد برای مبلغ و حاشیهٔ بررسی‌شده کافی یا قابل‌خواندن نیست.',
  PILOT_EXISTING_MARKET_RISK: 'در حساب پوزیشن یا سفارش باز وجود دارد؛ پایلوت اولیه فقط یک معامله در هر لحظه می‌پذیرد.',
  PILOT_RECONCILIATION_REQUIRED: 'نتیجهٔ تلاش قبلی نامشخص است؛ ورود جدید مسدود است. وضعیت را در خود صرافی بررسی کن؛ ارسال مجدد خودکار نداریم.',
  PILOT_COOLDOWN: 'فاصلهٔ زمانی تعیین‌شده از آخرین تلاش این نماد نگذشته است؛ بازکردن دوبارهٔ صفحه آن را صفر نمی‌کند.',
  PILOT_BUDGET_REACHED: 'سقف تعداد تلاش یا مجموع مبلغ روزانهٔ پایلوت پر شده است.',
  PILOT_JOURNAL_INVALID: 'دفتر پایلوت قابل اعتبارسنجی نیست؛ ورود جدید مسدود است.',
  PILOT_JOURNAL_FULL: 'دفتر پایلوت پر شده است؛ ورود جدید مسدود است.',
  PILOT_STORAGE_UNAVAILABLE: 'ثبت پایدار گزارش در این مرورگر ممکن نیست؛ سفارشی شروع نمی‌شود.',
  PILOT_DUPLICATE_OR_INVALID: 'شناسهٔ این تلاش تکراری یا نامعتبر است؛ ورود جدید مسدود شد.',
  PILOT_BROWSER_LOCK_UNAVAILABLE: 'این مرورگر قفل مشترک امن بین تب‌ها ندارد؛ اجرا در این مرورگر مسدود است.',
  PILOT_OTHER_TAB_BUSY: 'یک تب دیگر در حال اجرای پایلوت است؛ این تب سفارشی نمی‌فرستد.',
});
export const pilotMessage = code => PILOT_MESSAGES[code] || 'بررسی پایلوت کامل نشد؛ وضعیت را در صرافی بررسی کن.';

export default function PilotControls({ network, scope, enabled, onArm, onDisarm, error }) {
  const [budget, setBudget] = useState('');
  const [attempts, setAttempts] = useState('1');
  const [ack, setAck] = useState(false);
  return <section className="ai-trade-card" aria-label="حدود پایلوت AI" data-testid="ai-trade-pilot-controls">
    <h2>پایلوت کنترل‌شده · {network === 'mainnet' ? 'Mainnet — پول واقعی' : 'Testnet — دارایی آزمایشی'}</h2>
    <p>AI پیشنهاد می‌دهد؛ هر سفارش جداگانه تأیید می‌شود. اعتبار حدود ۳۰ دقیقه است. این ثبت، مجوز معاملهٔ بی‌نظارت نیست.</p>
    <label className="ai-trade-field"><span>سقف مجموع مبلغ سفارش‌های ارسالی روزانه (دلارِ ارزش اسمی)</span>
      <input type="number" min="0" step="any" value={budget} disabled={Boolean(scope)} onChange={e => setBudget(e.target.value)} /></label>
    <label className="ai-trade-field"><span>حداکثر تلاش ارسال روزانه</span>
      <input type="number" min="1" max="3" step="1" value={attempts} disabled={Boolean(scope)} onChange={e => setAttempts(e.target.value)} /></label>
    <label className="ai-trade-small"><input type="checkbox" checked={ack} disabled={Boolean(scope)} onChange={e => setAck(e.target.checked)} />
      زیان و لیکوییدشدن ممکن است؛ سقف زیان و حد ضرر تضمین نیستند. شبکه، نمادها، مبلغ و اهرم را بررسی کرده‌ام و هر سفارش را جداگانه تأیید می‌کنم.
    </label>
    <p className="ai-trade-small ai-trade-muted">گزارشِ بدون کلید شامل آدرس عمومی، شبکه، مبلغ و شناسهٔ سفارش در همین مرورگر ذخیره می‌شود. تلاش نامشخص دوباره ارسال نمی‌شود. این محدودیت محلی است، نه مجوز سراسری حساب یا کنترل میان چند دستگاه. بستن صفحه می‌تواند حفاظت پس از ورود را قطع کند.</p>
    {scope ? <p role="status">حدود ثبت شده‌اند؛ مجوز صرافی و وثیقه پیش از هر ارسال دوباره بررسی می‌شوند.</p> : null}
    {error && <p role="alert" className="ai-trade-error">{pilotMessage(error)}</p>}
    <div className="ai-trade-actions">
      <button type="button" className="ai-trade-btn" disabled={!enabled || Boolean(scope)} onClick={() => onArm({ maxSubmittedUsd: budget, maxAttempts: attempts, acknowledged: ack })}>ثبت حدود پایلوت</button>
      <button type="button" className="ai-trade-btn" disabled={!scope} onClick={onDisarm}>توقف ورود جدید پایلوت</button>
    </div>
  </section>;
}

export const PILOT_STATUS = Object.freeze({ reserved: 'ارسال در حال بررسی؛ تکرار نکن', protected: 'پرشدن و ثبت حفاظت گزارش شده', closed: 'بسته/بدون ریسک باز در آخرین بررسی', 'not-filled': 'ورود انجام نشد', 'review-required': 'نیازمند بررسی صرافی؛ ورود جدید مسدود' });
