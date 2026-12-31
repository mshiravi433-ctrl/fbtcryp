import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { Interface } from 'ethers';
import { verifyNexusPayout } from '../../server/insurance/payout-verification.js';
import config from '../../server/insurance/adapters/config/nexus-payout.json';
const m = vi.hoisted(() => ({ rows: new Map() }));
vi.mock('../../server/insurance/store.js', () => ({ getFresh: async (kind,id) => m.rows.get(`${kind}:${id}`) ?? null, set: async (kind,id,value) => m.rows.set(`${kind}:${id}`, value) }));
vi.mock('../../server/insurance/provider-registry.js', () => ({ getProvider: () => ({providerId:'nexus-mutual',status:'LIVE'}), healthOf: () => ({status:'HEALTHY'}) }));
vi.mock('../../server/insurance/events.js', () => ({emit:async()=>{}}));
vi.mock('../../server/blobCache.js', () => ({upstashConfigured:()=>false}));
import { verifyReceipt } from '../../server/insurance/indexer.js';
const claims = new Interface(config.abi.Claims), pool = new Interface(config.abi.Pool);
const usdc = new Interface(['event Transfer(address indexed from,address indexed to,uint256 value)']);
const owner = `0x${'a'.repeat(40)}`, other = `0x${'b'.repeat(40)}`;
const txHash = `0x${'1'.repeat(64)}`, blockHash = `0x${'2'.repeat(64)}`;
let args, receipt, tx, state, fetcher;
const log = (iface, name, values, address) => ({ address, ...iface.encodeEventLog(iface.getEvent(name), values) });
beforeEach(() => {
  m.rows.clear();
  args = { input: { chainId: 1, txHash, owner, amountMicro: '2000000' },
    claim: { providerId: 'nexus-mutual', chainId: 1, coverageId: 'cov', owner },
    coverage: { coverageId: 'cov', providerId: 'nexus-mutual', chainId: 1, owner, coverId: '42', verificationVersion: 2, currency: 'USDC', createdAt: 1 },
    reference: { owner, providerId: 'nexus-mutual', chainId: 1, providerQuoteRaw: { buyCoverParams: { coverAsset: 6 } } } };
  receipt = { status: '0x1', blockHash, blockNumber: '0x64', transactionHash: txHash, from: owner, to: config.addresses.Claims,
    logs: [log(claims, 'ClaimPayoutRedeemed', [owner, 2000000n, 7, 42], config.addresses.Claims),
      log(pool, 'Payout', [owner, config.addresses.USDC, 2000000n], config.addresses.Pool),
      log(usdc, 'Transfer', [config.addresses.Pool, owner, 2000000n], config.addresses.USDC)] };
  tx = { hash: txHash, from: owner, to: config.addresses.Claims, chainId: '0x1', blockHash, blockNumber: '0x64', value: '0x0', input: claims.encodeFunctionData('redeemClaimPayout', [7]) };
  state = [42, 2000000n, 6, 86400, true, true];
  fetcher = vi.fn(async (_url, init) => {
    const { method } = JSON.parse(init.body);
    const results = { eth_chainId: '0x1', eth_blockNumber: '0x70', eth_getTransactionReceipt: receipt,
      eth_getTransactionByHash: tx, eth_getBlockByNumber: { hash: blockHash, number: '0x64', timestamp: '0x64' },
      eth_call: claims.encodeFunctionResult('getClaim', [state]) };
    return { ok: true, json: async () => ({ result: results[method] }) };
  }); vi.stubGlobal('fetch', fetcher);
});
afterEach(() => vi.unstubAllGlobals());
it('requires canonical receipt, redeemed claim, Pool event and actual USDC transfer for the exact cover/owner/amount', async () => {
  expect(await verifyNexusPayout(args)).toMatchObject({ verified: true, providerClaimId: '7', providerCoverId: '42', amountBase: '2000000' });
  const call = fetcher.mock.calls.map(([, init]) => JSON.parse(init.body)).find((r) => r.method === 'eth_call');
  expect(call.params[1]).toEqual({ blockHash, requireCanonical: true });
});
it.each([0, 1, 2])('refuses a successful receipt missing required proof event %s', async (index) => {
  receipt.logs.splice(index, 1); expect((await verifyNexusPayout(args)).verified).toBe(false);
});
it.each([[0, 43], [1, 2000001n], [2, 1], [4, false]])('refuses mismatching or unpaid claim state %s', async (index, value) => {
  state[index] = value; expect((await verifyNexusPayout(args)).verified).toBe(false);
});
it.each(['owner', 'amount', 'cover', 'emitter', 'removed', 'transferRecipient', 'asset', 'providerClaim'])('refuses wrong %s proof', async (field) => {
  if (field === 'owner') args.input.owner = other;
  if (field === 'amount') args.input.amountMicro = '2000001';
  if (field === 'cover') args.coverage.coverId = '43';
  if (field === 'emitter') receipt.logs[0].address = other;
  if (field === 'removed') receipt.logs[0].removed = true;
  if (field === 'transferRecipient') receipt.logs[2] = log(usdc, 'Transfer', [config.addresses.Pool, other, 2000000n], config.addresses.USDC);
  if (field === 'asset') receipt.logs[1] = log(pool, 'Payout', [owner, other, 2000000n], config.addresses.Pool);
  if (field === 'providerClaim') args.claim.providerClaimId = '8';
  expect((await verifyNexusPayout(args)).verified).toBe(false);
});
it.each(['currency', 'chain', 'periodProof', 'reference', 'asset'])('fails closed for unsupported %s', async (field) => {
  if (field === 'currency') args.coverage.currency = 'ETH';
  if (field === 'chain') args.input.chainId = 8453;
  if (field === 'periodProof') args.coverage.verificationVersion = 1;
  if (field === 'reference') args.reference = null;
  if (field === 'asset') args.reference.providerQuoteRaw.buyCoverParams.coverAsset = 0;
  expect(await verifyNexusPayout(args)).toMatchObject({ verified: false, reason: 'PAYOUT_READER_UNAVAILABLE' });
  expect(fetcher).not.toHaveBeenCalled();
});
it('does not accept a payout from a noncanonical, reverted, wrong-chain or unavailable receipt', async () => {
  receipt.status = '0x0'; expect((await verifyNexusPayout(args)).verified).toBe(false);
  receipt.status = '0x1'; tx.blockHash = `0x${'3'.repeat(64)}`; expect((await verifyNexusPayout(args)).verified).toBe(false);
  tx.blockHash = blockHash; fetcher.mockResolvedValue({ ok: true, json: async () => ({ result: '0x38' }) });
  expect((await verifyNexusPayout(args)).verified).toBe(false);
});

