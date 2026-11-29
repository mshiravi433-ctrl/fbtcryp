/**
 * CROSS-CHAIN BRIDGE — client side.
 * ---------------------------------------------------------------------------
 * Thin, like lib/yields.js. All the fee attachment and parameter allow-listing
 * happens in `server/bridge.js`, because those decide where our revenue goes
 * and must never be settable from a browser.
 *
 * ─── WHY THIS EXISTS AT ALL ─────────────────────────────────────────────────
 * The bridge API landed a release before any screen could reach it. Fees were
 * confirmed live — `registered: true`, our cut visible in the quote's
 * recipients array — and the earnings were still exactly zero, because there
 * was no route, no button and no way for a user to arrive at it.
 *
 * That is the "wired to nothing" bug in its purest form: a working, tested,
 * revenue-generating integration that no human being can use.
 */

import { apiBase } from './apiBase.js';
import { TOKENS } from './chains.js';

/*
 * THE API ORIGIN IS NOT A CONSTANT ANY MORE.
 *
 * This used to read `import.meta.env?.VITE_API_BASE || '/api'`. That is the
 * exact expression lib/apiBase.js was written to replace, and it is wrong in
 * one place only — but the place that matters: inside the packaged Android
 * app the WebView serves the bundle from https://localhost, so a relative
 * '/api' resolves to the phone's OWN static asset server and every request
 * 404s. On the website the same expression is correct (same origin), which is
 * precisely why these modules looked fine and quietly died in the APK.
 *
 * apiBase() answers the question once: VITE_API_BASE when it is a usable
 * absolute origin, the canonical origin inside the native shell, '/api'
 * everywhere else.
 */
const API_BASE = apiBase();

/**
 * Chains the bridge screen offers.
 *
 * A subset of the swap screen's list on purpose: these are the ones with real
 * bridge liquidity in both directions. Offering a route that exists on paper
 * but has no relayer is how a user gets a spinner and no explanation.
 *
 * ─── THE 2026-10-25 EXPANSION («شبکه‌های جامانده») ──────────────────────────
 * The swap screen grew to sixteen EVM networks while this list stayed at
 * seven, so funds could be bought on Linea, Sonic, Mantle, Berachain,
 * Unichain, Monad, Scroll and zkSync Era but never bridged out of them. The
 * server was never the blocker: `WALLET_SUPPORTED_CHAIN_IDS` in
 * server/crossChain.js already carries all sixteen, so every chain below
 * quotes and executes through the exact path the first seven use.
 *
 * Each added chain passed the same two tests before joining the list:
 *   1. LI.FI serves the chain (it is the quoting/execution engine here), and
 *   2. LI.FI's own token registry (`/v1/token`) returns OUR pinned
 *      stablecoin address for that chain as a verified token — checked live
 *      on 2026-10-25, exact address match for every entry in BRIDGE_TOKENS
 *      below. A chain LI.FI knows but whose canonical stablecoin differs
 *      from our pin would have failed here and stayed off the list.
 *
 * Deliberately still absent:
 *   · Robinhood Chain (4663). LI.FI and deBridge both serve it, but its only
 *     verified stablecoin is USDG — there is no canonical USDT/USDC, and
 *     lib/chains.js documents a dozen fake "USDC" clones on that chain. This
 *     tab is a USDT/USDC surface; adding a chain whose dollar is a third
 *     symbol needs its own token handling, not a row in this table.
 *   · Robinhood testnet (46630). Testnets never appear on a screen that
 *     moves real value.
 *
 * NOT every chain here has the second (deBridge DLN) route: deBridge's live
 * supported-chains list covers only the first seven plus Linea. That set
 * lives in lib/dln.js (`DLN_CHAIN_IDS`) and the comparison simply never
 * renders for the rest — LI.FI remains the route, exactly as designed.
 */
