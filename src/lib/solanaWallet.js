/**
 * SOLANA WALLET CONNECTION
 * ---------------------------------------------------------------------------
 * Solana wallets inject a provider on `window` exactly like EVM wallets do,
 * but the interface is different enough that none of the WalletContext code
 * applies: there is no chainId, no eth_requestAccounts, and signing takes a
 * transaction object rather than a hex payload.
 *
 * This module is deliberately small and dependency-light at import time.
 * `@solana/web3.js` is 19 MB installed and is only needed to deserialise the
 * transaction Jupiter returns, so it is imported dynamically inside the signing
 * path. A user who never opens the Solana tab never downloads it — the same
 * reasoning that keeps eleven locale files out of the entry chunk.
 */


/* -------------------------------------------------------------------------- */
/* MOBILE: opening the dapp inside the wallet's own browser                    */
/* -------------------------------------------------------------------------- */

/**
 * True when we are inside the packaged Android app.
 *
 * Mirrors isNativeApp() in lib/notify.js rather than importing it, because
 * that module pulls in the whole push-notification surface for one boolean.
 */
const isNativeShell = () =>
  typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.());

/**
 * Can this environment ever have an injected Solana provider?
 *
 * ─── THE GAP THIS EXPOSES ───────────────────────────────────────────────────
 * Phantom and Solflare inject `window.solana` from a BROWSER EXTENSION. A
 * Capacitor WebView has no extensions, and neither does an ordinary mobile
 * browser — extensions do not exist on mobile at all. So inside our APK the
 * provider is permanently null and the Connect button was permanently
 * disabled, with a message telling the user to install a wallet they may
 * already have installed.
 *
 * That is the whole reason the EVM side uses WalletConnect on mobile. Solana
 * has no equivalent that works from a WebView:
 *
 *   • Mobile Wallet Adapter is Android-native (Kotlin) and is only wired up
 *     automatically in Chrome for Android. It is not available to a Capacitor
 *     WebView without a native plugin, and the only community Capacitor
 *     plugin for it is explicitly "not ready for production use".
 *   • Phantom's deeplink API can sign, but every call round-trips through the
 *     wallet app and back, which reloads the page and wipes React state — the
 *     library that wraps it warns about exactly this.
 *
 * The honest, working answer is the one Phantom itself recommends: send the
 * user into the wallet's own in-app browser, where the provider IS injected
 * and everything behaves like a desktop extension.
 */
export const canInjectSolana = () => {
  if (typeof window === 'undefined') return false;
  // The packaged app has no extensions, ever.
  if (isNativeShell()) return false;

  /*
   * REAL BUG this replaces: the check was `!isNativeShell()` alone, so any
   * MOBILE BROWSER reported true. Chrome on Android and Safari on iOS then got
   * the "install a wallet and open this page in its browser" message with no
   * button to actually do that — a dead end that told the user to perform a
   * step the UI was hiding from them. Reported as
   * «نه میشه وصل نه مرورگر داریم».
   *
   * Browser extensions do not exist on ANY mobile browser. The only place a
   * Solana provider can be injected on a phone is inside a wallet's own
   * in-app browser — and there the provider is already present, so
   * `solanaWalletAvailable()` is true and this branch is never reached.
   *
   * Therefore: if we are on a phone and there is no provider, the answer is
   * always "open this in the wallet app", never "install something".
   */
  const ua = String(window.navigator?.userAgent ?? '');
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  if (isMobile) return false;

  // Desktop: an extension is genuinely possible, so "install it" is correct.
  return true;
};

/* The pure URL layer, imported here so the browse link, the connect request
   and the native bridge's host table all read the same wallet table — the
   host correction in ./solana/deeplinkUri.js is worthless if a copy of it
   stays behind in this file. */
import { browseRequestUrl } from './solana/deeplinkUri.js';

/**
 * Build a Phantom "browse" deeplink that reopens a page inside Phantom.
 *
 *   https://phantom.com/ul/browse/<url>?ref=<url>
 *
 * Both parameters are required and both must be URL-encoded. Note these links
 * cannot be pasted into a browser address bar — they must be tapped or opened
 * by an app, which is why the UI renders it as a button.
 *
 * ─── phantom.com, NOT phantom.app (and why that one word matters) ───────────
 * The link only opens the wallet if the WALLET claims the host. Phantom's
 * Android App Links are declared on `phantom.com`
 * (`/.well-known/assetlinks.json` → `app.phantom`, three signing certs), and
 * its iOS Universal Links are too (`/.well-known/apple-app-site-association` →
 * `/ul/*`). `phantom.app` 404s that file and 301s to `phantom.com`, so a link
 * addressed there is redirected by a browser and, from an app or an
 * `intent://`, resolves to nothing at all. The old host is still accepted
 * wherever a link is validated, so nothing that already exists breaks.
 *
 * Implemented in ./solana/deeplinkUri.js so the browse link and the connect
 * request can never disagree about the host.
 */
