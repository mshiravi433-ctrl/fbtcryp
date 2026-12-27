// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import en from '../src/i18n/locales/en.json';
import { tokenDetailCopy } from '../src/i18n/tokenDetail';

vi.mock('../src/i18n/index', () => ({ default: { addResourceBundle: vi.fn() } }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({
  t: (key, values = {}) => String(key.replace(/^tokenDetail:/, '').split('.').reduce((row, part) => row?.[part], key.startsWith('tokenDetail:') ? tokenDetailCopy.en : en) ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => values[name] ?? ''),
  i18n: { language: 'en', resolvedLanguage: 'en' }
}) }));
vi.mock('../src/lib/smartMoneyClient', () => ({
  fetchToken: vi.fn(), fmtUsd: (n) => Number.isFinite(n) ? `$${n}` : '—', shortAddr: (a) => a
}));
import { fetchToken } from '../src/lib/smartMoneyClient';
import TokenSmartMoney from '../src/components/TokenSmartMoney';
import ForecastReadingCard from '../src/components/ForecastReadingCard';
import HistoryPanel from '../src/components/HistoryPanel';
import TokenTradeNotice from '../src/components/TokenTradeNotice';

const props = { chainId: 1, address: '0x1111111111111111111111111111111111111111', collapsible: false };
afterEach(() => { cleanup(); sessionStorage.clear(); vi.restoreAllMocks(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

describe('token research panels', () => {
  it('keeps the safety message visible and offers an in-place preflight checklist', () => {
    const { container } = render(<TokenTradeNotice />);
    expect(screen.getByText(en.common.notAdvice)).toBeTruthy();
    const details = container.querySelector('details');
    expect(details.open).toBe(false);
    expect(details.querySelectorAll('li')).toHaveLength(3);
    expect(details.querySelector('summary').textContent).toContain('Three checks');
    expect(container.querySelector('a,button,input')).toBeNull();
  });
  it('shows measured short-window moves without inventing long-history facts', () => {
    render(<HistoryPanel series={[100, 101, 100, 102, 101, 103, 104, 105]} days={7} collapsible={false} enhanced emptyMessage="Not enough history" />);
    expect(screen.getByTestId('history-session-summary').textContent).toContain('7 consecutive moves');
    expect(screen.getByTestId('history-panel').getAttribute('data-facts')).toBe('0');
    expect(screen.queryByText('Not enough history')).toBeNull();
    expect(screen.queryByTestId('history-level-ladder')).toBeNull();
  });
  it('does not start inference when the forecast mode mounts; one explicit tap does', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, provider: 'baseline', reading: { summary: 'Measured baseline', confidence: 0.4 } }) });
    vi.stubGlobal('fetch', fetch);
    const { unmount } = render(<ForecastReadingCard coinId="bitcoin" symbol="BTC" />);
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('forecast-read-run'));
    await waitFor(() => expect(screen.getByTestId('forecast-read-summary').textContent).toBe('Measured baseline'));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('forecast-read-provider').textContent).toContain('not Kronos');
    unmount();
    render(<ForecastReadingCard coinId="bitcoin" symbol="BTC" />);
    fireEvent.click(screen.getByTestId('forecast-read-run'));
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('aborts the active forecast when leaving the mode and ignores a late response', async () => {
    let resolve;
    const fetch = vi.fn(() => new Promise(r => { resolve = r; }));
    vi.stubGlobal('fetch', fetch);
    const { unmount } = render(<ForecastReadingCard coinId="bitcoin" symbol="BTC" />);
    fireEvent.click(screen.getByTestId('forecast-read-run'));
    const signal = fetch.mock.calls[0][1].signal;
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
    resolve({ ok: true, json: async () => ({ ok: true, reading: { summary: 'Late result' } }) });
    await Promise.resolve(); await Promise.resolve();
    expect(sessionStorage.length).toBe(0);
  });
  it('shows dollar flow balance and report time without a second data request', async () => {
    fetchToken.mockResolvedValue({ dataStatus: 'live', symbol: 'TEST', at: Date.UTC(2026, 10, 1), smartMoneyFlow: { basis: 'trades_sample', buyUsd: 75, sellUsd: 25, netUsd: 50, sampled: { coveredPct: 25 } } });
    render(<TokenSmartMoney {...props} />);
    await waitFor(() => expect(screen.getByTestId('sm-token-balance').textContent).toContain('75.0%'));
    expect(screen.getByTestId('sm-token-balance').textContent).toContain('not proof');
    expect(screen.getByTestId('sm-token-balance').querySelector('time').dateTime).toBe('2026-11-01T00:00:00.000Z');
    expect(fetchToken).toHaveBeenCalledTimes(1);
    expect(fetchToken.mock.calls[0].slice(0, 3)).toEqual([1, props.address, '24h']);
  });
  it('never draws a balanced flow bar for unknown or zero-total dollar flow', async () => {
    fetchToken.mockResolvedValue({ dataStatus: 'unavailable', smartMoneyFlow: { basis: 'none', buyUsd: null, sellUsd: null } });
    render(<TokenSmartMoney {...props} />);
    await waitFor(() => expect(screen.getByTestId('sm-token-balance')).toBeTruthy());
    expect(screen.getByTestId('sm-token-balance').querySelector('.sm-token-balance-track')).toBeNull();
    expect(screen.getByTestId('sm-token-balance').querySelector('strong').textContent).toBe('—');
    expect(screen.getByTestId('sm-token-balance').querySelector('time')).toBeNull();
  });
});

describe('compact token safety and scoped active colors', () => {
  it('constrains notice width and density without hiding its warning or checks', () => {
    const css = readFileSync('src/styles/coin-detail-tabs.css', 'utf8');
    const box = css.match(/\.coin-trade-notice \{([^}]+)\}/)[1];
    expect(box).toContain('max-inline-size: 600px');
    expect(box).toContain('inline-size: 100%');
    expect(box).toContain('padding: 10px 12px');
    expect(box).not.toMatch(/display:\s*none|overflow:\s*hidden|height:/);
    const { container } = render(<TokenTradeNotice />);
    expect(screen.getByRole('heading', { name: en.common.notAdviceTitle })).toBeTruthy();
    expect(screen.getByText(en.common.notAdvice).closest('details')).toBeNull();
    expect(container.querySelectorAll('details li')).toHaveLength(3);
  });
  it.each([
    ['src/styles/coin-detail-tabs.css', '.coin-history-ranges'],
    ['src/styles/compare.css', '.cmp-groups']
  ])('replaces gray with a high-contrast selection in both themes (%s)', (file, scope) => {
    const css = readFileSync(file, 'utf8');
    const selector = `${scope}.segmented button[aria-pressed='true']`;
    expect(css).toContain(selector);
    const rules = css.split(selector).slice(1).map(part => part.slice(0, part.indexOf('}') + 1));
    expect(rules).toHaveLength(2);
    for (const rule of rules) expect(rule).toContain('background: linear-gradient');
    expect(css).toContain(`:root[data-theme='light'] ${selector}`);
    expect(css).toContain(`${scope}.segmented button:focus-visible`);
  });
});
