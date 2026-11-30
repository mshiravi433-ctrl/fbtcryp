/**
 * SOLANA TRACKING — one wallet, its transactions, and the whales around it.
 * ==========================================================================
 *
 * ─── WHAT THIS IS FOR ────────────────────────────────────────────────────────
 *   «در کیف پول هوشمند ردیابی sol کیف پول و تراکنش و نهنگ های سولانا را اضافه کن»
 *
 * The Smart Wallet screen sets ceilings and guardians for what the app is
 * allowed to sign. It could not answer the question that makes those numbers
 * mean anything: WHAT IS ON THIS WALLET, WHAT DID IT JUST DO, AND WHO IS
 * MOVING AROUND IT. This module is the read side of that question, for Solana.
 *
 * Three reads, three honest sources:
 *
 *   1. THE WALLET — `getBalance`, `getTokenAccountsByOwner` (both token
 *      programs) and a live SOL price. Real lamports from a real node; the
 *      dollar figure is the same price feed every other screen uses.
 *   2. ITS TRANSACTIONS — `getSignaturesForAddress`, which is the node's own
 *      answer to "what did this address sign": signature, slot, block time,
 *      whether it failed, and its memo. Nothing is inferred, and a signature
 *      with no block time is printed without one rather than stamped "now".
 *   3. THE WHALES — large native-SOL movements, read two ways and merged:
 *        · Solscan's indexed transfer feed, when the operator has a key
 *          (server/solanaIntel.js already owns that secret and its credits);
 *        · a KEYLESS sample of one recent block per refresh, from which the
 *          native-SOL deltas between `preBalances` and `postBalances` give the
 *          movements directly. No key, no indexer, no vendor: the chain itself.
 *
 * ─── WHY THE WHALE FEED SAMPLES A BLOCK AT ALL ───────────────────────────────
 * There is no keyless RPC method that answers "recent large transfers". A node
 * serves history PER ADDRESS (`getSignaturesForAddress`) and per mint
 * (`getTokenLargestAccounts`), neither of which is a market-wide feed, and it
 * does not even report amounts for the signatures it lists — that needs a
 * second call per transaction, which for a market-wide feed is a thousand calls
 * a minute.
 *
 * A block, on the other hand, already contains every balance before and after
 * every transaction in it. One `getBlock` therefore yields every native-SOL
 * movement in ~400ms of chain time, for one request. Mainnet produces a slot
 * every 400ms, so one block per refresh is a SAMPLE, not a census — and this
 * module says so out loud (`coverage.blocksSampled`, `coverage.slot`), because
 * a whale feed that implies it saw everything is a feed someone will trade on.
 *
 * The sample accumulates: each refresh folds its findings into a rolling
 * in-memory ledger (40 movements, newest first), so five minutes of refreshes
 * read as a list rather than as one block's worth of luck. A failed refresh
 * leaves the ledger as it was; it never replaces real movements with an empty
 * list, and it never invents a movement to fill the gap.
 *
 * ─── WHY `getBlock` IS NOT IN THE PUBLIC RELAY ───────────────────────────────
 * server/solanaRpcRelay.js forwards an allowlist for the BROWSER, and a block
 * is megabytes: an open door to `getBlock` is a way to spend this deployment's
 * bandwidth and a public node's patience from a web page. So the read here uses
 * the relay's own upstream list (same hosts, same refusal memory is not shared)
 * from the SERVER, on a five-minute cache, once per refresh, with a byte cap.
 * The public allowlist is unchanged.
 *
 * ─── NOTHING HERE IS FABRICATED ──────────────────────────────────────────────
 * A missing field is `null` and the client hides it. An address this app cannot
 * label is printed as an address — there is no guessbook of "Binance wallet"
 * here, exactly as in server/whales.js. A wallet with zero SOL is 0 (that is a
 * real measurement); a wallet the node would not answer is `available:false`
 * with a reason, which is a different statement and reads differently on
 * screen.
 */

import { withCache } from './cache.js';
import { fetchSimplePrices } from './providers.js';
import { storeGet, storeSet, storeDurable } from './store.js';
import { relaySolanaRpc, relayUpstreams, redactUpstream } from './solanaRpcRelay.js';
import { fetchSolanaWhales, solscanConfigured } from './solanaIntel.js';
import { cpuSnapshot } from './cpuMeter.js';

export const SOLANA_TRACK_SCHEMA = 'fbt.solana-track.v1';
export const SOLANA_WHALE_SCHEMA = 'fbt.solana-whale-watch.v1';

/** The SPL token program, and its 2022 replacement: a wallet can hold both. */
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
/** Wrapped SOL — the mint whose ledger entries ARE native SOL movements. */
export const WSOL_MINT = 'So11111111111111111111111111111111111111112';

const LAMPORTS_PER_SOL = 1e9;
const WALLET_TTL_MS = 60_000;
const WHALE_TTL_MS = 300_000;

