/**
 * FBT Insurance OS — Coverage lifecycle (§3, §14, §44, §54).
 *
 * purchase-intent → prepared (unsigned) tx → (wallet signs + settles directly
 * to provider) → on-chain verification → ACTIVE → monitoring/expiry → renew /
 * cancel / claim. Non-custodial: FBT never holds the premium.
 */
import { recoverActivation } from './activation-recovery.js';
import { createHash } from 'node:crypto';
import * as store from './store.js';
import { emit } from './events.js';
import { getProvider, providerAdapter } from './provider-registry.js';
import { fromMicro, COVERAGE_STATUS } from './constants.js';
import { verifyReceipt, coverageVerificationReady } from './indexer.js';
import { getQuote } from './service.js';
import { assertReceiptBindingStore } from './receipt-binding.js';

export function now() { return Date.now(); }

/** Automatic expiry sweep used by listing/getters. */
export function applyExpiry(cov) {
  if (cov && cov.status === COVERAGE_STATUS.ACTIVE && cov.expiresAt && now() > cov.expiresAt) {
    cov.status = COVERAGE_STATUS.EXPIRED;
    cov.expiredAt = now();
    store.set('coverage', cov.coverageId, cov).catch(() => {});
    emit({ type: 'CoverageExpired', wallet: cov.owner, coverageId: cov.coverageId, providerId: cov.providerId, payload: { coverageId: cov.coverageId } }).catch(() => {});
  }
  return cov;
}

/**
 * Create a purchase intent from a valid quote. Returns the persisted PENDING
 * coverage + the prepared unsigned transaction payload for the wallet.
 */
