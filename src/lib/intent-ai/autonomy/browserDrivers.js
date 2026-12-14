/**
 * FBT INTENT AI — BROWSER VENUE DRIVERS (autonomy core, layer 4b)
 * ---------------------------------------------------------------------------
 * This is the file that makes the difference between a shell and an executor.
 *
 * `venueExecutors.js` defines what each venue needs; this module hands it the
 * app's OWN trading primitives, lazily imported so nothing runs at module load:
 *
 *   swap     → lib/swap.js             getQuote / needsApproval / approveToken / executeSwap
 *   lending  → lib/lending.js          buildLendingPlan / runLendingPlan / readReserve / …
 *   aaveBase → lib/defi/aaveV3Base.js  getReserveStatus / buildSupplyPlan (the fork-probed pool)
 *   perp     → lib/velocityTrade.js    openVelocityPosition / closeVelocityPosition / setVelocityTpSl
 *   equity   → lib/solana.js + lib/solanaWallet.js  the exact path pages/Stocks.jsx buys through
 *
 * Nothing is re-implemented and nothing is proxied through the server: the
 * signatures happen next to the wallet, exactly as they do on the pages.
 *
 * Two rules shaped this file:
 *   1. Every import is inside a function, so `executionRuntime.js` stays
 *      importable from a Node probe without ethers or the Solana SDK.
 *   2. `probe()` and the token/market lookups are called SYNCHRONOUSLY by the
 *      executors, so the modules are read from a cache filled by `warm()`.
 *      Before warm() they return null, and the executor reports its own named
 *      failure — it never guesses an address or an index.
 */

import { equityOrderRequest } from './equityOrder.js';

let swapMod = null;
let chainsMod = null;
let lendingMod = null;
let aaveBaseMod = null;
let perpMod = null;
let perpMarketsMod = null;
let perpRiskMod = null;
let solanaMod = null;
let solanaWalletMod = null;
let solanaAssetsMod = null;

const loadSwap = async () => (swapMod ||= await import('../../swap.js'));
const loadChains = async () => (chainsMod ||= await import('../../chains.js'));
const loadLending = async () => (lendingMod ||= await import('../../lending.js'));
const loadAaveBase = async () => (aaveBaseMod ||= await import('../../defi/aaveV3Base.js'));
const loadPerp = async () => (perpMod ||= await import('../../velocityTrade.js'));
const loadPerpMarkets = async () => (perpMarketsMod ||= await import('../../velocityMarkets.js'));
const loadSolana = async () => (solanaMod ||= await import('../../solana.js'));
const loadSolanaWallet = async () => (solanaWalletMod ||= await import('../../solanaWallet.js'));
const loadSolanaAssets = async () => (solanaAssetsMod ||= await import('../../solanaAssetsClient.js'));

/*
 * The unified wallet state (lib/walletState.js) — statically imported, and that
 * is deliberate: it is small, it has no SDK dependency of its own, and the
 * driver set reports «which wallets can sign» on construction. Making it dynamic
 * would mean the report could silently be about nothing.
 */
import { NETWORK_CAIP2, walletStateForIntent } from '../../walletState.js';
async function loadPerpRisk() {
  if (!perpRiskMod) {
    try { perpRiskMod = await import('../../futures-engine/risk.js'); } catch { perpRiskMod = {}; }
  }
  return perpRiskMod;
}

const isUserReject = (err) => Number(err?.code) === 4001
  || /user\s*(rejected|denied|cancell?ed)/i.test(String(err?.message || ''));