/** Every tunable is read at CALL time, so a test (or an operator) can turn it. */
const num = (name, fallback) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** A movement below this many SOL is not a whale, whatever else it is. */
export const whaleFloorSol = () => num('SOLANA_WHALE_SOL_FLOOR', 1_000);
/** How many sampled movements the rolling ledger keeps. */
const ledgerSize = () => num('SOLANA_WHALE_LEDGER_SIZE', 40);
/**
 * IS THE KEYLESS BLOCK SAMPLE ALLOWED TO RUN — and why the default flipped.
 *
 * Measured on production 2026-11-29 (12:24Z, `main` @ 0486fc8):
 *
 *   GET /api/solana/track/whales →
 *     available:false · reason:UPSTREAM_UNAVAILABLE · ledgerSize:0
 *     errors:[{ source:'rpc-block-sample',
 *               detail:'…api.mainnet.solana.com → Transaction version (1) is not
 *                       supported by the requesting client…' }]
 *
 * i.e. the feed had NEVER produced a movement: every one of the nine keyless
 * upstreams refused or mangled `getBlock`, and the module kept trying — one
 * attempt per sampling window, nine hosts deep, each up to the 14 s block
 * timeout — to produce a list it could not produce.
 *
 * The owner's instruction for this pass is explicit: «بدون گرفتن جایی برای
 * active cpu 4h درستش کن» — fix it without taking any of the four hours. A read
 * that is refused costs little CPU but a read that SUCCEEDS costs a great deal
 * (5–24 MB of JSON parsed and walked per sample), so the rule cannot be "try
 * harder". It is now:
 *
 *   · a node WE pay for (`SOLANA_RPC_URL` — already used by the drift adapter)
 *     is the one endpoint that can be expected to serve a block, so sampling
 *     turns on by itself when one is configured;
 *   · `SOLANA_WHALE_BLOCK_SCAN` still overrides both ways, because an operator
 *     may know better than this heuristic — `true` re-enables the keyless
 *     attempt, `false` switches sampling off even on a dedicated node;
 *   · with nothing but the keyless public pool, sampling is OFF, and the
 *     payload says so (`coverage.blockScan.enabled:false` + the reason) instead
 *     of leaving the screen to guess why the list is empty.
 *
 * The rolling ledger, the durable sample and Solscan are untouched: if a sample
 * was ever produced (or an operator turns sampling back on), the feed fills
 * exactly as before.
 */
const dedicatedNodeUrl = () => String(process.env.SOLANA_RPC_URL || '').trim();

export const blockScanEnabled = () => {
  const raw = String(process.env.SOLANA_WHALE_BLOCK_SCAN ?? '').trim();
  if (raw) return raw.toLowerCase() === 'true';
  return dedicatedNodeUrl().length > 0;
};

/**
 * WHY SAMPLING IS OFF, in words the payload can print.
 *
 * A boolean tells a reader nothing; the honest answer to "why is the whale list
 * empty" is either "the node refused" (an outage) or "we do not try on the free
 * pool" (a policy). This is the second one, stated once so the client, the
 * probe and the operator all read the same sentence.
 */
export function blockScanPolicy() {
  const enabled = blockScanEnabled();
  if (enabled) {
    const own = dedicatedNodeUrl().length > 0;
    return { enabled, policy: own ? 'dedicated-node' : 'forced-on-keyless', detail: null };
  }
  return {
    enabled,
    policy: 'keyless-off',
    detail: 'keyless upstreams refuse or mangle getBlock; set SOLANA_RPC_URL (a node we pay for) or SOLANA_WHALE_BLOCK_SCAN=true to sample'
  };
}

/**
 * HOW LONG TO WAIT AFTER A FAILED SAMPLE BEFORE PAYING FOR ANOTHER.
 *
 * Nine hosts × 14 s of wall clock is not CPU, but it is bandwidth, upstream
 * patience and — when one of them finally answers — a multi-megabyte parse.
 * After a failure the module waits this long before trying again, and the
 * duration is persisted with the durable sample so the whole deployment shares
 * the decision (a cold instance does not immediately retry what the warm one
 * just failed). Default 30 minutes.
 */
const blockCooldownMs = () => num('SOLANA_WHALE_BLOCK_COOLDOWN_MS', 30 * 60_000);
/** The most wall clock one block sweep may take, across ALL upstreams. */
const blockBudgetMs = () => num('SOLANA_WHALE_BLOCK_BUDGET_MS', 20_000);
/** Where the last failure lives, so a retry storm cannot form across instances. */
const WHALE_FAILURE_KEY = 'solana:whale-block-failure:v1';
/** Per-upstream ceiling for the (large) block read. */
const blockTimeoutMs = () => num('SOLANA_TRACK_BLOCK_TIMEOUT_MS', 14_000);
/** Refuse to hold a block bigger than this in memory. */
const blockMaxBytes = () => num('SOLANA_TRACK_BLOCK_MAX_BYTES', 24_000_000);
/** How far back from the head to sample: a slot that is certainly rooted. */
const blockSampleLag = () => num('SOLANA_WHALE_SLOT_LAG', 64);
/**
 * HOW LONG A SAMPLE STAYS THE SAMPLE — «مصرف RPC را کم کن».
 *
 * The block read was already capped at one per five-minute cache window, but
 * that window was an IN-PROCESS Map: on Vercel every cold start began with an
 * empty Map and every new instance paid for its own `getBlock` — up to 24 MB
 * of JSON and a 14 s timeout, for a feed whose own ledger ages gracefully. The
 * durable sample below makes the read a SITE-WIDE budget instead of a
 * per-instance one: one block per `SOLANA_WHALE_SAMPLE_MS` (default 20 min),
 * whoever asks first, and every other instance reuses that exact slot.
 *
 * The ledger is unaffected in spirit: it is still a rolling list of observed
 * movements with an honest `coverage`, only now it is shared, so a second
 * instance stops re-reading a block the first one already folded in.
 */
const whaleSampleMs = () => num('SOLANA_WHALE_SAMPLE_MS', 20 * 60_000);
/** The durable key the sampled slot and its movements live under. */
const WHALE_SAMPLE_KEY = 'solana:whale-sample:v2';
/** A sample older than this is not offered to the client at all. */
const whaleLedgerMaxAgeMs = () => num('SOLANA_WHALE_LEDGER_AGE_MS', 6 * 3600_000);

