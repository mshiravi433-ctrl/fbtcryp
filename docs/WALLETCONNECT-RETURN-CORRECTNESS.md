# WalletConnect return and signing regression notes

## Fixed boundaries

- **Android pairing:** only the package-scoped `FBTWalletLink` bridge may launch a pairing from the APK. If unavailable/refused, show recovery in the existing sheet instead of opening a universal-link landing page, popup or Custom Tab. This deliberately requires an updated APK; updating the website alone does not replace Java bridge code in an already installed APK.
- **Actual Android launch result:** attempt the branded URI, then raw `wc:` against the selected package. Catch `startActivity` failures synchronously. Do not report a queued launch as success or rely on package-visibility resolution as proof of launch. Existing fixed package/scheme allowlists remain intact.
- **Return identity:** retain native-only `ir.fbtswap.app://` metadata for Android, `singleTask` activity, deep-link inbox and resume signal. Browser sessions deliberately do not advertise a universal return URL: that can open another copy inside the wallet's dApp browser instead of the initiating browser tab. Browser users may need to return manually to their original tab; automatic return is wallet/OS-controlled.
- **Approved permissions:** inspect only settled `session.namespaces`, including chain-specific namespaces. Proposal `requiredNamespaces`/`optionalNamespaces` do not grant permission. Methods in a chain-specific namespace do not authorize another chain; explicit empty methods grants none. Unreadable legacy namespace information retains the existing compatibility behavior; the wallet remains the ultimate authorization boundary.
- **Signing payload:** check explicit transaction/sendCalls `from` and `chainId`, personal-sign signer, typed-data signer/domain chain after relay recovery and before forwarding. Never rewrite recipient, value, calldata or typed data. Existing one-request relay-ack signing handoff and hidden-document pause/return behavior are retained; no transaction auto-retry was introduced.
- **Network/account:** preserve unsupported network IDs instead of relabeling as BSC. Show an unsupported-network descriptor, do not read a default-chain balance. Resolve an absent attach-result account through `eth_accounts`, never a fresh permission prompt. Rebuild account-bound ethers signers after account/network changes and discard stale rebuilds.
- **Swap entry:** unsupported networks cannot enter ordinary or gasless submission/review; the screen no longer labels an unsupported wallet network as BSC. Submission awaits `ensureSigner` so a signer being rebuilt is not silently ignored.
- **Balance:** identity is `(chain, account)`. Clear when either changes, fetch immediately, and discard out-of-order responses and any read outstanding at disconnect. Preserve the last good balance after a failed refresh only for the same identity. Soft refresh reads current refs instead of an old closure.

## Automated evidence

All wallet/relay/transaction effects in the new tests are fixtures. No real signatures, purchases, swaps or paid inference are needed.

```sh
node test/wc-connection-correctness-probe.mjs
node test/walletconnect-stack-probe.mjs
node test/wc-request-handoff-probe.mjs
node --test test/walletconnect-restore-regression.test.mjs test/walletconnect-indexeddb.test.mjs test/dydx-wallet-return.test.mjs
AI_PLUGIN_ATTACH=false AI_ORCH_VECTOR=local npx vitest run test/walletconnect-account-network.test.jsx test/wallet-session-lease.test.jsx test/walletconnect-reload-indexeddb.test.jsx test/walletconnect-sdk-storage.test.jsx test/network-select.test.jsx test/wallet-health-panel.test.jsx --maxWorkers=2 --no-file-parallelism
```

Results at implementation: 34 correctness checks, 423 existing stack checks, 42 existing request-handoff checks, 15 Node tests, and 45 React/Vitest tests passed. The swap quote-review probe also passed 6 Node tests and two swap UI suites passed another 13 tests. Full-app Chromium checks cover browser/installed entry flow and an injected unsupported network on the actual Swap page (explicit warning, disabled review, no signing). The dedicated WalletConnect CI workflow repeats the wallet and swap unit/probe gates. The APK workflow performs the actual Android compilation; this workspace has no Java/Android SDK.

## Device acceptance still required

Use a newly built APK, not only a refreshed old installation. On actual Android devices with Trust and MetaMask: connect once; verify the return comes to the same activity without a browser intermediary; decline a signature; test account/network changes, app resume after sleep, and an unavailable wallet. Check diagnostics' chosen route and account/network display. For browser Chrome/Safari and installed PWAs, verify the original tab stays connected after a manual return. Wallet/OS deep-link behavior cannot be proved by mocked windows or desktop Chromium.

Any transaction/signature acceptance test must be separately approved and use an appropriate test network or explicit low-value review. This change does not claim that every purchase/swap venue or wallet version has been exercised end to end.

## Deployment boundary

A source merge, passing CI, downloadable APK, and Arena preview are separate from production deployment. Production currently runs on the user's Freestyle host; its existing update/rebuild process must run there and its public version must be verified. The APK must also be distributed/installed for the native portion. Do not claim production is live based only on a GitHub merge or an Arena preview.
