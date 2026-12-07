import { describe, it, expect, vi, beforeAll } from 'vitest';
import { equityBaseUnits, equityOrderRequest, equityOperation } from '../src/lib/intent-ai/autonomy/equityOrder.js';
import { getVenueExecutor } from '../src/lib/intent-ai/autonomy/venueExecutors.js';
import { runAction } from '../src/lib/intent-ai/executionRuntime.js';
import { buildAutonomyDrivers, warmAutonomyDrivers } from '../src/lib/intent-ai/autonomy/browserDrivers.js';

const mocks = vi.hoisted(() => ({ getOrder: vi.fn(async args => ({ transaction: 'unsigned-fixture', ...args })) }));
vi.mock('../src/lib/solana.js', () => ({ USDC_MINT: 'usdc-mint', getSolanaOrder: mocks.getOrder }));

const asset = { symbol: 'NVDAx', ticker: 'NVDA', mint: 'equity-mint', decimals: 8 };
const wallet = { connected: true, address: 'evm-owner', solana: { connected: true, address: 'solana-owner' } };
function environment() {
  const order = vi.fn(async args => ({ transaction: 'unsigned-fixture', ...args }));
  const drivers = { equity: { USDC_MINT: 'usdc-mint', resolveAsset: () => asset, getOrder: order } };
  return { drivers, order };
}
async function plan(action, env, owner = wallet) {
  const { executor, norm } = getVenueExecutor(action, env.drivers);
  expect(executor?.id).toBe('equity-solana');
  return executor.plan({ action, norm, drivers: env.drivers, wallet: owner });
}