/**
 * THE ACTIVE-CPU BREAKER —«مصرف سرور سولانا زیاد است».
 *
 * A whole block is the one read on this route that spends real CPU: 5–24 MB
 * of JSON parsed and walked, on an instance whose Fluid Active CPU allowance
 * is four hours PER MONTH. The durable sample already stops other instances
 * from repeating it. This breaker stops ONE hot instance from repeating it
 * after its own meter has already charged this route more than the budget
 * below (default 1.5 s of CPU — several blocks' worth).
 *
 * It is not a circuit breaker on the RESPONSE: the rolling ledger, Solscan and
 * the last durable sample are still served, with `blocksPerRefresh: 0` and an
 * explicit `cpuGuard` reason. A hot instance stops spending; it never starts
 * inventing a quiet chain.
 */
export const whaleCpuGuardLimitMs = () => num('SOLANA_WHALE_CPU_GUARD_MS', 1500);

export function whaleCpuGuard(snapshot = null) {
  const limitMs = whaleCpuGuardLimitMs();
  const snap = snapshot || (typeof cpuSnapshot === 'function' ? cpuSnapshot() : null);
  const row = (snap?.routes || []).find((r) => /\/api\/solana\/track\/whales/.test(String(r?.route || '')));
  const cpuMs = Number(row?.cpuMs ?? 0);
  return { skip: Number.isFinite(cpuMs) && cpuMs > limitMs, cpuMs, limitMs };
}

/* A base-58 public key: 32–44 characters, no 0, O, I or l. The same shape the
   rest of the server uses (server/solanaChainReads.js `isSolanaPubkey`). */
const PUBKEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isSolanaAddress(value) {
  return PUBKEY_RE.test(String(value || '').trim());
}

export const shortAddress = (value, head = 4, tail = 4) => {
  const s = String(value || '');
  return s.length <= head + tail + 1 ? s : `${s.slice(0, head)}…${s.slice(-tail)}`;
};

/** A typed failure, so the route can answer 400 vs 502 without string-matching. */
function trackError(code, detail) {
  const err = new Error(detail || code);
  err.code = code;
  return err;
}

/** Test seam: the block read's fetch, replaceable without touching the network. */
let fetchImpl = (url, opts) => globalThis.fetch(url, opts);
export function __setSolanaTrackFetchForTests(fn) {
  fetchImpl = fn || ((url, opts) => globalThis.fetch(url, opts));
}
/** Test seam: empty the rolling ledger. */
/**
 * Forget the remembered failure. Tests need it (a cooldown written by one case
 * would silence the next), and an operator who has just fixed their node needs
 * it: without it, turning `SOLANA_RPC_URL` on would still wait out the old
 * cooldown before the first good sample.
 */
export function __resetWhaleBlockFailure() {
  blockFailureCache = { at: Date.now(), value: null };
  try { Promise.resolve(storeSet(WHALE_FAILURE_KEY, null, 1)).catch(() => {}); } catch { /* ignore */ }
}

export function __resetWhaleLedger() {
  ledger.length = 0;
  lastSample = null;
  durableSampleCache = null;
}

/* ────────────────────────────────────────────────────────────────────────────
   RPC — through the relay for allowlisted reads, direct for the block.
   ──────────────────────────────────────────────────────────────────────────── */

/**
 * One allowlisted read, with the relay's own multi-upstream failover.
 *
 * The relay is used from the server rather than reimplemented here because it
 * already carries what a Solana read needs on a public node: nine upstreams in
 * a measured order, per-host AND per-method refusal memory (a node that answers
 * `getBalance` and refuses `getTokenAccountsByOwner` is remembered as refusing
 * THAT METHOD, not skipped entirely), and a shared short cache that collapses
 * N users into one call.
 */
/**
 * The relay meters a budget PER CALLER (`ip`), and every server-side read that
 * passes none shares one bucket named "unknown" — so ten wallets tracked at
 * once would spend one wallet's allowance and the eleventh would be refused by
 * our own door. Each tracked address therefore gets its own key: the budget
 * still protects the upstreams, and one reader cannot starve another.
 */
async function rpc(method, params, budgetKey = 'server:solana-track') {
  const out = await relaySolanaRpc({ body: { jsonrpc: '2.0', id: 1, method, params }, ip: budgetKey });
  const body = out?.body;
  if (out?.status !== 200 || !body || body.error) {
    throw trackError('RPC_UNAVAILABLE', `${method}: ${body?.error?.message || `relay ${out?.status}`}`);
  }
  return body.result;
}

/**
 * The one read the public relay does not forward: a whole block.
 *
 * Walks the same upstream list the relay uses, in the same order, and stops at
 * the first node that answers with a body under the byte cap. A node that
 * refuses (403/429) is skipped, not reported: the caller only needs one block,
 * and which node served it is not part of the answer.
 */
