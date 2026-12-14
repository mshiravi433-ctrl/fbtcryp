import { describe, expect, it } from 'vitest';
import { Interface, MaxUint256, getAddress } from 'ethers';
import { AAVE_USDC_MARKETS, matchesAaveUsdcMarket } from '../src/lib/defi/aaveUsdcMarkets';
import { createAaveUsdcAdapter } from '../src/lib/defi/createAaveUsdcAdapter';
import { encodeReserveConfig, makeAaveProvider } from './helpers/aaveMockProvider.mjs';
import { inspectFarmRollout } from '../scripts/farm-rollout-policy.mjs';
const OWNER = '0x'+'1'.repeat(40);
const U = 1000000n;
export function providerFor(m, extra={}) {
  return makeAaveProvider({chainId:m.chainId,pool:m.pool,addressesProvider:m.addressesProvider,aToken:m.aUsdc,
    usdc:m.usdc,pinnedPool:m.pool,pinnedAToken:m.aUsdc,
    configBitmap:encodeReserveConfig({active:true,decimals:6,supplyCapWhole:10000000n}),
    usdcBalanceWei:500n*U,aTokenBalanceWei:25n*U,totalSupplyWei:100000n*U,...extra});
}
const poolABI=new Interface(['function supply(address,uint256,address,uint16)','function withdraw(address,uint256,address)']);
const erc20=new Interface(['function approve(address,uint256)']);
for (const m of AAVE_USDC_MARKETS) describe(m.id,()=>{
  const adapter=createAaveUsdcAdapter(m);
  it('has EIP55 pins and only matches the native single USDC market',()=>{
    for(const addr of [m.pool,m.addressesProvider,m.aUsdc,m.usdc]) expect(getAddress(addr)).toBe(addr);
    const row={project:'aave-v3',chain:m.chain,symbol:'USDC'};
    expect(matchesAaveUsdcMarket(m,row)).toBe(true);
    expect(matchesAaveUsdcMarket(m,{...row,underlyingTokens:[m.usdc]})).toBe(true);
    for(const extra of [{symbol:'USDC.E'},{symbol:'USDC-WETH'},{ilRisk:true},{exposure:'multi'},
      {project:'aave-v2'},{chain:'Base'},{underlyingTokens:['0x'+'2'.repeat(40)]}]) {
      expect(matchesAaveUsdcMarket(m,{...row,...extra})).toBe(false);
    }
  });
  it('verifies the deployment and reports real read values, not projected income',async()=>{
    const provider=providerFor(m);
    expect(await adapter.verifyDeployment(provider)).toMatchObject({ok:true,chainId:m.chainId,aUsdc:m.aUsdc});
    expect(await adapter.getPosition(provider,OWNER)).toMatchObject({aTokenBalance:25n*U,suppliedUsd:25,accruedSinceUsdc:null,healthFactor:null});
    expect(await adapter.getReserveStatus(provider)).toMatchObject({active:true,paused:false,supplyApyPct:5});
  });
  it('builds exact approval + supply and always pays the connected owner',async()=>{
    const p=await adapter.buildSupplyPlan({provider:providerFor(m),owner:OWNER,amountUsdc:'5.123456',nativeBalance:10n**18n});
    expect(p.checks.blocked).toEqual([]);expect(p.steps.map(s=>s.kind)).toEqual(['approve','supply']);
    expect(p.steps[0].to).toBe(m.usdc);expect(p.steps[1].to).toBe(m.pool);
    expect([...erc20.decodeFunctionData('approve',p.steps[0].data)]).toEqual([m.pool,5123456n]);
    expect([...poolABI.decodeFunctionData('supply',p.steps[1].data)]).toEqual([m.usdc,5123456n,OWNER,0n]);
  });
  it('does not ask for approval when the existing exact allowance is enough',async()=>{
    const p=await adapter.buildSupplyPlan({provider:providerFor(m,{allowanceWei:5n*U}),owner:OWNER,amountUsdc:'5',nativeBalance:10n**18n});
    expect(p.steps.map(s=>s.kind)).toEqual(['supply']);
  });
  it.each(['1.1234567','-1','1e6','NaN','0'])('rejects invalid or overprecision input %s',async amountUsdc=>{
    const p=await adapter.buildSupplyPlan({provider:providerFor(m),owner:OWNER,amountUsdc,nativeBalance:10n**18n});
    expect(p.steps).toEqual([]);expect(p.checks.blocked).not.toEqual([]);
  });
  it.each([{active:false},{paused:true},{frozen:true},{supplyCapWhole:1n}])('refuses unsafe reserve state %o',async cfg=>{
    const p=await adapter.buildSupplyPlan({provider:providerFor(m,{configBitmap:encodeReserveConfig({active:true,decimals:6,...cfg})}),owner:OWNER,amountUsdc:'5',nativeBalance:10n**18n});
    expect(p.steps).toEqual([]);
  });
  it('rejects the wrong RPC chain or upgraded pool',async()=>{
    await expect(adapter.verifyDeployment(providerFor(m,{chainId:999}))).rejects.toMatchObject({code:'AAVE_WRONG_CHAIN'});
    await expect(adapter.verifyDeployment(providerFor(m,{pool:'0x'+'2'.repeat(40)}))).rejects.toBeTruthy();
  });
  it('withdraws max to the owner and revokes to zero without any supply flag',async()=>{
    const p=await adapter.buildWithdrawPlan({provider:providerFor(m),owner:OWNER,amountUsdc:'max'});
    expect([...poolABI.decodeFunctionData('withdraw',p.steps[0].data)]).toEqual([m.usdc,MaxUint256,OWNER]);
    const r=await adapter.buildRevokePlan({provider:providerFor(m),owner:OWNER});
    expect([...erc20.decodeFunctionData('approve',r.steps[0].data)]).toEqual([m.pool,0n]);
  });
  it('requires a successful receipt and a protocol event with the correct owner',async()=>{
    const events=new Interface(['event Supply(address indexed reserve,address user,address indexed onBehalfOf,uint256 amount,uint16 indexed referralCode)']);
    const event=events.encodeEventLog(events.getEvent('Supply'),[m.usdc,OWNER,OWNER,5n*U,0]);
    const receipt={status:1,logs:[{address:m.pool,...event}]};
    await expect(adapter.verifyAaveReceipt({provider:providerFor(m,{aTokenBalanceWei:5n*U}),receipt,owner:OWNER,action:'supply',amountWei:5n*U,beforePositionWei:0n})).resolves.toMatchObject({ok:true});
    await expect(adapter.verifyAaveReceipt({provider:providerFor(m),receipt:{...receipt,status:0},owner:OWNER,action:'supply',amountWei:5n*U})).rejects.toBeTruthy();
    await expect(adapter.verifyAaveReceipt({provider:providerFor(m),receipt:{status:1,logs:[]},owner:OWNER,action:'supply',amountWei:5n*U})).rejects.toBeTruthy();
  });
  it('requires an explicit rollout selection and successful-canary declaration before public release',()=>{
    const chain=m.chain.toUpperCase();
    const env={FARM_ROLLOUT_PROTOCOLS:m.id,FARM_STRICT_FORK_EVIDENCE:'true',
      [`VITE_ENABLE_AAVE_${chain}_SUPPLY`]:'true',[`VITE_AAVE_${chain}_SUPPLY_ALLOWLIST`]:OWNER};
    expect(inspectFarmRollout(env).mode).toBe('limited-canary');
    expect(inspectFarmRollout({...env,[`VITE_AAVE_${chain}_SUPPLY_PUBLIC`]:'true'}).ok).toBe(false);
    expect(inspectFarmRollout({...env,FARM_CANARY_CONFIRMED:'true',[`VITE_AAVE_${chain}_SUPPLY_PUBLIC`]:'true'}).ok).toBe(false);
    expect(inspectFarmRollout({...env,FARM_CANARY_CONFIRMED:'true',[`FARM_AAVE_${chain}_CANARY_CONFIRMED`]:'true',[`VITE_AAVE_${chain}_SUPPLY_PUBLIC`]:'true'}).ok).toBe(true);
  });
});
