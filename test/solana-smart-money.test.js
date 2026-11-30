import { describe, it, expect } from 'vitest';
import {
  flowUrl,
  flowFromPairs,
  rankFlow,
  flowSummary,
  parseLargestAccounts,
  parseSupply,
  parseOwnerAccounts,
  holderBoard,
  readSolanaFlow,
  readSolanaHolders,
  invalidateSolanaSmartMoney,
  FLOW_TTL_MS
} from '../src/lib/solanaSmartMoney.js';
import { SOLANA_MAJOR_MINTS, majorByMint } from '../src/lib/solanaMajors.js';

const SOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbHedAuSjReC';

const pair = (over = {}) => ({
  chainId: 'solana',
  dexId: 'raydium',
  baseToken: { address: JUP },
  quoteToken: { address: SOL },
  priceUsd: '0.5',
  liquidity: { usd: 1000 },
  volume: { h24: 100 },
  priceChange: { h24: 1.5 },
  txns: { h24: { buys: 10, sells: 4 } },
  ...over
});

describe('solana majors list', () => {
  it('is the seven curated mints, all valid base58 and unique', () => {
    expect(SOLANA_MAJOR_MINTS).toHaveLength(7);
    const mints = SOLANA_MAJOR_MINTS.map((m) => m.mint);
    expect(new Set(mints).size).toBe(7);
    for (const rot of SOLANA_MAJOR_MINTS) {
      expect(rot.mint).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
      expect(rot.symbol).toMatch(/^[A-Z0-9]+$/);
      expect(rot.coingeckoId).toBeTruthy();
    }
  });

  it('looks a mint up case-sensitively, because base58 is not hex', () => {
    expect(majorByMint(SOL)?.symbol).toBe('SOL');
    expect(majorByMint(SOL.toLowerCase())).toBeNull();
    expect(majorByMint('')).toBeNull();
  });
});

describe('solana flow: the DexScreener request', () => {
  it('asks for all seven mints in one URL, in list order, case preserved', () => {
    const url = flowUrl();
    expect(url.startsWith('https://api.dexscreener.com/latest/dex/tokens/')).toBe(true);
    const asked = url.split('/tokens/')[1].split(',');
    expect(asked).toEqual(SOLANA_MAJOR_MINTS.map((m) => m.mint));
    /* JUP starts with a capital and contains both cases: lowercasing it would
       rewrite the address into one nobody asked about. */
    expect(url).toContain(JUP);
  });

  it('refuses to build a URL with no valid mint', () => {
    expect(flowUrl([])).toBeNull();
    expect(flowUrl([{ mint: 'not-a-mint' }])).toBeNull();
  });
});

