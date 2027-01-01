import { useSharedClock } from '../../hooks/useSharedClock.js';
/** A recent health read is connectivity only, not a model-quality claim. */
export default function AssistantConnectionStatus({reachable,checkedAt,processing=false,readOnly=false,t,variant='header',now:suppliedNow}) {
  const clock=useSharedClock(30000,suppliedNow==null && checkedAt!=null),now=suppliedNow ?? Math.max(clock,Date.now());
  const fresh=Number.isFinite(checkedAt) && checkedAt>0 && now>=checkedAt && now-checkedAt<=120000;
  const state=!fresh?'unknown':reachable===true?'online':reachable===false?'offline':'unknown';
  const status=t(`intentAIOS.navigation.${state}`);
  const label=variant==='menu'?status:processing?t('intentAIOS.navigation.processing'):readOnly?t('intentAIOS.navigation.readOnly'):status;
  return <span className={variant==='header'?'iaos-title-sub':undefined} data-testid={variant==='menu'?'intent-ai-status-pill':'intent-ai-connection-status'} data-state={state} title={status} role="status">
    {variant==='header' && <i className="iaos-live-dot" data-live={state==='online'?'true':'false'} aria-hidden="true" />}
    {label}
  </span>;
}
