/** Real indexer + EVM verifier + receipt binding, fake JSON-RPC and KV only. */
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { Interface } from 'ethers';
const m = vi.hoisted(() => ({ rows: new Map(), provider: null }));
vi.mock('../../server/insurance/store.js', () => ({
  get: async (kind, id) => structuredClone(m.rows.get(`${kind}:${id}`) ?? null),
  getFresh: async (kind, id) => structuredClone(m.rows.get(`${kind}:${id}`) ?? null),
  set: async (kind, id, value) => { m.rows.set(`${kind}:${id}`, structuredClone(value)); }
}));
vi.mock('../../server/insurance/provider-registry.js', () => ({
  getProvider: () => m.provider, healthOf: () => ({ status: 'HEALTHY' })
}));
vi.mock('../../server/insurance/events.js', () => ({ emit: async () => {} }));
vi.mock('../../server/blobCache.js', () => ({ upstashConfigured: () => false, upstashCommand: vi.fn() }));
import { verifyReceipt } from '../../server/insurance/indexer.js';
import { verifyEvmReceipt } from '../../server/insurance/verification.js';
const owner = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const broker = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const nft = '0xcccccccccccccccccccccccccccccccccccccccc';
const viewer = '0xdddddddddddddddddddddddddddddddddddddddd';
const txHash = `0x${'1'.repeat(64)}`;
const blockHash = `0x${'2'.repeat(64)}`;
const iface = new Interface(['function getCovers(uint256[]) view returns (tuple(uint256 coverId,uint256 productId,uint256 coverAsset,uint256 amount,uint256 start,uint256 period,uint256 gracePeriod,uint256 originalCoverId,uint256 latestCoverId)[])']);
let receipt, tx, block, cover, rpc, input, reference;
beforeEach(() => {
  m.rows.clear();
  const start = Math.floor(Date.now() / 1000) - 10;
  m.provider = { providerId: 'nexus-mutual', status: 'LIVE', adapter: { addresses: { CoverBroker: broker, CoverNFT: nft, CoverViewer: viewer } } };
  input = { kind: 'coverage-activation', providerId: 'nexus-mutual', chainId: 1, owner, coverageId: 'binding-cover', txHash };
  reference = { owner, chainId: 1, providerId: input.providerId, createdAt: start * 1000 - 1000,
    preparedTx: { from: owner, chainId: 1, to: broker, data: '0x12345678', value: '0' },
    providerQuoteRaw: { buyCoverParams: { productId: 97, coverAsset: 6, amount: '5000000000', period: 28 * 86400 } } };
  m.rows.set('provider-ledger:reference-binding-cover', reference);
  receipt = { status: '0x1', blockNumber: '0xf8', blockHash, transactionHash: txHash, to: broker, from: owner,
    logs: [{ address: nft, topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', `0x${'0'.repeat(64)}`, `0x${owner.slice(2).padStart(64, '0')}`, `0x${'2a'.padStart(64, '0')}`] }] };
  tx = { hash: txHash, blockNumber: '0xf8', blockHash, chainId: '0x1', to: broker, from: owner, input: '0x12345678', value: '0x0' };
  block = { number: '0xf8', hash: blockHash, timestamp: `0x${start.toString(16)}` };
  cover = [42, 97, 6, 5000000000n, start, 28 * 86400, 0, 42, 42];
  rpc = vi.fn(async (_url, init) => {
    const { method } = JSON.parse(init.body);
    const result = { eth_chainId: '0x1', eth_blockNumber: '0x100', eth_getTransactionReceipt: receipt,
      eth_getTransactionByHash: tx, eth_getBlockByNumber: block,
      eth_call: iface.encodeFunctionResult('getCovers', [[cover]]) }[method];
    return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result }) };
  });
  vi.stubGlobal('fetch', rpc);
});
afterEach(() => vi.unstubAllGlobals());
describe('purchase receipt is bound to the exact business operation', () => {
  it('verifies the actual purchase, NFT, product, asset, amount, period and chain times', async () => {
    const result = await verifyReceipt(input);
    expect(result).toMatchObject({ verified: true, coverId: '42', startedAt: Number(cover[4]) * 1000,
      expiresAt: Number(cover[4] + cover[5]) * 1000 });
    expect(m.rows.get(`receipts:1:${txHash}`)).toMatchObject({ verified: true, coverageId: 'binding-cover' });
    const calls = rpc.mock.calls.map(([, i]) => JSON.parse(i.body));
    expect(calls.find((c) => c.method === 'eth_call').params[1]).toBe('0xf8');
  });
  it.each(['coverageId', 'owner', 'providerId', 'chainId'])('refuses legacy verified receipt with different %s', async (field) => {
    const legacy = { ...input, verified: true, [field]: field === 'chainId' ? 56 : 'other-operation' };
    m.rows.set(`receipts:${txHash}`, legacy);
    await expect(verifyReceipt(input)).rejects.toMatchObject({ code: 'RECEIPT_ALREADY_PROCESSED' });
    expect(rpc).not.toHaveBeenCalled();
    expect(m.rows.get(`receipts:${txHash}`)).toEqual(legacy);
  });
  it('allows retry of the same operation after a partial store failure, never another cover', async () => {
    expect((await verifyReceipt(input)).verified).toBe(true);
    expect((await verifyReceipt(input)).verified).toBe(true);
    m.rows.set('provider-ledger:reference-another-cover', reference);
    await expect(verifyReceipt({ ...input, coverageId: 'another-cover' })).rejects.toMatchObject({ code: 'RECEIPT_ALREADY_PROCESSED' });
  });
  it('two simultaneous operations cannot consume the same transaction', async () => {
    const uniqueHash = `0x${'9'.repeat(64)}`;
    receipt.transactionHash = uniqueHash; tx.hash = uniqueHash;
    m.rows.set('provider-ledger:reference-race-other', reference);
    const results = await Promise.allSettled([
      verifyReceipt({ ...input, txHash: uniqueHash }),
      verifyReceipt({ ...input, txHash: uniqueHash, coverageId: 'race-other' })
    ]);
    expect(results.filter((r) => r.status === 'fulfilled' && r.value.verified)).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected').reason.code).toBe('RECEIPT_ALREADY_PROCESSED');
  });
  it('old pending records with no server purchase reference cannot activate', async () => {
    m.rows.clear();
    expect(await verifyReceipt(input)).toMatchObject({ verified: false, reason: 'PURCHASE_INPUTS_UNAVAILABLE' });
    expect(rpc).not.toHaveBeenCalled();
  });
  it.each(['input', 'value', 'from', 'to', 'chainId', 'blockHash'])('rejects a different transaction %s', async (field) => {
    tx[field] = ({ input: '0xabcd', value: '0x1', from: broker, to: owner, chainId: '0x38', blockHash: `0x${'3'.repeat(64)}` })[field];
    expect((await verifyReceipt(input)).verified).toBe(false);
  });
  it.each([[1, 98], [2, 1], [3, 4000000000n], [5, 86400]])('rejects mismatching on-chain cover field %s', async (index, value) => {
    cover[index] = value;
    expect(await verifyReceipt(input)).toMatchObject({ verified: false, reason: 'COVERAGE_TERMS_MISMATCH' });
  });
  it('rejects the wrong NFT owner even when the provider contract succeeded', async () => {
    receipt.logs[0].topics[2] = `0x${broker.slice(2).padStart(64, '0')}`;
    expect(await verifyReceipt(input)).toMatchObject({ verified: false, reason: 'COVER_NFT_NOT_MINTED_TO_OWNER' });
  });
  it('does not substitute local activation time when the provider period reader fails', async () => {
    rpc.mockImplementation(async (_url, init) => {
      const { method } = JSON.parse(init.body);
      if (method === 'eth_call') throw new Error('offline');
      const result = { eth_chainId: '0x1', eth_blockNumber: '0x100', eth_getTransactionReceipt: receipt,
        eth_getTransactionByHash: tx, eth_getBlockByNumber: block }[method];
      return { ok: true, json: async () => ({ result }) };
    });
    expect(await verifyReceipt(input)).toMatchObject({ verified: false, reason: 'COVERAGE_PERIOD_UNVERIFIED' });
  });
  it('fails closed rather than verifying a different chain via a configured RPC', async () => {
    rpc.mockResolvedValue({ ok: true, json: async () => ({ result: '0x38' }) });
    expect(await verifyEvmReceipt({ chainId: 1, txHash })).toMatchObject({ verified: false, reason: 'RPC_UNAVAILABLE' });
  });
  it('treats a missing receipt as pending instead of an RPC success', async () => {
    receipt = null;
    expect(await verifyEvmReceipt({ chainId: 1, txHash })).toMatchObject({ verified: false, reason: 'RECEIPT_NOT_FOUND', pending: true });
  });
});

it('does not mistake a successful cover-contract call for a live payout to the claimant', async () => {
  m.rows.set('claims:payout-claim', { status: 'APPROVED', owner, providerId: 'nexus-mutual', chainId: 1, approvedPayoutMicro: '1000000' });
  const result = await verifyReceipt({ kind: 'payout', providerId: 'nexus-mutual', owner, chainId: 1, txHash, claimId: 'payout-claim', amountMicro: '1000000' });
  expect(result).toMatchObject({ verified: false, reason: 'PAYOUT_READER_UNAVAILABLE' });
});
