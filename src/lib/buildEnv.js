/**
 * BUILD-TIME ENV, READ BY LITERAL KEY
 * ---------------------------------------------------------------------------
 * Vite replaces `import.meta.env.VITE_FOO` with the literal value of `VITE_FOO`
 * — but ONLY when the key is written out literally in the source. The moment a
 * module writes `import.meta.env?.[name]` (or hands `import.meta.env` itself to
 * a function), the key is not knowable at build time, so Rollup inlines the
 * WHOLE env object — every `VITE_*` variable the build carries: payout and
 * fee-router address tables, allowlists, RPC URLs, project ids, everything —
 * into that chunk, whether the code reads it or not.
 *
 * Measured, not guessed (2026-11-29, eight throwaway `VITE_PROBE*` variables of
 * ~180 bytes each against `npm run build`):
 *
 *   · 1 440 bytes of extra env  →  first paint grew by 4 570 bytes;
 *   · the entry chunk carried the probe values in THREE separate copies, one
 *     per eager module that read env by computed key
 *     (`scripts/check-first-paint.mjs` measured 1848.13 → 1852.70 KB);
 *   · on Vercel the same three copies carry the project's real env (payout
 *     tables, RPC hosts, ids), which is why the same source measured
 *     1860.99 KB there against a 1860 KB ceiling — the deployment failed the
 *     first-paint gate while the sandbox build passed it.
 *
 * So every reader in the eager graph asks this module instead. Each key below
 * is written literally, so Vite inlines exactly the value that is used, once,
 * and the env object itself never reaches a chunk.
 *
 * The snapshot is a FUNCTION, not a module-level constant: under Vite it folds
 * to a constant literal, and under vitest/`vi.stubEnv` it reads the live
 * `import.meta.env` on every call — which is what the tests rely on.
 *
 * `import.meta.env` is `undefined` outside a Vite/vitest context (plain
 * `node --test` importing a client module directly), so the literal reads are
 * wrapped in try/catch and degrade to "nothing configured" — the same answer
 * the old `typeof import.meta !== 'undefined'` guards produced.
 */

