# WalletConnect remains in the app instead of offering external wallets

## Verified code defects

The pinned `@walletconnect/ethereum-provider` 2.25.0 publishes `display_uri` on EthereumProvider, forwarded from UniversalProvider. Our session adapter listened only on the nested SignClient. A valid pairing could therefore exist without reaching React or the fallback wallet links.

The adapter also emitted `modal.active = Boolean(instance.modal)`. An AppKit object exists before its asynchronous UI opens. WalletConnectSheet withdraws while `wcModalActive` is true, so an initialized but unopened modal suppressed our fallback too.

These are reproducible defects, not proof of the exact network or APK state on the reporting phone.

## Fix

- Subscribe to the public provider and universal-provider URI events, retaining the older nested emitter for compatibility. Validate and deduplicate identical forwarded URIs; detach every listener on release and ignore stale-provider callbacks.
- Derive modal ownership from AppKit `getState().open` and `subscribeState`, never object existence. Without confirmed open state, the app sheet remains available. Once a URI arrives, its existing wallet buttons/QR become the fallback.
- Observe modal visibility only during the live pairing. Unsubscribe on success, cancellation, timeout or failure; queued late callbacks cannot hide the sheet later.
- Preserve one pairing, one surface, user-gesture wallet handoff, original package-scoped Android bridge and cancellation. Do not auto-launch a wallet from an asynchronous callback or navigate the dApp document away.

## Evidence

- The eight session-surface regression cases fail against the prior session source and pass with this fix. They cover provider/universal/legacy URI emitters, a modal that never opens, actual open/close, fallback after modal-chunk failure, cancellation/late events, success cleanup and malformed URI events.
- Three real-sheet component regressions cover fallback wallet links, Trust Wallet handoff of the same URI/package without a second connect, single-surface ownership and cancellation.
- `npm run test:wallet-send`: **14 files / 147 passed**. Fixtures only, no real pairing relay or wallet signatures.
- Restore/IndexedDB/device-return tests: **15 passed**. Existing WalletConnect stack **423**, connection correctness **34** and request-handoff **42** checks passed.
- Production-config build passed with unchanged **1860 KB** budget: **1,903,728 bytes / 1859.11 KB**.
- Built-browser send review, Persian 320px transfer journal, browser Market/education, installed Start/Welcome and actual Swap AI entry regressions passed.

## Release and device boundary

A source fix, preview or pull-request update is not deployment to the Freestyle production website or installation of a new APK on a phone. External app opening/approval on the reported physical phone must still be verified after the matching version is installed. The tests do not claim a real Trust/MetaMask approval or OS app switch. Never paste live pairing URIs, seeds or private keys into support reports.