async function readBlock(slot) {
  const upstreams = relayUpstreams('mainnet-beta');
  /*
   * ─── `accounts`, NOT `full` ───────────────────────────────────────────────
   * The parquet this module needs is four fields per transaction: the account
   * keys, the pre/post lamport balances, the signature and the error flag. All
   * four are present at `transactionDetails: 'accounts'`, which is what makes
   * the read affordable: a full block on mainnet is routinely 5–24 MB of JSON
   * (instructions, logs, inner instructions, token balances of every program
   * invoked), while the same block at `accounts` detail is roughly an order of
   * magnitude smaller because it carries no instruction data at all.
   *
   * That difference is the Fluid Active CPU argument in one line: the parse is
   * the cost, and `accounts` is the smallest parse that answers the question.
   * `SOLANA_WHALE_BLOCK_DETAIL=full` restores the old shape for an operator who
   * wants token-level detail (nothing here reads it today, so it is opt-in).
   */
  const detail = String(process.env.SOLANA_WHALE_BLOCK_DETAIL || 'accounts').toLowerCase() === 'full' ? 'full' : 'accounts';
  const payload = {
    jsonrpc: '2.0',
    id: 1,
    method: 'getBlock',
    params: [
      slot,
      {
        encoding: 'json',
        transactionDetails: detail,
        rewards: false,
        maxSupportedTransactionVersion: 0,
        commitment: 'confirmed'
      }
    ]
  };
  let lastError = null;
  /* Every refusal, not only the last one. The live failure above reported a
     single host's message and nothing about the other eight, which is why the
     cause had to be inferred instead of read. Capped so a nine-host sweep can
     never turn into a nine-line error payload. */
  const failures = [];
  /*
   * AND A WALL-CLOCK BUDGET FOR THE WHOLE SWEEP.
   *
   * Nine hosts × the 14 s block timeout is 126 seconds of waiting on a
   * deployment whose function limit is 60. A sweep that outlives its invocation
   * is worse than a sweep that gives up: the last thing the platform bills is a
   * request that never returned an answer. The budget is checked before each
   * attempt, and whatever is left is reported as skipped rather than silently
   * dropped.
   */
  const deadline = Date.now() + blockBudgetMs();
  for (const url of upstreams) {
    if (Date.now() > deadline) {
      const skipped = upstreams.length - upstreams.indexOf(url);
      lastError = `budget exhausted after ${blockBudgetMs()} ms · ${skipped} host(s) not attempted`;
      if (failures.length < 4) failures.push(lastError);
      break;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), blockTimeoutMs());
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        lastError = `${redactUpstream(url)} → HTTP ${res.status}`;
        if (failures.length < 4) failures.push(lastError);
        continue;
      }
      const text = await res.text();
      if (text.length > blockMaxBytes()) {
        lastError = `${redactUpstream(url)} → ${text.length} bytes over the ${blockMaxBytes()} cap`;
        if (failures.length < 4) failures.push(lastError);
        continue;
      }
      const json = JSON.parse(text);
      if (json?.error) {
        lastError = `${redactUpstream(url)} → ${json.error.message || json.error.code}`;
        if (failures.length < 4) failures.push(lastError);
        continue;
      }
      return { block: json.result, upstream: redactUpstream(url), detail, bytes: text.length, failures };
    } catch (err) {
      /* A thrown fetch (TLS, DNS, a blocked host) used to be the one failure
         that did NOT reach the list — which is exactly the failure production
         was having, and why its payload named one host and explained nothing. */
      lastError = `${redactUpstream(url)} → ${err?.message || err}`;
      if (failures.length < 4) failures.push(lastError);
    } finally {
      clearTimeout(timer);
    }
  }
  const err = trackError('BLOCK_UNAVAILABLE', lastError || 'no upstream served getBlock');
  err.failures = failures;
  err.detail = failures.length > 1 ? `${failures.length} of ${upstreams.length} hosts refused · ${lastError}` : (lastError || 'no upstream served getBlock');
  throw err;
}

/* ────────────────────────────────────────────────────────────────────────────
   1 + 2 · THE WALLET AND ITS TRANSACTIONS
   ──────────────────────────────────────────────────────────────────────────── */

const num2 = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** One parsed token account → the shape the client prints. */
function tokenAccountRow(account) {
  const info = account?.account?.data?.parsed?.info;
  if (!info) return null;
  const amount = num2(info.tokenAmount?.uiAmount);
  if (amount === null || amount <= 0) return null;
  return {
    mint: info.mint ? String(info.mint) : null,
    amount,
    decimals: num2(info.tokenAmount?.decimals),
    uiAmountString: info.tokenAmount?.uiAmountString ? String(info.tokenAmount.uiAmountString) : null
  };
}

/**
 * GET /api/solana/track/wallet?address=…
 *
 * Everything the node knows about one address, plus the price of SOL, plus the
 * arithmetic that turns those two into a portfolio value. Each read is
 * independent: a node that answers `getBalance` and refuses the token programs
 * still produces a wallet with a real SOL balance and `tokens: null` — which
 * the screen prints as "unread", never as "no tokens". Those are different
 * claims and only one of them is true.
 */
