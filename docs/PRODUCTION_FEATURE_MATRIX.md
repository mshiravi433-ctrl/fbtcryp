# FBT SWAP PRODUCTION FEATURE MATRIX

> **How to read a non-LIVE row.** A row is only `LIVE` when the repo contains a
> code path that moves money or reads real data. `UI_ONLY` and
> `UNAVAILABLE` are not failures to hide — they are facts the app now states
> itself. `src/lib/central/productionGaps.js` is the machine-readable copy of
> this table: the Business screen renders its own limitation from it, and
> `GET /api/system/capabilities` returns it so the brain cannot promise a
> feature the app has not built. `test/phase3-production-gaps-probe.mjs` fails
> if this table and that file ever disagree about a route.

| Feature | UI | Backend | Provider | Execution | Security | Monitoring | Tests | Status | Blocker |
|---|---|---|---|---|---|---|---|---|---|
| **P0: Universal Wallet Execution** | ✅ | ✅ | EVM/Solana/BTC | Real Signer | Gate Checked | ✅ | Partial | LIVE | - |
| **P0: Provider Registry** | ✅ | ✅ | Dynamic | N/A | ✅ | ✅ | ✅ | LIVE | - |
| **P0: Execution Adapter** | ✅ | ✅ | Adapters | Gate Checked | Gate Checked | ✅ | Partial | LIVE | - |
| **P0: Simulation** | ✅ | ✅ | Tenderly/RPC | Pre-sign Check | Block/Warn | ✅ | ✅ | LIVE | - |
| **P0: Security Center** | ✅ | ✅ | Local/Provider | N/A | Settings | ✅ | Partial | LIVE | - |
| **P0: Monitoring** | ✅ | ✅ | Internal | N/A | ✅ | ✅ | ✅ | LIVE | - |
| **P0: Universal Ledger** | ✅ | ✅ | Vercel Blob | Immutable | ✅ | ✅ | Missing | LIVE | - |
| **P0: Error Recovery** | ✅ | ✅ | N/A | State Machine | ✅ | ✅ | ✅ | LIVE | - |
| **P0: Transaction Verification** | ✅ | ✅ | RPC/Failover | Checked | ✅ | ✅ | ✅ | LIVE | - |
| **P0: Production Observability**| ✅ | ✅ | SLOMeter/Monitor| N/A | ✅ | ✅ | ✅ | LIVE | - |
| **P1: Universal Account** | ✅ | ✅ | RPC/Indexer | Read Only | ✅ | ✅ | Missing | LIVE | - |
| **P1: Universal Portfolio** | ✅ | ✅ | Indexer/CG | N/A | ✅ | ✅ | Missing | LIVE | - |
| **P1: Universal Collateral** | ✅ | ✅ | Aave/Morpho | Real | Gate Checked | ✅ | Missing | LIVE | - |
| **P1: Lending / Borrowing** | ✅ | ✅ | Aave/Morpho | Real | Gate Checked | ✅ | Missing | LIVE | - |
| **P1: Payments** | ❌ (notice wired) | Boundary | Missing | Blocked | ❌ | ❌ | ❌ | UNAVAILABLE | PROVIDER_REQUIRED |
| **P1: Fiat / FX** | ✅ | Partial | P2P/IranBuy | Checked | ✅ | ✅ | Partial | PARTIAL | - |
| **P1: Futures** | ✅ | ✅ | Drift/dYdX | Real | Gate Checked | ✅ | ✅ | LIVE | - |
| **P1: Options** | ❌ | Boundary | Missing | Blocked | ❌ | ❌ | ❌ | UNAVAILABLE | PROVIDER_REQUIRED |
| **P1: Structured Products** | ❌ | Boundary | Missing | Blocked | ❌ | ❌ | ❌ | UNAVAILABLE | PROVIDER_REQUIRED |
| **P1: RWA Marketplace** | Partial| Boundary | Ostium(Feeds) | Blocked | ❌ | ❌ | ❌ | PARTIAL | PROVIDER_REQUIRED |
| **P1: Insurance** | ✅ | ✅ | InsurAce/Nexus| Real/Sandbox | Gate Checked | ✅ | ✅ | LIVE | - |
| **P1: Credit** | ❌ | Boundary | Missing | Blocked | ❌ | ❌ | ❌ | UNAVAILABLE | PROVIDER_REQUIRED |
| **P1: Accounting** | ✅ | Partial | Indexer | Local Storage | ✅ | ❌ | Missing | PARTIAL | - |
| **P2: Business Finance OS** | ✅ Enquiry desk + limitation notice | Boundary | Missing (settlement) | Blocked | ❌ | ❌ | Partial | UI_ONLY | PROVIDER_REQUIRED |
| **P2: Invoice Finance** | ❌ | Boundary | Missing | Blocked | ❌ | ❌ | ❌ | UNAVAILABLE | PROVIDER_REQUIRED |
| **P2: Developer Platform** | ❌ | Partial | Keys/Auth | N/A | ✅ | ❌ | ❌ | MISSING | - |
| **P3: Tokenization Factory** | ❌ | Boundary | Missing | Blocked | ❌ | ❌ | ❌ | UNAVAILABLE | PROVIDER_REQUIRED |