describe('solana flow: turning pairs into rows', () => {
  it('sums every Solana pair of one token, crediting each pair exactly once', () => {
    const rows = flowFromPairs({
      pairs: [
        pair({ volume: { h24: 100 }, txns: { h24: { buys: 10, sells: 4 } } }),
        pair({ dexId: 'orca', volume: { h24: 50 }, txns: { h24: { buys: 5, sells: 1 } } }),
        /* JUP as the QUOTE token against a non-major base: still a trade in JUP. */
        pair({ baseToken: { address: USDC }, quoteToken: { address: JUP }, volume: { h24: 25 }, txns: { h24: { buys: 2, sells: 2 } } })
      ]
    });
    const jup = rows.find((r) => r.symbol === 'JUP');
    expect(jup.pairs).toBe(3);
    expect(jup.buys).toBe(17);
    expect(jup.sells).toBe(7);
    expect(jup.volumeUsd).toBe(175);
    expect(jup.netBuys).toBe(10);
    expect(jup.dexes.sort()).toEqual(['orca', 'raydium']);
  });

  it('a pair naming two majors is counted ONCE, for its base token', () => {
    const rows = flowFromPairs({
      pairs: [pair({ baseToken: { address: SOL }, quoteToken: { address: JUP }, volume: { h24: 100 }, txns: { h24: { buys: 5, sells: 5 } } })]
    });
    const sol = rows.find((r) => r.symbol === 'SOL');
    const jup = rows.find((r) => r.symbol === 'JUP');
    /* The volume is real money traded once; the board must not report it twice. */
    expect(sol.volumeUsd).toBe(100);
    expect(jup.volumeUsd).toBe(0);
    expect(jup.pairs).toBe(0);
    /* and JUP's own row says it has no pairs — a true statement about JUP,
       which is not the same as "JUP traded nothing". */
    expect(jup.dataStatus).toBe('no-pairs');
  });

  it('never lets a pair on another chain into a Solana reading', () => {
    const rows = flowFromPairs({
      pairs: [
        pair({ chainId: 'ethereum', volume: { h24: 9_999_999 }, txns: { h24: { buys: 99, sells: 0 } } })
      ]
    });
    const jup = rows.find((r) => r.symbol === 'JUP');
    expect(jup.volumeUsd).toBe(0);
    expect(jup.trades).toBe(0);
    expect(jup.netBuys).toBeNull();
    expect(jup.dataStatus).toBe('no-pairs');
  });

  it('takes price and 24h change from the DEEPEST pair, never the sum of them', () => {
    const rows = flowFromPairs({
      pairs: [
        pair({ priceUsd: '0.4', priceChange: { h24: 3 }, liquidity: { usd: 10 } }),
        pair({ priceUsd: '0.9', priceChange: { h24: -2 }, liquidity: { usd: 5_000 } })
      ]
    });
    const jup = rows.find((r) => r.symbol === 'JUP');
    expect(jup.priceUsd).toBe(0.9);
    expect(jup.priceChange24hPct).toBe(-2);
  });

  it('reports every major even when it has no pairs, with its own status', () => {
    const rows = flowFromPairs({ pairs: [pair()] });
    expect(rows).toHaveLength(7);
    const bonk = rows.find((r) => r.symbol === 'BONK');
    expect(bonk.dataStatus).toBe('no-pairs');
    expect(bonk.buys).toBe(0);
    expect(bonk.netBuys).toBeNull();
  });

  it('reads a missing or hostile body as zero pairs rather than throwing', () => {
    expect(flowFromPairs(null).every((r) => r.dataStatus === 'no-pairs')).toBe(true);
    expect(flowFromPairs({ pairs: 'nope' })).toHaveLength(7);
    expect(flowFromPairs({ pairs: [null, 42, {}] })).toHaveLength(7);
  });

  it('buy pressure is a share of trades and is null when nothing traded', () => {
    const rows = flowFromPairs({ pairs: [pair({ txns: { h24: { buys: 30, sells: 10 } } })] });
    const jup = rows.find((r) => r.symbol === 'JUP');
    expect(jup.buyPressurePct).toBe(75);
    const empty = flowFromPairs({ pairs: [] }).find((r) => r.symbol === 'JUP');
    expect(empty.buyPressurePct).toBeNull();
  });
});