export async function trackSolanaWallet(addressRaw, { vs = 'usd' } = {}) {
  const address = String(addressRaw || '').trim();
  if (!isSolanaAddress(address)) throw trackError('BAD_ADDRESS', 'not a base-58 Solana public key');
  const vsCode = /^[a-z]{3}$/i.test(String(vs || '')) ? String(vs).toLowerCase() : 'usd';

  const key = `solana-track:wallet:${address}:${vsCode}`;
  const { value } = await withCache(key, WALLET_TTL_MS, async () => {
    const [balanceRes, tokensRes, tokens2022Res, sigsRes, priceRes] = await Promise.allSettled([
      rpc('getBalance', [address], `track:${address}`),
      rpc('getTokenAccountsByOwner', [address, { programId: TOKEN_PROGRAM }, { encoding: 'jsonParsed' }], `track:${address}`),
      rpc('getTokenAccountsByOwner', [address, { programId: TOKEN_2022_PROGRAM }, { encoding: 'jsonParsed' }], `track:${address}`),
      rpc('getSignaturesForAddress', [address, { limit: 25 }], `track:${address}`),
      fetchSimplePrices(['solana'], vsCode).catch(() => null)
    ]);

    if (balanceRes.status === 'rejected' && tokensRes.status === 'rejected' && sigsRes.status === 'rejected') {
      /* Nothing answered. That is an outage, not an empty wallet: an empty
         wallet is a real measurement and must never look like a dead node. */
      throw trackError('RPC_UNAVAILABLE', String(balanceRes.reason?.detail || balanceRes.reason?.message || 'solana rpc did not answer'));
    }

    const lamports = balanceRes.status === 'fulfilled' ? num2(balanceRes.value?.value ?? balanceRes.value) : null;
    const sol = lamports === null ? null : lamports / LAMPORTS_PER_SOL;

    const priceEntry = priceRes.status === 'fulfilled' ? priceRes.value?.solana ?? null : null;
    const price = num2(priceEntry?.[vsCode]);
    const change24h = num2(priceEntry?.[`${vsCode}_24h_change`]);

    /* Both token programs, folded into one list. A wallet that holds a
       Token-2022 asset and nothing else is not a wallet with no tokens. */
    const tokenRows = [tokensRes, tokens2022Res]
      .flatMap((res) => (res.status === 'fulfilled' ? (res.value?.value || []) : []))
      .map(tokenAccountRow)
      .filter(Boolean);
    const tokensRead = tokensRes.status === 'fulfilled' || tokens2022Res.status === 'fulfilled';
    tokenRows.sort((a, b) => b.amount - a.amount);

    const signatures = sigsRes.status === 'fulfilled' && Array.isArray(sigsRes.value) ? sigsRes.value : null;
    const now = Date.now();
    const dayAgo = now - 86_400_000;
    const transactions = (signatures || []).map((s) => {
      const at = num2(s.blockTime);
      return {
        signature: String(s.signature || ''),
        slot: num2(s.slot),
        at: at === null ? null : at * 1000,
        /* `err` is null on success and an object on failure — the node's own
           verdict. Anything else would be a guess about a real transaction. */
        failed: s.err ? true : false,
        memo: s.memo ? String(s.memo) : null
      };
    });

    const timed = transactions.filter((tx) => tx.at !== null);
    const last24h = timed.filter((tx) => tx.at >= dayAgo);

    return {
      schema: SOLANA_TRACK_SCHEMA,
      available: true,
      address,
      vs: vsCode,
      updatedAt: new Date().toISOString(),
      native: {
        symbol: 'SOL',
        lamports,
        balance: sol,
        price,
        priceChange24hPct: change24h,
        value: sol !== null && price !== null ? sol * price : null,
        currency: vsCode.toUpperCase()
      },
      tokens: tokensRead ? tokenRows.slice(0, 25) : null,
      tokenCount: tokensRead ? tokenRows.length : null,
      transactions: transactions.length ? transactions : null,
      activity: {
        /* The 24h figures come from the SAME 25 signatures the list shows, and
           say so: a node gives no total count for an address, so a number
           labelled "transactions today" over a 25-row window would be a lie.
           The window is printed beside it. */
        windowSize: transactions.length,
        last24h: last24h.length,
        failed24h: last24h.filter((tx) => tx.failed).length,
        failedInWindow: transactions.filter((tx) => tx.failed).length,
        lastAt: timed.length ? Math.max(...timed.map((tx) => tx.at)) : null
      },
      partial: {
        balance: balanceRes.status !== 'fulfilled',
        tokens: !tokensRead,
        transactions: signatures === null
      }
    };
  });

  return value;
}

/* ────────────────────────────────────────────────────────────────────────────
   3 · THE WHALES
   ──────────────────────────────────────────────────────────────────────────── */

/**
 * The rolling ledger.
 *
 * One block is ~400ms of mainnet, so a single sample would read as a coin flip:
 * sometimes three whales, sometimes none. Findings accumulate here across
 * refreshes (deduplicated by signature, capped, newest first) and a failed
 * refresh leaves it untouched — the feed ages rather than emptying, and
 * `coverage` always says how much chain it actually saw.
 */
const ledger = [];
let lastSample = null;

/**
 * Native-SOL movements inside one block.
 *
 * For every transaction the node gives `preBalances` and `postBalances` aligned
 * with the transaction's account keys, so an account's delta IS what it sent or
 * received — no instruction parsing, no program decoding, nothing inferred. A
 * movement is reported when one account drops by at least the floor and another
 * rises by at least the floor; the pair is matched largest-to-largest, which is
 * the honest reading of a block (a transaction that pays three recipients is
 * reported as three movements, each with its own amount).
 */
