/** Read-only LI.FI fee and chain policy. No network or wallet execution imports. */
import { FAMILY, isKnownPayoutAddress } from './payout.js';

/** How long we will wait for a LI.FI quote. Primary-grade on purpose: on the
 *  OpenOcean-only chains this may be the only source that answers. */
export const LIFI_TIMEOUT_MS = 15000;

/**
 * Chains where LI.FI is offered as a source.
 *
 * The five 2026-09 networks the user reported broken. On 5000/534352/324 it
 * is the primary (OpenOcean is unreachable upstream); on 143/4663 it is the
 * second opinion behind KyberSwap. The original seven chains keep their
 * existing Kyber + OpenOcean + Velora stack untouched — expanding this set
 * is a one-line change once a chain is live-probed with the fee echo.
 */
const LIFI_SWAP_CHAINS = new Set([56, 1, 137, 42161, 10, 8453, 43114, 59144, 146, 5000, 80094, 130, 143, 534352, 324, 4663]);

export const lifiSupports = (chainId) => LIFI_SWAP_CHAINS.has(Number(chainId));

/**
 * LI.FI's integrator ids — mirrored from server/lifi.js (attached server-side).
 *
 * ─── WHY A LIST AND NOT ONE STRING ─────────────────────────────────────────
 * LI.FI pays the integrator fee only for a VERIFIED integrator, and a verified
 * id is whatever the portal registered — the string is normalised on
 * registration (`fbt-swap` → `fbtswap` in the portal's own record, see
 * docs/LIFI-SETUP-FA.md §2, and the live lookup pinned in test/units.mjs). The server therefore sends whichever id of ours
 * LI.FI actually honours, and caches the winner. The client cannot know which
 * one that was, so it accepts the whole set: every id here is OURS, and the
 * proof that matters — the amount and the receiving wallet — is checked
 * against the signed fee split regardless of the label it travelled under.
 *
 * The first entry is the code default; the server may pick another.
 */
export const LIFI_INTEGRATOR_CANDIDATES = ['fbtswap', 'fbt-swap'];

/** The default id, kept exported for callers that only need one. */
export const LIFI_INTEGRATOR = LIFI_INTEGRATOR_CANDIDATES[0];

/**
 * Normalise an integrator id the way LI.FI's portal does: lower case, only
 * `[a-z0-9_-]`, at most 23 characters. Returns '' for anything unusable.
 */
export function normalizeIntegratorId(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 23);
}

/** Every integrator id that is ours, normalised and de-duplicated. */
export function integratorCandidates() {
  const out = [];
  for (const raw of LIFI_INTEGRATOR_CANDIDATES) {
    const id = normalizeIntegratorId(raw);
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/** True when `name` is one of our integrator ids (case-insensitive). */
export function isOurIntegratorName(name) {
  const id = normalizeIntegratorId(name);
  return Boolean(id) && integratorCandidates().includes(id);
}

const isAddr = (a) => typeof a === 'string' && /^0x[a-fA-F0-9]{40}$/.test(a);

/**
 * ─── READING A FEE AMOUNT WITHOUT TRUSTING ITS SHAPE ────────────────────────
 * LI.FI echoes fee amounts as integer base-unit strings in the common case —
 * but "common" is not "only": the same value can arrive as a decimal string
 * ("86419.2"), as a JSON number, or in the decimal.js-shaped `{ c: [...] }`
 * form the `includedSteps` payload already uses (see the fixtures in
 * test/fivechain-swap-probe.mjs). `BigInt(String(v))` throws on every one of
 * those except the integer string, and an uncaught throw here is exactly as
 * fatal as a rejection: the quote dies and the screen says «قیمت دریافت نشد».
 *
 * So: parse defensively, floor toward zero, and return null when the value
 * cannot be read at all — null is handled as a fee that is not proven, never
 * as an exception.
 */
export function parseFeeUnits(v) {
  if (v == null) return null;
  if (typeof v === 'bigint') return v < 0n ? null : v;
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 0) return null;
    return BigInt(Math.floor(v));
  }
  if (typeof v === 'object') {
    /* decimal.js-style { c: ['7000000000000'] } — the coefficient carries the
       whole magnitude when there is a single chunk. Anything more exotic is
       unreadable, and unreadable is "not proven". */
    const c = v.c;
    if (Array.isArray(c) && c.length === 1) return parseFeeUnits(c[0]);
    return null;
  }
  const s = String(v).trim();
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [intPart] = s.split('.');
  /* Floor: 86419.2 base units is 86419 units — never round a fee upward in
     our own favour before checking it against what was asked. */
  return BigInt(intPart);
}

