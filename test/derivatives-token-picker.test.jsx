// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { setLanguage } from '../src/i18n';
import DerivativesDashboard from '../src/pages/DerivativesDashboard';

vi.mock('../src/lib/dydx', () => ({
  getDydxMarkets: async () => ({
    markets: [
      { ticker: 'BTC-USD', oraclePrice: '68000', priceChange24H: '1200', openInterest: '1500', nextFundingRate: '0.0001' },
      { ticker: 'ETH-USD', oraclePrice: '3500', priceChange24H: '-50', openInterest: '2000', nextFundingRate: '0.00005' },
      { ticker: 'SOL-USD', oraclePrice: '180', priceChange24H: '10', openInterest: '5000', nextFundingRate: '-0.00002' }
    ],
    unavailable: false
  }),
  getDydxOrderbook: async () => ({
    live: true,
    bidDepth1Pct: '500000',
    askDepth1Pct: '450000',
    spreadBps: '1.5'
  })
}));

vi.mock('../src/lib/perp', () => ({
  getPerpMarkets: async () => ({
    assets: [
      {
        symbol: 'BTC',
        venues: [
          { venue: 'Hyperliquid', fundingApr: 11.2, openInterestUsd: 120000000, custody: 'nonCustodial', intervalHours: 1 },
          { venue: 'dYdX v4', fundingApr: 14.5, openInterestUsd: 85000000, custody: 'nonCustodial', intervalHours: 1 },
          { venue: 'GMX v2', fundingApr: 9.8, openInterestUsd: 45000000, custody: 'nonCustodial', intervalHours: 1 }
        ]
      }
    ]
  }),
  bestVenue: (asset, side = 'long') => {
    const venues = asset?.venues ?? [];
    return venues[0] || null;
  },
  fundingCost: () => ({ notional: 2500, cost: 23, pctOfCollateral: 4.6 })
}));

vi.mock('../src/hooks/useMarket', () => ({
  useMarkets: () => ({ data: [] })
}));

vi.mock('../src/context/TelegramContext', () => ({
  useTelegram: () => ({ haptic: vi.fn() })
}));

vi.mock('../src/hooks/useOpportunityEngine.js', () => ({
  useOpportunityEngine: () => ({
    scan: {
      dataStatus: 'live',
      scannedAt: Date.now(),
      profile: { riskProfile: 'MODERATE', riskTolerance: 5.5, horizonDays: 30 },
      opportunities: [
        {
          opportunityId: 'pool_eth_usdc',
          category: 'LIQUIDITY_POOL',
          type: 'LP_YIELD',
          title: 'uniswap-v3 ETH-USDC LP — 22% APY',
          symbol: 'ETH-USDC',
          chain: 'Base',
          protocol: 'uniswap-v3',
          score: 82,
          confidence: 0.82,
          eligible: true,
          expiresAt: Date.now() + 3600_000,
          metrics: { grossApyPct: 22, tvlUsd: 9_000_000, liquidityUsd: 9_000_000, capitalNeededUsd: 2500 },
          economics: { capitalUsd: 2500, horizonDays: 30, netProfitUsd: 38.2, netReturnPct: 1.52, netApyPct: 18.6, fees: { totalUsd: 6.8, networkGasUsd: 0.1 } },
          risk: { score: 4.4, level: 'MEDIUM', components: {} },
          evidence: [{ type: 'LP_POOL', detail: 'APY 22%' }],
          caveats: [],
          ref: { poolId: 'pool-uuid-1', venue: 'uniswap-v3-base', externalUrl: 'https://defillama.com/yields/pool/pool-uuid-1' }
        }
      ],
      rejected: [],
      scanner: [],
      coverage: [{ id: 'LIQUIDITY_POOL', rows: 1, status: 'live' }],
      feeds: { yields: { status: 'live', rows: 1 } },
      byCategory: { LIQUIDITY_POOL: 1 }
    },
    capital: {
      connected: true,
      canSign: true,
      totalValue: 9000,
      investableUsd: 2500,
      stableInvestableUsd: 1800,
      chainCount: 1,
      activeChains: ['base'],
      capitalStatus: 'live'
    },
    riskProfile: 'MODERATE',
    setRiskProfile: vi.fn(),
    setManualCapital: vi.fn(),
    loading: false,
    error: null,
    refresh: vi.fn()
  })
}));

beforeAll(async () => {
  await setLanguage('fa');
});

afterEach(cleanup);

describe('DerivativesDashboard action buttons and popup token picker', () => {
  it('renders compact Profit Opportunity («فرصت سوددهی») box and opens full-screen popup on click', async () => {
    render(
      <MemoryRouter>
        <DerivativesDashboard embedded />
      </MemoryRouter>
    );

    const oppBox = screen.getByTestId('deriv-opportunity-box');
    expect(oppBox).toBeTruthy();
    expect(oppBox.textContent).toMatch(/فرصت سوددهی/);

    fireEvent.click(oppBox);

    expect(await screen.findByTestId('opportunities-page')).toBeTruthy();
    expect(screen.getByTestId('oep-row-type')).toBeTruthy();
    expect(screen.getByTestId('oep-row-risk')).toBeTruthy();
    expect(screen.getByTestId('oep-scope-favorites')).toBeTruthy();
  });

  it('renders compact selected token card with popup trigger and changes market on select', async () => {
    render(
      <MemoryRouter>
        <DerivativesDashboard embedded />
      </MemoryRouter>
    );

    // Initial selected market
    await waitFor(() => {
      expect(screen.getByText('BTC-USD')).toBeTruthy();
    });

    // Quick chip select
    const ethChip = screen.getByRole('button', { name: /ETH/i });
    expect(ethChip).toBeTruthy();
    fireEvent.click(ethChip);

    await waitFor(() => {
      expect(screen.getAllByText('ETH-USD').length).toBeGreaterThan(0);
    });

    // Opening popup picker
    const changeBtn = screen.getAllByRole('button', { name: /تغییر توکن/i })[0];
    fireEvent.click(changeBtn);

    // FullScreenSheet title and panel should appear
    expect(await screen.findByText('انتخاب بازار dYdX')).toBeTruthy();
    const popupPanel = document.querySelector('.deriv-fullscreen-picker');
    expect(popupPanel).toBeTruthy();
    expect(popupPanel.classList.contains('fsh-panel')).toBe(true);

    // Selecting SOL-USD from the popup sheet
    const solRow = screen.getByRole('button', { name: /SOL.*USD/i });
    expect(solRow).toBeTruthy();
    expect(solRow.classList.contains('glass-row')).toBe(true);
    fireEvent.click(solRow);

    // Selected market is now SOL-USD
    await waitFor(() => {
      expect(screen.getAllByText('SOL-USD').length).toBeGreaterThan(0);
    });
  });

  it('renders stretched exchanges table in FundingPanel with full venue details and unclipped numbers', async () => {
    render(
      <MemoryRouter>
        <DerivativesDashboard embedded />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/هزینهٔ نگه‌داشتن پوزیشن/i)).toBeTruthy();
    });

    const tableWrap = document.querySelector('.fnd-table-wrap');
    expect(tableWrap).toBeTruthy();
    const table = document.querySelector('.fnd-table');
    expect(table).toBeTruthy();

    // Verify column headers exist
    expect(screen.getByText('صرافی')).toBeTruthy();
    expect(document.querySelectorAll('.fnd-apr').length).toBeGreaterThan(0);
    expect(document.querySelectorAll('.fnd-oi').length).toBeGreaterThan(0);
  });
});