export const BRIDGE_CHAINS = [
  { id: 56, name: 'BNB Chain', symbol: 'BNB' },
  { id: 1, name: 'Ethereum', symbol: 'ETH' },
  { id: 42161, name: 'Arbitrum', symbol: 'ETH' },
  { id: 8453, name: 'Base', symbol: 'ETH' },
  { id: 137, name: 'Polygon', symbol: 'POL' },
  { id: 10, name: 'Optimism', symbol: 'ETH' },
  { id: 43114, name: 'Avalanche', symbol: 'AVAX' },
  /* Added 2026-10-25 — see the verification note above. Order follows
     EVM_CHAIN_ORDER in lib/chains.js so the picker reads like everywhere
     else in the app; the original seven keep their places. */
  { id: 59144, name: 'Linea', symbol: 'ETH' },
  { id: 146, name: 'Sonic', symbol: 'S' },
  { id: 5000, name: 'Mantle', symbol: 'MNT' },
  { id: 80094, name: 'Berachain', symbol: 'BERA' },
  { id: 130, name: 'Unichain', symbol: 'ETH' },
  { id: 143, name: 'Monad', symbol: 'MON' },
  { id: 534352, name: 'Scroll', symbol: 'ETH' },
  { id: 324, name: 'zkSync Era', symbol: 'ETH' }
];

/**
 * Stablecoins, per chain, for the first version of this screen.
 *
 * ─── WHY ONLY STABLECOINS ───────────────────────────────────────────────────
 * Bridging a volatile token means the price can move while the transfer is in
 * flight, and the user has no way to judge whether the amount that arrived was
 * fair. With USDC and USDT the expected output is obvious to anyone — roughly
 * what you put in, minus visible fees — which makes a bad quote impossible to
 * hide. It is also the overwhelming majority of real bridge volume.
 *
 * These are token contracts, NOT deposit recipients. BNB Chain's USDT/USDC
 * entries are Binance-pegged assets, not native issuer deployments. A wrong address here sends funds
 * nowhere recoverable, so these are the same constants already used and
 * exercised by the swap screen in lib/chains.js.
 */
