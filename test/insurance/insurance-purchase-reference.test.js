import { beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ rows: new Map(), provider: null, getQuote: vi.fn(), claim: vi.fn(), storeReady: vi.fn() }));
vi.mock('../../server/insurance/store.js', () => ({
  get: async (k, id) => m.rows.get(`${k}:${id}`) ?? null,
  getFresh: async (k, id) => m.rows.get(`${k}:${id}`) ?? null,
  set: async (k, id, v) => { m.rows.set(`${k}:${id}`, structuredClone(v)); },
  addToOwnerList: vi.fn(async () => {}), createTx: vi.fn(async () => ({txId:'purchase-tx'})), claimIdempotent: (...a) => m.claim(...a)
}));
vi.mock('../../server/insurance/service.js', () => ({ getQuote: (...a) => m.getQuote(...a) }));
vi.mock('../../server/insurance/events.js', () => ({ emit: async () => {} }));
vi.mock('../../server/insurance/provider-registry.js', () => ({
  getProvider: () => m.provider, providerAdapter: () => m.provider.adapter, healthOf: () => ({ status: 'HEALTHY' })
}));
vi.mock('../../server/insurance/receipt-binding.js', () => ({
  assertReceiptBindingStore: (...a) => m.storeReady(...a), receiptKey: vi.fn(), sameReceiptBinding: vi.fn(), bindVerifiedReceipt: vi.fn()
}));
import { createPurchaseIntent } from '../../server/insurance/coverage.js';
const owner = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const broker = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const prepared = { ok: true, sandbox: false, unsigned: true, tx: { chainId: 1, from: owner, to: broker, data: '0x12345678', value: '0' } };
let quote;
beforeEach(() => {
  m.rows.clear(); vi.clearAllMocks(); m.storeReady.mockResolvedValue(undefined);
  m.claim.mockImplementation(async ({ commit }) => ({ ok: true, result: await commit() }));
  quote = { quoteId: 'q-ref', provider: 'nexus-mutual', walletAddress: owner, chainId: 1, durationDays: 28,
    coverageAmountMicro: '1000000000', premiumMicro: '1000000', termsHash: 'terms',
    providerQuoteRaw: { buyCoverParams: { productId: 97, coverAsset: 6, amount: '1000000000', period: 28 * 86400 } } };
  m.getQuote.mockResolvedValue({ ok: true, quote });
  m.provider = { providerId: 'nexus-mutual', status: 'LIVE', adapter: {
    addresses: { CoverBroker: broker, CoverNFT: owner, CoverViewer: owner },
    createPurchaseIntent: vi.fn(async () => ({ ok: true })), buildPurchaseTransaction: vi.fn(async () => structuredClone(prepared))
  } };
});
const create = () => createPurchaseIntent({ quoteId: 'q-ref', walletAddress: owner, idempotencyKey: 'buy-q-ref' });
describe('purchase preparation captures immutable server evidence before wallet use', () => {
  it('persists the exact buy, intended chain, owner and raw provider terms', async () => {
    const result = await create();
    const ref = m.rows.get(`provider-ledger:reference-${result.coverageId}`);
    expect(ref.preparedTx).toEqual(prepared.tx);
    expect(ref.providerQuoteRaw).toEqual(quote.providerQuoteRaw);
    expect(ref.durationDays).toBe(28);
    expect(ref.owner).toBe(owner);
    expect(ref.createdAt).toBeGreaterThan(0);
    expect(m.rows.get(`coverage:${result.coverageId}`).status).toBe('PENDING');
  });
  it('an idempotent preparation replay still includes the unsigned request for recovery', async () => {
    const first = await create();
    m.claim.mockResolvedValueOnce({ ok: true, replay: true, result: first });
    expect(await create()).toMatchObject({ coverageId: first.coverageId, prepared, replayed: true });
  });
  it('does not leave a pending coverage when the provider failed to build the buy', async () => {
    m.provider.adapter.buildPurchaseTransaction.mockResolvedValue({ ok: false, error: 'PURCHASE_INPUTS_UNAVAILABLE' });
    await expect(create()).rejects.toMatchObject({ code: 'PURCHASE_INPUTS_UNAVAILABLE' });
    expect([...m.rows.keys()].some((k) => k.startsWith('coverage:'))).toBe(false);
  });
  it('blocks payment preparation for providers without a real period verifier', async () => {
    m.provider.providerId = 'insurace';
    await expect(create()).rejects.toMatchObject({ code: 'COVERAGE_VERIFICATION_UNAVAILABLE' });
    expect(m.provider.adapter.buildPurchaseTransaction).not.toHaveBeenCalled();
  });
  it('refuses an unrecordable purchase before calling the provider builder', async () => {
    m.storeReady.mockRejectedValue(Object.assign(new Error('unavailable'), { code: 'RECEIPT_STORE_UNAVAILABLE' }));
    await expect(create()).rejects.toMatchObject({ code: 'RECEIPT_STORE_UNAVAILABLE' });
    expect(m.provider.adapter.buildPurchaseTransaction).not.toHaveBeenCalled();
  });
  it.each(['chainId', 'from'])('refuses prepared buy with mismatched %s', async (field) => {
    m.provider.adapter.buildPurchaseTransaction.mockResolvedValue({ ...prepared, tx: { ...prepared.tx, [field]: field === 'chainId' ? 56 : broker } });
    await expect(create()).rejects.toMatchObject({ code: 'PURCHASE_INPUTS_UNAVAILABLE' });
  });
});

