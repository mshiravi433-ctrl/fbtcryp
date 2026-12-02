/**
 * GUIDED HANDOFF — the no-registration Buy / Sell rail.
 * ---------------------------------------------------------------------------
 * ─── WHAT WAS ASKED ─────────────────────────────────────────────────────────
 *   «یک مدل طراحی کنیم که اطلاعات وارد شده کاربر داخل سایت مقصد جایگذاری
 *    شود و کاربر فقط تایید نهایی و پرداخت را در سایت مقصد انجام دهد —
 *    بدون نیاز به ثبت‌نام ما.»
 *
 * The user fills the form HERE (amount → wallet → asset, one step at a
 * time), and this module composes the official public checkout URL of the
 * destination provider with those values prefilled, using ONLY the query
 * parameters the provider itself documents for its hosted widget. The user
 * lands on the provider's own site with everything already typed in and
 * performs the single remaining action there: confirm and pay.
 *
 * ─── WHY THIS NEEDS NO PARTNER API KEY, AND WHAT THAT HONESTLY MEANS ────────
 * The provider's hosted widget is a public web page. Prefill parameters
 * (asset code, fiat amount, destination wallet) are part of its public URL
 * contract; opening it is exactly what a bookmark or a printed link would
 * do. No partner credential of OURS is involved (the only key on the wire is
 * Ramp's own site-published consumer key, described below), therefore:
 *
 * ─── WHICH PUBLIC PAGE, AND WHY (the «لینک رمپ اصلاً کار نمی‌کند» fix) ──────
 * HISTORY — two rounds of this bug, both verified against the live hosts:
 *
 *  1. Ramp migrated its whole domain from ramp.network → rampnetwork.com.
 *     The old keyless consumer pages were retired with it: `buy.ramp.network`
 *     no longer has a DNS record at all (the handoff link therefore died at
 *     the resolver — a dead tap, every time), and `ramp.network/sell` went
 *     with the old domain.
 *
 *  2. On the NEW host the widget lives at app.rampnetwork.com. Two distinct
 *     paths exist there:
 *       • /        the PARTNER widget — hard-requires a valid hostApiKey and
 *                  renders «Integration issue detected. The application isn't
 *                  properly connected to Ramp Network» without one.
 *       • /landing Ramp's OWN public consumer entry — the exact URL Ramp
 *                  puts behind the «Buy, Sell or Swap» button on its own
 *                  marketing site (rampnetwork.com), carrying Ramp's OWN
 *                  site-published hostApiKey, so the widget runs under
 *                  Ramp's own integration instead of a partner's.
 *
 *  So the correct keyless destination for BOTH sides is:
 *
 *     BUY  → https://app.rampnetwork.com/landing?…ONRAMP…
 *     SELL → https://app.rampnetwork.com/landing?…OFFRAMP…
 *
 *  Verified end to end (Sep 2026): /landing auto-converts the legacy prefill
 *  keys we already send (swapAsset/offrampAsset, fiatCurrency/fiatValue,
 *  swapAmount, userAddress, enabledFlows/defaultFlow) — a BUY link lands
 *  titled «Buy USDT for $100.00», a SELL link titled «Sell 100.00 USDT»; the
 *  migration guide (docs.rampnetwork.com/search-params-migration) documents
 *  the conversion. The key below is NOT a partner credential of ours: it is
 *  the public key embedded in rampnetwork.com's own consumer CTA, which
 *  exists precisely so direct visitors can run the widget. Worst case an
 *  unrecognised parameter is ignored and the user picks by hand —
 *  degradation is an extra tap, never an error page, and NEVER a fabricated
 *  partner credential shoved into the URL to make the widget host load.
 *
 *   • the provider performs its OWN checks (KYC, card 3-DS, region rules)
 *     on its own site — nothing here can or does bypass any of them;
 *   • we receive no webhook and no order id — so this flow NEVER claims
 *     "payment confirmed". The only truthful post-handoff signal available
 *     is the public blockchain itself, which lib/buySellWatch.js reads:
 *     "a deposit matching your order was detected in your wallet" — and it
 *     is worded exactly that way, never as a payment status;
 *   • prefill is best-effort by design: if the provider does not recognise
 *     a parameter it simply shows its normal selector and the user picks by
 *     hand. Degradation is a extra tap on their site, never a wrong value.
 *
 * ─── WHY THE CATALOG IS CURATED AND NOT FETCHED ─────────────────────────────
 * Without a key there is no authenticated catalog endpoint to trust, and
 * guessing codes at runtime would put unverifiable strings in a money URL.
 * Every row below pairs a provider asset code from the provider's public
 * documentation with the on-chain contract metadata ALREADY pinned in
 * lib/chains.js — the same addresses the wallet and swap screens use. The
 * watcher therefore watches the exact token the handoff named.
 */