describe('solana flow: ranking and summary', () => {
  const rows = rankFlow(flowFromPairs({
    pairs: [
      pair({ txns: { h24: { buys: 5, sells: 20 } }, volume: { h24: 900 } }),                 // JUP sold
      pair({ baseToken: { address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' }, txns: { h24: { buys: 40, sells: 2 } }, volume: { h24: 100 } })
    ]
  }));

  it('puts net buyers first, then traded volume, and unmeasured rows last', () => {
    expect(rows[0].symbol).toBe('BONK');
    expect(rows[0].netBuys).toBe(38);
    expect(rows[1].symbol).toBe('JUP');
    expect(rows[1].netBuys).toBe(-15);
    expect(rows.slice(2).every((r) => r.netBuys === null)).toBe(true);
  });

  it('summarises how many majors were actually measured', () => {
    const s = flowSummary(rows);
    expect(s.majors).toBe(7);
    expect(s.measured).toBe(2);
    expect(s.buying).toBe(1);
    expect(s.selling).toBe(1);
    expect(s.volumeUsd).toBe(1000);
  });

  it('an all-unmeasured board reports zero measured, not "no buying"', () => {
    const s = flowSummary(flowFromPairs({ pairs: [] }));
    expect(s.measured).toBe(0);
    expect(s.buying).toBe(0);
    expect(s.topNet).toBeNull();
  });
});

describe('solana holders: the three-call chain read', () => {
  it('parses largest accounts, supply, and owners', () => {
    const largest = parseLargestAccounts({
      value: [
        { address: 'AccA', uiAmount: 12.5, decimals: 6 },
        { address: 'AccB', uiAmount: 0, decimals: 6 },
        { address: '', uiAmount: 5, decimals: 6 }
      ]
    });
    expect(largest).toHaveLength(2);
    expect(largest[0]).toEqual({ tokenAccount: 'AccA', amount: 12.5, decimals: 6 });

    expect(parseSupply({ value: { uiAmount: 1000, decimals: 6, amount: '1000000000' } })).toBe(1000);
    expect(parseSupply({ value: { uiAmount: null, decimals: 2, amount: '500' } })).toBe(5);
    expect(parseSupply({ value: { uiAmount: 0 } })).toBeNull();
    expect(parseSupply(null)).toBeNull();

    const owners = parseOwnerAccounts({
      value: [
        { data: { parsed: { info: { owner: 'Wallet1', tokenAmount: { uiAmount: 12.5 } } } } },
        { data: { parsed: { info: { owner: 'Wallet2', tokenAmount: { uiAmount: 3 } } } } },
        null
      ]
    });
    expect(owners).toEqual([{ owner: 'Wallet1', amount: 12.5 }, { owner: 'Wallet2', amount: 3 }, null]);
  });

  it('shares are against total supply and one wallet counts once', () => {
    const board = holderBoard({
      mint: JUP,
      largest: [{ tokenAccount: 'A', amount: 30 }],
      supply: 100,
      /* one wallet, two token accounts: 30 + 20 is one holder with 50% */
      owners: [
        { owner: 'Wallet1', amount: 30 },
        { owner: 'Wallet1', amount: 20 },
        { owner: 'Wallet2', amount: 5 }
      ]
    });
    expect(board.symbol).toBe('JUP');
    expect(board.accountsRead).toBe(2);
    expect(board.holders[0]).toEqual({ owner: 'Wallet1', amount: 50, sharePct: 50 });
    expect(board.top10SharePct).toBe(55);
    expect(board.dataStatus).toBe('live');
  });

  it('without supply it still lists holders but claims no percentage', () => {
    const board = holderBoard({
      mint: JUP,
      largest: [{ tokenAccount: 'A', amount: 30 }],
      supply: null,
      owners: [{ owner: 'Wallet1', amount: 30 }]
    });
    expect(board.holders[0].sharePct).toBeNull();
    expect(board.top10SharePct).toBeNull();
  });

  it('a refused read is unavailable with zero accounts, never "no holders"', () => {
    const board = holderBoard({ mint: JUP, largest: [], supply: null, owners: [] });
    expect(board.dataStatus).toBe('unavailable');
    expect(board.accountsRead).toBe(0);
    expect(board.holders).toEqual([]);
    expect(board.supply).toBeNull();
  });

  it('keeps only the top five rows for the card', () => {
    const owners = Array.from({ length: 12 }, (_, i) => ({ owner: `W${i}`, amount: 12 - i }));
    const board = holderBoard({ mint: JUP, largest: [], supply: 100, owners });
    expect(board.holders).toHaveLength(5);
    expect(board.accountsRead).toBe(12);
  });
});

describe('solana smart money: the readers', () => {
  it('reports a rate-limited DEX answer as RATE_LIMITED, not as empty', async () => {
    invalidateSolanaSmartMoney();
    const out = await readSolanaFlow({ fetchImpl: async () => ({ ok: false, status: 429 }), cache: false });
    expect(out).toEqual({ ok: false, code: 'RATE_LIMITED', status: 429 });
  });

  it('separates a network failure from an upstream error', async () => {
    invalidateSolanaSmartMoney();
    const net = await readSolanaFlow({ fetchImpl: async () => { throw new TypeError('Failed to fetch'); }, cache: false });
    expect(net.code).toBe('NETWORK');
    const up = await readSolanaFlow({ fetchImpl: async () => ({ ok: false, status: 500 }), cache: false });
    expect(up.code).toBe('UPSTREAM');
  });

  it('a measured answer is ok and ranked; an empty one is NO_PAIRS and is not cached', async () => {
    invalidateSolanaSmartMoney();
    const body = { pairs: [pair()] };
    const live = await readSolanaFlow({ fetchImpl: async () => ({ ok: true, json: async () => body }), cache: false });
    expect(live.ok).toBe(true);
    expect(live.summary.measured).toBe(1);
    expect(live.rows[0].symbol).toBe('JUP');

    const empty = await readSolanaFlow({ fetchImpl: async () => ({ ok: true, json: async () => ({ pairs: [] }) }), cache: false });
    expect(empty).toMatchObject({ ok: false, code: 'NO_PAIRS' });
  });

  it('serves the second call from memory inside the TTL', async () => {
    invalidateSolanaSmartMoney();
    let calls = 0;
    const fetchImpl = async () => { calls += 1; return { ok: true, json: async () => ({ pairs: [pair()] }) }; };
    const now = 1_000_000;
    await readSolanaFlow({ fetchImpl, now });
    const second = await readSolanaFlow({ fetchImpl, now: now + FLOW_TTL_MS - 1 });
    expect(calls).toBe(1);
    expect(second.cached).toBe(true);
    await readSolanaFlow({ fetchImpl, now: now + FLOW_TTL_MS + 1 });
    expect(calls).toBe(2);
  });

  it('holders: a full read is live, a partial read reports each failed leg', async () => {
    invalidateSolanaSmartMoney();
    const full = await readSolanaHolders({
      mint: JUP,
      cache: false,
      rpc: async (method) => {
        if (method === 'getTokenLargestAccounts') return { ok: true, result: { value: [{ address: 'A', amount: 30, decimals: 6 }] } };
        if (method === 'getTokenSupply') return { ok: true, result: { value: { uiAmount: 100, decimals: 6 } } };
        return { ok: true, result: { value: [{ data: { parsed: { info: { owner: 'Wallet1', tokenAmount: { uiAmount: 30 } } } } }] } };
      }
    });
    expect(full.ok).toBe(true);
    expect(full.holders[0].owner).toBe('Wallet1');
    expect(full.errors).toEqual([]);

    invalidateSolanaSmartMoney();
    const partial = await readSolanaHolders({
      mint: JUP,
      cache: false,
      rpc: async (method) => (method === 'getTokenSupply'
        ? { ok: true, result: { value: { uiAmount: 100, decimals: 6 } } }
        : { ok: false, code: 'RPC_REFUSED', detail: 'BLOCKED' })
    });
    expect(partial.ok).toBe(false);
    expect(partial.code).toBe('RPC_REFUSED');
    expect(partial.supply).toBe(100);
    /* No largest accounts came back, so no owner lookup is attempted at all —
       the second call is not spent on a list that does not exist. */
    expect(partial.errors.map((e) => e.source)).toEqual(['getTokenLargestAccounts']);
  });

  it('holders: a mint that is not base58 is refused before any network call', async () => {
    let called = false;
    const out = await readSolanaHolders({
      mint: '0xnotasolanamint',
      cache: false,
      rpc: async () => { called = true; return { ok: true, result: {} }; }
    });
    expect(out).toEqual({ ok: false, code: 'BAD_MINT' });
    expect(called).toBe(false);
  });
});
