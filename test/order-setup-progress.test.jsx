// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import OrderSetupProgress from '../src/components/orders/OrderSetupProgress.jsx';
import { orderExperienceCopy } from '../src/i18n/orderExperienceCopy.js';

afterEach(cleanup);
const current = () => screen.getByTestId('order-setup-progress').querySelector('[aria-current="step"]');
describe('order setup describes inputs, never unperformed execution', () => {
  it.each(['en', 'fa'])('starts at the pair step and keeps details closed in %s', (locale) => {
    render(<OrderSetupProgress pairReady={false} inputsReady={false} locale={locale} />);
    expect(current().dataset.step).toBe('1');
    expect(screen.getByTestId('order-setup-progress').querySelector('details').open).toBe(false);
    expect(screen.getByText(orderExperienceCopy(locale).pairHint)).toBeTruthy();
  });
  it('follows input validity forwards and backwards', () => {
    const view = render(<OrderSetupProgress pairReady inputsReady={false} />);
    expect(current().dataset.step).toBe('2');
    view.rerender(<OrderSetupProgress pairReady inputsReady />);
    expect(current().dataset.step).toBe('3');
    expect(current().classList.contains('is-complete')).toBe(false);
    expect(screen.getByText(orderExperienceCopy().reviewReady)).toBeTruthy();
    view.rerender(<OrderSetupProgress pairReady inputsReady={false} />);
    expect(current().dataset.step).toBe('2');
  });
  it('does not promise unattended execution for a watch plan', () => {
    render(<OrderSetupProgress pairReady inputsReady />);
    expect(screen.getByText(orderExperienceCopy().reviewWatch)).toBeTruthy();
    expect(screen.queryByText(orderExperienceCopy().reviewKeeper)).toBeNull();
  });
  it('keeps configuration checks and wallet confirmation explicit for keeper orders', () => {
    render(<OrderSetupProgress pairReady inputsReady={false} keeper locale="fa" />);
    expect(current().dataset.step).toBe('2');
    expect(screen.getByText(orderExperienceCopy('fa').reviewKeeper)).toBeTruthy();
  });
});
