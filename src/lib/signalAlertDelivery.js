import { readAlerts, evaluateSignalAlerts, saveAlerts } from './signalStore';
import { showLocalNotification } from './notify';
import { formatValue } from './notificationDesign';

/** One production path from persisted rules to inbox + device notification.
 * Invoked by the mounted Signals page, not a background monitoring service.
 */
export function processSignalAlerts({ signals, now = Date.now(), t }) {
  const { fired, next } = evaluateSignalAlerts({ alerts: readAlerts(), signals, now });
  if (!fired.length) return fired;
  // Persist cooldown before dispatch, so another render cannot duplicate it.
  saveAlerts(next);
  for (const alert of fired) {
    const op = t(`signals.intel.alert.${alert.condition === 'above' ? 'above' : 'below'}`);
    showLocalNotification(`FBT · ${alert.symbol}`, {
      body: t(`signals.intel.alert.cond.${alert.kind}`, { v: alert.value, op }),
      tone: alert.condition === 'above' ? 'profit' : 'loss',
      tag: `fbt-sig-${alert.id}`,
      value: alert.kind === 'price' ? formatValue({ rate: alert.value }) : '',
      data: { url: '/signals' }
    });
  }
  return fired;
}
