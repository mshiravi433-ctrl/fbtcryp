// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import i18n from '../src/i18n/index.js';
import { signalWindow, signalChartSamples } from '../src/lib/signalTime.js';
import { analyze } from '../src/lib/ai.js';
import { computeSignalCard, portfolioImpact } from '../src/lib/signalEngine.js';
import { PortfolioCard, SelectedSignalCard } from '../src/pages/Signals.jsx';
import Summary from '../src/components/SignalDecisionSummary.jsx';
const now = 1_800_000_000_000;
const coin = { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', price: 110, change24h: 2, change7d: 8, mcap: 1e9, volume: 1e8, lastUpdated: now };
const series = Array.from({ length: 721 }, (_, i) => 100 + i / 100 + Math.sin(i / 13) * (i > 680 ? 5 : 1));
const book = { positions: [{ coinId: 'bitcoin', qty: 2 }, { coinId: 'ethereum', qty: 10 }], priceMap: { bitcoin: 100, ethereum: 20 }, coin };
const context = { coin, volatilityPct: 10, scenario: { lossPct: -5, gainPct: 20 }, tradeDirection: 'up', stopPct: 2 };
beforeEach(async () => { await i18n.changeLanguage('en'); });
afterEach(cleanup);
it('uses distinct measured windows for 1d, 7d and 30d, including indicator warmup', () => {
 const windows = [1, 7, 30].map((d) => signalWindow(series, d, 1 / 24));
 expect(windows.map((s) => s.length)).toEqual([30, 169, 721]);
 const analyses = windows.map((s, i) => analyze(s, coin, { intervalDays: 1 / 24, horizonDays: [1, 7, 30][i] }));
 expect(new Set(analyses.map((a) => a.indicators.volatility)).size).toBe(3);
 expect(new Set(analyses.map((a) => a.indicators.rsi)).size).toBe(3);
});
it('preserves the whole shown time span when downsampling instead of showing the same final 48 points', () => {
 const reduced = signalChartSamples(series);
 expect(reduced).toHaveLength(96); expect(reduced[0]).toBe(series[0]); expect(reduced.at(-1)).toBe(series.at(-1));
});
it('does not fabricate a month of observations out of a short fallback', () => {
 expect(signalWindow(series.slice(-60), 30, 1 / 24)).toHaveLength(60);
});
it('recomputes model levels for the selected horizon when a directional call exists', () => {
 const cards = [1, 7, 30].map((days) => computeSignalCard({ coin, series, intervalDays: 1 / 24, timeframe: days,
  analysis: analyze(signalWindow(series, days, 1 / 24), coin, { intervalDays: 1 / 24, horizonDays: days }) }));
 expect(cards.every((c) => c.status === 'READY')).toBe(true);
 expect(cards[0].classification).not.toBe(cards[1].classification);
 expect(cards[0].target).not.toBeNull();
 for (const c of cards) if (c.target != null) expect(c.target).not.toBe(coin.price);
 expect(new Set(cards.map((c) => c.horizons.find((h) => h.days === c.timeframe).volatilityPct)).size).toBe(3);
});
it('explains absent WATCH levels instead of presenting empty target/stop rows', () => {
 const signal = { status: 'READY', coin, timeframe: 7, classification: 'WATCH', confidence: 50, target: null, stop: null, reasons: [], consensus: { conflict: true } };
 const { container } = render(<Summary signal={signal} now={now}/>);
 expect(container.querySelector('.sic-decision-levels')).toBeNull();
 expect(container.textContent).toContain('No directional trade levels');
 expect(container.textContent).toContain(i18n.t('signals.finish.conflictHint'));
});
it('neutral cards display distinctly labeled volatility ranges, not fake targets or empty dashes', () => {
 const signal = { status: 'READY', coin, timeframe: 7, classification: 'WATCH', confidence: 50, target: null, stop: null, risk: 'medium' };
 const { container } = render(<SelectedSignalCard coin={coin} signal={signal} analysis={analyze(series, coin)} series={series} timeframe={7} intervalDays={1 / 24} now={now} tokenPicker={<span>BTC</span>} />);
 expect(container.querySelector('.sic-focus-metrics').textContent).toContain('Volatility range');
 expect(container.querySelector('.sic-focus-metrics').textContent).not.toContain('—');
});
it('aggregates repeated lots and flags missing prices without treating them as zero', () => {
 const result = portfolioImpact({ ...book, positions: [...book.positions, { coinId: 'bitcoin', qty: 1 }, { coinId: 'unknown', qty: 10 }, { coinId: 'bad', qty: -4 }] });
 expect(result.valueUsd).toBe(300); expect(result.bookUsd).toBe(500); expect(result.exposurePct).toBe(60); expect(result.unpricedCount).toBe(1);
});
it('a SELL call does not convert a spot holding into an imaginary short', () => {
 const result = portfolioImpact({ ...book, ...context, tradeDirection: 'down', classification: 'SELL' });
 expect(result.scenarioLossPct).toBe(5); expect(result.scenarioLossUsd).toBe(10); expect(result.stopLossUsd).toBeNull();
 expect(result.riskUsd).toBe(10); expect(result.riskPctOfBook).toBe(2.5); expect(result.bookAfterRiskUsd).toBe(390);
});
it('no position means zero exposure and zero measured cost, not an invented position', () => {
 const result = portfolioImpact({ ...book, ...context, coin: { id: 'solana' } });
 expect(result.valueUsd).toBe(0); expect(result.riskUsd).toBe(0); expect(result.hasPosition).toBe(false);
});
it('rejects invalid/overflowing quotes and refuses a fabricated empty portfolio', () => {
 expect(portfolioImpact({ coin })).toBeNull();
 expect(portfolioImpact({ ...book, priceMap: { bitcoin: -100, ethereum: Infinity } })).toBeNull();
});
it('calculates an explicit hypothetical allocation from the empty state and resets to local holdings', () => {
 render(<PortfolioCard impact={null} context={context}/>);
 expect(screen.queryByTestId('signal-portfolio-result')).toBeNull();
 fireEvent.change(screen.getByLabelText('Selected asset value (USD)'), { target: { value: '1000' } });
 fireEvent.change(screen.getByLabelText('Other holdings / cash (USD)'), { target: { value: '9000' } });
 fireEvent.click(screen.getByRole('button', { name: 'Calculate scenario' }));
 const result = screen.getByTestId('signal-portfolio-result');
 expect(result.textContent).toContain('10%'); expect(result.textContent).toContain('Unknown for grouped holdings'); expect(result.textContent).toContain('$50'); expect(result.textContent).toContain('0.5%');
 expect(screen.getByRole('status').textContent).toContain('Hypothetical');
 fireEvent.click(screen.getByRole('button', { name: 'Use local holdings' }));
 expect(screen.queryByTestId('signal-portfolio-result')).toBeNull();
});
it('does not calculate with empty fields, zero total, or negative allocation', () => {
 render(<PortfolioCard impact={null} context={context}/>);
 fireEvent.click(screen.getByRole('button', { name: 'Calculate scenario' }));
 expect(screen.getByRole('alert')).toBeTruthy();
 for (const [asset, other] of [['0', '0'], ['-1', '100']]) {
  fireEvent.change(screen.getByLabelText('Selected asset value (USD)'), { target: { value: asset } });
  fireEvent.change(screen.getByLabelText('Other holdings / cash (USD)'), { target: { value: other } });
  fireEvent.click(screen.getByRole('button', { name: 'Calculate scenario' }));
  expect(screen.queryByTestId('signal-portfolio-result')).toBeNull();
 }
});
it('recalculates hypothetical risk when the selected horizon changes without losing the allocation', () => {
 const { rerender } = render(<PortfolioCard impact={null} context={context}/>);
 fireEvent.change(screen.getByLabelText('Selected asset value (USD)'), { target: { value: '1000' } });
 fireEvent.change(screen.getByLabelText('Other holdings / cash (USD)'), { target: { value: '9000' } });
 fireEvent.click(screen.getByRole('button', { name: 'Calculate scenario' }));
 rerender(<PortfolioCard impact={null} context={{ ...context, scenario: { lossPct: -12 }, stopPct: 3 }}/>);
 expect(screen.getByTestId('signal-portfolio-result').textContent).toContain('$120');
});

it('does not call an unpriced held asset an absent or zero-risk position', () => {
 const result = portfolioImpact({ ...book, priceMap: { ethereum: 20 } });
 expect(result.hasPosition).toBe(true); expect(result.exposurePct).toBeNull(); expect(result.valueUsd).toBeNull();
 expect(result.riskUsd).toBeNull(); expect(result.impact).toBe('UNKNOWN');
});

it('local exposure remains usable without a READY signal or measured risk history', () => {
 const local = portfolioImpact(book);
 const { container } = render(<PortfolioCard impact={local} context={{ coin }}/>);
 expect(screen.getByTestId('signal-portfolio-result').textContent).toContain('50%');
 expect(container.textContent).toContain('measured loss estimates need more market history');
 expect(container.textContent).not.toMatch(/NaN|Infinity/);
});
it('discloses excluded quotes in the mounted portfolio result', () => {
 const local = portfolioImpact({ ...book, priceMap: { ethereum: 20 } });
 const { container } = render(<PortfolioCard impact={local} context={{ coin }}/>);
 expect(container.textContent).toContain('1 holding(s) have no valid quote');
 expect(container.textContent).not.toContain('UNKNOWN');
 expect(container.querySelectorAll('.sic-stat .v')[1].textContent).toBe(i18n.t('signals.intel.card.insufficient'));
});
