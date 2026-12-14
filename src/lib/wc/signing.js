/**
 * THE SIGNING BOUNDARY
 * ---------------------------------------------------------------------------
 * Every request that asks a remote wallet to DO something — send a
 * transaction, sign a message, sign typed data — crosses this file first.
 *
 * ─── THE REPORT IT ANSWERS ─────────────────────────────────────────────────
 * «برای امضای کردن که دوباره وارد کیف پول متصل میشود گاهی ارور نتورک ضعیفه یا
 * اتصالی وجود ندارد میده و نمیاره مثلا… خاستیم سپرده گذاری کنیم وارد تراست والت
 * شد اما هیج صفحه امضایی نیامد فقط زد ضعیفه نتورک»
 *
 * Two different failures arrive as the same sentence:
 *
 *   1. THE REQUEST WAS NEVER DELIVERABLE. A WalletConnect session is a
 *      contract: it names the methods the wallet agreed to answer and the
 *      `<namespace>:<chainId>:<address>` accounts it agreed to answer them for.
 *      A deposit on Base against a session whose accounts only cover
 *      `eip155:56` is not a request the wallet can show — it is a request the
 *      wallet DROPS. The dApp waits, the user waits, and the eventual failure
 *      is reported as «شبکه در دسترس نیست»: a diagnosis about the internet, for
 *      a problem that is entirely ours.
 *   2. THE REQUEST WAS PUBLISHED TO A SOCKET NOBODY WAS LISTENING ON. A phone
 *      that slept, a tab Chrome frozen and thawed, a relay that dropped while
 *      the user was reading: the relay socket is closed, `request()` is
 *      published into it, and it resolves never.
 *
 * Both end the same way today — a bound fires or a socket errors, and the
 * caller classifies the failure as the network. So:
 *
 *   • PREFLIGHT: before a signing request leaves the page, the session is
 *     asked whether it can answer it (method, chain, account) and whether the
 *     relay socket is open. A refusal carries a MACHINE CODE and, where one
 *     exists, the fix (`switch` the chain, `reopen` the socket) — tried once,
 *     automatically, before the user is told anything.
 *   • A BOUND THAT MEASURES THE USER, NOT THE NETWORK: the clock pauses while
 *     this document is hidden, because a signature is a human wait.
 *   • AN HONEST CLASSIFICATION: «the wallet did not answer» and «this session
 *     does not cover that network» are two different sentences, and neither is
 *     «your internet is weak».
 *
 * ─── WHY IT IS AN EIP-1193 WRAPPER ─────────────────────────────────────────
 * Every transport in this app is adapted into one EIP-1193 object before
 * ethers ever sees it (see `attachExternal` in context/WalletContext.jsx).
 * Wrapping THAT object covers the farm panels, the send sheet, the insurance
 * flow, Intent AI's execution path and whatever is added next — one boundary,
 * installed once, instead of a guard remembered per call site.
 */

import { TIMEOUT } from './config.js';
import { parseChainId } from './chain.js';
import { pauseBound } from './timing.js';
import { verifyRelayLive } from './requestHandoff.js';

/** Methods that ask the wallet to produce a signature (i.e. to prompt). */
export const SIGN_METHODS = Object.freeze([
  'eth_sendTransaction',
  'eth_signTransaction',
  'eth_sign',
  'eth_signTypedData',
  'eth_signTypedData_v3',
  'eth_signTypedData_v4',
  'personal_sign',
  'wallet_sendCalls'
]);

export const isSigningMethod = (method) =>
  SIGN_METHODS.includes(String(method ?? '').trim());

/** The chain-switch request the `switch` fix sends. */
export const SWITCH_METHOD = 'wallet_switchEthereumChain';

/**
 * Machine codes a caller can act on.
 *
 * Every one of them is a fact about the SESSION or about the WAIT — never a
 * guess about the user's connection. That is the whole point of this file.
 */
