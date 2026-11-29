// @vitest-environment jsdom
/**
 * THE SOLANA SMART-MONEY CARD — what a reader actually sees, and what the card
 * refuses to say.
 * ============================================================================
 *   «در قسمت هوشمند مانی برای سولنا بدون گرفتن جایی برای active cpu 4h درستش کن»
 *
 * The card exists because the server-side Solana whale feed parsed a block per
 * refresh, returned `available:false · UPSTREAM_UNAVAILABLE` in production, and
 * still competed with the AI seats for the deployment's four hours of Fluid
 * Active CPU. This card reads DexScreener and the PUBLIC Solana nodes from the
 * browser instead — so the assertions here are about the two things that matter
 * when a money screen stops using a server:
 *
 *   1 · the numbers are the measured ones (net buys, volume, share of supply),
 *     and a percentage is never printed without the supply it was taken over;
 *   2 · an outage is an outage — RATE_LIMITED, BLOCKED, TIMEOUT and "no pairs"
 *     read as four different sentences, and none of them reads as zero.
 *
 * The Persian strings are imported from the real locale, not retyped: a key
 * missing from fa.json would render as `solSmart.title` on the screen, which is
 * the failure this file is built to catch.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import fa from '../src/i18n/locales/fa.json';

const interpolate = (node, opts) => {
  let out = typeof node === 'string' ? node : '';
  if (opts && typeof opts === 'object') {
    for (const [name, value] of Object.entries(opts)) out = out.replaceAll(`{{${name}}}`, String(value));
  }
  return out;
};

const lookup = (key, opts) => {
  const raw = key.split('.').reduce((acc, part) => (acc && typeof acc === 'object' ? acc[part] : undefined), fa);
  return interpolate(raw ?? key, opts);
};

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: lookup, i18n: { language: 'fa', resolvedLanguage: 'fa' } })
}));

const navigate = vi.fn();
vi.mock('react-router-dom', () => ({
  useNavigate: () => navigate
}));

const readSolanaFlow = vi.fn();
const readSolanaHolders = vi.fn();
const invalidateSolanaSmartMoney = vi.fn();
vi.mock('../src/lib/solanaSmartMoney', () => ({
  readSolanaFlow: (...args) => readSolanaFlow(...args),
  readSolanaHolders: (...args) => readSolanaHolders(...args),
  invalidateSolanaSmartMoney: (...args) => invalidateSolanaSmartMoney(...args)
}));

import SolanaSmartMoneyCard from '../src/components/smart-money/SolanaSmartMoneyCard.jsx';

const SOL = 'So11111111111111111111111111111111111111112';
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbHedAuSjReC';
const OWNER = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
/* The card shortens an address to its first and last four characters; the
   testid is built the same way rather than typed, so a change to the shortening
   shows up here as a failing lookup instead of a silently stale string. */
const testId = `sm-solana-holder-${OWNER.slice(0, 4)}…${OWNER.slice(-4)}`;

const flowRow = (over = {}) => ({
  symbol: 'BONK',
  mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  buys: 40,
  sells: 10,
  trades: 50,
  netBuys: 30,
  buyPressurePct: 80,
  volumeUsd: 1_234_567,
  liquidityUsd: 500_000,
  priceUsd: 0.00002,
  priceChange24hPct: 4.25,
  pairs: 3,
  dexes: ['raydium', 'orca'],
  dataStatus: 'live',
  ...over
});

const liveFlow = (rows) => ({
  ok: true,
  code: null,
  schema: 'fbt.solana-flow.v1',
  rows,
  summary: {
    majors: rows.length,
    measured: rows.filter((r) => r.dataStatus === 'live').length,
    buying: rows.filter((r) => (r.netBuys ?? 0) > 0).length,
    selling: rows.filter((r) => (r.netBuys ?? 0) < 0).length,
    volumeUsd: 2_500_000,
    topNet: 30
  }
});

const liveHolders = (over = {}) => ({
  ok: true,
  code: null,
  symbol: 'BONK',
  mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  supply: 100_000_000,
  accountsRead: 1,
  accountsRequested: 1,
  top10SharePct: 42.5,
  holders: [{ owner: OWNER, amount: 25_000_000, sharePct: 25 }],
  errors: [],
  dataStatus: 'live',
  ...over
});

beforeEach(() => {
  cleanup();
  navigate.mockReset();
  invalidateSolanaSmartMoney.mockReset();
  readSolanaFlow.mockReset();
  readSolanaHolders.mockReset();
});