describe('tokenised-equity order amounts and direction', () => {
  it('converts USD to integer USDC base units without floating rounding', () => {
    expect(equityBaseUnits('150.123456', 6)).toBe('150123456');
    expect(equityBaseUnits('0.00000001', 8)).toBe('1');
  });
  it.each([null, '', 0, -1, '1e6', Infinity, '0.0000001', '1.0000001', true])('rejects ambiguous USDC amount %s', value => {
    expect(() => equityBaseUnits(value, 6)).toThrow();
  });
  it('rejects missing decimals, uint64 overflow and excess precision', () => {
    for (const decimals of [null, undefined, -1, 99]) expect(() => equityBaseUnits('1', decimals)).toThrow();
    expect(() => equityBaseUnits('18446744073709551616', 0)).toThrow();
  });
  it('passes amount/taker, not the broken amountUsd/walletAddress contract', () => {
    expect(equityOrderRequest({ inputMint: 'usdc', outputMint: 'equity', amountUsd: 150, walletAddress: 'owner', usdcMint: 'usdc' }))
      .toEqual({ inputMint: 'usdc', outputMint: 'equity', amount: '150000000', taker: 'owner' });
  });
  it('requires token quantity and decimals for a sale, not its estimated USD value', () => {
    expect(equityOrderRequest({ inputMint: 'equity', outputMint: 'usdc', amount: '1.25', amountUsd: 150, inputDecimals: 8, walletAddress: 'owner', usdcMint: 'usdc' }).amount)
      .toBe('125000000');
    expect(() => equityOrderRequest({ inputMint: 'equity', outputMint: 'usdc', amountUsd: 150, inputDecimals: 8, walletAddress: 'owner', usdcMint: 'usdc' })).toThrow();
  });
  it('refuses an absent taker', () => {
    expect(() => equityOrderRequest({ inputMint: 'usdc', amountUsd: 150, usdcMint: 'usdc' })).toThrow('SOLANA_WALLET_REQUIRED');
  });
  it('buys the registry mint using USDC', async () => {
    const env = environment(); const result = await plan({ type: 'BUY_STOCK', asset: 'NVDAx', amountUsd: 150 }, env);
    expect(result.op).toBe('buy');
    expect(env.order).toHaveBeenCalledWith(expect.objectContaining({ inputMint: 'usdc-mint', outputMint: asset.mint, walletAddress: 'solana-owner' }));
  });
  it('a sale cannot accidentally execute the old buy path', async () => {
    const env = environment(); const result = await plan({ type: 'SELL_STOCK', asset: 'NVDAx', amount: '1.25', amountUnit: 'NVDAx', amountUsd: 150 }, env);
    expect(result.op).toBe('sell');
    expect(env.order).toHaveBeenCalledWith(expect.objectContaining({ inputMint: asset.mint, outputMint: 'usdc-mint', amount: '1.25', inputDecimals: 8 }));
  });
  it('routes explicit equity SELL from the strategy venue to the equity executor', async () => {
    const env = environment(); const result = await plan({ type: 'SELL', venue: 'equity-solana', asset: 'NVDAx', amount: 2, amountUnit: 'NVDAx' }, env);
    expect(result.op).toBe('sell');
  });
  it('refuses a sale without token quantity or its unit before requesting a quote', async () => {
    const env = environment();
    expect((await plan({ type: 'SELL_STOCK', asset: 'NVDAx', amountUsd: 150 }, env)).code).toBe('EQUITY_TOKEN_AMOUNT_REQUIRED');
    expect((await plan({ type: 'SELL_STOCK', asset: 'NVDAx', amount: 1 }, env)).code).toBe('EQUITY_AMOUNT_UNIT_REQUIRED');
    expect(env.order).not.toHaveBeenCalled();
  });
  it('a sell traverses the actual execution state machine and needs a chain receipt', async () => {
    const action = { type: 'SELL_STOCK', asset: 'NVDAx', amount: '1.25', amountUnit: 'NVDAx', amountUsd: 150, chainId: 501 };
    const env = environment();
    const send = vi.fn(async () => ({ ok: true, signature: 'fixture-signature' }));
    env.drivers.equity.signAndLand = send;
    env.drivers.equity.confirmSignature = async () => ({ ok: true, slot: 12345, confirmations: 32 });
    const confirmed = await runAction(action, { wallet, drivers: env.drivers });
    expect(confirmed.success).toBe(true);
    expect(env.order).toHaveBeenCalledWith(expect.objectContaining({ inputMint: asset.mint, outputMint: 'usdc-mint', amount: '1.25' }));
    env.drivers.equity.confirmSignature = async () => ({ ok: true });
    const unknown = await runAction(action, { wallet, drivers: env.drivers });
    expect(unknown.success).toBe(false);
    expect(unknown.error?.code).toBe('CONFIRMATION_FAILED');
  });
  it('EVM connection alone is not a Solana wallet', async () => {
    const env = environment(); const result = await plan({ type: 'STOCKS', asset: 'NVDAx', amountUsd: 150 }, env, { connected: true, address: '0xowner' });
    expect(result.code).toBe('SOLANA_WALLET_REQUIRED');
    expect(env.order).not.toHaveBeenCalled();
  });
  it('refuses contradictory or unknown operation hints', () => {
    expect(equityOperation({ type: 'SELL_STOCK', op: 'buy' })).toBe(null);
    expect(equityOperation({ type: 'STOCKS', op: 'short' })).toBe(null);
    expect(equityOperation({ type: 'STOCKS', side: 'sell' })).toBe('sell');
  });
});

describe('actual browser-driver boundary', () => {
  beforeAll(async () => { await warmAutonomyDrivers(); });
  it('the browser binding passes the exact low-level getSolanaOrder contract', async () => {
    const drivers = buildAutonomyDrivers({ equityAssets: [asset] });
    await drivers.equity.getOrder({ inputMint: 'usdc-mint', outputMint: asset.mint, amountUsd: 150, walletAddress: 'solana-owner' });
    expect(mocks.getOrder).toHaveBeenLastCalledWith({ inputMint: 'usdc-mint', outputMint: asset.mint, amount: '150000000', taker: 'solana-owner' });
    await drivers.equity.getOrder({ inputMint: asset.mint, outputMint: 'usdc-mint', amount: '1.25', inputDecimals: 8, walletAddress: 'solana-owner' });
    expect(mocks.getOrder).toHaveBeenLastCalledWith({ inputMint: asset.mint, outputMint: 'usdc-mint', amount: '125000000', taker: 'solana-owner' });
  });
});
