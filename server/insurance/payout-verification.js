/** Independent Nexus stable-asset payout proof, pinned to official deployment ABI.
 * No API/admin assertion can substitute for the canonical receipt, the Claims
 * redeemed state, the Pool payout event and the actual bound-token transfer.
 */
import { Interface } from '../ethersLite.js';
import { verifyEvmReceipt, rpcSession } from './verification.js';
import config from './adapters/config/nexus-payout.json' with { type: 'json' };
const lower = (v) => String(v || '').toLowerCase();
const uint = (v) => /^\d+$/.test(String(v)) ? BigInt(v) : null;
const fail = (reason) => ({ verified: false, reason });
export async function verifyNexusPayout({ input, claim, coverage, reference }) {
  const amount = uint(input.amountMicro);
  const symbol = String(coverage?.currency || '').toUpperCase();
  const asset = config.assets[symbol];
  const assetAddress = config.addresses[symbol];
  const amountBase = asset && amount != null ? amount * (10n ** BigInt(asset.decimals - 6)) : null;
  if (Number(input.chainId) !== 1 || !claim || !coverage || !reference
      || claim.providerId !== 'nexus-mutual' || coverage.providerId !== 'nexus-mutual'
      || Number(claim.chainId) !== 1 || Number(coverage.chainId) !== 1
      || claim.coverageId !== coverage.coverageId || coverage.verificationVersion !== 2
      || uint(coverage.coverId) == null || amount == null || amount <= 0n
      || lower(claim.owner) !== lower(input.owner) || lower(coverage.owner) !== lower(input.owner)
      || lower(reference.owner) !== lower(input.owner) || reference.providerId !== 'nexus-mutual'
      || Number(reference.chainId) !== 1 || !asset || Number(reference.providerQuoteRaw?.buyCoverParams?.coverAsset) !== asset.coverAsset
      || (input.recipient && lower(input.recipient) !== lower(input.owner))) return fail('PAYOUT_READER_UNAVAILABLE');
  const proof = await verifyEvmReceipt({ chainId: 1, txHash: input.txHash, includeReceipt: true,
    expect: { to: config.addresses.Claims, from: input.owner, value: '0', createdAt: coverage.createdAt } });
  if (!proof.verified) return proof;
  const claims = await Interface(config.abi.Claims);
  const pool = await Interface(config.abi.Pool);
  const token = await Interface(['event Transfer(address indexed from,address indexed to,uint256 value)']);
  const events = (iface, address, name) => (proof.receipt.logs || []).flatMap((log) => {
    if (log.removed === true || lower(log.address) !== lower(address)) return [];
    try { const decoded = iface.parseLog(log); return decoded?.name === name ? [decoded.args] : []; } catch { return []; }
  });
  const payouts = events(claims, config.addresses.Claims, 'ClaimPayoutRedeemed')
    .filter((e) => lower(e.user) === lower(input.owner) && e.coverId === BigInt(coverage.coverId) && e.amount === amountBase
      && (claim.providerClaimId == null || e.claimId === uint(claim.providerClaimId)));
  // Ambiguous batches are deliberately not accepted as a single local claim.
  if (payouts.length !== 1) return fail('PAYOUT_NOT_VERIFIED');
  const payout = payouts[0];
  const rpc = rpcSession(1);
  const block = { blockHash: proof.receipt.blockHash, requireCanonical: true };
  const state = await rpc('eth_call', [{ to: config.addresses.Claims, data: claims.encodeFunctionData('getClaim', [payout.claimId]) }, block]);
  if (!state.ok) return fail('PAYOUT_NOT_VERIFIED');
  try {
    const c = claims.decodeFunctionResult('getClaim', state.result)[0];
    if (!c.payoutRedeemed || c.coverId !== BigInt(coverage.coverId) || c.coverAsset !== BigInt(asset.coverAsset) || c.amount !== amountBase) return fail('PAYOUT_NOT_VERIFIED');
  } catch { return fail('PAYOUT_NOT_VERIFIED'); }
  if (!events(pool, config.addresses.Pool, 'Payout').some((e) => lower(e.to) === lower(input.owner)
      && lower(e.assetAddress) === lower(assetAddress) && e.amount === amountBase)
      || !events(token, assetAddress, 'Transfer').some((e) => lower(e.from) === lower(config.addresses.Pool)
      && lower(e.to) === lower(input.owner) && e.value === amountBase)) return fail('PAYOUT_NOT_VERIFIED');
  return { verified: true, blockNumber: proof.blockNumber, confirmations: proof.confirmations,
    providerClaimId: payout.claimId.toString(), providerCoverId: payout.coverId.toString(),
    tokenAddress: assetAddress, amountBase: amountBase.toString(), currency: symbol, recipient: lower(input.owner),
    chainId: 1, txHash: input.txHash, verifiedAt: Date.now() };
}