export function whaleMovementsFromBlock(block, { floorSol = whaleFloorSol(), slot = null } = {}) {
  const floor = Math.max(1, floorSol) * LAMPORTS_PER_SOL;
  const txs = Array.isArray(block?.transactions) ? block.transactions : [];
  const blockTime = num2(block?.blockTime);
  const out = [];

  for (const tx of txs) {
    const meta = tx?.meta;
    if (!meta || meta.err) continue; /* a failed transaction moved nothing */
    const pre = Array.isArray(meta.preBalances) ? meta.preBalances : null;
    const post = Array.isArray(meta.postBalances) ? meta.postBalances : null;
    if (!pre || !post || pre.length !== post.length) continue;

    /*
     * TWO SHAPES, ONE MEANING.
     *
     * `transactionDetails: 'full'` nests the keys under
     * `transaction.message.accountKeys` (a list of `{ pubkey, … }`), while
     * `'accounts'` — the default, because it is an order of magnitude smaller
     * and therefore the affordable read — flattens them to
     * `transaction.accountKeys` (a list of strings). The balance arrays are
     * aligned with the same list either way, so the ONLY thing the cheaper
     * shape changes here is where the addresses live. Reading just one shape
     * is how the cheaper read would silently produce an empty whale list.
     */
    const keys = (Array.isArray(tx?.transaction?.message?.accountKeys) && tx.transaction.message.accountKeys)
      || (Array.isArray(tx?.transaction?.accountKeys) && tx.transaction.accountKeys)
      || [];
    if (!keys.length) continue;

    const senders = [];
    const receivers = [];
    for (let i = 0; i < pre.length; i += 1) {
      const delta = num2(post[i]) === null || num2(pre[i]) === null ? null : Number(post[i]) - Number(pre[i]);
      if (delta === null) continue;
      const key = typeof keys[i] === 'string' ? keys[i] : keys[i]?.pubkey;
      if (!key) continue;
      if (delta <= -floor) senders.push({ address: key, lamports: -delta });
      else if (delta >= floor) receivers.push({ address: key, lamports: delta });
    }
    if (!senders.length || !receivers.length) continue;

    senders.sort((a, b) => b.lamports - a.lamports);
    receivers.sort((a, b) => b.lamports - a.lamports);
    const signature = String(tx?.transaction?.signatures?.[0]?.signature || tx?.transaction?.signatures?.[0] || '');
    /* Pair them in size order: the biggest out with the biggest in. Where the
       counts differ, the extra side is reported against the largest counterparty
       rather than dropped — the movement happened, and hiding it because the
       split is uneven would understate the flow. */
    const pairs = Math.max(senders.length, receivers.length);
    for (let i = 0; i < pairs; i += 1) {
      const from = senders[Math.min(i, senders.length - 1)];
      const to = receivers[Math.min(i, receivers.length - 1)];
      const lamports = Math.min(from.lamports, to.lamports);
      if (lamports < floor) continue;
      if (from.address === to.address) continue;
      out.push({
        id: `${signature}:${from.address}:${to.address}`,
        signature: signature || null,
        slot: num2(tx?.slot) ?? slot,
        at: blockTime === null ? null : blockTime * 1000,
        from: from.address,
        to: to.address,
        lamports,
        sol: lamports / LAMPORTS_PER_SOL,
        asset: 'SOL',
        source: 'rpc-block-sample'
      });
    }
  }
  return out;
}

function foldIntoLedger(rows) {
  for (const row of rows) {
    const at = ledger.findIndex((x) => x.id === row.id);
    if (at === -1) ledger.push(row);
    else ledger[at] = row;
  }
  capLedger();
}

/** Newest first, largest first at the same instant, and never over the cap. */
function capLedger() {
  ledger.sort((a, b) => (b.at ?? 0) - (a.at ?? 0) || (b.lamports ?? 0) - (a.lamports ?? 0));
  if (ledger.length > ledgerSize()) ledger.length = ledgerSize();
}

/*
 * ─── THE DURABLE SAMPLE ─────────────────────────────────────────────────────
 * «مصرف RPC سولانا را بهینه کن»
 *
 * Everything the whale feed needs from a block fits in a few hundred bytes:
 * which slot was read, when, and the movements found in it. That is what is
 * stored — NOT the block. A cold instance therefore answers the same question
 * the warm one did without a 24 MB read, and the whole deployment spends one
 * `getBlock` per sampling window instead of one per instance per window.
 *
 * The write is fire-and-forget: a store that is not configured (or a failed
 * write) must never delay or break a feed that already has real movements in
 * hand. Reading is cached in-process for a minute so a page polling every five
 * minutes does not hit the store on every request either.
 */
const DURABLE_READ_TTL_MS = 60_000;
let durableSampleCache = null; // { at, value }

/** The last durable sample, or null when nothing has ever been stored. */
async function readDurableSample() {
  const now = Date.now();
  if (durableSampleCache && now - durableSampleCache.at < DURABLE_READ_TTL_MS) {
    return durableSampleCache.value;
  }
  let value = null;
  try {
    const raw = await storeGet(WHALE_SAMPLE_KEY, null);
    if (raw && Number.isFinite(Number(raw.slot)) && Number.isFinite(Number(raw.at))) {
      value = {
        slot: Number(raw.slot),
        at: Number(raw.at),
        rows: Array.isArray(raw.rows) ? raw.rows.filter((r) => r && r.id) : [],
        coverage: raw.coverage && typeof raw.coverage === 'object' ? raw.coverage : null
      };
    }
  } catch { value = null; }
  durableSampleCache = { at: now, value };
  return value;
}

/** Persist one sample. Never awaited by the caller's critical path. */
function writeDurableSample(sample) {
  durableSampleCache = { at: Date.now(), value: sample };
  try {
    Promise.resolve(storeSet(WHALE_SAMPLE_KEY, {
      slot: sample.slot,
      at: sample.at,
      rows: sample.rows,
      coverage: sample.coverage
    }, whaleLedgerMaxAgeMs())).catch(() => { /* the ledger in memory still serves */ });
  } catch { /* a store that throws on call is not an outage */ }
}

/*
 * ─── WHY A FAILED SAMPLE IS REMEMBERED ──────────────────────────────────────
 * «بدون گرفتن جایی برای active cpu 4h» — the failure itself is cheap, but the
 * retry is not: nine upstreams, up to 14 s each, and the one that finally
 * answers hands back megabytes to parse. Without memory, every instance and
 * every window pays that again for an answer the chain is not giving. So the
 * last failure (time + why) is stored next to the sample, and `blockCooldownMs`
 * waits before paying again. The cooldown is REPORTED in `coverage`, so a short
 * list is explainable from the payload alone.
 */
let blockFailureCache = null; // { at, value }

