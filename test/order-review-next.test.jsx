// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import StrategyRail from '../src/components/orders/StrategyRail.jsx';
import OrderReviewSummary from '../src/components/orders/OrderReviewSummary.jsx';
import { keeperInputReview } from '../src/lib/orderInputReview.js';
import { orderReviewCopy } from '../src/i18n/orderReviewCopy.js';
import en from '../src/i18n/locales/en.json';
import fa from '../src/i18n/locales/fa.json';

const tFor = (locale) => (key, values = {}) => {
  const text = key.split('.').reduce((node, part) => node?.[part], locale === 'fa' ? fa : en) ?? key;
  return String(text).replace(/\{\{(\w+)\}\}/g, (_, name) => values[name] ?? '');
};
const draft = {
  type: 'limit', chainId: 1, fromToken: { symbol: 'ETH', decimals: 18 }, toToken: { symbol: 'USDC', decimals: 6 },
  amountIn: '0.123456789012345678', targetRate: '2000', priceOf: 'from', direction: 'above', expiryKey: '24h'
};
afterEach(cleanup);

describe('horizontal strategy rail', () => {
  it('does not regress into a wrapping/grid catalog at a breakpoint', () => {
    const css = readFileSync('src/styles/orders-modern.css', 'utf8');
    const block = css.match(/\.ord-workspace \.ord-rail\s*\{([^}]+)\}/)?.[1] || '';
    expect(block).toContain('display: flex');
    expect(block).toContain('flex-wrap: nowrap');
    expect(block).toContain('overflow-x: auto');
    expect(css).not.toMatch(/\.ord-workspace \.ord-rail\s*\{[^}]*grid-template-columns/);
  });
  it.each(['ltr', 'rtl'])('supports directional keys, Home and End without opening a card in %s', (dir) => {
    const open = vi.fn();
    render(<StrategyRail label="Strategies">{[1, 2, 3].map(i => <button key={i} className="ord-new-card" onClick={open}>Strategy {i}</button>)}</StrategyRail>);
    const rail = screen.getByTestId('order-strategy-rail');
    rail.style.direction = dir;
    const cards = within(rail).getAllByRole('button');
    cards[0].focus();
    fireEvent.keyDown(cards[0], { key: dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight' });
    expect(document.activeElement).toBe(cards[1]);
    fireEvent.keyDown(cards[1], { key: 'End' });
    expect(document.activeElement).toBe(cards[2]);
    fireEvent.keyDown(cards[2], { key: 'Home' });
    expect(document.activeElement).toBe(cards[0]);
    expect(open).not.toHaveBeenCalled();
  });
});

describe('exact keeper minimum review', () => {
  it('uses the same upward rounding as the order builder, not floating-point preview math', () => {
    expect(keeperInputReview(draft)).toEqual({ error: null, minimumOut: '246.913579' });
    expect(keeperInputReview({ ...draft, amountIn: '100', targetRate: '1' }).minimumOut).toBe('100');
  });
  it.each(['1e3', 'Infinity', '-1', '0', '0.0000000000000000001'])('rejects an input that the builder would reject: %s', (amountIn) => {
    expect(keeperInputReview({ ...draft, amountIn })).toMatchObject({ error: 'BAD_AMOUNT', minimumOut: null });
  });
  it('does not guess missing decimals or silently accept an unparseable rate', () => {
    expect(keeperInputReview({ ...draft, toToken: { symbol: 'USDC' } }).error).toBe('BAD_TOKENS');
    expect(keeperInputReview({ ...draft, targetRate: '1e6' }).error).toBe('BAD_TARGET');
  });
});

describe('read-only current-draft summary', () => {
  it.each(['en', 'fa'])('keeps entered precision, names the mode and starts details closed in %s', (locale) => {
    render(<OrderReviewSummary draft={draft} networkName="Ethereum" locale={locale} t={tFor(locale)} />);
    expect(screen.getByTestId('order-review-amount').textContent).toBe('0.123456789012345678 ETH');
    expect(screen.getByTestId('order-review-mode').textContent).toBe(orderReviewCopy(locale).watch);
    expect(screen.getByTestId('order-review-rules').open).toBe(false);
    expect(screen.getByText(orderReviewCopy(locale).pending)).toBeTruthy();
  });
  it('updates the pair, network and amount instead of retaining the previous review', () => {
    const view = render(<OrderReviewSummary draft={draft} networkName="Ethereum" t={tFor('en')} />);
    view.rerender(<OrderReviewSummary draft={{ ...draft, chainId: 'solana', amountIn: '5', fromToken: { symbol: 'SOL' } }} networkName="Solana" t={tFor('en')} keeper minimumOut="10000" />);
    expect(screen.getByText('Solana')).toBeTruthy();
    expect(screen.getByTestId('order-review-amount').textContent).toBe('5 SOL');
    expect(screen.getByTestId('order-review-mode').textContent).toBe(orderReviewCopy().keeper);
    expect(screen.getByTestId('order-review-rules').textContent).toContain('10000 USDC');
    expect(screen.queryByText('Ethereum')).toBeNull();
  });
  it('identifies DCA as a draft that still needs activation', () => {
    render(<OrderReviewSummary draft={{ ...draft, type: 'dca', interval: 'weekly', totalRuns: 4 }} networkName="Ethereum" t={tFor('en')} />);
    expect(screen.getByTestId('order-review-mode').textContent).toBe(orderReviewCopy().dca);
    expect(screen.getByTestId('order-review-rules').textContent).toContain(en.orders.every.weekly);
  });
  it('shows a concrete fix for an inverted bracket without signing or claiming a fill', () => {
    render(<OrderReviewSummary draft={{ ...draft, type: 'bracket', takeProfitRate: 10, stopLossRate: 20 }} inputError="BRACKET_INVERTED" networkName="Ethereum" t={tFor('en')} />);
    expect(screen.getByTestId('order-input-issue').textContent).toContain(orderReviewCopy().errors.BRACKET_INVERTED);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