export function phantomBrowseLink(url, ref = url) {
  if (ref !== url) {
    /* Kept for callers that pass a different referrer: the shape is the same,
       only `ref` differs. */
    if (typeof url !== 'string' || !/^https:\/\//.test(url)) return null;
    const encoded = encodeURIComponent(url);
    return `https://phantom.com/ul/browse/${encoded}?ref=${encodeURIComponent(ref)}`;
  }
  return browseRequestUrl('phantom', url);
}

/** The same idea for Solflare, which uses its own host. */
export function solflareBrowseLink(url) {
  return browseRequestUrl('solflare', url);
}

/** Backpack's documented browse universal link. */
export function backpackBrowseLink(url) {
  return browseRequestUrl('backpack', url);
}

// publicAppUrl moved to lib/nativeShell.js — it is needed by the referral
// invite too, and importing this module for it would pull in the Solana stack.
//
// The extension is explicit ('.js'), unlike the rest of the tree where Vite
// resolves extensionless specifiers: a bare './nativeShell' makes THIS module
// unloadable by plain Node, and every Node probe that imports the Solana stack
// (test/solana-*.mjs, and the wallet diagnostics probe) then fails on a
// resolution error rather than on anything it was written to check.
export { publicAppUrl } from './nativeShell.js';

/*
 * THE THIRD WAY A SOLANA WALLET CAN BE CONNECTED HERE.
 *
 * ─── WHAT WAS WRONG ─────────────────────────────────────────────────────────
 * On a phone this app offered two things and neither could connect:
 *
 *   • an injected provider — extensions do not exist on mobile, so there is
 *     nothing to inject unless the page is opened inside the wallet's own
 *     browser, and then the connection belongs to THAT browser, not to the
 *     app the user started from;
 *   • the «browse» link — the one the report is about. It asks the wallet to
 *     open our page, and on many builds the wallet simply opens on its home
 *     screen. Nothing anywhere asks the user to approve a connection to us.
 *
 * The missing piece was the connect REQUEST (`phantom.com/ul/v1/connect`),
 * which is the only wallet approval that can reach this app on a phone: the
 * wallet shows its own confirmation screen and hands the answer back here.
 * `./solana/deeplink.js` owns that flow; this module only has to know that a
 * deeplink session is a third source of an address, and route signing to it.
 */
import { clearDeeplinkSession, deeplinkSession, deeplinkSessionAddress } from './solana/deeplink.js';
import { convertTransactionVersion, detectTransactionVersion, payloadForWallet } from './solana/txVersion.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * ─── MOBILE WALLET ADAPTER: A ROUTE THAT DID NOT EXIST WHEN THIS WAS WRITTEN
 * ═══════════════════════════════════════════════════════════════════════════
 * Asked whether there are other ways to connect a Solana wallet. There is now
 * one more than when the comment above was written, and it is worth having.
 *
 * `@solana-mobile/wallet-standard-mobile` is the OFFICIAL Solana Mobile
 * package for web apps. It registers MWA as a Wallet Standard wallet, so
 * Chrome for Android can open Phantom, Solflare or Backpack over an Android
 * intent and get a signature back — no extension, no in-app browser detour.
 *
 * Checked before adding rather than assumed:
 *   • npm version 0.5.3, published 2026-07-30 — actively maintained, not the
 *     2022 hackathon plugin the note below correctly rejected.
 *   • Solana Mobile's own platform table: Android full, MOBILE WEB (Chrome for
 *     Android) SUPPORTED, iOS NOT SUPPORTED — "due to platform restrictions on
 *     inter-app communication".
 *
 * ─── WHAT THIS DOES AND DOES NOT FIX ────────────────────────────────────────
 * It fixes Chrome on Android, which previously had no path at all. It does
 * NOT fix iOS — Apple does not permit the inter-app channel MWA needs — and it
 * does not fix our own APK, because a Capacitor WebView is not Chrome and
 * cannot receive the intent result. Both of those keep the in-app-browser
 * deeplink, which remains the only thing that works there.
 *
 * ─── WHY REGISTRATION IS LAZY AND GUARDED ───────────────────────────────────
 * `registerMwa` must run in a browser and only once. It is imported
 * dynamically so the package is not in the initial bundle for the majority of
 * users who will never use it, and it is skipped entirely outside Android
 * Chrome so an iOS user cannot end up with a wallet option that opens nothing.
 * A failure here must never break the screen: Solana swapping still works
 * through an injected provider, so the catch is deliberately silent.
 */
let mwaRegistered = false;
/*
 * Wallet Standard's app registry must be listening BEFORE registerMwa emits
 * its registration event. Reading navigator.wallets was the deprecated API
 * and returned nothing with current MWA, so Android could connect in theory
 * but the app never discovered the registered wallet in practice.
 */
let walletStandardApi = null;
/* The account/address from an MWA session. Signing needs the full account. */
let mwaAddress = null;
let mwaAccount = null;

/** True only where MWA can actually complete a round trip. */
export function canUseMwa() {
  if (typeof window === 'undefined') return false;
  /* A Capacitor WebView is not Chrome; the intent result never comes back. */
  if (isNativeShell()) return false;
  const ua = String(window.navigator?.userAgent ?? '');
  if (!/Android/i.test(ua)) return false; // iOS cannot, desktop does not need it
  /* Firefox and other Android browsers are not covered by the official
     support statement, so they keep the deeplink rather than a maybe. */
  return /Chrome|CriOS/i.test(ua);
}

/**
 * A deeplink signing answer, turned into the code the UI can translate.
 *
 * The distinction that matters is `IN_WALLET`: on a route that had to navigate
 * this page to the wallet (iOS, and any Android browser without `intent://`)
 * the approval is still happening — the answer simply cannot arrive in a
 * document that is already gone. Reporting that as SIGN_FAILED told users their
 * signature had failed when it had not, which is the worst possible answer to
 * give someone standing in front of their wallet.
 *
 * @param {{ok?:boolean, code?:string|null}} res
 * @param {string} [fallback] the code this call site uses for "did not work"
 */
export function deeplinkSignError(res, fallback = 'SIGN_FAILED') {
  const code = String(res?.code ?? '');
  if (code === 'IN_WALLET') return 'IN_WALLET';
  if (code === 'REJECTED') return 'REJECTED';
  if (code === 'NO_SIGNATURE') return 'NO_SIGNATURE';
  if (code === 'NO_SESSION') return 'NO_WALLET';
  if (code === 'TIMEOUT') return 'TIMEOUT';
  if (code === 'OPEN_FAILED') return 'WALLET_NOT_FOUND';
  return fallback;
}

/** The bare origin of a public URL — what an identity check can be hung off. */
export function identityOrigin(appUrl) {
  const raw = String(
    appUrl
    || (typeof window !== 'undefined' ? window.location?.origin : '')
    || ''
  );
  try {
    return new URL(raw).origin;
  } catch {
    return raw.replace(/\/+$/, '');
  }
}

