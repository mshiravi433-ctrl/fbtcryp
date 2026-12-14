# Wallet send-path upgrade

## Scope

This audit prioritizes the EVM wallet's send surface, precision, selected-network reads, stale reviews, recipient history and failure honesty. It builds on the previous WalletConnect account/network/return fixes. It does not claim to audit every chain, external wallet version, seed recovery scheme or portfolio pricing source.

## Concrete fixes

- Await `getReadProvider(chainId)` in all four send-sheet read paths (balance, ENS, recipient risk, gas). The API is asynchronous and its no-argument default is BSC, not necessarily the connected network.
- Consume the balance reader's `{ raw, formatted }` contract correctly; only raw bigint feeds the send form. Loading/failure is not zero. Failed reads have an explicit retry and review stays locked until a balance is known.
- Use exact base-unit arithmetic for Max, 25/50/75%, validation and balance comparison. Do not round token quantities through Number or cap valid precision to eight decimals. Native portions retain the configured gas reserve even for small balances. Reject zero/negative transfers in the shared send function too.
- Invalidate review/address acknowledgment/amount after account, network or asset changes. Bind a review to sender, chain, token identity/decimals, recipient and amount. Recheck after asynchronous signer restoration/address/network reads, with bounded read waits. An initial token from a previous network cannot silently carry over.
- Gate duplicate confirms synchronously with a ref; keep the sending screen visible, lock Back/dismiss during signing, and never automatically retry a send. Once a hash is returned, an advisory refresh/policy-record failure cannot offer Send again as if submission failed.
- Check native amount plus buffered estimated gas in base units before allowing confirmation. The displayed fee remains an estimate; the signing wallet is authoritative on actual gas.
- Unknown recipient-RPC results are explicitly unverified, never a clean on-chain check. Ownerless/other-wallet history cannot establish trust for the active account. Malformed direction is not silently upgraded to outgoing.
- Only a successful mined receipt adds a new counterparty record. A submitted hash alone, a revert, a replacement error, or a bounded receipt timeout does not. The submitted UI is not a guarantee of settlement; an uncertain submission error tells the user to inspect wallet/explorer before retrying.
- Keep the submitted explorer link tied to the original chain even if the active wallet changes afterward. No calldata, recipient or value rewriting was introduced.

## Evidence

- `npm run test:wallet-send`: 9 files / 72 tests passed, including 15 real-component send-sheet regressions, exact-amount helpers, receipt/history tests, actual shared-helper API contract, receive/local-network/session/account regressions and local Ganache transfers.
- Existing wallet-risk helper probe: 38/38 passed.
- `test/wallet-send-browser.mjs`: final built app with a fake injected wallet and read-only RPC fixtures; exact Ethereum balance/Max, first-time recipient acknowledgment, review and chain-change invalidation passed. It never clicks Send; no signature/transaction RPC is permitted.
- `test/entry-flow-browser.mjs`: existing browser/installed-entry/actual-Swap launcher regressions passed against the built app.
- Farm-config production build passed; first paint 1,902,410 bytes (1857.82 KB), below the existing 1860 KB limit. No ceiling was changed. Translation coverage is synchronized.

The Ganache transactions use ephemeral local fixture wallets/funds, not a public network or real user funds. No real wallet signature, public-chain transfer, purchase, swap or paid inference was performed. Physical wallet/device signing and production deployment are separate acceptance steps; neither is implied by these tests or by the preview.