it('wires the real indexer to provider proof and persists an operation-bound verified payout receipt', async () => {
  m.rows.set('claims:local-claim',{...args.claim,claimId:'local-claim'});
  m.rows.set('coverage:cov',args.coverage);
  m.rows.set('provider-ledger:reference-cov',args.reference);
  const request={...args.input,kind:'payout',providerId:'nexus-mutual',claimId:'local-claim'};
  expect(await verifyReceipt(request)).toMatchObject({verified:true,providerClaimId:'7',amountBase:'2000000'});
  expect(m.rows.get(`receipts:1:${txHash}`)).toMatchObject({verified:true,claimId:'local-claim',detail:{providerClaimId:'7'}});
  await expect(verifyReceipt({...request,claimId:'another-local-claim'})).rejects.toMatchObject({code:'RECEIPT_ALREADY_PROCESSED'});
});

it('verifies DAI payouts in 18-decimal base units, never confusing micro-DAI with wei',async()=>{
  const amount=2000000n*10n**12n;
  args.coverage.currency='DAI';args.reference.providerQuoteRaw.buyCoverParams.coverAsset=1;
  state=[42,amount,1,86400,true,true];
  receipt.logs=[log(claims,'ClaimPayoutRedeemed',[owner,amount,7,42],config.addresses.Claims),
    log(pool,'Payout',[owner,config.addresses.DAI,amount],config.addresses.Pool),
    log(usdc,'Transfer',[config.addresses.Pool,owner,amount],config.addresses.DAI)];
  expect(await verifyNexusPayout(args)).toMatchObject({verified:true,currency:'DAI',amountBase:amount.toString(),tokenAddress:config.addresses.DAI});
  receipt.logs[2]=log(usdc,'Transfer',[config.addresses.Pool,owner,2000000n],config.addresses.DAI);
  expect((await verifyNexusPayout(args)).verified).toBe(false);
});
it('does not accept a currency label change as permission to verify another asset',async()=>{
  args.coverage.currency='DAI';expect((await verifyNexusPayout(args)).verified).toBe(false);expect(fetcher).not.toHaveBeenCalled();
});