export const BRIDGE_TOKENS = {
  56: [
    { symbol: 'USDT', address: '0x55d398326f99059fF775485246999027B3197955', decimals: 18 },
    { symbol: 'USDC', address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', decimals: 18 }
  ],
  1: [
    { symbol: 'USDT', address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', decimals: 6 },
    { symbol: 'USDC', address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6 }
  ],
  42161: [
    { symbol: 'USDT', address: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', decimals: 6 },
    { symbol: 'USDC', address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', decimals: 6 }
  ],
  8453: [
    { symbol: 'USDC', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6 }
  ],
  137: [
    { symbol: 'USDT', address: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F', decimals: 6 },
    { symbol: 'USDC', address: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', decimals: 6 }
  ],
  10: [
    { symbol: 'USDT', address: '0x94b008aA00579c1307B0EF2c499aD98a8ce58e58', decimals: 6 },
    { symbol: 'USDC', address: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', decimals: 6 }
  ],
  43114: [
    { symbol: 'USDT', address: '0x9702230A8Ea53601f5cD2dc00fDBc13d4dF4A8c7', decimals: 6 },
    { symbol: 'USDC', address: '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E', decimals: 6 }
  ],
  /*
   * ─── THE 2026-10-25 CHAINS ────────────────────────────────────────────────
   * Same rule as the original seven: every address is copied from the swap
   * screen's already-exercised pins in lib/chains.js `TOKENS`, never from a
   * list — and on 2026-10-25 each one was read back from LI.FI's own token
   * registry (`GET /v1/token?chain=…&token=…`), which returned the identical
   * address with verificationStatus "verified" for all twelve. Chains appear
   * with USDT only where lib/chains.js has a verified USDT pin; Sonic,
   * Berachain, Unichain and Monad are USDC-only here for the same reason
   * Base is. (Berachain's entry is the Stargate-bridged USDC that LI.FI
   * lists as `USDC.e`; lib/chains.js already presents that contract as the
   * chain's USDC, and routing is by address, not by symbol.)
   */
  59144: [
    { symbol: 'USDT', address: '0xA219439258ca9da29E9Cc4cE5596924745e12B93', decimals: 6 },
    { symbol: 'USDC', address: '0x176211869cA2b568f2A7D4EE941E073a821EE1ff', decimals: 6 }
  ],
  146: [
    { symbol: 'USDC', address: '0x29219dd400f2Bf60E5a23d13Be72B486D4038894', decimals: 6 }
  ],
  5000: [
    { symbol: 'USDT', address: '0x201EBa5CC46D216Ce6DC03F6a759e8E766e956aE', decimals: 6 },
    { symbol: 'USDC', address: '0x09Bc4E0D864854c6aFB6eB9A9cdF58aC190D0dF9', decimals: 6 }
  ],
  80094: [
    { symbol: 'USDC', address: '0x549943e04f40284185054145c6E4e9568C1D3241', decimals: 6 }
  ],
  130: [
    { symbol: 'USDC', address: '0x078D782b760474a361dDA0AF3839290b0EF57AD6', decimals: 6 }
  ],
  143: [
    { symbol: 'USDC', address: '0x754704Bc059F8c67012feD69BC8a327a5aafb603', decimals: 6 }
  ],
  534352: [
    { symbol: 'USDT', address: '0xf55BEC9cafDbE8730f096Aa55dad6D22d44099Df', decimals: 6 },
    { symbol: 'USDC', address: '0x06eFdBFf2a14a7c8E15944D1F4A48F9F95F663A4', decimals: 6 }
  ],
  324: [
    { symbol: 'USDT', address: '0x493257fD37EDB34451f62EDf8D2a0C418852bA4C', decimals: 6 },
    { symbol: 'USDC', address: '0x1d17CBcF0D6D143135aE902365D2E5e2A16538D4', decimals: 6 }
  ]
};

export const tokensFor = (chainId) => BRIDGE_TOKENS[Number(chainId)] ?? [];

const ZERO_NATIVE = '0x0000000000000000000000000000000000000000';

/**
 * Expanded cross-chain token catalogue for a chain (Any-Token Cross-Chain Swap):
 * keeps the canonical stablecoins first so existing defaults never change, then
 * appends native gas coins (`0x0000...0000` per LI.FI/deBridge convention) and
 * verified ERC-20s from `TOKENS[chainId]`.
 */
export function allBridgeTokensFor(chainId) {
  const cid = Number(chainId);
  const stables = tokensFor(cid);
  const seen = new Set(stables.map((t) => t.symbol));
  const extra = [];
  for (const tk of TOKENS[cid] || []) {
    if (seen.has(tk.symbol) || tk.rwa) continue;
    seen.add(tk.symbol);
    extra.push({
      symbol: tk.symbol,
      name: tk.name,
      address: tk.native ? ZERO_NATIVE : tk.address,
      decimals: tk.decimals,
      native: Boolean(tk.native)
    });
  }
  return [...stables, ...extra];
}

/**
 * Ask our server for a route.
 *
 * The server attaches `integrator` and `fee`; passing them from here would be
 * pointless (they are stripped) and misleading to read.
 */
export async function getBridgeQuote(params, { timeout = 25000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const qs = new URLSearchParams(params);
    const res = await fetch(`${API_BASE}/bridge/quote?${qs}`, {
      signal: ctrl.signal,
      headers: { accept: 'application/json' }
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error(body?.error || body?.message || `HTTP ${res.status}`);
      err.code = body?.error;
      throw err;
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Pull the numbers a user actually needs out of LI.FI's response.
 *
 * ─── WHY EVERY FEE IS SUMMED AND SHOWN ──────────────────────────────────────
 * A bridge quote carries several separate costs: LI.FI's own 0.25%, ours, the
 * relayer's fee, the relayer's gas, and the chain gas. Showing only "you
 * receive X" would technically be honest and would still hide the thing people
 * complain about afterwards — that the total cost was more than they expected.
 *
 * So the parts are itemised and the total is stated. Our own cut is labelled
 * with our name rather than folded into "fees", because a fee the user cannot
 * see is a fee they will feel tricked by later.
 */
export function summariseQuote(quote) {
  if (!quote?.estimate) return null;

  const est = quote.estimate;
  const costs = Array.isArray(est.feeCosts) ? est.feeCosts : [];
  const gas = Array.isArray(est.gasCosts) ? est.gasCosts : [];

  const feeUsd = costs.reduce((a, c) => a + (Number(c.amountUSD) || 0), 0);
  const gasUsd = gas.reduce((a, c) => a + (Number(c.amountUSD) || 0), 0);

  /*
   * Our share, dug out of the fee split. LI.FI nests it under
   * `feeSplit.recipients`, and the entry is named with our integrator id.
   * Reported so the disclosure on screen is the real number rather than a
   * repetition of what we configured.
   */
  let ourFeeUsd = null;
  for (const c of costs) {
    const recipients = c?.feeSplit?.recipients;
    if (!Array.isArray(recipients)) continue;
    const total = Number(c.amount);
    const mine = recipients.find((r) => r?.name && r.name !== 'lifi');
    if (mine && Number.isFinite(total) && total > 0) {
      const share = Number(mine.fee) / total;
      if (Number.isFinite(share)) ourFeeUsd = (Number(c.amountUSD) || 0) * share;
    }
  }

  /*
   * ─── THE NATIVE-COIN PRICE, TAKEN FROM A RESPONSE WE ALREADY HAVE ─────────
   * deBridge charges a FIXED fee in the origin chain's native coin, and
   * without a price for that coin the two providers cannot honestly be
   * compared — see lib/dln.js, which returns "unpriced" rather than guess.
   *
   * LI.FI's gas cost entry already carries the coin and its USD price, so the
   * number is right here in a call the screen makes anyway. Adding a separate
   * price feed for it would be a new dependency, a new failure mode, and a
   * new way for the two sides of the comparison to be priced at different
   * moments.
   */
  const nativeGas = gas.find((g) => Number(g?.token?.priceUSD) > 0);

  return {
    tool: quote.tool ?? null,
    toolName: quote.toolDetails?.name ?? quote.tool ?? null,
    nativePriceUsd: nativeGas ? Number(nativeGas.token.priceUSD) : null,
    nativeSymbol: nativeGas?.token?.symbol ?? null,
    fromAmountUsd: Number(est.fromAmountUSD) || 0,
    toAmountUsd: Number(est.toAmountUSD) || 0,
    toAmount: est.toAmount ?? null,
    toAmountMin: est.toAmountMin ?? null,
    feeUsd,
    gasUsd,
    ourFeeUsd,
    totalCostUsd: feeUsd + gasUsd,
    /* LI.FI reports this in seconds. */
    durationSec: Number(est.executionDuration) || null
  };
}

/** Convert a decimal amount to integer base units, exactly. */
export function toBaseUnits(amount, decimals) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return null;
  const d = Number(decimals);
  if (!Number.isInteger(d) || d < 0 || d > 30) return null;

  /*
   * String maths, not `n * 10 ** d`. A float multiplication loses precision
   * well inside the range users type — 0.1 at 18 decimals does not come out
   * clean — and LI.FI rejects a non-integer amount. Identical reasoning to
   * lib/solana.js, which documents the same trap.
   */
  const [whole, frac = ''] = String(n).includes('e') ? [n.toFixed(d), ''] : String(n).split('.');
  const padded = (frac + '0'.repeat(d)).slice(0, d);
  const joined = `${whole}${padded}`.replace(/^0+(?=\d)/, '');
  return joined === '' ? '0' : joined;
}

/** Integer base units back to a readable decimal string. */
export function fromBaseUnits(raw, decimals) {
  if (raw == null) return null;
  const s = String(raw);
  const d = Number(decimals) || 0;
  if (d === 0) return s;
  const padded = s.padStart(d + 1, '0');
  const whole = padded.slice(0, -d);
  const frac = padded.slice(-d).replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole;
}
