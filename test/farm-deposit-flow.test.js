import { afterEach, describe, expect, it, vi } from 'vitest';
import { farmDepositLocation, explicitFarmDepositAmount } from '../src/lib/farmDepositFlow';
import { prepareFarmDepositFees } from '../src/lib/defi/farmDepositFees';
import { isLidoPool } from '../src/lib/defi/lido';
import { isAaveBaseUsdcPool } from '../src/lib/defi/aaveV3Base';
import { isAaveArbUsdcPool } from '../src/lib/defi/aaveV3Arbitrum';
import { isCompoundBaseUsdcPool } from '../src/lib/defi/compoundV3Base';
import { isMorphoBlueBaseMarket } from '../src/lib/defi/morphoBlueBase';
const keys=['VITE_FBT_SPLIT_ROUTER_BASE','VITE_FBT_SPLIT_ROUTER_ARBITRUM','VITE_FBT_SPLIT_ROUTER_ETHEREUM'];
afterEach(()=>vi.unstubAllEnvs());
describe('Farm entry routing, without a signature or an amount conversion',()=>{
  it.each(['aave-base','aave-arbitrum','compound-base','morpho-base','lido'])('opens %s explicitly, removes stale pool/amount and preserves unrelated filters', venue=>{
    const original=new URLSearchParams('tab=recommended&pool=old&amount=1000&depositAmount=1000&focus=eth&network=Base');
    const next=farmDepositLocation(original,venue);
    expect(next.get('tab')).toBe('recommended');expect(next.get('venue')).toBe(venue);expect(next.get('flow')).toBe('deposit');
    for (const key of ['pool','amount','depositAmount','focus']) expect(next.has(key)).toBe(false);
    expect(next.get('network')).toBe('Base');expect(original.get('pool')).toBe('old');
  });
  it('opens the management venue explicitly too',()=>{
    expect(farmDepositLocation('', 'aave-base', {intent:'manage'}).get('flow')).toBe('manage');
  });
  it('never treats an analysis dollar amount as token input',()=>{
    expect(explicitFarmDepositAmount(new URLSearchParams('amount=1000'),'aave-base')).toBeNull();
    expect(explicitFarmDepositAmount(new URLSearchParams('depositAmount=1000'),'lido')).toBeNull();
  });
  it('only accepts bounded explicit USDC amounts with native decimals',()=>{
    expect(explicitFarmDepositAmount(new URLSearchParams('depositAmount=5.123456'),'aave-base')).toBe('5.123456');
    for(const value of ['-1','0','1000001','1.1234567','1e6','NaN','Infinity','<script>']) {
      expect(explicitFarmDepositAmount(new URLSearchParams({depositAmount:value}),'aave-base')).toBeNull();
    }
  });
});
describe('deposit fee safety and revenue honesty',()=>{
  it.each([[8453,'aave-base'],[42161,'aave-arbitrum'],[8453,'compound-base'],[8453,'morpho-base'],[1,'lido']])('keeps an unconfigured %s/%s deposit direct and explicitly zero-fee',async(chainId,protocolId)=>{
    keys.forEach(k=>vi.stubEnv(k,''));
    const provider={call:vi.fn()},readAllowance=vi.fn();
    const step=Object.freeze({kind:protocolId==='lido'?'stake':'supply',to:'protocol',data:'0x',value:0n});
    const plan=Object.freeze({steps:Object.freeze([step]),checks:Object.freeze({amountWei:5000000n})});
    const result=await prepareFarmDepositFees(plan,{provider,chainId,protocolId,readAllowance});
    expect(result.steps).toBe(plan.steps);expect(result.steps[0]).toBe(step);
    expect(result.checks.farmDepositFee).toEqual({mode:'direct',verified:true,feeBps:0});
    expect(plan.checks.farmDepositFee).toBeUndefined();expect(result.checks.splitRouter).toBeUndefined();
    expect(provider.call).not.toHaveBeenCalled();expect(readAllowance).not.toHaveBeenCalled();
  });
  it('blocks an unaudited configured router before reading allowance or preparing any approval',async()=>{
    vi.stubEnv('VITE_FBT_SPLIT_ROUTER_BASE','0x'+'1'.repeat(40));
    const provider={call:vi.fn()},readAllowance=vi.fn();
    await expect(prepareFarmDepositFees({steps:[{kind:'supply'}],checks:{}},{provider,chainId:8453,protocolId:'aave-base',readAllowance})).rejects.toMatchObject({code:'FARM_FEE_ROUTER_UNAUDITED'});
    expect(provider.call).not.toHaveBeenCalled();expect(readAllowance).not.toHaveBeenCalled();
  });
  it('does not silently treat malformed fee configuration as a free deposit',async()=>{
    vi.stubEnv('VITE_FBT_SPLIT_ROUTER_BASE','invalid-router');
    const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
    try { await expect(prepareFarmDepositFees({steps:[{kind:'supply'}]},{chainId:8453,protocolId:'aave-base'})).rejects.toMatchObject({code:'FARM_FEE_UNVERIFIED'}); }
    finally {warn.mockRestore()}
  });
  it('does not manufacture a fee plan for a blocked/empty plan',async()=>{
    const p={steps:[],checks:{blocked:['PAUSED']}};
    expect(await prepareFarmDepositFees(p,{})).toBe(p);
  });
});
describe('exact single-asset entry matching',()=>{
  it.each(['STETH-WETH','WSTETH-USDC','FAKESTETH','stETH-LP'])('never routes %s LP/substring rows to a Lido stake', symbol=>{
    expect(isLidoPool({project:'lido',chain:'Ethereum',symbol})).toBe(false);
  });
  it.each(['stETH','wstETH'])('accepts the supported Lido %s row',symbol=>{
    expect(isLidoPool({project:'lido',chain:'Ethereum',symbol,exposure:'single'})).toBe(true);
  });
  it.each([
    [isAaveBaseUsdcPool,{project:'aave-v3',chain:'Base',symbol:'USDC'}],
    [isAaveArbUsdcPool,{project:'aave-v3',chain:'Arbitrum',symbol:'USDC'}],
    [isCompoundBaseUsdcPool,{project:'compound-v3',chain:'Base',symbol:'USDC'}],
    [isMorphoBlueBaseMarket,{project:'morpho-blue',chain:'Base',pool:'7d33d57d-36dc-414b-9538-22a223250468'}],
    [isLidoPool,{project:'lido',chain:'Ethereum',symbol:'stETH'}],
  ])('rejects contradictory pair exposure or IL flags even with a familiar market name', (match,pool)=>{
    expect(match({...pool,exposure:'multi'})).toBe(false);
    expect(match({...pool,exposure:'single',ilRisk:true})).toBe(false);
  });
});
