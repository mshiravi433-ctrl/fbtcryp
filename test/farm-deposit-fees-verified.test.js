import { beforeEach, describe, expect, it, vi } from 'vitest';
// Exercise the future audited branch without changing the release artifact.
const mock = vi.hoisted(() => ({ info: vi.fn(), route: vi.fn() }));
vi.mock('../src/lib/splitRouterArtifact.json', () => ({ audited: true }));
vi.mock('../src/lib/defi/splitRouter', () => ({
  splitRouterAddressFor: () => '0x' + '1'.repeat(40),
  loadSplitRouterInfo: mock.info,
  routeSupplyPlan: mock.route
}));
import { prepareFarmDepositFees } from '../src/lib/defi/farmDepositFees';
const address = '0x' + '1'.repeat(40);
const plan = { steps: [{ kind: 'supply' }], checks: { amountWei: 1000000n } };
let readAllowance;
beforeEach(() => {
  vi.clearAllMocks();
  mock.info.mockResolvedValue({ address, feeBps: 30n });
  mock.route.mockImplementation(p => ({ ...p, checks: { ...p.checks, splitRouter: { feeBps: 30n } } }));
  readAllowance = vi.fn().mockResolvedValue(0n);
});
const prepare = extra => prepareFarmDepositFees(plan, { chainId: 8453, protocolId: 'aave-base', readAllowance, ...extra });
describe('configured router must not silently become a fee-free deposit', () => {
  it.each([null, {}, {address:'0x'+'2'.repeat(40),feeBps:30n}])('rejects unavailable or mismatched router metadata', async info => {
    mock.info.mockResolvedValue(info);
    await expect(prepare()).rejects.toMatchObject({code:'FARM_FEE_UNVERIFIED'});
    expect(readAllowance).not.toHaveBeenCalled();expect(mock.route).not.toHaveBeenCalled();
  });
  it.each([null, -1n, '0', undefined])('rejects unverified allowance %s',async amount=>{
    readAllowance.mockResolvedValue(amount);
    await expect(prepare()).rejects.toMatchObject({code:'FARM_FEE_UNVERIFIED'});
    expect(mock.route).not.toHaveBeenCalled();
  });
  it('blocks a plan the router did not rewrite',async()=>{
    mock.route.mockReturnValue(plan);
    await expect(prepare()).rejects.toMatchObject({code:'FARM_FEE_UNVERIFIED'});
  });
  it('retains verified fee information only after routing succeeds',async()=>{
    const result=await prepare();
    expect(readAllowance).toHaveBeenCalledWith(address);
    expect(result.checks.farmDepositFee).toEqual({mode:'routed',verified:true,feeBps:30});
  });
  it('does not require ERC20 approval for native ETH staking',async()=>{
    await prepare({chainId:1,protocolId:'lido'});
    expect(readAllowance).not.toHaveBeenCalled();
    expect(mock.route).toHaveBeenCalledWith(plan,expect.objectContaining({routerAllowanceWei:null,protocolId:'lido'}));
  });
});
