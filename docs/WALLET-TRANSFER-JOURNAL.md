# Wallet transfer activity and receipt recovery

## What ships

The next wallet upgrade adds an account-scoped local transfer journal and a Recent transfers card on the EVM wallet tab. Send-result screens display mined/reverted/cancelled/replaced outcomes as they become known, retain the original-chain explorer link, and expose a read-only status check. A hash alone remains submitted/unverified, not success.

The journal stores at most 100 public transfer records on this device: sender, recipient, original chain, hash, exact decimal amount, symbol/decimals, status and timestamps. It does not store seeds, private keys, provider objects or arbitrary caller fields. Invalid/corrupt records and invalid dates are discarded. An invalid/missing owner cannot enumerate another account's history. Local storage can be unavailable or evicted; the submitted screen retains the hash/explorer and warns if persistence failed.

## Recovery and safety

- Reopening/reloading the wallet can recover a pending transfer from a matching mined receipt, using a read provider for the transaction's original chain, not the currently selected one.
- Reads are bounded (8 seconds), single-flight per account/chain/hash, limited to three pending records per 20-second visible-page tick, with round-robin fairness. Manual checking remains available even when the pending record is older than the eight collapsed rows. Visibility return and Android app resume also trigger checks. Hidden pages do not initiate background polls.
- A missing receipt, timeout, wrong-network response or RPC error never implies failure, confirmation or a new send. Manual/automatic checks never acquire a signer or retry a transaction.
- A wallet-call timeout/disconnect or other ambiguous error opens a terminal unverified result, not a retryable confirmation. A valid hash attached to the error is retained in the original account/chain journal. Without a hash, check the external wallet manually; the app cannot discover that submission or prevent a separately initiated transfer. Only explicit structured rejection/funds errors or exact local validation failures return to confirmation. Message substrings such as “denied” do not prove rejection.
- Only the exact recorded receipt hash with explicit status 0/1 can settle a journal record. Booleans, empty strings and coercible objects are not receipt statuses. The original transaction waiter enforces the same hash/status rules as recovery. A matching failed receipt attached to a rejected wait settles only the original failure. A success can add a trusted recipient, idempotently across receipt polling and the original transaction waiter. Reverts never do.
- Wallet-reported cancellation or replacement of the original transaction is distinguished from recipient payment. Replacement hashes are not automatically followed or trusted; inspect the wallet/explorer. A repriced transaction may therefore remain labelled replaced rather than claiming the recipient was paid.
- The wallet privacy switch masks journal amounts and recipient text, without leaving unmasked copies in visible/accessible text.
- Account changes immediately hide the previous account's rows, including while an earlier RPC is still pending. Original-chain links are derived only from the registry and validated hashes.
- This is device-local activity, not a complete chain indexer or cross-device backup. It cannot discover an old transaction whose hash was never saved. It is not proof of finality: a mined receipt is a point-in-time observation, and deep reorg/finality monitoring is not implemented. The UI explicitly distinguishes mined from final.

## Tests and release boundary

`npm run test:wallet-send` passes 12 files / 136 tests, including ambiguous-submission/no-retry UI regressions, hash retention, explicit rejection, invalid/mismatched receipts, thrown mined reverts and older pending activity, alongside the prior precision/signer/network/receive/session tests. Additional browser probe `test/wallet-transfer-journal-browser.mjs` drives the built app with a fake wallet and read-only RPC, covering pending → reload → mined receipt, exact amount, original explorer, recipient-history deduplication and account isolation. It supports UI_TEST_LANG and UI_TEST_WIDTH for responsive English/Persian checks.

The farm-config production build passes the unchanged 1860 KB first-paint budget (1,903,277 bytes / 1858.67 KB). Built-browser journal checks pass in English at 390px and Persian at 320px; the send review/network-change regression also passes. WalletConnect stack (423), connection correctness (34), and request handoff (42) probes pass. No real signatures, public-chain transfers, swaps, purchases or paid inference are used. Ganache tests use ephemeral local funds. Physical wallet/device testing is still a separate acceptance step.

Merging source and publishing a GitHub APK are not equivalent to deploying the Freestyle production website. This session has no executable access to that host. Do not describe an Arena preview or GitHub merge as a verified production web deployment.