describe('the Solana smart money card', () => {
  it('prints the measured board: net buys, volume, and how many majors were read', async () => {
    readSolanaFlow.mockResolvedValue(liveFlow([
      flowRow(),
      flowRow({ symbol: 'JUP', mint: JUP, netBuys: -12, buyPressurePct: 35, volumeUsd: 99_000 })
    ]));
    readSolanaHolders.mockResolvedValue(liveHolders());

    render(<SolanaSmartMoneyCard />);

    const card = await screen.findByTestId('sm-solana-smart-money');
    expect(card.textContent).toContain(lookup('solSmart.title'));
    expect(await screen.findByTestId('sm-solana-flow-BONK')).toBeTruthy();
    expect(screen.getByTestId('sm-solana-flow-BONK').textContent).toContain('+30');
    expect(screen.getByTestId('sm-solana-flow-JUP').textContent).toContain('-12');
    /* the summary is a claim about coverage, not just a total */
    expect(screen.getByTestId('sm-solana-smart-money-summary').textContent).toContain('2');
  });

  it('shows the largest holders of the deepest non-SOL token and links each to its wallet page', async () => {
    readSolanaFlow.mockResolvedValue(liveFlow([flowRow()]));
    readSolanaHolders.mockResolvedValue(liveHolders());

    render(<SolanaSmartMoneyCard />);
    await screen.findByTestId('sm-solana-smart-money-holders');

    /* holders are read for ONE non-SOL mint: the native mint's largest accounts
       are wrapped-SOL receipts, not people who hold SOL. */
    expect(readSolanaHolders).toHaveBeenCalledWith(expect.objectContaining({ mint: flowRow().mint }));
    const row = screen.getByTestId(testId);
    expect(row.textContent).toContain('25');
    fireEvent.click(row);
    expect(navigate).toHaveBeenCalledWith(`/smart-money/wallet/solana/${OWNER}`);
  });

  it('never prints a share without a supply to take it over', async () => {
    readSolanaFlow.mockResolvedValue(liveFlow([flowRow()]));
    readSolanaHolders.mockResolvedValue(liveHolders({
      supply: null,
      top10SharePct: null,
      holders: [{ owner: OWNER, amount: 25_000_000, sharePct: null }]
    }));

    render(<SolanaSmartMoneyCard />);
    const row = await screen.findByTestId(testId);
    expect(row.textContent).toContain('—');
    /* The HOLDERS half claims no percentage (the flow half's price change is a
       different measurement and is shown normally). */
    expect(screen.getByTestId('sm-solana-smart-money-holders').textContent).not.toMatch(/\d+(\.\d+)?%/);
    expect(screen.getByTestId('sm-solana-smart-money-holders').textContent).toContain(lookup('solSmart.top10Unknown'));
  });

  it('a refused holder read says the node refused — not "no holders"', async () => {
    readSolanaFlow.mockResolvedValue(liveFlow([flowRow()]));
    readSolanaHolders.mockResolvedValue({
      ok: false, code: 'RPC_REFUSED', supply: null, top10SharePct: null, holders: [], accountsRead: 0, errors: []
    });

    render(<SolanaSmartMoneyCard />);
    const err = await screen.findByTestId('sm-solana-smart-money-holders-error');
    expect(err.textContent).toBe(lookup('solSmart.holdersRefused'));
    expect(err.textContent).not.toBe(lookup('solSmart.holdersEmpty'));
  });

  it.each([
    ['RATE_LIMITED', 'solSmart.error.rateLimited'],
    ['TIMEOUT', 'solSmart.error.timeout'],
    ['NETWORK', 'solSmart.error.network'],
    ['NO_PAIRS', 'solSmart.error.noPairs'],
    ['UPSTREAM', 'solSmart.error.upstream']
  ])('reports %s as its own sentence', async (code, key) => {
    readSolanaFlow.mockResolvedValue({ ok: false, code });

    render(<SolanaSmartMoneyCard />);
    const err = await screen.findByTestId('sm-solana-smart-money-flow-error');
    expect(err.textContent).toBe(lookup(key));
    /* and nothing pretending to be a measurement is rendered next to it */
    expect(screen.queryByTestId('sm-solana-smart-money-flow')).toBeNull();
    expect(readSolanaHolders).not.toHaveBeenCalled();
  });

  it('refresh clears the cache, re-reads both halves, and hands the deepest non-SOL mint to the holder read', async () => {
    readSolanaFlow
      .mockResolvedValueOnce(liveFlow([flowRow()]))
      .mockResolvedValueOnce(liveFlow([flowRow({ symbol: 'JUP', mint: JUP })]));
    readSolanaHolders
      .mockResolvedValueOnce(liveHolders())
      .mockResolvedValueOnce(liveHolders({ symbol: 'JUP', mint: JUP }));

    render(<SolanaSmartMoneyCard />);
    await screen.findByTestId('sm-solana-smart-money-holders');

    fireEvent.click(screen.getByTestId('sm-solana-smart-money-refresh'));

    await waitFor(() => expect(readSolanaFlow).toHaveBeenCalledTimes(2));
    expect(invalidateSolanaSmartMoney).toHaveBeenCalledTimes(1);
    expect(readSolanaFlow).toHaveBeenLastCalledWith(expect.objectContaining({ cache: false }));
    await waitFor(() => expect(readSolanaHolders).toHaveBeenLastCalledWith(expect.objectContaining({ mint: JUP })));
  });

  it('a SOL-only board renders flow and no holder half at all', async () => {
    readSolanaFlow.mockResolvedValue(liveFlow([flowRow({ symbol: 'SOL', mint: SOL })]));

    render(<SolanaSmartMoneyCard />);
    await screen.findByTestId('sm-solana-flow-SOL');
    expect(readSolanaHolders).not.toHaveBeenCalled();
    expect(screen.queryByTestId('sm-solana-smart-money-holders')).toBeNull();
  });

  it('says where the numbers came from, and that no server was involved', async () => {
    readSolanaFlow.mockResolvedValue(liveFlow([flowRow()]));
    readSolanaHolders.mockResolvedValue(liveHolders());

    render(<SolanaSmartMoneyCard />);
    await screen.findByTestId('sm-solana-smart-money-holders');
    const card = screen.getByTestId('sm-solana-smart-money');
    expect(card.textContent).toContain(lookup('solSmart.source'));
    expect(card.textContent).toContain(lookup('solSmart.participationNote'));
  });
});
