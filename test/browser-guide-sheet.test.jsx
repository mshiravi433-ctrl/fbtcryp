// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { setLanguage } from '../src/i18n';
import { useSettingsStore } from '../src/store/useSettingsStore';
import BrowserGuideSheet from '../src/components/BrowserGuideSheet';
beforeEach(async () => { await setLanguage('en'); useSettingsStore.setState({ guideReadAt: 0 }); });
afterEach(cleanup);
function Host() { const read = useSettingsStore(s => s.guideReadAt); return <><main>Market behind guide</main>{!read && <BrowserGuideSheet />}</>; }
it('shows only education in a dialog, traps keyboard focus and keeps Market mounted', () => {
  render(<Host />);
  const dialog = screen.getByRole('dialog');
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  expect(screen.getByText('Market behind guide')).toBeTruthy();
  expect(document.querySelector('.welcome-stage, .splash, .onb-stage')).toBeNull();
  expect(document.querySelector('.guide-stage--sheet')).toBeTruthy();
  expect(document.body.style.overflow).toBe('hidden');
  expect(document.activeElement).toBe(dialog);
  fireEvent.keyDown(dialog, { key: 'Escape' });
  expect(screen.getByRole('dialog')).toBeTruthy();
});
it('retains all four real lessons and persists completion only after opening them', async () => {
  render(<Host />);
  const chips = [...document.querySelectorAll('.guide-rail-item')];
  expect(chips).toHaveLength(4);
  fireEvent.click(chips[3]);
  await waitFor(() => expect(document.querySelector('.guide-cta').disabled).toBe(true));
  expect(useSettingsStore.getState().guideReadAt).toBe(0);
  for (const chip of chips) fireEvent.click(chip);
  await waitFor(() => expect(document.querySelector('.guide-cta').disabled).toBe(false));
  fireEvent.click(document.querySelector('.guide-cta'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 2000 });
  expect(useSettingsStore.getState().guideReadAt).toBeGreaterThan(0);
  expect(document.body.style.overflow).not.toBe('hidden');
  expect(screen.getByText('Market behind guide')).toBeTruthy();
});