async function readBlockFailure() {
  const now = Date.now();
  if (blockFailureCache && now - blockFailureCache.at < DURABLE_READ_TTL_MS) return blockFailureCache.value;
  let value = null;
  try {
    const raw = await storeGet(WHALE_FAILURE_KEY, null);
    if (raw && Number.isFinite(Number(raw.at))) {
      value = { at: Number(raw.at), detail: String(raw.detail || '').slice(0, 240), failures: Array.isArray(raw.failures) ? raw.failures.slice(0, 4) : [] };
    }
  } catch { value = null; }
  blockFailureCache = { at: now, value };
  return value;
}

function writeBlockFailure(detail, failures = []) {
  const value = { at: Date.now(), detail: String(detail || '').slice(0, 240), failures: failures.slice(0, 4) };
  blockFailureCache = { at: Date.now(), value };
  try {
    Promise.resolve(storeSet(WHALE_FAILURE_KEY, value, whaleLedgerMaxAgeMs())).catch(() => {});
  } catch { /* a store that throws is not an outage */ }
}

/** Fold a durable sample's dated rows into the in-memory ledger. */
function adoptDurableSample(sample) {
  if (!sample) return false;
  const fresh = sample.rows.filter((r) => Number.isFinite(Number(r.at)) || Number.isFinite(Number(r.slot)));
  foldIntoLedger(fresh);
  capLedger();
  return true;
}

/**
 * Is the durable sample still inside the sampling window?
 *
 * `at` is a millisecond timestamp and is the ONLY clock used: two instances
 * disagreeing about the chain head is normal, two instances disagreeing about
 * how old a stored sample is would duplicate the read the store exists to
 * prevent.
 */
export function sampleIsFresh(sample, { now = Date.now(), windowMs = whaleSampleMs() } = {}) {
  if (!sample || !Number.isFinite(Number(sample.at))) return false;
  const age = now - Number(sample.at);
  return age >= -60_000 && age < windowMs;
}

/** Solscan's indexed transfers, reshaped into the same vocabulary. */
function fromSolscan(payload) {
  const rows = Array.isArray(payload?.transfers) ? payload.transfers : [];
  return rows.map((r) => ({
    id: `solscan:${r.id}`,
    signature: r.signature || null,
    slot: null,
    at: num2(r.time),
    from: r.fromAddress || null,
    to: r.toAddress || null,
    fromLabel: r.fromLabel || null,
    toLabel: r.toLabel || null,
    lamports: null,
    sol: num2(r.amount),
    asset: r.symbol || null,
    mint: r.mint || null,
    source: 'solscan'
  }));
}

/**
 * GET /api/solana/track/whales
 *
 * One payload, both sources, and an explicit statement of what was seen:
 * `coverage` carries the sampled slot, the floor a movement had to clear, how
 * long a sample is reused for, and which sources answered. A feed with no key
 * and no reachable node answers `available:false` and an empty list — never a
 * list of plausible-looking numbers.
 *
 * ─── ONE BLOCK PER SAMPLING WINDOW, NOT PER INSTANCE ───────────────────────
 * The block read is the single most expensive thing this deployment does on
 * Solana (a `getBlock` with full transactions is routinely 5-24 MB of JSON and
 * can take the whole 14 s timeout to arrive), and it is also the least urgent:
 * the feed is a SAMPLE of chain activity, sampled again every few minutes.
 *
 * It used to be one read per five-minute cache entry, and that cache is a
 * process-local Map — so on a serverless deployment with N warm instances the
 * spend was N blocks per five minutes, plus one more for every cold start.
 * That is the Fluid Active CPU this module was paying for nothing: every one
 * of those instances was producing the same answer.
 *
 * Now the sample lives in the durable store (a few hundred bytes of slot +
 * movements, never the block) and is reused for `SOLANA_WHALE_SAMPLE_MS`
 * (default 20 minutes) by every instance. Three consequences, all intended:
 *
 *   · the deployment reads 1 block per 20 min instead of 1 per instance per
 *     5 min — up to a 12× cut in bytes and wall-clock on this route;
 *   · a cold instance no longer pays for a block just to answer;
 *   · the LEDGER is shared, so the feed reads as one accumulated list instead
 *     of each instance showing its own private slice of the chain.
 *
 * What did NOT change: the floor, the byte cap, the upstream failover, the
 * `coverage` statement, and the rule that a failed read leaves the previous
 * movements in place rather than emptying the list. The response says how many
 * blocks it sampled and when — a 20-minute-old sample is labelled as one.
 */