async function signerNetworkId(signer) {
  try {
    const network = await signer?.provider?.getNetwork?.();
    const value = Number(network?.chainId);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Resolve a signer that is verifiably on `chainId`, switching the wallet if it
 * is not. Exported for the Node probes; the executors reach it through
 * `drivers.wallet.getSignerForChain`.
 */
export async function signerOnChain(wallet, chainId) {
  const target = Number(chainId);
  if (!Number.isInteger(target) || target <= 0) return { ok: false, code: 'UNSUPPORTED_CHAIN' };
  if (typeof wallet?.getSigner !== 'function') return { ok: false, code: 'NO_SIGNER' };
  let signer = wallet.getSigner();
  if (!signer) return { ok: false, code: 'NO_SIGNER' };
  let current = await signerNetworkId(signer);
  if (current === target) return { ok: true, signer };
  if (typeof wallet.switchChain !== 'function') return { ok: false, code: 'CHAIN_MISMATCH' };

  let switched = false;
  try { switched = await wallet.switchChain(target); } catch (err) {
    return { ok: false, code: isUserReject(err) ? 'USER_REJECTED' : 'CHAIN_SWITCH_FAILED' };
  }
  if (switched !== true) return { ok: false, code: 'CHAIN_SWITCH_FAILED' };

  /* wallet_switchEthereumChain and `chainChanged` are asynchronous: inspect the
     signer's actual network before any approval or deposit is requested. */
  for (let attempt = 0; attempt < 12; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    signer = wallet.getSigner();
    current = await signerNetworkId(signer);
    if (current === target) return { ok: true, signer };
  }
  return { ok: false, code: 'CHAIN_MISMATCH' };
}

/**
 * ONE warm for the whole session.
 *
 * `warmAutonomyDrivers()` was safe to call repeatedly in the sense that nothing
 * was imported twice — but every call still walked ten `await import()` edges,
 * ten microtask chains and ten module-cache lookups, and the chat called it on
 * EVERY wallet / Solana tick. On an iPhone that is the difference between the
 * AI screen answering and the AI screen stalling: the work lands in the same
 * frames as the render it is supposed to serve.
 *
 * So the promise is remembered. The first caller pays, every later caller —
 * including one that arrives while the first is still in flight — joins the
 * same promise and resolves immediately once it has settled. A warm that
 * partially failed still counts as done: `Promise.allSettled` never rejects,
 * the per-module guards stay null for whatever failed, and the executors report
 * their own named failure, exactly as before.
 */
let warmPromise = null;

/**
 * Warm every module the drivers can need. Idempotent for the lifetime of the
 * page: concurrent and repeat calls share one in-flight warm.
 */
export function warmAutonomyDrivers() {
  if (!warmPromise) {
    warmPromise = Promise.allSettled([
      loadSwap(), loadChains(), loadLending(), loadAaveBase(), loadPerp(),
      loadPerpMarkets(), loadSolana(), loadSolanaWallet(), loadSolanaAssets(), loadPerpRisk()
    ]).then(() => ({ ok: true }));
  }
  return warmPromise;
}

/** Which venues can actually run right now, for the confirmation card. */
export function autonomyDriverReadiness() {
  return {
    swap: Boolean(swapMod && chainsMod),
    lending: Boolean(lendingMod),
    aaveBase: Boolean(aaveBaseMod),
    perp: Boolean(perpMod && perpMarketsMod),
    equity: Boolean(solanaMod && solanaWalletMod),
    warmed: Boolean(swapMod && lendingMod && solanaMod)
  };
}

/**
 * Build the driver set for one connected wallet.
 *
 * @param {object} ctx
 * @param {object} ctx.wallet   WalletContext value (getSigner, getReadProvider, address, chainId)
 * @param {object} [ctx.solana] { connected, address } from useSolanaWallet
 * @param {function} [ctx.onStep]  progress callback for multi-signature lending plans
 * @param {function} [ctx.priceOf] live mark price reader, used by the perp planner
 * @param {object} [ctx.equityAssets] the asset rows the Stocks screen already fetched
 */
export function buildAutonomyDrivers({
  wallet = null,
  solana = null,
  onStep = null,
  priceOf = null,
  equityAssets = null
} = {}) {
  const walletApi = {
    getSigner: () => (typeof wallet?.getSigner === 'function' ? wallet.getSigner() : null),
    getReadProvider: async (chainId) => (typeof wallet?.getReadProvider === 'function'
      ? wallet.getReadProvider(chainId || wallet.chainId)
      : null),
    /**
     * A signer PROVEN to be on `chainId` — the signer's own provider network is
     * read (never the React chain label), and a wrong chain asks the wallet to
     * switch and is re-verified before any signature is requested. Lending
     * writes need this: lib/lending.js signs against whatever network the
     * signer happens to be on.
     */
    getSignerForChain: (chainId) => signerOnChain(wallet, chainId)
  };

  /*
   * THE WALLET STATE THIS DRIVER SET REPORTS AGAINST.
   *
   * Read once here, from the one source that knows (lib/walletState.js), and
   * re-readable on demand through `drivers.walletState()` — because a plan is
   * usually built LATER than the driver set, after the user may have connected a
   * Solana wallet.
   */
  const state = walletStateForIntent();

  /*
   * ── THE CALLER'S CONTEXT WINS, PER CHANNEL ────────────────────────────────
   *
   * `walletStateForIntent()` reads the LIVE window. That is right in the app and
   * empty everywhere else (Node, a test, a worker) — while this function is
   * called with a wallet context the caller already holds. So each channel is
   * resolved separately: an explicitly injected channel DEFINES that channel,
   * an absent one falls back to the live read, and neither can overwrite the
   * other. That is the whole requirement — EVM and Solana state must not
   * overwrite each other — applied at the boundary where the two are merged.
   */
  /* WalletContext's public field is `isConnected`; keep the legacy
     `connected` alias as a fallback for existing callers. Prefer the canonical
     field when both are present so a stale alias cannot promote a
     disconnected/locked wallet. An address alone is never a connection. */
  const evmConnected = Boolean((wallet?.isConnected ?? wallet?.connected) && wallet?.address);
  const injectedEvm = wallet
    ? {
      connected: evmConnected,
      address: wallet.address ?? null,
      chainId: wallet.chainId ?? null,
      caip2: Number.isFinite(Number(wallet.chainId)) ? `eip155:${Number(wallet.chainId)}` : null,
      kind: wallet.kind ?? 'injected',
      locked: Boolean(wallet.locked),
      /* A signer function IS the capability: without it nothing can be signed,
         whatever the caller calls the connection. */
      canSign: Boolean(evmConnected && typeof wallet.getSigner === 'function' && !wallet.locked)
    }
    : null;
  const injectedSolana = solana
    ? {
      connected: Boolean(solana.connected),
      address: solana.address ?? null,
      wallet: solana.walletName ?? solana.wallet ?? null,
      transport: solana.transport ?? (solana.connected ? 'injected' : null),
      caip2: solana.address ? NETWORK_CAIP2.solana : null,
      canSign: Boolean(solana.connected && solana.address),
      methods: solana.methods ?? {}
    }
    : null;

  const wallets = {
    evm: injectedEvm ?? state.wallets.evm,
    solana: injectedSolana ?? state.wallets.solana,
    bitcoin: state.wallets.bitcoin
  };
  const networks = [...new Set(
    [wallets.evm, wallets.solana, wallets.bitcoin]
      .filter((channel) => channel?.connected && channel.caip2)
      .map((channel) => channel.caip2)
  )];
  const signable = Object.entries(wallets)
    .filter(([, channel]) => channel?.canSign)
    .map(([name]) => name);

  const drivers = {
    wallet: walletApi,

    /* ── EVM swap ─────────────────────────────────────────────────────── */
    swap: {
      async getQuote({ chainId, fromSymbol, toSymbol, amount, slippage }) {
        const mod = await loadSwap();
        const chains = await loadChains();
        const fromToken = chains.getToken?.(chainId, fromSymbol);
        const toToken = chains.getToken?.(chainId, toSymbol);
        if (!fromToken || !toToken) return { error: 'TOKEN_NOT_LISTED' };
        const provider = await walletApi.getReadProvider(chainId);
        if (!provider) return { error: 'NO_PROVIDER' };
        return mod.getQuote({ provider, chainId, fromToken, toToken, amountIn: amount, slippage: slippage ?? 0.5 });
      },
      needsApproval: async (args) => (await loadSwap()).needsApproval(args),
      approveToken: async (args) => (await loadSwap()).approveToken(args),
      executeSwap: async (args) => (await loadSwap()).executeSwap(args),
      getTokenBalance: async (args) => (await loadSwap()).getTokenBalance(args),
      /* Synchronous by contract — the swap executor calls it inside probe(). */
      getToken: (chainId, symbol) => chainsMod?.getToken?.(chainId, symbol) || null
    },

    /* ── Aave v3 lending ──────────────────────────────────────────────── */
    lending: {
      lendingVenue: (chainId) => lendingMod?.lendingVenue?.(chainId) || null,
      lendingAssetsFor: (chainId) => lendingMod?.lendingAssetsFor?.(chainId) || [],
      toUnits: (amount, decimals) => lendingMod?.toUnits?.(amount, decimals) ?? null,
      buildLendingPlan: (args) => lendingMod?.buildLendingPlan?.(args) || null,
      readReserve: async (args) => (await loadLending()).readReserve(args),
      readOraclePrices: async (args) => (await loadLending()).readOraclePrices(args),
      readUserAccount: async (args) => (await loadLending()).readUserAccount(args),
      readAssetPosition: async (args) => (await loadLending()).readAssetPosition(args),
      readAllowance: async (args) => (await loadLending()).readAllowance(args),
      runLendingPlan: async (args) => (await loadLending()).runLendingPlan({ ...args, onStep: onStep || args.onStep })
    },

    /* ── the fork-probed Base USDC pool ───────────────────────────────── */
    aaveBase: {
      get AAVE_V3_BASE() { return aaveBaseMod?.AAVE_V3_BASE || null; },
      getReserveStatus: async (provider) => (await loadAaveBase()).getReserveStatus(provider),
      /* `nativeBalance` must be integer wei (the adapter BigInt()s it). The
         wallet context's own `nativeBalance` is an ether-denominated number,
         so it is never forwarded from here — the executor reads wei from the
         chain and passes it explicitly. */
      buildSupplyPlan: async (args) => (await loadAaveBase()).buildSupplyPlan(args)
    },

    /* ── Solana perpetuals (Velocity) ─────────────────────────────────── */
    perp: {
      velocityPerpIndex: (symbol) => perpMarketsMod?.velocityPerpIndex?.(symbol) || null,
      openVelocityPosition: async (args) => (await loadPerp()).openVelocityPosition(args),
      closeVelocityPosition: async (args) => (await loadPerp()).closeVelocityPosition(args),
      setVelocityTpSl: async (args) => (await loadPerp()).setVelocityTpSl(args),
      getVelocityPositions: async (args) => (await loadPerp()).getVelocityPositions(args),
      confirmSignature: async (signature) => (await loadSolanaWallet()).confirmSolanaSignature(signature)
    },

    /* ── tokenised equities: pages/Stocks.jsx's own buy path ──────────── */
    equity: {
      get USDC_MINT() { return solanaMod?.USDC_MINT || 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'; },
      /**
       * The asset rows the Stocks screen already fetched are the registry — the
       * mint travels, never the symbol, because the symbol is the thing the
       * fakes clone. No row means the equity is not buyable here, and the probe
       * says so instead of inventing a mint.
       */
      resolveAsset: (symbolOrTicker) => {
        const rows = Array.isArray(equityAssets) ? equityAssets : (Array.isArray(solanaAssetsMod?.EQUITY_ASSETS) ? solanaAssetsMod.EQUITY_ASSETS : []);
        const key = String(symbolOrTicker || '').toUpperCase();
        if (!key) return null;
        return rows.find((a) => String(a?.symbol || '').toUpperCase() === key
          || String(a?.ticker || '').toUpperCase() === key
          || String(a?.name || '').toUpperCase() === key) || null;
      },
      getOrder: async (args) => {
        const sol = await loadSolana();
        return sol.getSolanaOrder(equityOrderRequest({ ...args, usdcMint: sol.USDC_MINT }));
      },
      /**
       * Mirrors SolanaSwap.jsx exactly: Jupiter routes are signed here and
       * landed by the venue's own /execute (an RFQ route needs the market
       * maker's signature AFTER ours), everything else is signed and sent.
       * Swapping the two would leave a trade unlanded while the UI reported
       * success — the failure those two named functions were split to prevent.
       */
      async signAndLand({ order }) {
        const walletMod = await loadSolanaWallet();
        const sol = await loadSolana();
        if (order?.provider === 'jupiter') {
          const signed = await walletMod.signSolanaTransaction(order.transaction);
          const exec = await sol.executeSolanaOrder({ signedTransaction: signed, requestId: order.requestId });
          if (!sol.executeSucceeded(exec)) return { ok: false, code: sol.orderErrorKey(exec) || 'SEND_FAILED' };
          const signature = sol.executeSignature(exec);
          if (!signature) return { ok: false, code: 'NO_SIGNATURE' };
          return { ok: true, signature };
        }
        const signature = await walletMod.signAndSendSolana(order.transaction, order.versioned);
        return signature ? { ok: true, signature } : { ok: false, code: 'NO_SIGNATURE' };
      },
      executeSucceeded: (res) => solanaMod?.executeSucceeded?.(res) ?? (res?.status === 'Success' && Number(res?.code) === 0),
      executeSignature: (res) => solanaMod?.executeSignature?.(res) ?? (res?.signature || null),
      orderErrorKey: (res) => solanaMod?.orderErrorKey?.(res) || 'ORDER_FAILED',
      confirmSignature: async (signature) => (await loadSolanaWallet()).confirmSolanaSignature(signature)
    },

    /* ── risk + marks ─────────────────────────────────────────────────── */
    risk: {
      /* The venue's own model is the authority; when it is not loaded the
         honest answer is "unknown", never an approximation. */
      liquidationDistancePct: (args) => (typeof perpRiskMod?.liquidationDistancePct === 'function'
        ? perpRiskMod.liquidationDistancePct(args)
        : null)
    },

    market: {
      priceOf: typeof priceOf === 'function' ? priceOf : async () => null
    },

    warm: warmAutonomyDrivers,
    readiness: autonomyDriverReadiness,

    /**
     * Which wallets this driver set can actually sign with.
     *
     * Read from `lib/walletState.js` — the ONE place that knows — rather than
     * inferred from whichever stack this module happens to hold a reference to.
     * The two booleans are kept for every existing caller; `state` carries the
     * rest (addresses, CAIP-2 networks, per-chain signing capability), so an
     * executor can refuse a Solana venue when only an EVM wallet is connected
     * instead of discovering it inside a signer.
     */
    wallets: {
      evm: Boolean(wallets.evm.connected),
      solana: Boolean(wallets.solana.connected),
      bitcoin: Boolean(wallets.bitcoin.connected),
      networks: networks.length ? networks : state.networks,
      signable: signable.length ? signable : state.signableChains,
      state
    },
    /** The same query, on demand (a plan is built later than the driver set). */
    walletState: () => walletStateForIntent()
  };

  /*
   * ── GATE EVERY VENUE ON WHAT ACTUALLY LOADED ───────────────────────────
   * `warmAutonomyDrivers` uses Promise.allSettled, so it never throws — a
   * module that failed to resolve leaves its cache slot null and warm() still
   * reports ok. The wrappers above are lazy closures, so they exist either
   * way, and an executor's `hasDrivers()` predicate (which checks for the
   * METHOD) was satisfied by a wrapper around a module that was never there.
   *
   * Measured, with the lending module unloaded:
   *   hasDrivers(lend-aave) === true, then runLendingPlan threw
   *   `Cannot find module '.../src/lib/chains'` — a raw TypeError from deep
   *   inside, where the design intends the named VENUE_DRIVER_MISSING. And
   *   equity.resolveAsset returned a silent null instead of refusing.
   *
   * So drop the namespace rather than hand over a hollow wrapper. The
   * executor then reports its own named failure at the gate, which is the
   * whole reason VENUE_DRIVER_MISSING exists.
   */
  const gates = {
    swap: swapMod && chainsMod,
    lending: lendingMod,
    aaveBase: aaveBaseMod,
    perp: perpMod && perpMarketsMod,
    equity: solanaMod && solanaWalletMod
  };
  for (const [venue, loaded] of Object.entries(gates)) {
    if (!loaded) drivers[venue] = {};
  }

  return drivers;
}
