// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import { launchSwapUrl } from '../src/lib/launchSwapRoute';
import LaunchExplorer from '../src/components/launch/LaunchExplorer';
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'en' }, t: k => k }) }));
vi.mock('../src/lib/tokenIcon.jsx', () => ({ default: () => <span /> }));
const SOL = 'So11111111111111111111111111111111111111112';
const MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa72YJFHFaKgpump';
const ADDRESS = '0x1234567890123456789012345678901234567890';
function Probe() { const l = useLocation(); return <output data-testid="route">{l.pathname}{l.search}</output>; }
const pair = (chainId, address, symbol = 'FRESH') => ({ chainId, baseToken: { address, symbol, name: symbol }, pairAddress: address, liquidity: { usd: 12000 }, volume: { h24: 30000 } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe('Launch explorer → real selected swap', () => {
  it.each([['base', 8453], ['ethereum', 1], ['bsc', 56], ['arbitrum', 42161], ['polygon', 137]])('uses numeric %s chain and exact contract, not a symbol', (chain, id) => {
    const url = new URL(launchSwapUrl(pair(chain, ADDRESS, 'USDC')), 'https://test.invalid');
    expect(url.pathname).toBe('/swap');
    expect(url.searchParams.get('chain')).toBe(String(id));
    expect(url.searchParams.get('toAddress')).toBe(ADDRESS);
    expect(url.searchParams.has('buy')).toBe(false);
    expect(url.searchParams.has('to')).toBe(false);
  });
  it('opens SOL → selected mint, never an unrelated default token', () => {
    const url = new URL(launchSwapUrl(pair('solana', MINT)), 'https://test.invalid');
    expect(url.pathname).toBe('/solana');
    expect(url.searchParams.get('fromMint')).toBe(SOL);
    expect(url.searchParams.get('toMint')).toBe(MINT);
  });
  it('uses a distinct funding token if the selected mint itself is SOL', () => {
    const p = new URL(launchSwapUrl(pair('solana', SOL)), 'https://test.invalid').searchParams;
    expect(p.get('toMint')).toBe(SOL);
    expect(p.get('fromMint')).not.toBe(SOL);
  });
  it.each([null, {}, pair('unknown', ADDRESS), pair('base', 'oops'), pair('base', `0x${'0'.repeat(40)}`), pair('solana', '0xBAD'), pair('__proto__', ADDRESS)])('fails closed for invalid or unsupported identities %j', p => {
    expect(launchSwapUrl(p)).toBeNull();
  });
  it.each([['solana', MINT], ['base', ADDRESS]])('a rendered %s token action navigates with the selected asset identity', async (chain, address) => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ pairs: [pair(chain, address)] }) })));
    render(<MemoryRouter><LaunchExplorer /><Probe /></MemoryRouter>);
    const button = await screen.findByRole('button', { name: 'Swap FRESH' });
    fireEvent.click(button);
    expect(screen.getByTestId('route').textContent).toBe(launchSwapUrl(pair(chain, address)));
  });
  it('shows malformed feed addresses as non-actionable rather than opening a default swap', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ pairs: [pair('base', 'bad-address')] }) })));
    render(<MemoryRouter><LaunchExplorer /><Probe /></MemoryRouter>);
    const button = await screen.findByRole('button', { name: 'Swap FRESH' });
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(screen.getByTestId('route').textContent).toBe('/');
  });
  it('targets parameters actually consumed by the swap pages and honors discover deep links', () => {
    expect(readFileSync('src/pages/SolanaSwap.jsx', 'utf8')).toContain("searchParams.get('fromMint')");
    expect(readFileSync('src/pages/SolanaSwap.jsx', 'utf8')).toContain("searchParams.get('toMint')");
    expect(readFileSync('src/pages/Swap.jsx', 'utf8')).toContain("searchParams.get('toAddress')");
    expect(readFileSync('src/pages/Launch.jsx', 'utf8')).toContain("launchParams.get('tab') === 'discover'");
  });
});
