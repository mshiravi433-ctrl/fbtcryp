// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
vi.mock('../src/context/TelegramContext', () => ({ useTelegram: () => ({ haptic: () => {} }) }));
import P2PSafetyCenter from '../src/components/P2PSafetyCenter';
afterEach(cleanup);
it('uses one initially closed disclosure for custody, all scams and cash guidance', () => {
  const { container } = render(<P2PSafetyCenter />);
  const button = screen.getByRole('button');
  const content = document.getElementById(button.getAttribute('aria-controls'));
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(content.hidden).toBe(true);
  expect(screen.getByText('p2p.studio.marketBoundary')).toBeTruthy();
  fireEvent.click(button);
  expect(content.hidden).toBe(false);
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getAllByRole('button')).toHaveLength(1);
  for (const key of ['escrowBody', 'cashBody', 'notice']) expect(screen.getByText(`p2p.${key}`)).toBeTruthy();
  for (const key of ['reversal', 'thirdParty', 'offPlatform', 'overpay']) expect(screen.getByText(`p2p.scam.${key}.body`)).toBeTruthy();
  expect(container.querySelector('.infobox')).toBeNull();
  fireEvent.click(button);
  expect(content.hidden).toBe(true);
});
it('never presents market escrow protection as covering a direct OTC transfer', () => {
  render(<P2PSafetyCenter mode="otc" />);
  expect(screen.getByText('p2p.otcFact.escrow')).toBeTruthy();
  expect(screen.queryByText('p2p.escrowBadge')).toBeNull();
  fireEvent.click(screen.getByRole('button'));
  for (const key of ['s1', 's2', 's3', 's4', 's5']) expect(screen.getByText(`p2p.step.${key}`)).toBeTruthy();
  expect(screen.queryByText('p2p.escrowBody')).toBeNull();
});
