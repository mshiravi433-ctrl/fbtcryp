// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import '../src/i18n/index.js';
import { Gauge, SignalTrendChart } from '../src/pages/Signals.jsx';
afterEach(cleanup);
it('uses distinct SVG definitions for multiple gauges without cross-instance paint collisions', () => {
 const { container } = render(<><Gauge score={-30} label="sell" showConfidence={false}/><Gauge score={70} label="buy" showConfidence={false}/></>);
 const ids = [...container.querySelectorAll('[id]')].map((node) => node.id);
 expect(new Set(ids).size).toBe(ids.length);
 expect(container.querySelectorAll('.sic-gauge-tick')).toHaveLength(50);
 expect(container.querySelectorAll('.sic-gauge svg[role="img"]')).toHaveLength(2);
 expect(container.textContent).not.toContain('%');
});
it.each([NaN, Infinity, -1000, 1000])('keeps gauge %s bounded and free of invalid SVG values', (score) => {
 const { container } = render(<Gauge score={score} label="neutral" showConfidence={false}/>);
 expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
 expect(container.querySelector('.sic-gauge-value').textContent).not.toMatch(/1000/);
});
it('charts real price movement over the shown samples, not the coin 24h change', () => {
 const { container } = render(<SignalTrendChart series={[100, 95, 88.6]} coin={{ symbol: 'BTC', change24h: 3.4 }}/>);
 expect(container.querySelector('.sic-trend-change').textContent).toContain('-11.40%');
 expect(container.textContent).not.toContain('3.4%');
 expect(container.querySelectorAll('.sic-trend-grid')).toHaveLength(2);
});
it('does not draw a chart for fewer than two valid prices', () => {
 const { container } = render(<SignalTrendChart series={[null, NaN, 0, -1, 100]} coin={{symbol:'BTC'}}/>);
 expect(container.innerHTML).toBe('');
});
