/** Browser visits now open Market directly; only installed/native apps use
 * the full welcome flow. Explicit financial/payment deep links stay intact. */
export const SEO_LANDING_URL = 'https://fbtswap.ir/decentralized-crypto-exchange';

export function usesAppWelcome({ native = false, standalone = false } = {}) {
  return Boolean(native || standalone);
}

/** Kept as compatibility exports for callers; SEO pages are still served at
 * their own URLs, but the app's front door no longer redirects to them. */
export function seoEntryRedirect() { return null; }
export function seoEntryHandoff() { return false; }

export function isOnboardedFromStorage(storage) {
  try {
    return JSON.parse(storage?.getItem?.('fbt-settings-v1') || 'null')?.state?.onboarded === true;
  } catch { return false; }
}