const snapshot = () => {
  try {
    return {
      BASE_URL: import.meta.env.BASE_URL,

      /* Farm rollout flags — src/lib/features.js */
      VITE_ENABLE_AAVE_BASE_SUPPLY: import.meta.env.VITE_ENABLE_AAVE_BASE_SUPPLY,
      VITE_ENABLE_AAVE_ARBITRUM_SUPPLY: import.meta.env.VITE_ENABLE_AAVE_ARBITRUM_SUPPLY,
      VITE_ENABLE_COMPOUND_BASE_SUPPLY: import.meta.env.VITE_ENABLE_COMPOUND_BASE_SUPPLY,
      VITE_ENABLE_MORPHO_BASE_SUPPLY: import.meta.env.VITE_ENABLE_MORPHO_BASE_SUPPLY,
      VITE_ENABLE_LIDO_STAKE: import.meta.env.VITE_ENABLE_LIDO_STAKE,
      VITE_ENABLE_SPOT_TRADE: import.meta.env.VITE_ENABLE_SPOT_TRADE,
      VITE_ENABLE_SPOT_DEPTH: import.meta.env.VITE_ENABLE_SPOT_DEPTH,
      VITE_ENABLE_DYDX_TPSL: import.meta.env.VITE_ENABLE_DYDX_TPSL,
      VITE_ENABLE_FUTURES_HISTORY: import.meta.env.VITE_ENABLE_FUTURES_HISTORY,
      VITE_AAVE_BASE_SUPPLY_PUBLIC: import.meta.env.VITE_AAVE_BASE_SUPPLY_PUBLIC,
      VITE_AAVE_ARB_SUPPLY_PUBLIC: import.meta.env.VITE_AAVE_ARB_SUPPLY_PUBLIC,
      VITE_COMPOUND_BASE_SUPPLY_PUBLIC: import.meta.env.VITE_COMPOUND_BASE_SUPPLY_PUBLIC,
      VITE_MORPHO_BASE_SUPPLY_PUBLIC: import.meta.env.VITE_MORPHO_BASE_SUPPLY_PUBLIC,
      VITE_LIDO_STAKE_PUBLIC: import.meta.env.VITE_LIDO_STAKE_PUBLIC,

      /* Payout addresses — src/lib/payout.js */
      VITE_PAYOUT_EVM: import.meta.env.VITE_PAYOUT_EVM,
      VITE_PAYOUT_ETHEREUM: import.meta.env.VITE_PAYOUT_ETHEREUM,
      VITE_PAYOUT_BSC: import.meta.env.VITE_PAYOUT_BSC,
      VITE_PAYOUT_ARBITRUM: import.meta.env.VITE_PAYOUT_ARBITRUM,
      VITE_PAYOUT_BASE: import.meta.env.VITE_PAYOUT_BASE,
      VITE_PAYOUT_OPTIMISM: import.meta.env.VITE_PAYOUT_OPTIMISM,
      VITE_PAYOUT_POLYGON: import.meta.env.VITE_PAYOUT_POLYGON,
      VITE_PAYOUT_AVALANCHE: import.meta.env.VITE_PAYOUT_AVALANCHE,
      VITE_PAYOUT_SCROLL: import.meta.env.VITE_PAYOUT_SCROLL,
      VITE_PAYOUT_ZKSYNC: import.meta.env.VITE_PAYOUT_ZKSYNC,
      VITE_PAYOUT_SOLANA: import.meta.env.VITE_PAYOUT_SOLANA,
      VITE_PAYOUT_TRON: import.meta.env.VITE_PAYOUT_TRON,

      /* Fee routers — src/lib/chains.js */
      VITE_FEE_ROUTERS: import.meta.env.VITE_FEE_ROUTERS,
      VITE_FEE_ROUTER_ADDRESS: import.meta.env.VITE_FEE_ROUTER_ADDRESS,

      /* Vault display config — src/lib/vault.js */
      VITE_FBT_VAULT_ADDRESS: import.meta.env.VITE_FBT_VAULT_ADDRESS,
      VITE_FBT_VAULT_CHAIN: import.meta.env.VITE_FBT_VAULT_CHAIN,
      VITE_FBT_VAULT_FEE: import.meta.env.VITE_FBT_VAULT_FEE,

      /* Split router — src/lib/defi/splitRouter.js */
      VITE_FBT_SPLIT_ROUTER_ETHEREUM: import.meta.env.VITE_FBT_SPLIT_ROUTER_ETHEREUM,
      VITE_FBT_SPLIT_ROUTER_BASE: import.meta.env.VITE_FBT_SPLIT_ROUTER_BASE,
      VITE_FBT_SPLIT_ROUTER_ARBITRUM: import.meta.env.VITE_FBT_SPLIT_ROUTER_ARBITRUM,

      /* Affiliate / referral ids */
      VITE_AFFILIATE_LEDGER: import.meta.env.VITE_AFFILIATE_LEDGER,
      VITE_AFFILIATE_TREZOR: import.meta.env.VITE_AFFILIATE_TREZOR,
      VITE_GMX_REF_CODE: import.meta.env.VITE_GMX_REF_CODE,
      VITE_AVANTIS_REF_CODE: import.meta.env.VITE_AVANTIS_REF_CODE,
      VITE_UTEX_CAMPAIGN_ID: import.meta.env.VITE_UTEX_CAMPAIGN_ID,
      VITE_THOR_AFFILIATE: import.meta.env.VITE_THOR_AFFILIATE,
      VITE_THOR_AFFILIATE_BPS: import.meta.env.VITE_THOR_AFFILIATE_BPS,
      VITE_CRYPTOREFILLS_PARTNER_ID: import.meta.env.VITE_CRYPTOREFILLS_PARTNER_ID,
      VITE_MERCURYO_WIDGET_ID: import.meta.env.VITE_MERCURYO_WIDGET_ID,

      /* Rewards season — src/lib/rewards/season.js */
      VITE_REWARDS_SEASON_FUNDED: import.meta.env.VITE_REWARDS_SEASON_FUNDED,
      VITE_REWARDS_SEASON_POOL: import.meta.env.VITE_REWARDS_SEASON_POOL,
      VITE_REWARDS_SEASON_TOKEN: import.meta.env.VITE_REWARDS_SEASON_TOKEN,

      /* Collateral loop kill switches — src/lib/loopFeatureFlags.js */
      VITE_COLLATERAL_LOOP_CALCULATOR_ENABLED: import.meta.env.VITE_COLLATERAL_LOOP_CALCULATOR_ENABLED,
      VITE_COLLATERAL_LOOP_EXECUTION_ENABLED: import.meta.env.VITE_COLLATERAL_LOOP_EXECUTION_ENABLED,
      VITE_COLLATERAL_LOOP_ALLOWLIST: import.meta.env.VITE_COLLATERAL_LOOP_ALLOWLIST,

      /* Telegram bot identity — src/lib/telegramBot.js (public by design) */
      VITE_TELEGRAM_BOT_USERNAME: import.meta.env.VITE_TELEGRAM_BOT_USERNAME,
      VITE_TELEGRAM_BOT_ID: import.meta.env.VITE_TELEGRAM_BOT_ID
    };
  } catch {
    return {};
  }
};

/** The value of one build-time `VITE_*` key, or `undefined` when unset. */
export function buildEnv(key) {
  return snapshot()[key];
}