export async function registerMobileWalletAdapter(appUrl) {
  if (mwaRegistered || !canUseMwa()) return false;
  try {
    const [{ getWallets }, mod] = await Promise.all([
      import('@wallet-standard/app'),
      import('@solana-mobile/wallet-standard-mobile')
    ]);
    /* Initialise first so the registration event below cannot be missed. */
    walletStandardApi = getWallets();
    mod.registerMwa({
      appIdentity: {
        name: 'FBT Swap',
        /*
         * The ORIGIN, not a URL with a path.
         *
         * Phantom verifies an MWA dapp by fetching
         * `<origin>/.well-known/assetlinks.json` and matching our package name
         * and signing certificate against it (docs.phantom.com → «Domain and
         * transaction warnings»). A trailing slash made that request
         * `https://fbtswap.ir//.well-known/…`, and a verification that cannot
         * complete is rendered to the user as «this app's identity could not
         * be verified — it may be impersonating another app». The file itself
         * is generated by `npm run assetlinks` (it needs the release signing
         * fingerprint, so it cannot be invented here).
         */
        uri: identityOrigin(appUrl),
        icon: 'icon-192.png'
      },
      authorizationCache: mod.createDefaultAuthorizationCache(),
      /* Mainnet only. Offering devnet here would let somebody authorise a
         chain their real funds are not on and wonder where the balance went. */
      chains: ['solana:mainnet'],
      chainSelector: mod.createDefaultChainSelector(),
      onWalletNotFound: mod.createDefaultWalletNotFoundHandler()
    });
    mwaRegistered = true;
    return true;
  } catch {
    /* Silent by design — see the header. The injected path is unaffected. */
    return false;
  }
}

/**
 * Find an injected Solana provider.
 *
 * Phantom namespaces itself under `window.phantom.solana` and ALSO sets
 * `window.solana`, while Solflare and Backpack set only their own. Checking
 * the namespaced one first matters: some wallets set `window.solana` as a
 * compatibility shim and then refuse to sign, so preferring the explicit
 * namespace picks the provider that actually works.
 */
export function getSolanaProvider() {
  if (typeof window === 'undefined') return null;
  const w = window;
  return (
    w.phantom?.solana ??
    w.solflare ??
    w.backpack ??
    (w.solana?.isPhantom || w.solana?.isSolflare ? w.solana : null) ??
    w.solana ??
    null
  );
}

export const solanaWalletAvailable = () => Boolean(getSolanaProvider());

/**
 * Broadcast a lightweight connection change to every open screen.
 *
 * Solana state lives in `window.phantom.solana` etc. and is not part of React,
 * so screens that both need the address (the Wallet tab and the Solana swap)
 * subscribe to this event instead of duplicating the provider read in each one.
 * The detail only ever carries a public address — never a secret.
 */
function emitSolanaWalletChange(address) {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('solana:wallet-change', { detail: { address: address || null } }));
  } catch {
    /* An event bus must never break the wallet operation it is reporting. */
  }
  /*
   * ── AND THE UNIFIED STATE, ON THE SAME EDGE ────────────────────────────────
   *
   * `lib/walletState.js` is what Intent OS reads before it plans anything that
   * needs a signature, and it answers per channel. EVM had a notifier
   * (`WalletContext`), Solana had none — so a wallet connected from this module
   * changed nothing in the snapshot until something else happened to re-read it.
   * The dispatch above is the one point every Solana connection already passes
   * through (injected AND deeplink, which emits its own copy of this event), so
   * one import here covers both transports.
   *
   * Imported lazily on purpose: `walletState.js` reads this module back for the
   * Solana channel, and a static import would close that cycle at module load.
   */
  try {
    import('./walletState.js').then((mod) => mod.notifyWalletState('solana')).catch(() => {});
  } catch {
    /* Same rule as above: reporting a connection must never break it. */
  }
}

/** Human name for the connected wallet, for the UI. */
export function solanaWalletName() {
  const p = getSolanaProvider();
  if (!p) {
    /* A deeplink session knows exactly which wallet answered — the report
       that started this asked for that name on screen, not «Solana wallet». */
    const session = deeplinkSession();
    if (!session) return null;
    return { phantom: 'Phantom', solflare: 'Solflare', backpack: 'Backpack' }[session.walletId] ?? 'Solana wallet';
  }
  if (p.isPhantom) return 'Phantom';
  if (p.isSolflare) return 'Solflare';
  if (p.isBackpack) return 'Backpack';
  return 'Solana wallet';
}

/**
 * Connect and return the public key as a base58 string.
 *
 * Throws a stable error KEY rather than the wallet's own message, because
 * those differ per wallet and are not translatable. The caller maps the key to
 * localised copy.
 */
/**
 * Find a Wallet Standard wallet, which is how MWA presents itself.
 *
 * ─── WHY THIS IS SEPARATE FROM getSolanaProvider ────────────────────────────
 * An injected wallet sets a global object. A Wallet Standard wallet instead
 * REGISTERS itself and is discovered through `window.navigator.wallets`, so
 * `getSolanaProvider()` cannot see it no matter what it checks. After
 * `registerMwa` runs on Android Chrome the MWA wallet exists only here.
 *
 * The shapes also differ: Wallet Standard exposes numbered feature strings
 * (`standard:connect`) rather than a `.connect()` method, which is why the
 * caller below cannot simply treat one as the other.
 */