/**
 * ─── THE FEE EVIDENCE GATE ──────────────────────────────────────────────────
 * Same discipline as KyberSwap's extraFee check and OpenOcean's decode check:
 * the fee that gets enforced on-chain is whatever LI.FI signs into the
 * calldata, so we verify the SIGNED SPLIT — the recipients LI.FI put in
 * `estimate.feeCosts[].feeSplit` — and we verify the wallet that split pays.
 * A quote that does not prove our cut goes to our wallet is rejected before it
 * can ever reach a signer.
 *
 * ─── WHERE THE PROOF ACTUALLY LIVES (2026-10-22, the total-outage bug) ──────
 * The gate used to require two TOP-LEVEL fields on the quote body:
 *
 *     body.integrator === <our id>       and   body.fee === feeBps / 10000
 *
 * `fee` is a REQUEST parameter only. LI.FI's own response types — the
 * published `@lifi/types` package, `StepBase`/`LiFiStep` — carry `integrator`
 * (optional), `intermediary`, `referrer`, `action`, `estimate`,
 * `includedSteps`, `transactionRequest` … and NO `fee` field at all. So
 * `Number(body.fee ?? 0)` was always 0, `|0 − 0.007| > 1e-9` was always true,
 * and EVERY LI.FI quote was thrown away as FEE_NOT_APPLIED.
 *
 * That is exactly the reported shape of the outage: zkSync Era (LI.FI is the
 * only fee-carrying executor) showed «مشکلی پیش آمده» for every pair, Scroll
 * almost always, Monad/Robinhood whenever KyberSwap's slug was unavailable —
 * and it survived the earlier rounding/wallet patches because the gate died
 * one line before reaching them.
 *
 * The same audit found the wallet check reading a field that does not exist
 * either: `includedSteps[].action.integratorFees` is absent from the response
 * types. The modern proof is `feeSplit.recipients[].walletAddress` — the
 * source-chain address each recipient is paid at. The legacy shape is still
 * accepted (older/proxied bodies, and the synthetic bodies built at signing
 * time), but it is no longer the ONLY way to prove the wallet.
 *
 * ─── THE ROUNDING BAND, AND WHY EXACT EQUALITY WAS A BUG ────────────────────
 * LI.FI computes the share as a fraction of fromAmount and rounds it DOWN to a
 * whole base unit (their fee-forwarder docs: "each amount rounds down"). The
 * old gate demanded `share * 10000 === fromAmount * feeBps` — an exact
 * product — so EVERY quote whose input amount did not divide cleanly was
 * rejected as FEE_NOT_APPLIED: a MAX-balance swap (18-decimal dust), a
 * 6-decimal stable typed past the third decimal, anything. The band is ±1 base
 * unit around floor(fromAmount × feeBps / 10000): floor is LI.FI's documented
 * rounding, +1 covers a half-up implementation, −1 covers a double
 * truncation. Anything wider is not rounding — a half share is still refused.
 *
 * @returns {{ ok: boolean, code: string|null, totalFeeWei: bigint, shareWei: bigint }}
 */
