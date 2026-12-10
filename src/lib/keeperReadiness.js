import { apiBase } from './apiBase.js';
import { cowSupports } from './cowOrders.js';

export const KEEPER_READINESS_TTL_MS = 60_000;
export const KEEPER_READINESS_TIMEOUT_MS = 5_000;
const chainKey = chainId => String(chainId);
const failure = (chainId, reason) => ({ chainKey: chainKey(chainId), phase: 'unavailable', reason, canRequestSignature: false });
const bps = value => Number.isInteger(value) && value >= 0 && value <= 10_000;

// Configuration evidence only, never an execution permit or a venue-health test.
export function interpretKeeperReadiness(body, chainId, now = Date.now()) {
  const fail = reason => failure(chainId, reason);
  if (body?.schema !== 'fbt.order-capabilities.v1' || body.mode !== 'wallet-signed-conditional-orders'
    || body.executionVerified !== false || body.unattendedTradingAuthorized !== false
    || body.serverHoldsSigningKey !== false) return fail('INVALID_CAPABILITIES');
  if (typeof body.at !== 'number' || !Number.isFinite(body.at) || body.at <= 0
    || body.at > now + 30_000 || now - body.at >= KEEPER_READINESS_TTL_MS) return fail('STALE_CAPABILITIES');
  const solana = chainId === 'solana';
  if (!solana && !cowSupports(chainId)) return fail('UNSUPPORTED_CHAIN');
  const provider = solana ? body.jupiter : body.cow;
  if (typeof provider?.configured !== 'boolean' || provider.walletSignatureRequired !== true
    || provider.executionVerified !== false || provider.upstreamReachability !== 'not-checked') return fail('INVALID_CAPABILITIES');
  if (!solana && (!Array.isArray(provider.supportedChainIds)
    || !provider.supportedChainIds.includes(Number(chainId)))) return fail('UNSUPPORTED_CHAIN');
  if (!provider.configured) return {
    chainKey: chainKey(chainId), phase: 'blocked', reason: solana ? 'JUPITER_NOT_CONFIGURED' : 'COW_NOT_CONFIGURED', canRequestSignature: false
  };
  if (solana ? provider.apiVersion !== 'trigger-v1' || typeof provider.feeAccountConfigured !== 'boolean'
    || (provider.feeAccountConfigured ? !bps(provider.feeBps) : provider.feeBps !== null)
    : !bps(provider.platformFeeBps)) return fail('INVALID_CAPABILITIES');
  return {
    chainKey: chainKey(chainId), phase: 'configured', reason: null,
    provider: solana ? 'jupiter' : 'cow', canRequestSignature: true,
    checkedAt: now, expiresAt: Math.min(now + KEEPER_READINESS_TTL_MS, body.at + KEEPER_READINESS_TTL_MS),
    platformFeeBps: solana ? provider.feeBps : provider.platformFeeBps,
    executionVerified: false, upstreamVerified: false
  };
}

export function canUseKeeperReadiness(value, chainId, now = Date.now()) {
  return value?.phase === 'configured' && value.canRequestSignature === true
    && value.chainKey === chainKey(chainId) && Number.isFinite(value.checkedAt)
    && Number.isFinite(value.expiresAt) && value.checkedAt <= now + 30_000
    && now < value.expiresAt && now - value.checkedAt < KEEPER_READINESS_TTL_MS;
}

export async function readKeeperReadiness(chainId, { fetcher = fetch, signal, now = Date.now } = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, KEEPER_READINESS_TIMEOUT_MS);
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  try {
    const res = await fetcher(`${apiBase()}/orders/capabilities`, {
      method: 'GET', cache: 'no-store', headers: { accept: 'application/json' }, signal: controller.signal
    });
    if (controller.signal.aborted) return failure(chainId, 'READ_FAILED');
    if (!res.ok) return failure(chainId, 'READ_FAILED');
    const body = await res.json();
    if (controller.signal.aborted) return failure(chainId, 'READ_FAILED');
    return interpretKeeperReadiness(body, chainId, now());
  } catch { return failure(chainId, 'READ_FAILED'); }
  finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
