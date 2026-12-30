import { apiBase } from './apiBase.js';
import { computeBuyAmountRaw, toBaseUnits } from './cowOrders.js';
/**
 * Local Solana swap handoffs.
 *
 * These are NOT price-watched orders. `createOrder` requires an integer
 * chainId, and the server watcher prices CoinGecko ids — a Solana mint has
 * neither. Saving one here only remembers the pair so the swap screen can be
 * opened with it filled in. Nothing in this file claims a fill.
 */
const KEY = 'fbt.solanaOrders.v1';

function readAll() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((row) => row && row.id && row.fromMint && row.toMint) : [];
  } catch {
    return [];
  }
}

function writeAll(rows) {
  localStorage.setItem(KEY, JSON.stringify(rows.slice(0, 40)));
  return rows.slice(0, 40);
}

export function loadSolanaHandoffs() {
  return readAll();
}

export function addSolanaHandoff(input) {
  const amountIn = String(input?.amountIn ?? '').trim();
  const fromMint = String(input?.fromMint || '');
  const toMint = String(input?.toMint || '');
  if (!(Number(amountIn) > 0)) return { error: 'BAD_AMOUNT' };
  if (!fromMint || !toMint || fromMint === toMint) return { error: 'SAME_TOKEN' };
  const order = {
    id: `sol-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    network: 'solana',
    fromMint,
    toMint,
    fromSymbol: String(input.fromSymbol || ''),
    toSymbol: String(input.toSymbol || ''),
    fromIcon: input.fromIcon || null,
    toIcon: input.toIcon || null,
    amountIn,
    side: 'sell',
    createdAt: Date.now(),
    watched: false
  };
  const orders = writeAll([order, ...readAll().filter((row) => row.id !== order.id)]);
  return { order, orders };
}

export function removeSolanaHandoff(id) {
  return writeAll(readAll().filter((row) => row.id !== id));
}

/* ────────────────────────────────────────────────────────────────────────── */
/* KEEPER ORDERS — Jupiter Trigger V1, signed by the user's Solana wallet      */
/* ────────────────────────────────────────────────────────────────────────── */
/*
 * The functions above are the swap handoff: remember a pair, open the swap
 * screen later. The functions below are the automatic kind. The server builds
 * an UNSIGNED open-order transaction, this module asks the user's own wallet to
 * sign it, and the server submits the signed bytes. The order transaction may
 * escrow input funds until execution or cancellation; it is not a local watch.
 *
 * Amounts are exact: the human amount and the human rate are converted with the
 * token decimals in BigInt (src/lib/cowOrders.js), never through a float.
 */

const KEEPER_TIMEOUT_MS = 20000;

async function keeperFetch(path, init = {}) {
  const res = await fetch(`${apiBase()}${path}`, {
    ...init,
    headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}) },
    signal: init.signal || AbortSignal.timeout(KEEPER_TIMEOUT_MS)
  });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  return { ok: res.ok, status: res.status, body };
}

/** Explorer link for a Solana transaction signature. */
export function solscanTxUrl(signature) {
  return /^[1-9A-HJ-NP-Za-km-z]{64,100}$/.test(String(signature || ''))
    ? `https://solscan.io/tx/${signature}`
    : null;
}

/**
 * The raw amounts for a keeper order, from the human inputs.
 * `minOut` is "how many OUT you receive for 1 IN" — the same meaning as the
 * EVM keeper's targetRate. Returns { error } rather than guessing.
 */
export function solanaKeeperAmounts({ amountIn, inputDecimals, outputDecimals, minOut }) {
  const making = toBaseUnits(amountIn, inputDecimals);
  if (making === null || making <= 0n) return { error: 'BAD_AMOUNT' };
  const taking = computeBuyAmountRaw({
    sellAmountRaw: making.toString(),
    sellDecimals: inputDecimals,
    buyDecimals: outputDecimals,
    targetRate: String(minOut)
  });
  if (taking === null || taking <= 0n) return { error: 'BAD_RATE' };
  return { makingAmount: making.toString(), takingAmount: taking.toString() };
}

/** Sign one base64 transaction with the user's wallet; returns the signed base64. */
async function signWithWallet(base64Tx) {
  const { signSolanaTransaction } = await import('./solanaWallet.js');
  return signSolanaTransaction(base64Tx);
}

/**
 * Place a keeper limit order. Two round trips and one wallet signature:
 * create (unsigned tx) → sign in the wallet → submit (broadcast via Jupiter).
 * @returns {Promise<{ok:true, orderKey:string, signature:string|null, feeBps:number|null, explorerUrl:string|null} | {ok:false, error:string}>}
 */
const SUBMISSION_KEY = 'fbt.solanaKeeper.submissions.v1';
const submitting = new Set();
export function loadSolanaKeeperSubmissions(storage = globalThis.localStorage) {
  try { const rows = JSON.parse(storage.getItem(SUBMISSION_KEY) || '{}'); return rows && typeof rows === 'object' && !Array.isArray(rows) ? rows : {}; }
  catch { throw new Error('SUBMISSION_JOURNAL_UNAVAILABLE'); }
}
const signatureOf = (body) => /^[1-9A-HJ-NP-Za-km-z]{64,100}$/.test(body?.signature || '') ? body.signature : null;
export function keeperExecuteSucceeded(body) {
  return body?.status === 'Success' && (body.code == null || Number(body.code) === 0) && !!signatureOf(body);
}
async function keeperSubmission({ key, build, wallet, orderKey, onSubmitted, storage = globalThis.localStorage }) {
  if (submitting.has(key)) return { ok: false, error: 'SUBMISSION_UNKNOWN', orderKey };
  submitting.add(key);
  let reference = { orderKey, wallet };
  let phase = 'build';
  const save = (row) => {
    const rows = loadSolanaKeeperSubmissions(storage);
    rows[key] = row;
    storage.setItem(SUBMISSION_KEY, JSON.stringify(rows));
  };
  try {
    const prior = loadSolanaKeeperSubmissions(storage)[key];
    const settled = !orderKey && prior?.orderKey && (await import('./orders.js')).loadOrders().some((o) => o.keeper?.provider === 'jupiter' && o.keeper.orderKey === prior.orderKey && o.keeper.maker === wallet && ['fulfilled', 'cancelled', 'expired'].includes(o.keeper.state));
    if (prior && !settled && ['submitting', 'submitted'].includes(prior.state)) {
      return { ...prior, ok: prior.state === 'submitted', error: prior.state === 'submitting' ? 'SUBMISSION_UNKNOWN' : undefined, submittedUnknown: prior.state === 'submitting' };
    }
    const built = await build();
    if (!built.ok || !built.body?.transaction || !built.body?.requestId || !(orderKey || built.body.order)) return { ok: false, error: 'CREATE_FAILED' };
    reference = { wallet, orderKey: orderKey || built.body.order, requestId: built.body.requestId, feeBps: built.body.feeBps ?? null };
    // A public reference must be writable before we open the wallet.
    save({ ...reference, state: 'prepared' });
    phase = 'sign';
    const signed = await signWithWallet(built.body.transaction);
    save({ ...reference, state: 'submitting' });
    // Caller may durably register the unresolved order before the POST.
    onSubmitted?.({ ...reference, submittedUnknown: true });
    phase = 'submit';
    const sent = await keeperFetch('/solana/orders/submit', {
      method: 'POST', body: JSON.stringify({ signedTransaction: signed, requestId: reference.requestId })
    });
    if (sent.body?.status === 'Failed') {
      save({ ...reference, state: 'failed' });
      return { ...reference, ok: false, error: 'SUBMIT_FAILED' };
    }
    if (!sent.ok || !keeperExecuteSucceeded(sent.body)) return { ...reference, ok: false, error: 'SUBMISSION_UNKNOWN', submittedUnknown: true };
    const signature = signatureOf(sent.body);
    const result = { ...reference, ok: true, signature, explorerUrl: solscanTxUrl(signature) };
    save({ ...result, state: 'submitted' });
    return result;
  } catch (err) {
    if (phase === 'submit') return { ...reference, ok: false, error: 'SUBMISSION_UNKNOWN', submittedUnknown: true };
    return { ...reference, ok: false, error: phase === 'sign' ? (/reject|denied|cancel/i.test(String(err?.message)) ? 'REJECTED' : 'SIGN_FAILED') : 'CREATE_FAILED' };
  } finally { submitting.delete(key); }
}
export async function createSolanaKeeperOrder({ wallet, inputMint, outputMint, inputDecimals, outputDecimals, amountIn, minOut, expiredAt = null, storage, onSubmitted }) {
  const amounts = solanaKeeperAmounts({ amountIn, inputDecimals, outputDecimals, minOut });
  if (amounts.error) return { ok: false, error: amounts.error };
  const key = JSON.stringify(['create', wallet, inputMint, outputMint, amounts]);
  const run = () => keeperSubmission({ key, wallet, storage, onSubmitted, build: () => keeperFetch('/solana/orders/create', {
    method: 'POST', body: JSON.stringify({ maker: wallet, inputMint, outputMint, ...amounts, expiredAt })
  }) });
  const locks = globalThis.navigator?.locks;
  return locks?.request ? locks.request(`keeper:${key}`, { ifAvailable: true }, (lock) => lock ? run() : { ok: false, error: 'SUBMISSION_UNKNOWN' }) : run();
}
/** A cancellation POST is only submission, never proof of cancellation. */
export async function cancelSolanaKeeperOrder({ wallet, orderKey, storage }) {
  const key = JSON.stringify(['cancel', wallet, orderKey]);
  const run = () => keeperSubmission({ key, wallet, orderKey, storage,
    build: () => keeperFetch('/solana/orders/cancel', { method: 'POST', body: JSON.stringify({ maker: wallet, order: orderKey }) }) });
  const locks = globalThis.navigator?.locks;
  return locks?.request ? locks.request(`keeper:${key}`, { ifAvailable: true }, (lock) => lock ? run() : { ok: false, error: 'SUBMISSION_UNKNOWN', orderKey }) : run();
}

/** The wallet's active keeper orders, as the network reports them. */
export async function fetchOpenSolanaKeeperOrders(wallet, { signal } = {}) {
  if (!wallet) return { ok: true, orders: [] };
  const r = await keeperFetch(`/solana/orders/open?wallet=${encodeURIComponent(wallet)}`, { signal });
  if (!r.ok) return { ok: false, error: r.body?.error || 'UNAVAILABLE', orders: [] };
  return { ok: true, orders: Array.isArray(r.body?.orders) ? r.body.orders : [] };
}