export function verifyLifiFee({ body, feeBps = 0, feeReceiver = null, integratorId = null }) {
  const ids = new Set(integratorCandidates());
  if (integratorId) ids.add(normalizeIntegratorId(integratorId));

  let fromWei = 0n;
  try {
    fromWei = BigInt(body?.action?.fromAmount ?? 0);
  } catch {
    fromWei = 0n;
  }
  if (fromWei <= 0n) {
    return { ok: false, code: 'FEE_NOT_APPLIED', totalFeeWei: 0n, shareWei: 0n };
  }

  /*
   * ─── THE IDENTITY ECHO IS ADVISORY, THE NUMBERS ARE NOT ─────────────────
   * `integrator` is optional in the response. When it IS present it must name
   * one of OUR registered ids: a quote attributed to somebody else's
   * integrator is somebody else's fee. When it is absent the split below still
   * proves everything that matters.
   *
   * `fee` (when present, on older bodies) must agree with the requested rate.
   * A present-but-unreadable value is ignored rather than fatal: it is a label,
   * not the payment.
   */
  if (body?.integrator != null && String(body.integrator) !== '') {
    if (!ids.has(normalizeIntegratorId(body.integrator))) {
      return { ok: false, code: 'FEE_NOT_APPLIED', totalFeeWei: 0n, shareWei: 0n };
    }
  }
  if (body?.fee != null) {
    const echoedRate = Number(body.fee);
    if (Number.isFinite(echoedRate) && Math.abs(echoedRate - feeBps / 10000) > 1e-9) {
      return { ok: false, code: 'FEE_NOT_APPLIED', totalFeeWei: 0n, shareWei: 0n };
    }
  }

  /* Every fee cost is inspected, not just the first with a split: a route can
     carry LI.FI's own fee, distributions and the integrator cut in separate
     entries, and the integrator entry is not guaranteed to come first. */
  const feeCosts = Array.isArray(body?.estimate?.feeCosts) ? body.estimate.feeCosts : [];
  let split = null;
  let ours = null;
  for (const fc of feeCosts) {
    const recipients = Array.isArray(fc?.feeSplit?.recipients) ? fc.feeSplit.recipients : [];
    const hit = recipients.find((r) => ids.has(normalizeIntegratorId(r?.name)));
    if (hit) {
      split = fc.feeSplit;
      ours = hit;
      break;
    }
  }
  if (!ours) {
    return { ok: false, code: 'FEE_NOT_APPLIED', totalFeeWei: 0n, shareWei: 0n };
  }

  const shareWei = parseFeeUnits(ours.fee);
  if (shareWei == null || shareWei < 1n) {
    return { ok: false, code: 'FEE_NOT_APPLIED', totalFeeWei: 0n, shareWei: 0n };
  }
  const expected = (fromWei * BigInt(Math.round(Number(feeBps) || 0))) / 10000n; // floor
  const withinRounding =
    shareWei === expected || shareWei + 1n === expected || shareWei === expected + 1n;
  if (!withinRounding) {
    return { ok: false, code: 'FEE_NOT_APPLIED', totalFeeWei: 0n, shareWei: 0n };
  }
  if (!isAddr(feeReceiver)) {
    return { ok: false, code: 'FEE_RECIPIENT_MISMATCH', totalFeeWei: 0n, shareWei: 0n };
  }

  /*
   * ─── WHERE THE FEE IS PAID — READ FROM EVERY SHAPE LI.FI USES ────────────
   *  1. `feeSplit.recipients[].walletAddress` — the modern, source-chain
   *     recipient address (see FeeRecipient in @lifi/types). This is the
   *     authoritative one: it is the address the router pays.
   *  2. `includedSteps[].action.integratorFees.recipients[].config.defaultWallet`
   *     — the older integrator-fee payload; still accepted, and it is the
   *     shape the signing-time re-verification builds.
   *  3. `includedSteps[].integrator`/`body.integrator` — identity only, never
   *     an address.
   *
   * ─── THE WALLET MUST BE OURS, NOT NECESSARILY THE ONE THIS BUILD NAMED ───
   * The fee wallet is attached SERVER-side from `LIFI_SWAP_FEE_RECIPIENT`
   * (server/lifi.js) — a variable this bundle cannot read. The client used to
   * demand it equal `feeRecipientFor(chainId)`, which is `VITE_FEE_RECIPIENT`
   * when that build variable exists. The website and the APK are built by two
   * pipelines with two variable sets, so the moment those two names diverged,
   * EVERY LI.FI quote failed here with FEE_RECIPIENT_MISMATCH. The security
   * property is unchanged: the wallet still has to be echoed by LI.FI's own
   * signed split AND be one of the operator's own addresses
   * (lib/payout.js#knownPayoutAddresses).
   */
  const steps = Array.isArray(body?.includedSteps) ? body.includedSteps : [];
  const wallets = [];
  if (isAddr(ours.walletAddress)) {
    /*
     * The signed split names the payout address, so it is the ONLY address we
     * accept for this quote. Letting a legacy row add a second candidate would
     * mean a body that pays a stranger could still pass on the strength of a
     * field that is not what the router reads.
     */
    wallets.push(ours.walletAddress);
  }
  for (const s of isAddr(ours.walletAddress) ? [] : steps) {
    for (const r of s?.action?.integratorFees?.recipients ?? []) {
      /* Scoped to OUR name on purpose: accepting any wallet in this array
         would let a body that pays a stranger pass as long as one of the
         entries happened to name an address of ours. */
      if (!ids.has(normalizeIntegratorId(r?.name))) continue;
      if (isAddr(r?.config?.defaultWallet)) wallets.push(r.config.defaultWallet);
      if (isAddr(r?.walletAddress)) wallets.push(r.walletAddress);
    }
  }
  const walletOk = wallets.some(
    (w) =>
      w.toLowerCase() === feeReceiver.toLowerCase() ||
      isKnownPayoutAddress(w, FAMILY.EVM)
  );
  if (!walletOk) {
    return { ok: false, code: 'FEE_RECIPIENT_MISMATCH', totalFeeWei: 0n, shareWei: 0n };
  }

  const lifiFeeWei = parseFeeUnits(split?.lifiFee) ?? 0n;
  return { ok: true, code: null, totalFeeWei: lifiFeeWei + shareWei, shareWei };
}

