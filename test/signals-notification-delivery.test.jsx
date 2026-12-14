// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '../src/i18n/index.js';
import SignalNotificationAccess from '../src/components/SignalNotificationAccess.jsx';
import { processSignalAlerts } from '../src/lib/signalAlertDelivery.js';
import { createAlert, readAlerts } from '../src/lib/signalStore.js';
import { useAppStore } from '../src/store/useAppStore.js';
const NOW = 1_800_000_000_000;
const t = (key, options) => i18n.t(key, options);
const signal = { status: 'READY', at: NOW, timeframe: 7, tradeDirection: 'up', coin: { id: 'bitcoin', symbol: 'BTC', price: 110, lastUpdated: NOW }, dataQuality: { quoteAsOf: NOW, seriesAsOf: NOW, intervalDays: 1 / 24 } };
let request, delivered;
beforeEach(async () => {
 localStorage.clear(); useAppStore.setState({ inbox: [], notifBar: [] });
 await i18n.changeLanguage('en');
 delivered = vi.fn(); request = vi.fn().mockResolvedValue('granted');
 class DeviceNotification { static permission = 'default'; static requestPermission = request; constructor(title, options) { delivered(title, options); } }
 vi.stubGlobal('Notification', DeviceNotification);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it('requests device permission only on an explicit tap and updates its status', async () => {
 render(<SignalNotificationAccess symbol="BTC" />);
 expect(request).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button', { name: t('signals.visual.enableNotifications') }));
 await waitFor(() => expect(screen.getByRole('status').textContent).toBe(t('signals.visual.permission.granted')));
 expect(request).toHaveBeenCalledTimes(1);
});
it('denied permission still allows an explicit test into the real inbox', async () => {
 Notification.permission = 'denied';
 render(<SignalNotificationAccess symbol="BTC" />);
 expect(screen.getByRole('status').textContent).toBe(t('signals.visual.permission.denied'));
 fireEvent.click(screen.getByRole('button', { name: t('signals.visual.testNotification') }));
 await waitFor(() => expect(useAppStore.getState().inbox).toHaveLength(1));
 expect(useAppStore.getState().inbox[0].body).toBe(t('signals.visual.testBody'));
 expect(useAppStore.getState().inbox[0].link).toBe('/#/signals');
 expect(delivered).not.toHaveBeenCalled();
 expect(request).not.toHaveBeenCalled();
});
it('a newly satisfied real rule reaches the device transport and inbox exactly once per cooldown', async () => {
 Notification.permission = 'granted';
 createAlert({ symbol: 'BTC', kind: 'price', condition: 'above', value: 105, current: { price: 100 } });
 const rows = processSignalAlerts({ signals: [signal], now: NOW, t });
 expect(rows).toHaveLength(1);
 expect(delivered).toHaveBeenCalledTimes(1);
 expect(delivered.mock.calls[0][1].data.url).toContain('/signals');
 await waitFor(() => expect(useAppStore.getState().inbox).toHaveLength(1));
 expect(useAppStore.getState().notifBar).toHaveLength(1);
 expect(readAlerts()[0].firedCount).toBe(1);
 expect(processSignalAlerts({ signals: [signal], now: NOW + 1000, t })).toEqual([]);
 expect(delivered).toHaveBeenCalledTimes(1);
});
it('does not dispatch for an unmet or stale rule', () => {
 Notification.permission = 'granted';
 createAlert({ symbol: 'BTC', kind: 'price', condition: 'above', value: 120, current: { price: 100 } });
 expect(processSignalAlerts({ signals: [signal], now: NOW, t })).toEqual([]);
 createAlert({ symbol: 'BTC', kind: 'price', condition: 'above', value: 105, current: { price: 100 } });
 expect(processSignalAlerts({ signals: [signal], now: NOW + 600_000, t })).toEqual([]);
 expect(delivered).not.toHaveBeenCalled();
});
it('unsupported device APIs do not prevent testing into the inbox', async () => {
 vi.stubGlobal('Notification', undefined);
 // Some WebViews expose a property with no usable API.
 delete window.Notification;
 render(<SignalNotificationAccess symbol="BTC" />);
 expect(screen.getByRole('status').textContent).toBe(t('signals.visual.permission.unsupported'));
 fireEvent.click(screen.getByRole('button', { name: t('signals.visual.testNotification') }));
 await waitFor(() => expect(useAppStore.getState().inbox).toHaveLength(1));
});