export const SIGN_ERRORS = Object.freeze({
  SESSION_GONE: 'WALLET_SESSION_GONE',
  RELAY_DOWN: 'WALLET_RELAY_DOWN',
  METHOD_UNAPPROVED: 'WALLET_METHOD_UNAPPROVED',
  CHAIN_UNAPPROVED: 'WALLET_CHAIN_UNAPPROVED',
  CHAIN_NOT_APPROVED: 'WALLET_CHAIN_NOT_APPROVED',
  NO_RESPONSE: 'WALLET_NO_RESPONSE',
  NO_ACCOUNT: 'WALLET_NO_ACCOUNT',
  /** Legacy code: retained for older providers/callers, never inferred from
   * focus or visibility. Returning from a wallet is not proof of cancellation. */
  RETURNED_UNSIGNED: 'WALLET_RETURNED_UNSIGNED'
});

/**
 * Flatten one WalletConnect session into the three sets a request must be
 * measured against.
 *
 * `namespaces` is the shape the SDK settled with the wallet:
 * `session.namespaces.eip155 = { chains: ['eip155:56'], methods: [...],
 * accounts: ['eip155:56:0xabc…'] }`. Only settled namespaces count;
 * required/optional proposal namespaces never grant permission.
 *
 * Unreadable namespace data remains unknown. An explicit settled methods
 * array (even empty) is authoritative, not a reason to grant every method.
 */
export function sessionCoverage(session, chainId = null) {
  const result = { methods: new Set(), chains: new Set(), accounts: new Set(), byChain: new Set(), methodsKnown: false };
  const requested = chainId == null ? null : `eip155:${Number(chainId)}`;
  // Only SETTLED namespaces grant permission. Proposal optional/required
  // namespaces describe what we asked for, not what the wallet approved.
  for (const [key, ns] of Object.entries(session?.namespaces ?? {})) {
    if (!/^eip155(?::[1-9]\d*)?$/.test(key) || !ns || typeof ns !== 'object') continue;
    const nsChains = new Set(Array.isArray(ns.chains) ? ns.chains : []);
    if (key !== 'eip155') nsChains.add(key);
    const accounts = Array.isArray(ns.accounts) ? ns.accounts : [];
    for (const value of accounts) {
      const text = String(value).toLowerCase();
      if (!/^eip155:[1-9]\d*:0x[0-9a-f]{40}$/.test(text)) continue;
      result.accounts.add(text);
      const [, chain] = text.split(':');
      result.byChain.add(chain);
      nsChains.add(`eip155:${chain}`);
    }
    for (const value of nsChains) result.chains.add(String(value).toLowerCase());
    // Methods in a chain-specific namespace do not authorize another chain.
    if (!requested || nsChains.size === 0 || nsChains.has(requested)) {
      if (Array.isArray(ns.methods)) result.methodsKnown = true;
      for (const method of Array.isArray(ns.methods) ? ns.methods : []) result.methods.add(String(method));
    }
  }
  return result;
}

/** `eip155:8453:0xabc…` — the CAIP-10 account a request is aimed at. */
export function caipAccount(chainId, address) {
  const cid = Number(chainId);
  const acct = String(address ?? '').trim().toLowerCase();
  if (!Number.isFinite(cid) || cid <= 0 || !acct) return '';
  return `eip155:${cid}:${acct}`;
}

/**
 * Can this session answer this request?
 *
 * @returns {{ok:true} | {ok:false, code:string, fix?:'switch'|'reopen', detail?:object}}
 *
 * Fails OPEN on anything it cannot read: a guard that refuses a signature
 * because it could not parse a namespace is a worse bug than the one it was
 * written to catch.
 */