export async function solanaWhaleWatch({ vs = 'usd', force = false } = {}) {
  const floor = whaleFloorSol();
  const { value } = await withCache(`solana-track:whales:${floor}`, WHALE_TTL_MS, async () => {
    const sources = [];
    const errors = [];
    let sampled = null;
    let sampleReused = false;
    const now = Date.now();

    const durable = await readDurableSample();
    if (durable) adoptDurableSample(durable);
    if (durable?.coverage) lastSample = durable.coverage;
    const guard = whaleCpuGuard();

    /* Solscan first: it is indexed, it carries labels, and it covers token
       movements the block sample cannot see. When the key is absent the
       keyless sample below is the whole feed. */
    if (solscanConfigured()) {
      try {
        const payload = await fetchSolanaWhales();
        const rows = fromSolscan(payload);
        if (rows.length) {
          foldIntoLedger(rows);
          sources.push('solscan');
        }
      } catch (err) {
        errors.push({ source: 'solscan', detail: String(err?.message || err).slice(0, 160) });
      }
    }

    const fresh = !force && sampleIsFresh(durable, { now });
    const scan = blockScanPolicy();
    /* A recent failure is honoured even by `force`: a manual refresh is not a
       reason to spend nine hosts and a megabyte parse on a read that just
       failed. The cooldown is the only thing that turns retries into a budget. */
    const failure = scan.enabled ? await readBlockFailure() : null;
    const cooling = Boolean(failure && now - failure.at < blockCooldownMs());
    if (scan.enabled && guard.skip) {
      /* Served from the rolling ledger / durable sample / Solscan only. Say so
         in coverage instead of quietly looking like a quiet chain. */
      errors.push({ source: 'cpu-guard', detail: `${Math.round(guard.cpuMs)}ms of ${guard.limitMs}ms CPU budget spent on this route` });
    } else if (!scan.enabled) {
      /* Nothing is sampled on the keyless pool (see blockScanEnabled). Say it
         once: a reader must be able to tell "we do not try" from "the node
         went quiet", and only one of those is worth waiting out. */
      if (!errors.some((e) => e.source === 'block-scan-policy')) {
        errors.push({ source: 'block-scan-policy', detail: scan.detail || scan.policy });
      }
    } else if (cooling) {
      errors.push({
        source: 'block-scan-cooldown',
        detail: `last attempt failed ${Math.round((now - failure.at) / 60_000)} min ago (${failure.detail}); retrying after ${Math.round(blockCooldownMs() / 60_000)} min`
      });
    } else if (fresh) {
      /* Someone (this instance a minute ago, or another one any time inside
         the window) already paid for a block. Reuse it. */
      sampled = durable.coverage;
      sampleReused = true;
      sources.push('rpc-block-sample');
    } else if (blockScanEnabled()) {
      try {
        const head = await rpc('getSlot', []);
        const slot = Math.max(0, Number(head) - blockSampleLag());
        const { block, upstream, bytes, detail: readDetail } = await readBlock(slot);
        const rows = whaleMovementsFromBlock(block, { slot });
        foldIntoLedger(rows);
        const found = ledger.filter((r) => r.slot === slot);
        sampled = {
          slot,
          head: Number(head),
          transactions: Array.isArray(block?.transactions) ? block.transactions.length : null,
          found: found.length,
          upstream,
          /* What the read actually cost, so a later "why is this slow / why is
             this expensive" question is answered by the payload and not by a
             guess: the detail level and the bytes parsed. */
          detail: readDetail,
          bytes: bytes ?? null,
          at: new Date().toISOString()
        };
        lastSample = sampled;
        sources.push('rpc-block-sample');
        /* Persist the movements OF THIS BLOCK plus the slot they came from.
           Only dated rows travel: a movement with no time cannot be aged by
           the next reader and would sit at the top of the list forever. */
        writeDurableSample({
          slot,
          at: now,
          rows: found.filter((r) => Number.isFinite(Number(r.at))).slice(0, ledgerSize()),
          coverage: sampled
        });
      } catch (err) {
        const why = String(err?.detail || err?.message || err).slice(0, 240);
        errors.push({ source: 'rpc-block-sample', detail: why.slice(0, 160) });
        writeBlockFailure(why, Array.isArray(err?.failures) ? err.failures : []);
      }
    }

    /* A sample older than the retention window is not offered at all: a feed
       silent for six hours must read as unavailable, not as live. */
    const maxAge = whaleLedgerMaxAgeMs();
    const kept = ledger.filter((r) => r.at == null || now - Number(r.at) <= maxAge);
    ledger.length = 0;
    ledger.push(...kept);
    capLedger();

    /* SOL's price, so a movement can be read in the reader's own currency and
       not only as a count of coins. A failed price read leaves `price` null and
       the value column out — it never defaults the movement to zero dollars. */
    const vsCode = /^[a-z]{3}$/i.test(String(vs || '')) ? String(vs).toLowerCase() : 'usd';
    let price = null;
    try {
      const prices = await fetchSimplePrices(['solana'], vsCode);
      price = num2(prices?.solana?.[vsCode]);
    } catch {
      price = null;
    }

    const transfers = ledger.map((row) => ({
      ...row,
      value: row.sol !== null && price !== null ? row.sol * price : null
    }));

    const available = transfers.length > 0;
    return {
      schema: SOLANA_WHALE_SCHEMA,
      available,
      vs: vsCode,
      solPrice: price,
      updatedAt: new Date().toISOString(),
      floorSol: floor,
      transfers,
      coverage: {
        /* How much chain this list represents, said out loud. `sampleMs` and
           `reused` are what tell a reader that a quiet list is not an outage. */
        blocksPerRefresh: scan.enabled && !guard.skip && !cooling ? 1 : 0,
        cpuGuard: guard,
        blockScan: { ...scan, cooling, lastFailure: failure ? { at: new Date(failure.at).toISOString(), detail: failure.detail } : null },
        sampleMs: whaleSampleMs(),
        sampleReused,
        durable: storeDurable(),
        lastSample: sampled || lastSample,
        ledgerSize: transfers.length,
        oldestAt: transfers.length ? Math.min(...transfers.map((t) => t.at ?? Infinity)) : null,
        newestAt: transfers.length ? Math.max(...transfers.map((t) => t.at ?? 0)) : null,
        sources,
        solscanConfigured: solscanConfigured(),
        blockScanEnabled: scan.enabled,
        errors
      },
      /* An unavailable feed still reports WHY, so the screen can say "no key
         and no node answered" instead of "no whales". */
      reason: available ? null : (errors.length ? 'UPSTREAM_UNAVAILABLE' : 'NO_MOVEMENTS_IN_SAMPLE')
    };
  });

  return value;
}
