import { useState } from 'react';
import { aiMemoryPrivacy, aiUpdateMemoryPrivacy, aiDeleteLegacyMemory, prepareDurableIntentMemoryIdentity } from '../lib/aiIntentClient.js';
export default function LegacyIntentMemoryControls({ fa = false }) {
  const t = (a,b) => fa ? a : b;
  const [policy,setPolicy] = useState(null), [days,setDays] = useState(30), [error,setError] = useState(''), [busy,setBusy] = useState(false);
  const checked = async promise => { const r = await promise; if (!r.ok) throw new Error(r.error || 'INTENT_MEMORY_UNAVAILABLE'); return r; };
  const load = async () => { const r = await checked(aiMemoryPrivacy()); setPolicy(r.policy); setDays(r.policy.retentionDays); };
  const act = async fn => { setBusy(true); setError(''); try { await fn(); await load(); } catch(e) { setError(e.message); } finally { setBusy(false); } };
  return <details className="mc-task" aria-label={t('حافظهٔ قدیمی Intent OS','Legacy Intent OS memory')}>
    <summary>{t('حافظهٔ قدیمی Intent OS — رضایت جداگانه','Legacy Intent OS memory — separate consent')}</summary>
    <p className="mc-muted">{t('این بخش فقط خلاصهٔ قدیمی گفتگو را کنترل می‌کند، نه SmartMemory، Learning یا برنامه‌های خودکار. ذخیرهٔ پایدار پیش‌فرض خاموش است.','This controls only the legacy chat summary, not SmartMemory, Learning or automation records. Durable personal storage defaults off.')}</p>
    {error && <p role="alert">{error}</p>}
    <button disabled={busy} onClick={() => act(async()=>{})}>{t('خواندن وضعیت حافظهٔ Intent','Load Intent memory status')}</button>
    {error === 'INTENT_MEMORY_STRONG_IDENTITY_REQUIRED' && <button disabled={busy} onClick={() => {
      if (window.confirm(t('هویت مرورگر قدیمی با یک هویت تصادفی امن جایگزین شود؟ داده‌های قبلی منتقل نمی‌شوند؛ توکن قبلی فقط برای بازیابی دستی در همین مرورگر حفظ می‌شود.','Replace the old browser identity with a secure random identity? Existing records will not migrate; the old token stays in this browser for manual recovery only.'))) act(async()=>prepareDurableIntentMemoryIdentity());
    }}>{t('ساخت هویت امن با تأیید من','Create secure identity with my confirmation')}</button>}
    {policy && <>
      <p>{policy.enabled ? t('خلاصهٔ گفتگو ذخیره می‌شود','Chat summary storage enabled') : t('ذخیرهٔ خلاصه خاموش است','Chat summary storage disabled')}</p>
      <label>{t('نگهداری خلاصه (روز)','Summary retention (days)')} <input aria-label="Intent summary retention days" type="number" min="1" max="365" value={days} onChange={e=>setDays(e.target.value)} /></label>
      <button disabled={busy} onClick={()=>act(()=>checked(aiUpdateMemoryPrivacy({enabled:true,retentionDays:Number(days),revision:policy.revision,confirm:'UPDATE_INTENT_MEMORY_CONSENT'})))}>{t('رضایت جداگانه برای خلاصهٔ Intent','Consent to Intent summary storage')}</button>
      <button disabled={busy} onClick={()=>{
        if(window.confirm(t('خلاصهٔ قدیمی این هویت حذف و ذخیرهٔ بعدی خاموش شود؟ دیگر مخازن حذف نمی‌شوند.','Delete this identity’s legacy summary and disable future storage? Other stores are not deleted.')))act(()=>checked(aiDeleteLegacyMemory(policy.revision)));
      }}>{t('حذف خلاصهٔ Intent و لغو رضایت','Delete Intent summary and revoke consent')}</button>
    </>}
  </details>;
}