export function preflightSignRequest({
  session = null,
  method = '',
  chainId = null,
  address = null,
  relayConnected = null
} = {}) {
  if (!session) return { ok: false, code: SIGN_ERRORS.SESSION_GONE };
  if (!address) return { ok: false, code: SIGN_ERRORS.NO_ACCOUNT };

  /* The socket first: a request published into a closed relay is a request
     nobody receives, and every symptom that follows («هیچ صفحه امضایی نیامد»)
     is downstream of it. */
  if (relayConnected === false) {
    return { ok: false, code: SIGN_ERRORS.RELAY_DOWN, fix: 'reopen' };
  }

  const coverage = sessionCoverage(session, chainId);

  if (coverage.methodsKnown && !coverage.methods.has(String(method))) {
    return {
      ok: false,
      code: SIGN_ERRORS.METHOD_UNAPPROVED,
      detail: { method, allowed: [...coverage.methods].slice(0, 12) }
    };
  }

  const cid = Number(chainId);
  if (Number.isFinite(cid) && cid > 0) {
    const inChains = coverage.chains.has(`eip155:${cid}`);
    /* An EMPTY account list is «unknown», and unknown fails open: a guard that
       refuses a signature because it could not read a namespace is a worse bug
       than the one it was written to catch. */
    if (coverage.chains.size > 0 && !inChains) {
      return { ok: false, code: SIGN_ERRORS.CHAIN_NOT_APPROVED, detail: { chainId: cid, approved: false } };
    }
    const accountCovered =
      coverage.accounts.size === 0 || coverage.accounts.has(caipAccount(cid, address));
    if (!accountCovered) {
      return {
        ok: false,
        /* The chain is approved but the session's account for it is not the
           one we are about to send from — asking the wallet to switch is the
           fix, and it is a fix the wallet can perform without a new pairing. */
        code: inChains ? SIGN_ERRORS.CHAIN_UNAPPROVED : SIGN_ERRORS.CHAIN_NOT_APPROVED,
        fix: inChains ? 'switch' : undefined,
        detail: { chainId: cid, approved: inChains }
      };
    }
  }

  return { ok: true };
}

/** Validate explicit signing payload identity without rewriting any calldata,
 * amount, recipient or signature data. The wallet still performs validation.
 */
export function preflightRequestParams(args, chainId, address) {
  const method = args?.method;
  const params = args?.params ?? [];
  const active = String(address ?? '').split(':').pop().toLowerCase();
  const mismatchAccount = (value) => value != null && String(value).toLowerCase() !== active;
  const mismatchChain = (value) => value != null && parseChainId(value) !== parseChainId(chainId);
  let account;
  let requestedChain;
  if (method === 'eth_sendTransaction' || method === 'eth_signTransaction' || method === 'wallet_sendCalls') {
    account = params[0]?.from;
    requestedChain = params[0]?.chainId;
  } else if (method === 'personal_sign') {
    account = params[1];
  } else if (method === 'eth_sign' || /^eth_signTypedData/.test(method)) {
    account = params[0];
    if (/^eth_signTypedData/.test(method)) {
      let data = params[1];
      if (typeof data === 'string') {
        try { data = JSON.parse(data); } catch { /* let the wallet reject malformed data */ }
      }
      requestedChain = data?.domain?.chainId;
    }
  }
  if (mismatchAccount(account)) return { ok: false, code: SIGN_ERRORS.NO_ACCOUNT, detail: { reason: 'payload_account_mismatch' } };
  if (mismatchChain(requestedChain)) return { ok: false, code: SIGN_ERRORS.CHAIN_NOT_APPROVED, detail: { reason: 'payload_chain_mismatch' } };
  return { ok: true };
}

/**
 * Classify a rejected signing request.
 *
 * `null` means «leave the original error alone» — a user rejection is the
 * caller's business (every panel handles 4001 itself), and an unknown error is
 * more useful as itself than as a guess.
 */
export function classifySignError(error) {
  const msg = String(error?.message ?? '').trim();
  if (!msg) return null;
  if (error?.code === 4001 || /user rejected|user denied|rejected by user|request rejected/i.test(msg)) {
    return null;
  }
  if (msg === SIGN_ERRORS.RETURNED_UNSIGNED) return SIGN_ERRORS.RETURNED_UNSIGNED;
  if (
    msg === SIGN_ERRORS.NO_RESPONSE ||
    /no matching key|session topic doesn't exist|session not found|no session/i.test(msg) ||
    /expired/i.test(msg)
  ) {
    return /expired|no matching key|session topic|session not found|no session/i.test(msg)
      ? SIGN_ERRORS.SESSION_GONE
      : SIGN_ERRORS.NO_RESPONSE;
  }
  if (/websocket|socket stalled|socket error|relay|failed to publish|network/i.test(msg)) {
    return SIGN_ERRORS.RELAY_DOWN;
  }
  if (/unauthorized method|method not found|method not supported/i.test(msg)) {
    return SIGN_ERRORS.METHOD_UNAPPROVED;
  }
  if (/chain|unsupported chain|does not have/i.test(msg)) {
    return SIGN_ERRORS.CHAIN_NOT_APPROVED;
  }
  return null;
}

