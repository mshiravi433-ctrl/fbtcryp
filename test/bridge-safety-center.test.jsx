// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
vi.mock('../src/context/TelegramContext', () => ({ useTelegram: () => ({ haptic: () => {} }) }));
import BridgeSafetyCenter from '../src/components/BridgeSafetyCenter';
afterEach(cleanup);
it('collects all three disclosures behind one accessible control, closed by default', () => {
  const { container } = render(<BridgeSafetyCenter />);
  const toggle = screen.getByRole('button');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  const content = document.getElementById(toggle.getAttribute('aria-controls'));
  expect(content.hidden).toBe(true);
  expect(screen.queryByText('bridge.riskBody')).toBeNull();
  expect(screen.getByText('bridge.safetyCenter.footnote')).toBeTruthy();
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(content.hidden).toBe(false);
  for (const kind of ['what', 'risk', 'trust']) expect(screen.getByText(`bridge.${kind}Body`)).toBeTruthy();
  expect(container.querySelectorAll('article')).toHaveLength(3);
  fireEvent.click(toggle);
  expect(content.hidden).toBe(true);
});
it('gives each mounted instance a unique disclosure relationship', () => {
  render(<><BridgeSafetyCenter /><BridgeSafetyCenter /></>);
  const ids = screen.getAllByRole('button').map(el => el.getAttribute('aria-controls'));
  expect(new Set(ids).size).toBe(2);
  ids.forEach(id => expect(document.getElementById(id)).toBeTruthy());
});
