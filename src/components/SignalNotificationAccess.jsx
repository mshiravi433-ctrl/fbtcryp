import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { notificationPermission, requestNotificationPermission, showLocalNotification } from '../lib/notify';
import { IconBell } from './Icons';

/** Permission is requested only by an explicit tap, never by mounting a sheet. */
export default function SignalNotificationAccess({ symbol }) {
  const { t } = useTranslation();
  const [permission, setPermission] = useState(notificationPermission);
  const [busy, setBusy] = useState(false);
  const [tested, setTested] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const refresh = () => setPermission(notificationPermission());
    window.addEventListener('focus', refresh);
    return () => { mounted.current = false; window.removeEventListener('focus', refresh); };
  }, []);
  const enable = async () => {
    if (busy) return;
    setBusy(true);
    let result;
    try { result = await requestNotificationPermission(); } catch { result = 'denied'; }
    if (mounted.current) { setPermission(result); setBusy(false); }
  };
  const test = () => {
    showLocalNotification(`FBT · ${symbol}`, { body: t('signals.visual.testBody'), tone: 'ready', tag: 'fbt-signal-test', data: { url: '/signals' } });
    setTested(true);
  };
  const status = ['granted', 'denied', 'unsupported'].includes(permission) ? permission : 'default';
  return <section className="sic-notification-access" data-testid="signal-notification-access">
    <div className="sic-notification-status"><span className={`sic-notification-icon ${status}`}><IconBell /></span><p role="status">{t(`signals.visual.permission.${status}`)}</p></div>
    <div className="sic-notification-buttons">
      {status === 'default' && <button type="button" className="sic-btn primary" disabled={busy} onClick={enable}>{busy ? t('common.loading') : t('signals.visual.enableNotifications')}</button>}
      <button type="button" className="sic-btn" onClick={test}>{t('signals.visual.testNotification')}</button>
    </div>
    {tested && <p role="status" className="sic-notification-tested">{t('signals.visual.testRequested')}</p>}
    <p className="sic-notification-scope">{t('signals.visual.alertScope')}</p>
  </section>;
}