/** An error carrying a machine code, so the UI can translate it. */
export function signError(code, detail) {
  const error = new Error(code);
  error.code = code;
  error.signError = true;
  if (detail) error.detail = detail;
  return error;
}

/** The relayer behind a WalletConnect provider, or null. */
export function relayOf(eip) {
  return eip?.signer?.client?.core?.relayer ?? eip?.signer?.core?.relayer ?? null;
}

/** Is the relay socket open? `null` when there is no relay to ask. */
export function relayConnected(eip) {
  const relay = relayOf(eip);
  if (!relay) return null;
  if (relay.connected === true) return true;
  if (relay.connecting === true) return null;
  return false;
}

/**
 * Re-open a closed relay socket, bounded.
 *
 * The SDK's own `transportOpen()` is what `Relayer.init()` uses; calling it
 * again is the supported way back from a socket the phone closed while the tab
 * was frozen. Bounded, because a network that filters the relay will not
 * answer this either — and a permanent hang is the symptom we are fixing.
 */
export async function reopenRelay(eip, { withTimeout: race = null } = {}) {
  const relay = relayOf(eip);
  if (!relay || typeof relay.transportOpen !== 'function') return false;
  try {
    const pending = Promise.resolve(relay.transportOpen());
    if (typeof race === 'function') await race(pending);
    else await pending;
    return relay.connected === true;
  } catch {
    return false;
  }
}

/**
 * Pause the visible-time budget while the wallet has the screen. A return
 * only resumes that budget and asks the relay to recover the pending reply.
 *
 * NEVER infer an unsigned/cancelled request from a hide→show pair. Wallets
 * return after approval too, and relay recovery alone can take 3s + 9s before
 * the SDK delivers history. The former 12s return timer raced that recovery
 * and discarded valid dYdX signatures. Tab switches are not cancellations
 * either. Only the provider's response/rejection or the original bounded
 * wait can settle the request; lifecycle events never resend it.
 */
function watchHiddenPause(bound, doc, { onReturn = null, onResume: onResumeOnly = null, win = null } = {}) {
  if (!doc || typeof doc.addEventListener !== 'function') return () => {};
  let wentAway = false;
  let returned = false;
  const cameBack = () => {
    bound.resume();
    if (wentAway && !returned) {
      returned = true;
      try { onReturn?.(); } catch { /* a trace is not load-bearing */ }
    }
  };
  const onVisibility = () => {
    try {
      if (doc.visibilityState === 'hidden') {
        wentAway = true;
        returned = false;
        bound.pause();
      } else {
        cameBack();
      }
    } catch { /* a clock that cannot be paused is still a clock */ }
  };
  /*
   * THE APK'S OWN RETURN SIGNAL. Inside the Android WebView `visibilityState`
   * is not always updated when another activity (the wallet) covers us and
   * hands the screen back — MainActivity.onResume dispatches `fbt:app-resume`
   * for exactly that reason. It counts as a return only when we saw the hide;
   * either signal can recover an answer, but neither shortens the wait.
   */
  const onResume = () => {
    try {
      if (wentAway) cameBack();
      else {
        /* Some WebViews never report "hidden". Still check the socket and
           fetch the answer on the native resume signal. */
        try { onResumeOnly?.(); } catch { /* advisory */ }
      }
    } catch { /* same as above */ }
  };
  if (doc.visibilityState === 'hidden') onVisibility();
  doc.addEventListener('visibilitychange', onVisibility);
  const host = win ?? (typeof window !== 'undefined' ? window : null);
  if (host && typeof host.addEventListener === 'function') host.addEventListener('fbt:app-resume', onResume);
  return () => {
    doc.removeEventListener('visibilitychange', onVisibility);
    if (host && typeof host.removeEventListener === 'function') host.removeEventListener('fbt:app-resume', onResume);
  };
}