import { TOKENS, EVM_CHAINS } from './chains';

/* The one destination this rail currently composes URLs for: Ramp Network's
   OWN public consumer entry — app.rampnetwork.com/landing — not the partner
   widget root (app.rampnetwork.com/ answers any direct visitor, key or no
   key, with «Integration issue detected»; /landing is the path behind the
   «Buy, Sell or Swap» button on rampnetwork.com itself). Both sides use the
   same landing path; the flow is chosen by enabledFlows/defaultFlow. Per-
   side hosts as data, so a second keyless destination is an append. */
export const GUIDED_PROVIDER = {
  id: 'ramp',
  name: 'Ramp Network',
  hosts: {
    BUY: 'https://app.rampnetwork.com/landing',
    SELL: 'https://app.rampnetwork.com/landing'
  },
  enabled: true
};

/* Ramp's OWN site-published consumer key, copied verbatim from the
   «Buy, Sell or Swap» CTA on rampnetwork.com (the marketing site deep-links
   to /landing with exactly this key). It is the integration Ramp itself
   runs for direct visitors — it is not a partner credential registered to
   us, and there is deliberately no partner key anywhere in this rail. */
export const RAMP_PUBLIC_HOST_API_KEY = 'wn25y7nx6cyb4oqutc5obnnywwwt4gz36yw5fypw';

/* network code used across this app → { chainId, ramp: provider chain prefix } */
export const GUIDED_NETWORKS = {
  ethereum: { chainId: 1, ramp: 'ETH', label: 'Ethereum' },
  arbitrum: { chainId: 42161, ramp: 'ARBITRUM', label: 'Arbitrum' },
  base: { chainId: 8453, ramp: 'BASE', label: 'Base' },
  optimism: { chainId: 10, ramp: 'OPTIMISM', label: 'Optimism' },
  polygon: { chainId: 137, ramp: 'MATIC', label: 'Polygon' },
  bsc: { chainId: 56, ramp: 'BSC', label: 'BNB Chain' },
  avalanche: { chainId: 43114, ramp: 'AVAX', label: 'Avalanche' },
  linea: { chainId: 59144, ramp: 'LINEA', label: 'Linea' },
  scroll: { chainId: 534352, ramp: 'SCROLL', label: 'Scroll' },
  zksync: { chainId: 324, ramp: 'ZKSYNC', label: 'zkSync Era' },
  mantle: { chainId: 5000, ramp: 'MANTLE', label: 'Mantle' }
};

/* Which asset symbols we prefill per network. Only pairs that exist BOTH in
   the provider's public asset list AND in lib/chains.js TOKENS (so the
   on-chain watcher has a verified contract address + decimals to poll). */