export function getStandardWallets() {
  if (typeof window === 'undefined') return [];
  try {
    const list = walletStandardApi?.get?.() ?? [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** The registered MWA wallet, if `registerMobileWalletAdapter` succeeded. */
export function getMwaWallet() {
  return getStandardWallets().find((w) =>
    /mobile wallet adapter/i.test(String(w?.name ?? ''))
    && w?.features?.['standard:connect']) ?? null;
}

/** The connected MWA account object (Wallet Standard), or null. Exposed so the
    Drift/Solana execution path can pass it to signAndSendTransaction features. */
export function mwaAccountInfo() {
  return mwaAccount ?? null;
}

/**
 * The address the MWA wallet is ALREADY authorized for, or null.
 *
 * ─── WHY THIS EXISTS ──────────────────────────────────────────────────────
 *   «با رفرش نباید بره» — and on Android Chrome, where nothing is injected,
 *   a refresh used to disconnect Solana completely.
 *
 * `mwaAddress` is a module variable, so it dies with the document. But MWA
 * installs a PERSISTENT authorization cache (see `registerMwa` below), which
 * means after a refresh the wallet is still authorized and still lists the
 * account in its `accounts` array — the grant survived, and only our own
 * bookkeeping was thrown away. So the answer is asked of the WALLET, which is
 * the thing that actually remembers.
 *
 * This also rehydrates `mwaAddress`/`mwaAccount`, so a signing path that needs
 * the full account object (`signAndSendSolana`) gets a working one after a
 * refresh too, instead of null.
 */
export function mwaWalletAccountAddress() {
  const mwa = getMwaWallet();
  if (!mwa) return null;
  const account = mwa.accounts?.[0] ?? null;
  const address = account?.address;
  if (!address) { mwaAddress = null; mwaAccount = null; return null; }
  /* Keep the module view in step with what the wallet says, so the two can
     never disagree about who is connected. */
  mwaAddress = address;
  mwaAccount = account;
  return address;
}

/**
 * The MWA wallet's own answer, or `undefined` when it has none to give.
 *
 * The three-way answer is the point. Returning `undefined` for «MWA is not
 * registered here» is what lets `solanaAddress()` tell two very different
 * situations apart:
 *
 *   • the wallet is registered and lists an account  → it is connected;
 *   • the wallet is registered and lists NONE         → the user revoked it in
 *     the wallet, and our own memory of it must be CLEARED rather than
 *     believed. Trusting `mwaAddress` here would show a connected wallet the
 *     user just removed from the other app — and an address to send to;
 *   • the wallet is not registered here at all       → we have no opinion, and
 *     whatever this document knows stands.
 */
function mwaAuthoritativeAddress() {
  const mwa = getMwaWallet();
  if (!mwa) return undefined;
  const account = mwa.accounts?.[0] ?? null;
  const address = account?.address ?? null;
  mwaAddress = address;
  mwaAccount = account;
  return address;
}

export async function connectSolana() {
  const provider = getSolanaProvider();

  /*
   * Prefer an injected provider when one exists — inside Phantom's own browser
   * that is the wallet the user deliberately opened us in, and routing them
   * back out through an intent would be a worse experience than the one they
   * chose. MWA is the fallback for Android Chrome, where nothing is injected.
   */
  if (!provider) {
    const mwa = getMwaWallet();
    if (mwa) {
      const res = await mwa.features['standard:connect'].connect();
      /*
       * Wallet Standard returns accounts as an ARRAY and the address is
       * already a base58 string — not a PublicKey with `.toString()` like the
       * injected path. Reusing that assumption here would produce
       * "[object Object]" as an address, which is the kind of bug that only
       * surfaces after somebody has sent funds.
       */
      const account = res?.accounts?.[0] ?? mwa.accounts?.[0];
      const address = account?.address;
      if (!address) throw new Error('NO_ACCOUNT');
      /*
       * Held here because MWA does NOT populate `window.solana.publicKey` the
       * way an injected wallet does — `solanaAddress()` below reads that, and
       * would report null immediately after a successful MWA connection,
       * making the screen look like the connection had failed.
       */
      mwaAddress = address;
      mwaAccount = account;
      emitSolanaWalletChange(address);
      return address;
    }
    throw new Error('NO_WALLET');
  }

  try {
    const res = await provider.connect();
    const pk = res?.publicKey ?? provider.publicKey;
    const address = pk?.toString?.();
    if (!address) throw new Error('NO_ACCOUNT');
    emitSolanaWalletChange(address);
    return address;
  } catch (err) {
    // 4001 is the universal "user rejected" code, mirrored from EIP-1193.
    if (err?.code === 4001 || /reject|denied|cancel/i.test(String(err?.message))) {
      throw new Error('REJECTED');
    }
    throw new Error(err?.message === 'NO_ACCOUNT' ? 'NO_ACCOUNT' : 'CONNECT_FAILED');
  }
}

export async function disconnectSolana() {
  /* Cleared FIRST and unconditionally: if the wallet's own disconnect throws,
     the catch below swallows it, and leaving this set would keep the UI
     showing a connected address the user just asked to remove. */
  mwaAddress = null;
  mwaAccount = null;
  /* The deeplink session is cleared first for the same reason the MWA address
     is: it is remembered state that would otherwise keep `solanaAddress()`
     answering with an address the user has just removed. */
  clearDeeplinkSession();
  try {
    await getSolanaProvider()?.disconnect?.();
  } catch {
    /* a wallet that cannot disconnect is not an error worth surfacing */
  }
  try {
    await getMwaWallet()?.features?.['standard:disconnect']?.disconnect?.();
  } catch {
    /* same reasoning */
  }
  emitSolanaWalletChange(null);
}

/**
 * The currently connected address, or null.
 *
 * The injected provider is authoritative when present. The MWA wallet is asked
 * directly, because on Android Chrome the authorization it granted OUTLIVES
 * this document while a module variable does not — reading only `mwaAddress`
 * meant every refresh disconnected Solana even though the wallet still had us
 * authorized. A deeplink session is the last source: it is the only connection
 * that exists inside the APK and on a phone whose wallet was never opened in
 * our page.
 */
export function solanaAddress() {
  const p = getSolanaProvider();
  const injected = p?.publicKey?.toString?.();
  if (injected) return injected;

  /* The wallet, when it has an opinion, outranks anything this document
     remembers — including a revocation the user performed in the wallet app. */
  const fromWallet = mwaAuthoritativeAddress();
  if (fromWallet) return fromWallet;
  // An unconnected MWA registration must not hide a separate deeplink session.
  // Still discard MWA's stale account when the wallet reports no accounts.
  if (fromWallet === null) return deeplinkSessionAddress();

  return (
    mwaAddress ??
    /* A deeplink session — the only connection that exists inside the APK and
       on a phone whose wallet was never opened in our page. Without this the
       app would show «وصل نیست» while the user was looking at an approved
       connection in their wallet. */
    deeplinkSessionAddress() ??
    null
  );
}

/**
 * Re-attach an existing Solana connection after a page load.
 *
 * ─── WHY THIS IS NOT JUST `solanaAddress()` ───────────────────────────────
 * MWA is not registered the moment the bundle evaluates. `registerMwa` has to
 * run first, and it is ASYNC (it imports two packages and installs the
 * Wallet Standard registry). Until it has, `getMwaWallet()` returns null and
 * `solanaAddress()` has no way to ask the wallet anything.
 *
 * That made the restore depend on WHICH screen happened to mount: the Wallet
 * tab and Futures-on-chain registered on their own effect, and a user whose
 * first screen after a refresh was the Solana swap page found no adapter, no
 * answer, and «وصل نیست» for a connection the wallet still held. So the
 * registration has to be part of the restore, and the restore has to be
 * callable from anywhere rather than from a screen's mount.
 *
 * Safe to call more than once: `registerMwa` is guarded, and a device that
 * cannot use MWA simply gets `false` and falls through to the other sources.
 *
 * @returns {Promise<string|null>} the address, or null when there is none
 */
export async function restoreSolanaConnection(appUrl) {
  const immediate = solanaAddress();
  if (immediate) return immediate;
  try {
    await registerMobileWalletAdapter(appUrl ?? publicAppUrl('/'));
  } catch {
    /* no adapter on this device — the deeplink/injected paths still apply */
  }
  return solanaAddress();
}

/**
 * Read the exact source balance and whether the destination token account
 * already exists. A wallet simulation error after opening the signing prompt
 * is too late to tell somebody their empty wallet cannot make the swap.
 *
 * ─── REWRITTEN 2026-09-23, SAME CONTRACT ────────────────────────────────────
 * Reported: «برای امضا و خرید با سولانا در بیشتر اوقات می‌زنه موجودی کیف پول کم
 * یا RPC را چک کنید» — while the connection itself was provably fine.
 *
 * This function was the source of both halves of that sentence. It built ONE
 * `Connection` from ONE remembered endpoint and made three web3.js calls with
 * no deadline; a node that answered a health probe and then started returning
 * 429 stayed the only node asked for five minutes, the transport failure was
 * swallowed by the screen into a generic «balance could not be verified», and
 * a token-2022 mint or a mint whose scale had been GUESSED as 9 decimals read
 * as an empty wallet.
 *
 * The read now lives in lib/solana/chainReads.js (one implementation, shared
 * with the server) and arrives through lib/solana/balanceSource.js, which asks
 * the public nodes and our own backend and takes the first honest answer. The
 * returned shape is unchanged — `sourceRaw`/`solLamports` are still BigInt, the
 * screen still calls `.toString()` on them — with three additions the pre-flight
 * needs to stop guessing:
 *
 *   · `sourceDecimals` / `sourceDecimalsVerified` — the scale the CHAIN reported
 *     for the input token, and whether it was reported at all. An unverified
 *     scale is never compared against a real balance (see swapPreflight.js).
 *   · `via` — 'rpc' or 'server', so a diagnostics screen can say which door
 *     answered instead of implying there was only one.
 *   · `calls` — how many node requests the answer cost.
 *
 * A failed read THROWS with a named code (RPC_BLOCKED, RPC_RATE_LIMITED,
 * RPC_TIMEOUT, RPC_ERROR, RPC_UNAVAILABLE) rather than returning null: the
 * remedy for «these nodes refuse this network path, put your own RPC in
 * Settings» is not the remedy for «wait a moment and retry», and collapsing
 * both into BALANCE_UNAVAILABLE is what made the message useless.
 *
 * @returns {Promise<{sourceRaw:bigint, solLamports:bigint, outputAccountExists:boolean,
 *   outputAssumed:boolean, sourceDecimals:number, sourceDecimalsVerified:boolean,
 *   sourceProgram:string|null, via:'rpc'|'server', url:string|null, calls:number}>}
 * @throws {Error} message = one of the named codes above, with `.code`,
 *   `.detail` (host:REASON per node) and `.hosts` attached for the screen.
 */
export async function getSolanaSwapBalances({ owner, inputMint, outputMint, rawAmount = null }) {
  const { readSolanaSwapBalances } = await import('./solana/balanceSource.js');
  const r = await readSolanaSwapBalances({ owner, inputMint, outputMint, rawAmount });
  if (!r?.ok) {
    const code = r?.code || 'RPC_UNAVAILABLE';
    const err = new Error(code);
    err.code = code;
    err.detail = r?.detail || null;
    err.hosts = r?.hosts || [];
    err.attempts = r?.attempts || [];
    err.serverTried = r?.serverTried === true;
    err.serverCode = r?.serverCode || null;
    throw err;
  }
  return r;
}

/**
 * The scale of a mint, read from the chain (or from our backend when the chain
 * is unreachable from this device).
 *
 * This replaces the guess. A token added by pasting its address used to be
 * stored with `decimals: 9`, and that number is what turns the amount the user
 * types into the base units Jupiter is asked for — so for a 6-decimal token the
 * screen asked to sell 1000× the holding, showed a balance 1000× too small, and
 * reported «موجودی برای این سواپ کافی نیست» for a wallet that had the funds.
 *
 * @returns {Promise<{ok:true, decimals:number, token2022:boolean, program:string|null,
 *   symbol:string|null, name:string|null, via:string}|{ok:false, code:string, detail?:string|null}>}
 */
export async function getSolanaTokenInfo(mint) {
  const { readSolanaTokenInfo } = await import('./solana/balanceSource.js');
  return readSolanaTokenInfo(mint);
}


/**
 * Read the native SOL balance for a connected Solana wallet.
 *
 * This is the live balance source the unified Intent AI OS uses when the user
 * asks about Solana, and the number the wallet tab and the bridge panel show.
 * It goes through the two-door reader (public nodes, then our own backend —
 * lib/solana/balanceSource.js) rather than one remembered endpoint with no
 * deadline, because a throttled node used to read as a wallet holding 0 SOL
 * and nothing on screen could tell the two apart. On failure it throws, with
 * the named code, so the UI can say "unavailable" rather than showing a
 * guessed zero.
 */
export async function getSolanaBalance(owner) {
  const { readSolanaNativeLamports } = await import('./solana/balanceSource.js');
  const lamports = await readSolanaNativeLamports(owner);
  /* BigInt division, not `Number(lamports) / 1e9`: a float conversion loses
     integer precision above 2^53 lamports, and rounding a balance is the kind
     of wrong that shows up in a support report as «the app lost my SOL». */
  const whole = lamports / 1_000_000_000n;
  const frac = (lamports % 1_000_000_000n).toString().padStart(9, '0').slice(0, 6);
  return Number(`${whole}.${frac}`);
}

/**
 * Sign a base64 transaction from Jupiter and return it base64-encoded again.
 *
 * ─── WHY PARTIAL SIGNING, NOT signAndSendTransaction ────────────────────────
 * The obvious call is `provider.signAndSendTransaction()`, and it is wrong
 * here. Jupiter's `/execute` needs the signed transaction handed back to IT so
 * it can land the trade through its own pipeline — and for JupiterZ (RFQ)
 * orders a market maker must add a second signature after ours. Broadcasting
 * ourselves would bypass Jupiter's landing infrastructure and break RFQ routes
 * outright, which are the ones that price best on major pairs.
 *
 * So: sign only, then return. Jupiter sends it.
 */
export async function signSolanaTransaction(base64Tx) {
  const provider = getSolanaProvider();
  const mwa = !provider && mwaWalletAccountAddress() ? getMwaWallet() : null;

  /*
   * MWA is Wallet Standard, not an injected provider — the same gap that
   * used to strand Android Chrome users after connect, now on the Jupiter
   * path (signAndSendSolana already had its own MWA branch). Without it the
   * Jupiter fallback — now the price source of record while OpenOcean waits
   * for its whitelist key — would be signable only by desktop extensions.
   *
   * `solana:signTransaction` returns the SIGNED transaction bytes, which is
   * exactly what /execute wants back; it is NOT a broadcast, so returning it
   * to the caller instead of sending it is correct for this path.
   */
  if (mwa) {
    const feature = mwa.features?.['solana:signTransaction'];
    const account = mwaAccount ?? mwa.accounts?.find((a) => a.address === mwaAddress);
    if (!feature?.signTransaction || !account) throw new Error('CANNOT_SIGN');
    try {
      const signed = await feature.signTransaction({
        account,
        transaction: base64ToBytes(base64Tx),
        chain: 'solana:mainnet'
      });
      if (!(signed instanceof Uint8Array) || signed.length === 0) throw new Error('SIGN_FAILED');
      return bytesToBase64(signed);
    } catch (err) {
      if (err?.code === 4001 || /reject|denied|cancel/i.test(String(err?.message))) {
        throw new Error('REJECTED');
      }
      if (err?.message === 'SIGN_FAILED') throw err;
      throw new Error('SIGN_FAILED');
    }
  }

  /*
   * THE DEEPLINK SESSION — the signer that exists on a phone.
   *
   * `signTransaction` here is a round trip: the wallet app opens, the user
   * approves on the wallet's own screen, and the signed transaction comes
   * back encrypted to the session. That is the whole point — the app never
   * holds a key, and no signature happens without the user seeing it in their
   * wallet.
   */
  if (!provider && !mwa && deeplinkSession()) {
    const { deeplinkSignTransaction } = await import('./solana/deeplink.js');
    const res = await deeplinkSignTransaction(base64Tx);
    if (res.ok && res.transaction) return res.transaction;
    throw new Error(deeplinkSignError(res));
  }

  if (!provider) throw new Error('NO_WALLET');
  if (typeof provider.signTransaction !== 'function') throw new Error('CANNOT_SIGN');

  // Dynamic import: keeps 19 MB of Solana SDK out of the entry chunk for the
  // majority of users, who never touch this path.
  const { VersionedTransaction } = await import('@solana/web3.js');

  let tx;
  try {
    tx = VersionedTransaction.deserialize(base64ToBytes(base64Tx));
  } catch {
    throw new Error('BAD_TRANSACTION');
  }

  let signed;
  try {
    signed = await provider.signTransaction(tx);
  } catch (err) {
    if (err?.code === 4001 || /reject|denied|cancel/i.test(String(err?.message))) {
      throw new Error('REJECTED');
    }
    throw new Error('SIGN_FAILED');
  }

  return bytesToBase64(signed.serialize());
}

/**
 * Sign AND broadcast — the OpenOcean path.
 *
 * ─── WHY THIS IS A SEPARATE FUNCTION FROM signSolanaTransaction ─────────────
 * The two aggregators have opposite responsibilities for landing the trade,
 * and using the wrong helper fails in a way that looks like success.
 *
 *   Jupiter    returns a transaction and lands it ITSELF via /execute. We must
 *              sign only; broadcasting ourselves breaks RFQ routes, which are
 *              the ones that price best.
 *   OpenOcean  returns an unsigned transaction and nothing else. Nobody sends
 *              it but us. Signing only would leave the user staring at a
 *              spinner for a swap that was never submitted.
 *
 * Folding these into one function with a flag was the obvious tidy option and
 * is rejected deliberately: the failure mode of getting the flag wrong is a
 * silently unsent money transaction, and two named functions cannot be
 * confused at the call site.
 *
 * `signAndSendTransaction` is part of the Solana wallet standard and is
 * implemented by both Phantom and Solflare. Where a wallet somehow lacks it we
 * fall back to sign-then-send through the wallet's own connection rather than
 * failing outright.
 *
 * @param {string}  base64Tx    the transaction from /api/solana/oo/swap
 * @param {boolean} [versioned] whether to use VersionedTransaction. Passed
 *        through from the API's `isVersioned` rather than guessed — the wrong
 *        deserialiser throws at signing time, after the user has committed.
 * @returns {Promise<string>} the transaction signature
 */
export async function signAndSendSolana(base64Tx, versioned = true) {
  const provider = getSolanaProvider();
  const mwa = !provider && mwaWalletAccountAddress() ? getMwaWallet() : null;

  /*
   * MWA is Wallet Standard, not an injected provider. The old implementation
   * connected through MWA, stored the address, then immediately threw
   * NO_WALLET here because it only looked for window.solana. That is the
   * reported "connected, but transaction was not signed" failure.
   */
  if (mwa) {
    const feature = mwa.features?.['solana:signAndSendTransaction'];
    const account = mwaAccount ?? mwa.accounts?.find((a) => a.address === mwaAddress);
    if (!feature?.signAndSendTransaction || !account) throw new Error('CANNOT_SIGN');
    /* ── the version the WALLET accepts, not the one we built ────────────────
       Android MWA wallets advertise `supportedTransactionVersions: [0]` — v0
       only — while the vendored Kamino SDK builds LEGACY transactions. The old
       code compared the two and threw UNSUPPORTED_TRANSACTION *before opening
       the wallet*, which the screen could only report as «it did not sign».
       The message envelope is convertible (src/lib/solana/txVersion.js): the
       instructions, accounts, fee payer and blockhash are preserved, so the
       transaction the wallet is asked to sign is the SAME transaction, in the
       format it accepts. */
    const builtAs = versioned ? 0 : 'legacy';
    const { payload } = await payloadForWallet(base64Tx, feature.supportedTransactionVersions, builtAs);
    try {
      const results = await feature.signAndSendTransaction({
        account,
        transaction: payload,
        chain: 'solana:mainnet',
        options: { commitment: 'confirmed', skipPreflight: false, maxRetries: 3 }
      });
      const signature = results?.[0]?.signature;
      if (!(signature instanceof Uint8Array) || signature.length === 0) throw new Error('NO_SIGNATURE');
      return bytesToBase58(signature);
    } catch (err) {
      if (err?.code === 4001 || /reject|denied|cancel/i.test(String(err?.message))) {
        throw new Error('REJECTED');
      }
      if (['CANNOT_SIGN', 'NO_SIGNATURE', 'UNSUPPORTED_TRANSACTION'].includes(err?.message)) throw err;
      if (/insufficient|simulation failed|0x1/i.test(String(err?.message))) throw new Error('INSUFFICIENT_BALANCE');
      throw new Error('SEND_FAILED');
    }
  }

  /*
   * The same round trip as signSolanaTransaction, with the wallet doing the
   * broadcast (its own send, its own signature) — see the header of that
   * function for why the wallet must be the sender.
   */
  if (!provider && !mwa && deeplinkSession()) {
    const { deeplinkSignAndSendTransaction } = await import('./solana/deeplink.js');
    /* `broadcast` is only reached when the wallet says it lacks
       signAndSendTransaction (Phantom deprecated it): the wallet then signs
       through signTransaction and the app lands the bytes on its own RPC. */
    const res = await deeplinkSignAndSendTransaction(base64Tx, { broadcast: sendRawSolana });
    if (res.ok && res.signature) return res.signature;
    throw new Error(deeplinkSignError(res, 'SEND_FAILED'));
  }

  if (!provider) throw new Error('NO_WALLET');

  const { Transaction, VersionedTransaction } = await import('@solana/web3.js');

  /*
   * WHAT THE WALLET IS ASKED TO SIGN.
   *
   * Two things can be wrong before the wallet ever sees a request, and both
   * used to end as «it did not sign»: the caller's `versioned` flag may not
   * match the bytes (or the bytes may not match either envelope), and the
   * wallet may refuse the format it was handed. So the transaction is read with
   * the envelope it actually has, and a wallet that answers with a
   * FORMAT-looking failure is given the other envelope once. A rejection is
   * never retried, and a chain failure (simulation) is never retried as a
   * different format — those are answers, not misunderstandings.
   */
  const deserialize = (payload) => (detectTransactionVersion(payload) === 'legacy'
    ? Transaction.from(base64ToBytes(payload))
    : VersionedTransaction.deserialize(base64ToBytes(payload)));

  const attempts = [base64Tx];
  const otherTarget = detectTransactionVersion(base64Tx) === 'legacy' ? 0 : 'legacy';
  try {
    attempts.push(await convertTransactionVersion(base64Tx, otherTarget));
  } catch { /* no faithful conversion exists — one attempt is the honest plan */ }

  const mapProviderError = (err) => {
    if (err?.code === 4001 || /reject|denied|cancel/i.test(String(err?.message))) return new Error('REJECTED');
    if (err?.message === 'CANNOT_SIGN' || err?.message === 'NO_SIGNATURE') return err;
    if (err?.message === 'UNSUPPORTED_TRANSACTION' || err?.message === 'BAD_TRANSACTION') return err;
    if (/insufficient|simulation failed|0x1/i.test(String(err?.message))) return new Error('INSUFFICIENT_BALANCE');
    return new Error('SEND_FAILED');
  };
  const looksLikeFormatProblem = (err) => {
    const text = String(err?.message || err || '');
    if (/reject|denied|cancel|insufficient|simulation/i.test(text)) return false;
    return /unsupported|not supported|invalid|deserial|version|verif/i.test(text);
  };

  let lastFormatError = null;
  for (const payload of attempts) {
    let tx;
    try {
      tx = deserialize(payload);
    } catch (err) {
      lastFormatError = mapProviderError(err);
      continue;
    }
    try {
      if (typeof provider.signAndSendTransaction === 'function') {
        const res = await provider.signAndSendTransaction(tx);
        // Phantom returns { signature }, some wallets return the string directly.
        const sig = typeof res === 'string' ? res : res?.signature;
        if (!sig) throw new Error('NO_SIGNATURE');
        return sig;
      }
      if (typeof provider.signTransaction === 'function') {
        const signed = await provider.signTransaction(tx);
        return await sendRawSolana(bytesToBase64(signed.serialize()));
      }
      throw new Error('CANNOT_SIGN');
    } catch (err) {
      const mapped = mapProviderError(err);
      if (mapped.message !== 'SEND_FAILED' || !looksLikeFormatProblem(err)) throw mapped;
      lastFormatError = mapped;
    }
  }
  throw lastFormatError || new Error('SEND_FAILED');
}

/**
 * Last-resort broadcast for a wallet that can sign but not send.
 *
 * Uses Solana's public RPC. That endpoint is heavily rate limited and is not a
 * production path — it exists only so an unusual wallet is not a dead end. The
 * common wallets all implement signAndSendTransaction and never reach here.
 */
/**
 * The Solana RPC to broadcast through.
 *
 * ─── A DEAD SETTING, NOW LIVE ───────────────────────────────────────────────
 * Settings has both a cluster selector (Mainnet/Devnet) and a custom Solana
 * RPC field. Both were stored, both were redrawn in the UI from what was
 * stored, and NOTHING read either one — this function had the public mainnet
 * endpoint hard-coded. So a user who pointed the app at their own node, or
 * switched to devnet to test, got neither, while the screen told them it had
 * taken effect. Exactly the same defect the custom EVM RPC had before it was
 * fixed, and the same one `expertMode` and `autoLockMinutes` each had.
 *
 * The store is read at call time rather than imported as a constant so a
 * change in Settings applies to the very next transaction without a reload.
 *
 * https only, for the reason spelled out in WalletContext: the Android
 * WebView blocks cleartext anyway, and quietly downgrading a wallet's RPC to
 * plaintext is worth refusing outright rather than failing obscurely.
 */
async function solanaRpcUrl() {
  let devnet = false;
  try {
    const { useSettingsStore } = await import('../store/useSettingsStore');
    const st = useSettingsStore.getState();
    const custom = String(st.solanaRpc || '').trim();
    devnet = st.solanaCluster === 'devnet';
    if (/^https:\/\//i.test(custom)) return custom;
    /*
     * ─── AND NOW IT ALSO FAILS OVER ────────────────────────────────────────
     * Reading the setting was only half of "the setting works". The cluster
     * default was a SINGLE public host, and `api.mainnet-beta.solana.com`
     * answers a browser with HTTP 429 whenever it is busy (and is unreachable
     * from some networks altogether), so balances read as zero and a broadcast
     * failed with a network error that was really a throttle.
     *
     * lib/solanaRpc.js owns the candidate list, probes it with a real
     * `getHealth`, remembers the winner for the session and NAMES the failure
     * when nothing answers. Imported dynamically to keep this module's own
     * import cost at zero, per the file header.
     */
    const { getSolanaRpcUrl } = await import('./solanaRpc.js');
    return await getSolanaRpcUrl({ cluster: devnet ? 'devnet' : 'mainnet-beta' });
  } catch {
    return devnet
      ? 'https://api.devnet.solana.com'
      : 'https://api.mainnet-beta.solana.com';
  }
}

async function sendRawSolana(base64Signed) {
  const res = await fetch(await solanaRpcUrl(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'sendTransaction',
      params: [base64Signed, { encoding: 'base64', maxRetries: 3 }]
    })
  });
  const body = await res.json().catch(() => null);
  if (body?.error) throw new Error(body.error.message || 'SEND_FAILED');
  if (!body?.result) throw new Error('SEND_FAILED');
  return body.result;
}

/*
 * base64 <-> bytes without Buffer.
 *
 * `Buffer` does not exist in a browser or in an Android WebView; relying on a
 * Vite polyfill for something this small would be another dependency in the
 * critical path of a money transaction.
 */
function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000; // avoid "too many arguments" on large transactions
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

/** Encode Wallet Standard's raw 64-byte signature for Solscan. */
function bytesToBase58(bytes) {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return '';
  const digits = [0];
  for (const byte of bytes) {
    let carry = byte;
    for (let i = 0; i < digits.length; i += 1) {
      carry += digits[i] << 8;
      digits[i] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let out = '';
  for (let i = 0; i < bytes.length - 1 && bytes[i] === 0; i += 1) out += '1';
  for (let i = digits.length - 1; i >= 0; i -= 1) out += alphabet[digits[i]];
  return out;
}

/**
 * Prove a Solana signature actually landed, and say which slot it landed in.
 * ---------------------------------------------------------------------------
 * This did not exist. The Solana swap and perp paths broadcast a transaction,
 * read the signature back, and called that success — `signAndSendSolana`
 * resolves when the WALLET accepts the send, not when a validator includes it.
 * A dropped or reverted trade therefore reported exactly like a filled one.
 *
 * The Intent AI execution runtime refuses to report CONFIRMED without a
 * receipt (executionStateMachine.isSuccessfulReceipt wants a slot or a
 * confirmation count), so the autonomy layer needs a real reader. This is that
 * reader: it polls getSignatureStatuses until the node answers, and returns the
 * slot, the confirmation count and the transaction error if there was one.
 *
 * Honest failure is the whole point: a timeout is `{ ok: false,
 * code: 'TIMEOUT' }`, never a synthesised receipt. The caller then reports
 * CONFIRMATION_FAILED, which is the truth about "we sent it and could not prove
 * it landed".
 */
export async function confirmSolanaSignature(signature, {
  timeoutMs = 45_000,
  intervalMs = 1500,
  commitment = 'confirmed',
  now = () => Date.now(),
  sleep = (ms) => new Promise((r) => setTimeout(r, ms))
} = {}) {
  const sig = String(signature || '').trim();
  if (!sig) return { ok: false, code: 'NO_SIGNATURE' };
  let connection;
  try {
    const { Connection } = await import('@solana/web3.js');
    connection = new Connection(await solanaRpcUrl(), commitment);
  } catch (err) {
    return { ok: false, code: 'NO_RPC', detail: String(err?.message || '').slice(0, 140) };
  }

  const deadline = now() + Math.max(1000, Number(timeoutMs) || 45_000);
  let lastCode = 'TIMEOUT';
  while (now() < deadline) {
    try {
      const res = await connection.getSignatureStatuses([sig], { searchTransactionHistory: true });
      const value = res?.value?.[0] || null;
      if (value) {
        const status = String(value.confirmationStatus || '').toLowerCase();
        const err = value.err ?? null;
        const settled = status === 'confirmed' || status === 'finalized';
        if (err) {
          return {
            ok: false,
            code: 'TRANSACTION_ERROR',
            signature: sig,
            slot: Number.isFinite(Number(value.slot)) ? Number(value.slot) : null,
            confirmations: Number.isFinite(Number(value.confirmations)) ? Number(value.confirmations) : null,
            err
          };
        }
        if (settled) {
          return {
            ok: true,
            code: 'CONFIRMED',
            signature: sig,
            slot: Number.isFinite(Number(value.slot)) ? Number(value.slot) : null,
            confirmations: Number.isFinite(Number(value.confirmations)) ? Number(value.confirmations) : 1,
            confirmationStatus: status,
            err: null
          };
        }
        lastCode = 'PENDING';
      } else {
        /* A null status right after a send is normal — the node has not seen it
           yet. Keep polling until the deadline rather than calling it failed. */
        lastCode = 'NOT_FOUND_YET';
      }
    } catch (err) {
      lastCode = `RPC_ERROR:${String(err?.message || '').slice(0, 60)}`;
    }
    await sleep(Math.max(250, Number(intervalMs) || 1500));
  }
  return { ok: false, code: lastCode, signature: sig };
}