/**
 * Wrap one EIP-1193 provider so every signing request is preflighted and
 * bounded.
 *
 * Everything that is not a signature passes straight through: the guard is not
 * a policy engine, it is a seatbelt on the one class of request that can leave
 * the user staring at a wallet that never asks them anything.
 *
 * @param {object} eip
 * @param {object} [options]
 * @param {number} [options.timeoutMs]            visible budget for one signature
 * @param {number} [options.hardCapMs]            never wait past this, hidden or not
 * @param {(info:{method:string, chainId:number|null, address:string|null}) => void} [options.onSignatureRequest]
 *        Fired the moment a request is published — on mobile that is when the
 *        wallet app is brought back to the front, so the prompt is on screen
 *        when the user arrives.
 * @param {(name:string, detail:object) => void} [options.onTrace]
 * @param {boolean} [options.relayLiveness]  prove the relay socket with one
 *        real RPC before each request and on each return from the wallet
 *        (phones: the socket a backgrounded WebView keeps is often dead while
 *        still reporting `connected`). See requestHandoff.js.
 * @param {Document} [options.doc]
 * @param {Window} [options.win]
 */
export function guardEip1193(eip, options = {}) {
  if (!eip || typeof eip.request !== 'function') return eip;
  const {
    timeoutMs = TIMEOUT.signInWallet,
    hardCapMs = TIMEOUT.signHardCap,
    onSignatureRequest = null,
    onTrace = null,
    relayLiveness = false,
    doc = typeof document !== 'undefined' ? document : null,
    win = typeof window !== 'undefined' ? window : null
  } = options;

  /*
   * ─── THE SOCKET IS PROVED, NOT ASSUMED ─────────────────────────────────
   * `relayConnected()` reads a flag. Inside the Android app that flag stays
   * `true` on a socket the OS silently killed while the wallet had the screen
   * — the SDK has no browser-side ping — so the publish sat in a dead socket
   * for ~10s while the wallet, already opened with the requestId, showed
   * «connection not established». One real RPC (bounded) tells the truth,
   * restarts the transport when it is dead, and on the way back from the
   * wallet ALSO pulls the response the wallet may already have published.
   * Advisory: whatever it finds, the request goes out afterwards.
   */
  const proveRelay = async (why) => {
    if (!relayLiveness) return null;
    try {
      const res = await verifyRelayLive(relayOf(eip), { topics: [eip.session?.topic] });
      trace(res.live ? 'sign_relay_live' : res.ok ? 'sign_relay_restarted' : 'sign_relay_dead', {
        why,
        ms: res.ms,
        delivered: res.delivered,
        ...(res.error ? { error: res.error } : {})
      });
      return res;
    } catch (err) {
      trace('sign_relay_probe_failed', { why, error: String(err?.message ?? err).slice(0, 80) });
      return null;
    }
  };

  const trace = (name, detail) => {
    try {
      onTrace?.(name, detail);
    } catch { /* tracing is never load-bearing */ }
  };

  const chainIdOf = () => parseChainId(eip.chainId);

  const runPreflight = (method) => {
    const chainId = chainIdOf();
    const address = eip.accounts?.[0] ?? null;
    return {
      chainId,
      address,
      check: preflightSignRequest({
        session: eip.session,
        method,
        chainId,
        address,
        relayConnected: relayConnected(eip)
      })
    };
  };

  async function sign(method, args, rest) {
    let { chainId, address, check } = runPreflight(method);

    /* FIX 1 — a closed socket is re-opened before the user hears anything. */
    if (!check.ok && check.fix === 'reopen') {
      trace('sign_relay_reopen');
      const back = await reopenRelay(eip, {
        withTimeout: (pending) =>
          new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('RELAY_REOPEN_TIMEOUT')), TIMEOUT.signRelayReopen);
            Promise.resolve(pending).then(
              (v) => { clearTimeout(timer); resolve(v); },
              (e) => { clearTimeout(timer); reject(e); }
            );
          })
      });
      if (back) ({ chainId, address, check } = runPreflight(method));
      else trace('sign_relay_reopen_failed');
    }

    /* FIX 2 — a chain the session approves but has no account for is answered
       by asking the wallet to move to it, once. */
    if (!check.ok && check.fix === 'switch') {
      trace('sign_chain_switch', { chainId });
      let switched = false;
      try {
        await eip.request({
          method: SWITCH_METHOD,
          params: [{ chainId: `0x${Number(chainId).toString(16)}` }]
        });
        switched = true;
      } catch {
        trace('sign_chain_switch_failed');
      }
      if (switched) {
        /* The WALLET is the authority on which network it is on. Its own answer
           outranks a session record that has not been re-derived yet, so the
           request goes out — refusing it here would be refusing the user's
           deposit on the strength of a stale list. */
        check = { ok: true, via: 'switch' };
      } else {
        ({ chainId, address, check } = runPreflight(method));
      }
    }

    if (!check.ok) {
      trace('sign_refused', { code: check.code });
      throw signError(check.code, check.detail);
    }

    /* The request is about to be published: make sure the socket it goes
       out on is a socket, not a memory of one. */
    await proveRelay('pre_sign');
    // Relay recovery/switching can yield to account/network changes. Never
    // send a transaction built for yesterday's selection under today's one.
    const payloadCheck = preflightRequestParams(args, chainIdOf(), eip.accounts?.[0]);
    if (!payloadCheck.ok) throw signError(payloadCheck.code, payloadCheck.detail);

    const bound = pauseBound(timeoutMs, SIGN_ERRORS.NO_RESPONSE, {
      hardCapMs, hardCode: SIGN_ERRORS.NO_RESPONSE
    });
    const stopWatching = watchHiddenPause(bound, doc, {
      win,
      onReturn: () => {
        trace('sign_returned_waiting', { method });
        /* Back from the wallet: fetch what it answered, over a socket that
           may have died while we were away. A delivered response settles
           `pending` below. Keep that same request alive during recovery. */
        void proveRelay('returned');
      },
      onResume: () => { void proveRelay('resumed'); }
    });
    try {
      const pending = Promise.resolve(eip.request(args, ...rest));
      /* The request is on its way: this is the moment to bring the wallet app
         back to the front, not after the user has waited and come looking. */
      try {
        onSignatureRequest?.({ method, chainId, address });
      } catch { /* a nudge that fails must not cancel a request in flight */ }
      return await Promise.race([pending, bound.promise]);
    } catch (error) {
      const code = classifySignError(error);
      if (code) throw signError(code, { from: String(error?.message ?? '').slice(0, 160) });
      throw error;
    } finally {
      bound.stop();
      stopWatching();
    }
  }

  const guard = {
    request: (args, ...rest) => {
      const method = String(args?.method ?? '');
      if (!isSigningMethod(method)) return eip.request(args, ...rest);
      return sign(method, args, rest);
    }
  };

  /* Forward everything else — methods and read-only state alike — so the
     wrapper is indistinguishable from the provider it stands in front of. */
  const proto = Object.getPrototypeOf(eip);
  const names = new Set([
    ...Object.getOwnPropertyNames(proto ?? {}),
    ...Object.getOwnPropertyNames(eip)
  ]);
  for (const name of names) {
    if (name === 'constructor' || name in guard) continue;
    let descriptor = Object.getOwnPropertyDescriptor(eip, name);
    if (!descriptor && proto) descriptor = Object.getOwnPropertyDescriptor(proto, name);
    if (!descriptor) continue;
    try {
      if (typeof descriptor.value === 'function') {
        guard[name] = (...args) => eip[name](...args);
      } else {
        /*
         * EVERYTHING ELSE IS MIRRORED LIVE, NEVER COPIED.
         *
         * `chainId` and `accounts` are plain data properties on the SDK's
         * provider, and copying them would freeze them at wrap time — a
         * provider that keeps reporting the chain it had when it was attached
         * is how a wallet comes to sign on the wrong network. So the values are
         * read through, in both directions.
         */
        Object.defineProperty(guard, name, {
          get: () => eip[name],
          set: (value) => { eip[name] = value; },
          enumerable: true,
          configurable: true
        });
      }
    } catch { /* a property that cannot be mirrored does not matter here */ }
  }

  return guard;
}