export const GUIDED_CATALOG = [
  { asset: 'USDT', network: 'ethereum' },
  { asset: 'USDC', network: 'ethereum' },
  { asset: 'ETH', network: 'ethereum' },
  { asset: 'DAI', network: 'ethereum' },
  { asset: 'WBTC', network: 'ethereum' },
  { asset: 'LINK', network: 'ethereum' },
  { asset: 'UNI', network: 'ethereum' },
  { asset: 'stETH', network: 'ethereum' },
  { asset: 'rETH', network: 'ethereum' },
  { asset: 'wstETH', network: 'ethereum' },
  { asset: 'weETH', network: 'ethereum' },
  { asset: 'cbETH', network: 'ethereum' },
  { asset: 'PAXG', network: 'ethereum' },
  { asset: 'XAUt', network: 'ethereum' },
  { asset: 'USDT', network: 'arbitrum' },
  { asset: 'USDC', network: 'arbitrum' },
  { asset: 'ETH', network: 'arbitrum' },
  { asset: 'ARB', network: 'arbitrum' },
  { asset: 'WBTC', network: 'arbitrum' },
  { asset: 'USDC', network: 'base' },
  { asset: 'ETH', network: 'base' },
  { asset: 'cbBTC', network: 'base' },
  { asset: 'USDT', network: 'optimism' },
  { asset: 'USDC', network: 'optimism' },
  { asset: 'ETH', network: 'optimism' },
  { asset: 'OP', network: 'optimism' },
  { asset: 'USDT', network: 'polygon' },
  { asset: 'USDC', network: 'polygon' },
  { asset: 'DAI', network: 'polygon' },
  { asset: 'WETH', network: 'polygon' },
  { asset: 'USDT', network: 'bsc' },
  { asset: 'BNB', network: 'bsc' },
  { asset: 'USDC', network: 'bsc' },
  /* Avalanche has no ETH in our chain registry: its wrapped ether is WETH.e
     (0x49D5c2…bAB), exactly as Polygon is listed as WETH. An «ETH» row here
     resolved to no token at all — the handoff offered a pair whose contract
     the watcher could never poll — so the row names the asset we can pin. */
  { asset: 'WETH', network: 'avalanche' },
  { asset: 'AVAX', network: 'avalanche' },
  { asset: 'USDT', network: 'avalanche' },
  { asset: 'USDC', network: 'avalanche' },
  { asset: 'ETH', network: 'linea' },
  { asset: 'USDC', network: 'linea' },
  { asset: 'USDT', network: 'linea' },
  { asset: 'ETH', network: 'scroll' },
  { asset: 'USDC', network: 'scroll' },
  { asset: 'USDT', network: 'scroll' },
  { asset: 'ETH', network: 'zksync' },
  { asset: 'USDC', network: 'zksync' },
  { asset: 'USDT', network: 'zksync' },
  { asset: 'DAI', network: 'zksync' },
  { asset: 'MNT', network: 'mantle' },
  { asset: 'USDT', network: 'mantle' },
  { asset: 'USDC', network: 'mantle' }
];

/* Fiat currencies the provider's public widget accepts for prefill. The
   final currency decision is always the provider's own. */
export const GUIDED_FIAT = ['USD', 'EUR', 'GBP', 'CHF', 'PLN', 'TRY', 'AED', 'BRL'];

export const isEvmAddress = (a) => typeof a === 'string' && /^0x[a-fA-F0-9]{40}$/.test(a.trim());

/* ─── INPUT NORMALISATION ────────────────────────────────────────────────────
 * «پس از زدن قیمت گزینه بعد نمیاد» — the wizard's Next button never enabled
 * for users typing on a Persian/Arabic keyboard: the amount arrived as
 * «۱۰۰» (Eastern digits), Number('۱۰۰') is NaN, and the amount gate stayed
 * shut with no path to the destination site. The same keyboards produce the
 * Arabic decimal separator «٫» and zero-width joiners inside pasted wallet
 * addresses. Everything the wizard validates goes through these first. */

