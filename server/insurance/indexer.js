/**
 * FBT Insurance OS — Blockchain indexer / verification (§25, §38).
 *
 * A payout (or coverage activation) is NEVER marked done just because a
 * provider API or a frontend says so. This layer independently verifies the
 * on-chain receipt against what FBT prepared.
 *
 * v1 runs in a clearly-labelled SANDBOX mode: sandbox providers have no real
 * chain, so verification confirms the prepared reference was acknowledged.
 * When an EVM chain + provider contract is configured (EVM_CONFIRMATIONS,
 * INSURANCE_RPC_*), real log/transaction verification would run here — the
 * method shape is identical, only the transport differs. Solana (§38) uses the
 * same interface with a different client.
 */
import { getProvider, healthOf } from './provider-registry.js';
import * as store from './store.js';
import { emit } from './events.js';
import { verifyEvmReceipt } from './verification.js';
import { bindVerifiedReceipt, receiptKey, sameReceiptBinding } from './receipt-binding.js';
import { isProduction } from './env.js';

export const SANDBOX_MODE = process.env.INSURANCE_RPC_URL ? false : true;

function requireTxHash(txHash) {
  if (!txHash || typeof txHash !== 'string') throw new Error('TX_HASH_REQUIRED');
  return txHash;
}

/** Per-provider on-chain expectations for independent verification. */
function expectationsFor(provider, input, reference) {
  const owner = String(input.owner || '').toLowerCase();
  if (provider.providerId === 'nexus-mutual') {
    const addr = provider.adapter?.addresses || {};
    return {
      to: addr.CoverBroker || null,
      nftContract: addr.CoverNFT || null,
      nftRecipient: owner || null,
      cover: reference?.providerQuoteRaw?.buyCoverParams ? {
        ...reference.providerQuoteRaw.buyCoverParams, viewer: addr.CoverViewer
      } : null
    };
  }
  if (provider.providerId === 'insurace') {
    // InsurAce Cover contract buyCoverV3: verify the tx hit the operator-
    // verified contract; cover NFT check via their CoverNFT when configured.
    return { to: provider.adapter?.coverContractFor?.(input.chainId) || null };
  }
  return {};
}

/** Do not prepare a paid buy when its coverage period cannot be proven. */
export function coverageVerificationReady(provider) {
  if (String(provider?.status).toUpperCase() === 'SANDBOX') return !isProduction;
  const a = provider?.adapter?.addresses || {};
  return provider?.providerId === 'nexus-mutual'
    && [a.CoverBroker, a.CoverNFT, a.CoverViewer].every((v) => /^0x[a-fA-F0-9]{40}$/.test(String(v || '')));
}

/**
 * verifyReceipt({ kind: 'coverage-activation'|'payout', providerId, txHash,
 *   chainId, owner, recipient?, amountMicro?, coverageId?, claimId? })
 * Returns { verified, method, txHash, at } or throws on mismatch.
 *
 * SANDBOX providers (dev/test only): simulated receipt check against the
 * prepared reference — clearly labelled, never in production.
 * LIVE providers: independent eth_getTransactionReceipt verification against
 * the provider's verified contracts (CoverNFT mint → coverId for Nexus).
 */