it('writes the recovery checkpoint last and recovers its exact pending coverage/reference/transaction without calling a provider', async () => {
  const { createTx }=await import('../../server/insurance/store.js');
  createTx.mockImplementationOnce(async(input)=>{const tx={...input,txId:'purchase-tx'};m.rows.set('tx:purchase-tx',tx);return tx;});
  const first=await create();
  const checkpoint=[...m.rows.entries()].find(([k])=>k.startsWith('purchase-checkpoint:'));
  expect(checkpoint[1]).toMatchObject({version:1,owner,quoteId:'q-ref',txId:'purchase-tx',result:first});
  expect([...m.rows.keys()].at(-1)).toBe(checkpoint[0]);
  const builder=m.provider.adapter.buildPurchaseTransaction;
  builder.mockClear();m.getQuote.mockClear();
  m.claim.mockImplementationOnce(async({recover})=>({ok:true,replay:true,result:await recover()}));
  expect(await create()).toMatchObject({...first,replayed:true});
  expect(builder).not.toHaveBeenCalled();expect(m.getQuote).not.toHaveBeenCalled();
});
it.each(['checkpoint','owner','quote','coverage','reference','transaction','activated'])('does not recover a missing or inconsistent %s', async (field) => {
  const { createTx }=await import('../../server/insurance/store.js');
  createTx.mockImplementationOnce(async(input)=>{const tx={...input,txId:'purchase-tx'};m.rows.set('tx:purchase-tx',tx);return tx;});
  const first=await create();
  const [key,checkpoint]=[...m.rows.entries()].find(([k])=>k.startsWith('purchase-checkpoint:'));
  if(field==='checkpoint')m.rows.delete(key);
  if(field==='owner')checkpoint.owner=broker;
  if(field==='quote')checkpoint.quoteId='another-quote';
  if(field==='coverage')m.rows.delete(`coverage:${first.coverageId}`);
  if(field==='reference')m.rows.get(`provider-ledger:reference-${first.coverageId}`).preparedTx.data='0x9999';
  if(field==='transaction')m.rows.delete('tx:purchase-tx');
  if(field==='activated')m.rows.get(`coverage:${first.coverageId}`).status='ACTIVE';
  let recovered;
  m.claim.mockImplementationOnce(async({recover})=>{recovered=await recover();return {ok:false,code:'PURCHASE_IN_PROGRESS'};});
  await expect(create()).rejects.toMatchObject({code:'PURCHASE_IN_PROGRESS'});expect(recovered).toBeNull();
  expect(m.provider.adapter.buildPurchaseTransaction).toHaveBeenCalledOnce();
});