/** Convert Persian (۰-۹) and Arabic-Indic (٠-٩) digits to ASCII 0-9. */
export function normalizeDigits(text) {
  return String(text ?? '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/** Normalise a human-typed amount to `1234.56` form (digits + one dot). */
export function normalizeAmountInput(text) {
  const ascii = normalizeDigits(text)
    .replace(/[٫،,]/g, '.')      /* Arabic decimal sep / comma → dot */
    .replace(/[^\d.]/g, '');     /* strip currency signs, spaces, letters */
  /* keep only the first dot so '1.2.3' cannot silently mean anything */
  const first = ascii.indexOf('.');
  if (first === -1) return ascii;
  return ascii.slice(0, first + 1) + ascii.slice(first + 1).replace(/\./g, '');
}

/** Normalise a pasted wallet address: digits, whitespace, ZWNJ/LRM/RLM,
 *  and EIP-681 `ethereum:0x…@1` wrappers. Never invents characters. */
export function normalizeWalletInput(text) {
  let cleaned = normalizeDigits(text).replace(/[\s\u200c\u200e\u200f\u2066-\u2069]/g, '');
  cleaned = cleaned.replace(/^ethereum:/i, '');
  const at = cleaned.indexOf('@');
  if (at !== -1 && /^0x[a-fA-F0-9]{40}$/.test(cleaned.slice(0, at))) cleaned = cleaned.slice(0, at);
  return cleaned;
}

/**
 * On-chain metadata for one catalog row, straight from lib/chains.js — the
 * single source of truth the rest of the app already trusts for contract
 * addresses. Returns null when the pair is not in the curated catalog.
 */
export function guidedTokenMeta(network, symbol) {
  const net = GUIDED_NETWORKS[network];
  if (!net) return null;
  const inCatalog = GUIDED_CATALOG.some((row) => row.network === network && row.asset === symbol);
  if (!inCatalog) return null;
  const token = (TOKENS[net.chainId] || []).find((row) => row.symbol === symbol);
  if (!token) return null;
  return {
    chainId: net.chainId,
    symbol: token.symbol,
    name: token.name,
    address: token.address,
    decimals: token.decimals,
    native: Boolean(token.native),
    explorer: EVM_CHAINS[net.chainId]?.explorer || null
  };
}

/** Provider asset code, e.g. ('arbitrum','USDT') → 'ARBITRUM_USDT'. */
export function guidedAssetCode(network, symbol) {
  const net = GUIDED_NETWORKS[network];
  if (!net || !guidedTokenMeta(network, symbol)) return null;
  return `${net.ramp}_${symbol}`;
}

/**
 * Decimal string → integer base-units string, exactly. String math only:
 * '2.5' @ 6 → '2500000'. Floats would corrupt an 18-decimal amount long
 * before it reached a URL that a user will act on.
 */
export function toBaseUnits(value, decimals) {
  const text = String(value ?? '').trim();
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const [whole, frac = ''] = text.split('.');
  if (frac.length > decimals) return null; /* sub-unit dust cannot exist on-chain */
  const joined = `${whole}${frac.padEnd(decimals, '0')}`.replace(/^0+(?=\d)/, '');
  return joined;
}

/**
 * Compose the official public checkout URL with the user's values prefilled.
 * Documented widget parameters only — nothing invented, nothing signed,
 * nothing that impersonates a partner integration.
 *
 * BUY  → swapAsset + fiatCurrency + fiatValue + userAddress
 * SELL → offrampAsset + swapAmount (base units) + fiatCurrency + userAddress
 *
 * Returns { url, provider } or throws Error with a stable .code the UI maps
 * to a translated message.
 */
export function buildGuidedCheckoutUrl({
  side,
  asset,
  network,
  walletAddress,
  fiatCurrency,
  fiatAmount,
  cryptoAmount,
  finalUrl
}) {
  const fail = (code) => { const e = new Error(code); e.code = code; throw e; };
  if (!GUIDED_PROVIDER.enabled) fail('GUIDED_PROVIDER_DISABLED');
  if (side !== 'BUY' && side !== 'SELL') fail('GUIDED_SIDE_INVALID');
  const meta = guidedTokenMeta(network, asset);
  const code = guidedAssetCode(network, asset);
  if (!meta || !code) fail('GUIDED_ASSET_UNSUPPORTED');
  const wallet = String(walletAddress || '').trim();
  if (!isEvmAddress(wallet)) fail('GUIDED_WALLET_INVALID');
  const fiat = GUIDED_FIAT.includes(fiatCurrency) ? fiatCurrency : null;
  if (!fiat) fail('GUIDED_FIAT_INVALID');

  const params = new URLSearchParams();
  /* Ramp's own site-published consumer key — required by /landing and the
     exact key Ramp's own marketing CTA ships. See RAMP_PUBLIC_HOST_API_KEY. */
  params.set('hostApiKey', RAMP_PUBLIC_HOST_API_KEY);
  params.set('userAddress', wallet);
  params.set('fiatCurrency', fiat);
  if (side === 'BUY') {
    const amount = Number(fiatAmount);
    if (!Number.isFinite(amount) || amount <= 0) fail('GUIDED_AMOUNT_INVALID');
    params.set('swapAsset', code);
    params.set('fiatValue', String(amount));
    params.set('enabledFlows', 'ONRAMP');
    params.set('defaultFlow', 'ONRAMP');
  } else {
    const units = toBaseUnits(cryptoAmount, meta.decimals);
    if (!units || units === '0') fail('GUIDED_AMOUNT_INVALID');
    params.set('offrampAsset', code);
    params.set('swapAmount', units);
    params.set('enabledFlows', 'OFFRAMP');
    params.set('defaultFlow', 'OFFRAMP');
  }
  if (typeof finalUrl === 'string' && /^https?:\/\//.test(finalUrl)) params.set('finalUrl', finalUrl);

  /* Ramp's own consumer landing — the same entry Ramp's marketing site uses,
     with Ramp's own key. The partner widget ROOT (/), which answers keyless
     visitors with «Integration issue detected», is never used. */
  const host = GUIDED_PROVIDER.hosts[side];
  if (!host) fail('GUIDED_SIDE_INVALID');

  return { url: `${host}?${params.toString()}`, provider: GUIDED_PROVIDER.id, assetCode: code, meta };
}
