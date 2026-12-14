import { useState } from 'react';
import LegacyIntentMemoryControls from './LegacyIntentMemoryControls.jsx';
import { personalMemoryApi } from '../lib/personalMemoryClient.js';
export default function PersonalMemoryControls({ fa = false }) {
  const tr = (a, b) => fa ? a : b;
  const [policy, setPolicy] = useState(null), [profile, setProfile] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [days, setDays] = useState(30), [key, setKey] = useState('language'), [value, setValue] = useState('fa');
  const reload = async () => {
    const [p, records] = await Promise.all([personalMemoryApi.status(), personalMemoryApi.profile()]);
    setPolicy(p); setDays(p.retentionMs / 86400000); setProfile(records);
  };
  const act = async fn => { setBusy(true); setError(''); try { await fn(); await reload(); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  return <section className="mc-section" aria-label={tr('کنترل حافظهٔ شخصی', 'Personal memory controls')}>
    <h2>{tr('کنترل حافظهٔ شخصی', 'Personal memory controls')}</h2>
    <p className="mc-muted">{tr('حافظهٔ SmartMemory همین هویت؛ جدا از یادگیری، کیف پول و دیگر مخازن گفتگو. ترجیح، مجوز معامله نیست.', 'SmartMemory for this identity; separate from learning, wallet and other chat stores. Preferences never authorize trades.')}</p>
    {error && <p role="alert">{error}</p>}
    <button className="mc-btn ghost" disabled={busy} onClick={() => act(async () => {})}>{tr('خواندن تنظیمات حافظه', 'Load memory settings')}</button>
    {policy && <>
      <p className="mc-muted">{policy.enabled ? tr('ذخیره و یادآوری فعال', 'Storage and recall enabled') : tr('ذخیره و یادآوری غیرفعال', 'Storage and recall disabled')} · {tr('نسخه', 'Revision')} {policy.revision}</p>
      <label>{tr('نگهداری (روز)', 'Retention (days)')} <input aria-label="Memory retention days" type="number" min="1" max="365" value={days} onChange={e => setDays(e.target.value)} /></label>
      <div className="mc-actions">
        <button disabled={busy} onClick={() => act(() => personalMemoryApi.update('consent', { enabled: true, retentionDays: Number(days), revision: policy.revision, confirm: 'UPDATE_MEMORY_CONSENT' }))}>{tr('رضایت و ذخیرهٔ تنظیمات', 'Consent and save settings')}</button>
        <button disabled={busy} onClick={() => {
          if (window.confirm(tr('حافظهٔ این هویت حذف و ذخیرهٔ بعدی غیرفعال شود؟ سایر مخازن حذف نمی‌شوند.', 'Delete this identity’s SmartMemory and disable future storage? Other stores are not deleted.'))) act(() => personalMemoryApi.update('forget', { revision: policy.revision, confirm: 'DELETE_SMART_MEMORY' }));
        }}>{tr('حذف حافظه و لغو رضایت', 'Delete memory and revoke consent')}</button>
      </div>
      {policy.enabled && <div className="mc-task">
        <select aria-label="Preference key" value={key} onChange={e => { setKey(e.target.value); setValue(e.target.value === 'language' ? 'fa' : 'balanced'); }}><option value="language">language</option><option value="responseStyle">responseStyle</option></select>
        <select aria-label="Preference value" value={value} onChange={e => setValue(e.target.value)}>{(key === 'language' ? ['fa', 'en'] : ['concise', 'balanced', 'detailed']).map(v => <option key={v}>{v}</option>)}</select>
        <button disabled={busy} onClick={() => act(() => personalMemoryApi.update('preference', { key, value, revision: policy.revision }))}>{tr('ثبت ترجیح', 'Save preference')}</button>
        <button disabled={busy} onClick={() => act(() => personalMemoryApi.update('deletePreference', { key, revision: policy.revision, confirm: 'DELETE_PREFERENCE' }))}>{tr('حذف ترجیح', 'Delete preference')}</button>
      </div>}
      <pre>{JSON.stringify(profile?.preferencesMap || {}, null, 2)}</pre>
    </>}
    <LegacyIntentMemoryControls fa={fa} />
  </section>;
}