export async function verifyReceipt(input) {
  const txHash = requireTxHash(input.txHash);
  const provider = getProvider(input.providerId);
  if (!provider) throw new Error('PROVIDER_UNKNOWN');
  if (healthOf(provider.providerId).status === 'UNAVAILABLE') throw new Error('PROVIDER_UNAVAILABLE');

  let expected = await store.getFresh('provider-ledger', `reference-${input.coverageId || input.claimId || ''}`);
  const scopedKey = receiptKey(input.chainId, txHash);
  // Legacy hashes were not chain-scoped. Never trust them as activation proof;
  // conservatively reject reuse by a different operation during migration.
  const old = await store.getFresh('receipts', scopedKey) || await store.getFresh('receipts', txHash.toLowerCase());
  if (old?.verified && !sameReceiptBinding(old, input)) {
    throw Object.assign(new Error('RECEIPT_ALREADY_PROCESSED'), { code: 'RECEIPT_ALREADY_PROCESSED' });
  }
  const isSandboxProvider = String(provider.status || '').toUpperCase() === 'SANDBOX';

  let verified = false;
  let method;
  let detail = null;

  if (isSandboxProvider) {
    if (isProduction) throw Object.assign(new Error('SANDBOX_PROVIDER_DISABLED_IN_PRODUCTION'), { code: 'SANDBOX_PROVIDER_DISABLED_IN_PRODUCTION' });
    method = 'sandbox-simulated';
    // Sandbox (dev/test): no real chain. Accept an explicit simulated receipt
    // matching our prepared reference. Never claims a real chain confirmed
    // anything. A reference that already carries a txHash must match exactly.
    if (input.kind === 'payout') {
      const claim = await store.getFresh('claims', input.claimId);
      if (['APPROVED', 'PARTIALLY_APPROVED'].includes(claim?.status)
        || (claim?.status === 'PAID' && old?.verified && sameReceiptBinding(old, input)
          && String(claim.payoutTxHash).toLowerCase() === txHash.toLowerCase()
          && String(claim.payoutMicro) === String(input.amountMicro))) expected = claim;
    }
    verified = !!expected && expected.providerId === input.providerId && Number(expected.chainId) === Number(input.chainId)
      && String(expected.owner).toLowerCase() === String(input.owner).toLowerCase()
      && (!expected.txHash || expected.txHash === txHash);
  } else {
    method = 'on-chain-confirmation';
    const prepared = expected?.preparedTx;
    const bound = expected && expected.providerId === input.providerId
      && Number(expected.chainId) === Number(input.chainId)
      && String(expected.owner).toLowerCase() === String(input.owner).toLowerCase();
    let res;
    if (input.kind === 'coverage-activation' && (!bound || !prepared
      || Number(prepared.chainId) !== Number(input.chainId)
      || String(prepared.from).toLowerCase() !== String(input.owner).toLowerCase())) {
      res = { verified: false, reason: 'PURCHASE_INPUTS_UNAVAILABLE' };
    } else {
      const expect = expectationsFor(provider, input, expected);
      if (input.kind === 'coverage-activation') {
        // Only a server-built contract call can prove this quote's terms.
        if (!expect.to || String(expect.to).toLowerCase() !== String(prepared.to).toLowerCase()) {
          res = { verified: false, reason: 'WRONG_CONTRACT' };
        } else {
          res = await verifyEvmReceipt({ chainId: Number(input.chainId), txHash,
            expect: { ...expect, from: prepared.from, data: prepared.data,
              value: prepared.value, createdAt: expected.createdAt } });
          // No activation with invented dates. Unsupported provider readers
          // remain pending until their real coverage period can be proven.
          if (res.verified && !(res.startedAt > 0 && res.expiresAt > res.startedAt)) {
            res = { verified: false, reason: 'COVERAGE_PERIOD_UNVERIFIED' };
          }
        }
      } else {
        // A successful call to a cover contract is not proof of a payout. A
        // provider-specific reader must bind claim, recipient, asset and amount.
        if (provider.providerId === 'nexus-mutual') {
          const claim = await store.getFresh('claims', input.claimId);
          const coverage = claim ? await store.getFresh('coverage', claim.coverageId) : null;
          const reference = coverage ? await store.getFresh('provider-ledger', `reference-${coverage.coverageId}`) : null;
          const { verifyNexusPayout } = await import('./payout-verification.js');
          res = await verifyNexusPayout({ input, claim, coverage, reference });
        } else res = { verified: false, reason: 'PAYOUT_READER_UNAVAILABLE' };
      }
    }
    verified = res.verified === true;
    detail = res.verified ? { coverId: res.coverId ?? null, blockNumber: res.blockNumber ?? null,
      confirmations: res.confirmations ?? null, startedAt: res.startedAt ?? null,
      expiresAt: res.expiresAt ?? null, purchasedAt: res.purchasedAt ?? null,
      ...(input.kind === 'payout' ? { providerClaimId: res.providerClaimId, providerCoverId: res.providerCoverId,
        tokenAddress: res.tokenAddress, amountBase: res.amountBase, recipient: res.recipient } : {}) }
      : { reason: res.reason, pending: !!res.pending };
  }

  const record = {
    kind: input.kind,
    providerId: input.providerId,
    chainId: Number(input.chainId ?? 0),
    txHash,
    coverageId: input.coverageId || null,
    claimId: input.claimId || null,
    owner: String(input.owner || '').toLowerCase(),
    recipient: input.recipient || null,
    amountMicro: input.amountMicro ?? null,
    method,
    verified,
    detail,
    at: Date.now()
  };
  if (verified) await bindVerifiedReceipt(record);
  // Failed attempts must never overwrite an existing verified receipt.
  if (!old?.verified || verified) await store.set('receipts', scopedKey, record);

  await emit({
    type: input.kind === 'payout' ? 'PayoutDetected' : 'CoveragePurchaseStarted',
    wallet: input.owner,
    providerId: input.providerId,
    coverageId: input.coverageId,
    claimId: input.claimId,
    payload: record
  });

  if (!verified) {
    // Never silently mark paid (§25).
    return { verified: false, method, txHash, at: record.at, reason: detail?.reason || (method === 'sandbox-simulated' ? 'sandbox receipt mismatch' : 'on-chain verification pending'), ...(detail || {}) };
  }
  return { verified: true, method, txHash, at: record.at, ...(detail || {}) };
}

/** Replay / duplicate-tx guard: never process the same txHash twice. */
export async function receiptAlreadyProcessed(txHash, kind, chainId) {
  const rec = (chainId == null ? null : await store.getFresh('receipts', receiptKey(chainId, txHash)))
    || await store.getFresh('receipts', String(txHash).toLowerCase());
  return !!rec && (kind ? rec.kind === kind : true) && rec.verified === true;
}