export async function createPurchaseIntent({ quoteId, walletAddress, idempotencyKey, recipient }) {
  const owner = String(walletAddress || '').toLowerCase();
  if (!owner || !/^0x[a-f0-9]{40}$/.test(owner)) throw Object.assign(new Error('VALID_WALLET_REQUIRED'), { code: 'BAD_WALLET' });

  const key = idempotencyKey || `default-purchase-${quoteId}`;
  if (!/^[A-Za-z0-9._:-]{8,160}$/.test(key)) throw Object.assign(new Error('IDEMPOTENCY_KEY_REQUIRED'), { code: 'IDEMPOTENCY_KEY_REQUIRED' });

  const checkpointId = createHash('sha256').update(JSON.stringify([owner,quoteId])).digest('hex');
  const claim = await store.claimIdempotent({
    operation: 'purchase', owner, key, quoteId, fingerprint: `${owner}:${quoteId}`,
    recover: async () => {
      const checkpoint = await store.getFresh('purchase-checkpoint',checkpointId);
      if (checkpoint?.version !== 1 || checkpoint.owner !== owner || checkpoint.quoteId !== quoteId
        || !checkpoint.result?.coverageId || checkpoint.result.coverageId !== checkpoint.coverage?.coverageId
        || !checkpoint.txId) return null;
      const coverageId = checkpoint.result.coverageId;
      const [cov,ref,tx] = await Promise.all([store.getFresh('coverage',coverageId),
        store.getFresh('provider-ledger',`reference-${coverageId}`),store.getFresh('tx',checkpoint.txId)]);
      // A checkpoint is written only AFTER all bookkeeping acknowledgements.
      // Fresh exact aggregates protect against stale/corrupted partial records;
      // changed/activated coverage is not permission to prepare another buy.
      if (!cov || cov.owner !== owner || cov.quoteId !== quoteId || cov.status !== COVERAGE_STATUS.PENDING
        || JSON.stringify(cov) !== JSON.stringify(checkpoint.coverage)
        || JSON.stringify(ref) !== JSON.stringify(checkpoint.reference)
        || tx?.owner !== owner || tx.quoteId !== quoteId || tx.type !== 'PURCHASE'
        || tx.payload?.coverageId !== coverageId) return null;
      return checkpoint.result;
    },
    commit: async () => {
      const res = await getQuote(quoteId);
      if (!res.ok) throw Object.assign(new Error(res.error), { code: res.error });
      const quote = res.quote;
      if (quote.walletAddress && quote.walletAddress !== owner) throw Object.assign(new Error('QUOTE_WALLET_MISMATCH'), { code: 'QUOTE_WALLET_MISMATCH' });
      const provider = getProvider(quote.provider);
      if (!provider) throw Object.assign(new Error('PROVIDER_UNKNOWN'), { code: 'PROVIDER_UNKNOWN' });
      if (!coverageVerificationReady(provider)) {
        throw Object.assign(new Error('COVERAGE_VERIFICATION_UNAVAILABLE'), { code: 'COVERAGE_VERIFICATION_UNAVAILABLE' });
      }

      await assertReceiptBindingStore();
      const coverageId = `cov-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const reference = {
        quoteId, providerId: quote.provider, chainId: quote.chainId,
        owner, recipient: recipient || quote.contractAddress || null,
        amountMicro: quote.premiumMicro, termsHash: quote.termsHash
      };

      const cov = {
        coverageId,
        owner,
        providerId: quote.provider,
        providerName: quote.providerName,
        quoteId: quote.quoteId,
        termsHash: quote.termsHash,
        protectionType: quote.protectionType,
        productId: quote.productId,
        chainId: quote.chainId,
        asset: quote.asset,
        protocol: quote.protocol,
        coverageAmountMicro: quote.coverageAmountMicro,
        coverageAmountUsd: quote.coverageAmountUsd,
        premiumMicro: quote.premiumMicro,
        premiumUsd: quote.premiumUsd,
        fbtFeeMicro: quote.fbtFeeMicro,
        totalCostMicro: quote.totalCostMicro,
        totalCostUsd: quote.totalCostUsd,
        currency: quote.currency,
        durationDays: quote.durationDays,
        deductibleMicro: quote.deductibleMicro,
        exclusions: quote.exclusions,
        conditions: quote.conditions,
        claimMethod: quote.claimMethod,
        contractAddress: quote.contractAddress,
        settlementModel: quote.settlementModel,
        status: COVERAGE_STATUS.PENDING,
        createdAt: now(),
        startedAt: null,
        expiresAt: null,
        cancelledAt: null,
        txHash: null,
        events: [{ at: now(), to: COVERAGE_STATUS.PENDING, note: 'purchase intent created' }]
      };
      const intent = await providerAdapter(quote.provider).createPurchaseIntent({ ...quote, quoteId, coverageAmountMicro: quote.coverageAmountMicro, coverageId, recipient: reference.recipient });
      const tx = await providerAdapter(quote.provider).buildPurchaseTransaction({
        quoteId, termsHash: quote.termsHash, coverageAmountMicro: quote.coverageAmountMicro,
        premiumMicro: quote.premiumMicro, recipient: reference.recipient,
        walletAddress: owner,
        providerProductId: quote.providerProductId ?? quote.productId,
        raw: quote.providerQuoteRaw || null
      });
      if (!intent?.ok || !tx?.ok) {
        const code = intent?.error || tx?.error || 'PURCHASE_INPUTS_UNAVAILABLE';
        throw Object.assign(new Error(code), { code });
      }
      const preparedTx = tx.tx || tx;
      if (!tx.sandbox && (Number(preparedTx.chainId) !== Number(cov.chainId)
        || String(preparedTx.from || '').toLowerCase() !== owner
        || !/^0x[a-fA-F0-9]{40}$/.test(String(preparedTx.to || ''))
        || !/^0x(?:[a-fA-F0-9]{2})+$/.test(String(preparedTx.data || '')))) {
        throw Object.assign(new Error('PURCHASE_INPUTS_UNAVAILABLE'), { code: 'PURCHASE_INPUTS_UNAVAILABLE' });
      }
      // Persist exactly the server-built buy request, never an approval or client input.
      // This binds amount/product/period/terms to the transaction later verified.
      const persistedReference = {
        ...reference, txHash: null, durationDays: cov.durationDays,
        preparedTx: tx.sandbox ? null : {
          chainId: Number(preparedTx.chainId), from: owner, to: preparedTx.to,
          data: preparedTx.data, value: String(preparedTx.value || '0')
        },
        providerQuoteRaw: quote.providerQuoteRaw || null,
        createdAt: cov.createdAt
      };
      await store.set('provider-ledger', `reference-${coverageId}`, persistedReference);
      await store.set('coverage', coverageId, cov);
      await store.addToOwnerList('coverage', owner, coverageId);
      const purchaseTx = await store.createTx({ owner, type: 'PURCHASE', quoteId, providerId: quote.provider, chainId: quote.chainId, state: 'QUOTE_VALID', payload: { coverageId } });

      await emit({ id: `purchase-started:${coverageId}`, type: 'CoveragePurchaseStarted', wallet: owner, providerId: quote.provider, quoteId: quote.quoteId, coverageId, payload: { coverageId, quoteId } });
      const result = { coverageId, quote, prepared: tx, intent };
      await store.set('purchase-checkpoint', checkpointId, { version: 1, owner, quoteId,
        coverage: cov, reference: persistedReference, txId: purchaseTx.txId, result });
      return result;
    }
  });
  if (!claim.ok) throw Object.assign(new Error(claim.code), { code: claim.code });
  return claim.replay ? { ...claim.result, replayed: true } : claim.result;
}

/**
 * Mark coverage ACTIVE after independent on-chain verification (§25). In v1
 * sandbox, `txHash` is the simulated receipt and verification is sandbox-mode.
 * Real EVM providers would pass a mined tx hash here.
 */
export async function activateCoverage({ coverageId, owner, txHash, chainId, idempotencyKey }) {
  const cov = await store.getFresh('coverage', coverageId);
  if (!cov) throw Object.assign(new Error('COVERAGE_NOT_FOUND'), { code: 'COVERAGE_NOT_FOUND' });
  if (!owner || cov.owner !== String(owner).toLowerCase()) throw Object.assign(new Error('UNAUTHORIZED'), { code: 'UNAUTHORIZED' });
  if (chainId != null && Number(chainId) !== Number(cov.chainId)) {
    throw Object.assign(new Error('CHAIN_MISMATCH'), { code: 'CHAIN_MISMATCH' });
  }
  const completed = cov.status !== COVERAGE_STATUS.PENDING;
  if (completed && (!['ACTIVE','EXPIRED'].includes(cov.status) || String(cov.txHash).toLowerCase() !== String(txHash).toLowerCase()
    || cov.verificationVersion !== 2)) return { coverage: applyExpiry(cov), already: true };

  const key = idempotencyKey || `activate-${coverageId}-${txHash}`;
  const claim = await store.claimIdempotent({
    operation: 'activate', owner: cov.owner, key, resourceId: coverageId,
    safeFailures: ['COVERAGE_NOT_VERIFIED'],
    fingerprint: `${coverageId}:${txHash}`,
    recover: () => recoverActivation({coverageId,owner:cov.owner,txHash}),
    commit: async () => {
      if (completed) {
        const repaired = await recoverActivation({coverageId,owner:cov.owner,txHash});
        if (!repaired) throw Object.assign(new Error('OPERATION_IN_PROGRESS'),{code:'OPERATION_IN_PROGRESS'});
        return repaired;
      }
      // Always verify the binding. A verified hash for another purchase is NOT
      // permission to activate this one, even if its calldata happens to match.
      const receipt = await verifyReceipt({
        kind: 'coverage-activation', providerId: cov.providerId, txHash,
        chainId: cov.chainId, owner: cov.owner, recipient: cov.contractAddress,
        amountMicro: cov.premiumMicro, coverageId
      });
      if (!receipt.verified) throw Object.assign(new Error('COVERAGE_NOT_VERIFIED'), { code: 'COVERAGE_NOT_VERIFIED', reason: receipt.reason || null });
      if (receipt.coverId != null) cov.coverId = receipt.coverId;
      if (receipt.blockNumber != null) cov.blockNumber = receipt.blockNumber;
      cov.verificationMethod = receipt.method || null;
      cov.verifiedAt = receipt.at || now();
      const simulated = receipt.method === 'sandbox-simulated';
      if (!simulated && !(Number.isSafeInteger(receipt.startedAt) && receipt.startedAt > 0
        && Number.isSafeInteger(receipt.expiresAt) && receipt.expiresAt > receipt.startedAt)) {
        throw Object.assign(new Error('COVERAGE_NOT_VERIFIED'), { code: 'COVERAGE_NOT_VERIFIED', reason: 'COVERAGE_PERIOD_UNVERIFIED' });
      }
      if (!simulated && receipt.startedAt > now()) {
        throw Object.assign(new Error('COVERAGE_NOT_VERIFIED'), { code: 'COVERAGE_NOT_VERIFIED', reason: 'COVERAGE_NOT_STARTED' });
      }
      cov.verificationVersion = 2;
      cov.startedAt = simulated ? now() : receipt.startedAt;
      cov.expiresAt = simulated ? cov.startedAt + cov.durationDays * 86400000 : receipt.expiresAt;
      cov.status = cov.expiresAt <= now() ? COVERAGE_STATUS.EXPIRED : COVERAGE_STATUS.ACTIVE;
      cov.txHash = txHash;
      cov.events = [...(cov.events || []), { at: now(), to: cov.status, note: 'on-chain verified' }];
      await store.set('coverage', coverageId, cov);
      await store.set('provider-ledger', `coverage-${coverageId}`, { ...cov });
      // Track in the global active set so incident detection can match it (§22).
      { const { trackCoverageForIncidents } = await import('./monitoring.js'); await trackCoverageForIncidents(coverageId); }
      await emit({ id: `coverage-activated:${coverageId}`, type: 'CoverageActivated', wallet: cov.owner, providerId: cov.providerId, coverageId, payload: { coverageId, txHash } });
      return { coverage: cov };
    }
  });
  if (!claim.ok) throw Object.assign(new Error(claim.code), { code: claim.code });
  return completed ? { ...claim.result, coverage: applyExpiry(cov), already: true } : claim.result;
}

export async function listCoverages(owner) {
  const rows = await store.listByOwner('coverage', owner);
  rows.forEach(applyExpiry);
  return rows;
}

export async function getCoverage(coverageId, owner) {
  const cov = await store.get('coverage', coverageId);
  if (!cov) return null;
  applyExpiry(cov);
  if (owner && cov.owner !== String(owner).toLowerCase()) return null;
  return cov;
}

export async function cancelCoverage({ coverageId, owner }) {
  const cov = await getCoverage(coverageId, owner);
  if (!cov) throw Object.assign(new Error('COVERAGE_NOT_FOUND'), { code: 'COVERAGE_NOT_FOUND' });
  if (![COVERAGE_STATUS.ACTIVE, COVERAGE_STATUS.PENDING].includes(cov.status)) {
    throw Object.assign(new Error('COVERAGE_NOT_CANCELLABLE'), { code: 'COVERAGE_NOT_CANCELLABLE' });
  }
  cov.status = COVERAGE_STATUS.CANCELLED;
  cov.cancelledAt = now();
  cov.events = [...(cov.events || []), { at: now(), to: COVERAGE_STATUS.CANCELLED, note: 'user cancelled' }];
  await store.set('coverage', coverageId, cov);
  await providerAdapter(cov.providerId).cancelCoverage({ coverageId }).catch(() => {});
  return cov;
}

/** Renewal is a NEW reviewed purchase, never a local extension of protection. */
export async function renewCoverage({ coverageId, owner, durationDays }) {
  if (!owner) throw Object.assign(new Error('UNAUTHORIZED'), { code: 'UNAUTHORIZED' });
  const cov = await getCoverage(coverageId, owner);
  if (!cov) throw Object.assign(new Error('COVERAGE_NOT_FOUND'), { code: 'COVERAGE_NOT_FOUND' });
  if (![COVERAGE_STATUS.ACTIVE, COVERAGE_STATUS.EXPIRED].includes(cov.status)) {
    throw Object.assign(new Error('COVERAGE_NOT_RENEWABLE'), { code: 'COVERAGE_NOT_RENEWABLE' });
  }
  const days = Number(durationDays ?? cov.durationDays);
  if (!Number.isInteger(days) || days < 1 || days > 365) {
    throw Object.assign(new Error('DURATION_OUT_OF_RANGE'), { code: 'DURATION_OUT_OF_RANGE' });
  }
  const query = new URLSearchParams({ type: cov.protectionType, chain: String(cov.chainId),
    amount: fromMicro(cov.coverageAmountMicro), duration: String(days) });
  if (cov.productId) query.set('product', cov.productId);
  return { requiresPurchase: true, renewed: false, coverageId,
    reviewPath: `/insurance/marketplace?${query.toString()}` };
}

/** Dashboard aggregates used by UI header (§ dashboard mock numbers replaced by real data). */
export async function dashboard(owner) {
  const rows = await listCoverages(owner);
  const active = rows.filter((c) => c.status === COVERAGE_STATUS.ACTIVE);
  const totalProtected = active.reduce((a, c) => a + BigInt(c.coverageAmountMicro || 0), 0n);
  const totalPremium = rows.filter((c) => c.status !== COVERAGE_STATUS.CANCELLED)
    .reduce((a, c) => a + BigInt(c.totalCostMicro || c.premiumMicro || 0), 0n);
  return {
    owner,
    totalProtectedUsd: fromMicro(totalProtected),
    activeCovers: active.length,
    totalPremiumUsd: fromMicro(totalPremium),
    active
  };
}
