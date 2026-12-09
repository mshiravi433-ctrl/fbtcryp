// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createAaveUsdcPanel } from '../src/components/Farm/createAaveUsdcPanel';
import { createAaveUsdcAdapter } from '../src/lib/defi/createAaveUsdcAdapter';
import { createAaveUsdcHistory } from '../src/lib/defi/createAaveUsdcHistory';
import { AAVE_USDC_MARKETS, matchesAaveUsdcMarket } from '../src/lib/defi/aaveUsdcMarkets';
import { encodeReserveConfig, makeAaveProvider } from './helpers/aaveMockProvider.mjs';
const state=vi.hoisted(()=>({wallet:null}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key,opts={})=>opts.defaultValue||key,i18n:{language:'en'}})}));
vi.mock('../src/context/WalletContext',()=>({useWallet:()=>state.wallet}));
const OWNER='0x'+'1'.repeat(40);
afterEach(()=>{cleanup();localStorage.clear()});
for(const m of AAVE_USDC_MARKETS) describe(m.id+' panel',()=>{
  const history=createAaveUsdcHistory(m.id,m.chainId);
  const createPanel=(enabled=false)=>createAaveUsdcPanel({adapter:createAaveUsdcAdapter(m),history,
    rollout:{allowlist:[],openToPublic:enabled,supplyAllowedFor:owner=>enabled&&Boolean(owner)},
    matches:p=>matchesAaveUsdcMarket(m,p),title:()=>`Aave v3 · ${m.chain} · USDC`});
  const row={project:'aave-v3',chain:m.chain,symbol:'USDC'};
  const setup=(extra={})=>{
    const provider=makeAaveProvider({chainId:m.chainId,pool:m.pool,addressesProvider:m.addressesProvider,aToken:m.aUsdc,
      usdc:m.usdc,pinnedPool:m.pool,pinnedAToken:m.aUsdc,configBitmap:encodeReserveConfig({decimals:6,active:true}),
      aTokenBalanceWei:25_000000n,usdcBalanceWei:100_000000n,...extra.provider});
    state.wallet={address:OWNER,isConnected:true,chainId:m.chainId,nativeBalance:1,
      getReadProvider:vi.fn(async()=>provider),getSigner:vi.fn(()=>null),switchChain:vi.fn(async()=>true),...extra};
  };
  beforeEach(()=>{localStorage.clear();setup()});
  it('shows the right chain title and a directly read imported position with supply off',async()=>{
    const Panel=createPanel();render(<Panel pool={row}/>);
    await screen.findByText('farm.aave.withdraw');
    expect(screen.getByText(`Aave v3 · ${m.chain} · USDC`)).toBeTruthy();
    expect(screen.getByText('25.00 USDC')).toBeTruthy();
    expect(screen.queryByText('farm.aave.supplyInApp')).toBeNull();
    expect(state.wallet.getReadProvider).toHaveBeenCalledWith(m.chainId);
  });
  it('finds a position on another network but requires switching before any signature',async()=>{
    setup({chainId:8453});const Panel=createPanel();render(<Panel pool={row}/>);
    await screen.findByText('farm.aave.switchChain');
    expect(screen.queryByText('farm.aave.withdraw')).toBeNull();
    expect(state.wallet.getSigner).not.toHaveBeenCalled();
  });
  it('shows the entry point to disconnected visitors only in a public build',async()=>{
    setup({address:null,isConnected:false});const Panel=createPanel(true);render(<Panel pool={row}/>);
    expect(screen.getByText(`Aave v3 · ${m.chain} · USDC`)).toBeTruthy();
    expect(state.wallet.getSigner).not.toHaveBeenCalled();
  });
  it('opens the form with an empty real-token input rather than an analysis USD amount',async()=>{
    const Panel=createPanel(true);render(<Panel pool={row}/>);
    await screen.findByText('farm.aave.supplyInApp');fireEvent.click(screen.getByText('farm.aave.supplyInApp'));
    const input=screen.getByRole('textbox');expect(input.value).toBe('');
    expect(state.wallet.getSigner).not.toHaveBeenCalled();
  });
  it('the max withdrawal uses Aave max semantics instead of a rounded balance',async()=>{
    const Panel=createPanel();render(<Panel pool={row}/>);
    fireEvent.click(await screen.findByText('farm.aave.withdraw'));
    fireEvent.click(screen.getByText('farm.aave.max'));
    expect(screen.getByRole('textbox').value).toBe('max');
    expect(state.wallet.getSigner).not.toHaveBeenCalled();
  });
  it('keeps recovery ledgers separate from the other chains and old Base history',()=>{
    history.recordAaveAction({owner:OWNER,amountUsdc:'5',action:'approve'});
    expect(history.loadAaveHistoryFor(OWNER)).toHaveLength(1);
    const other=AAVE_USDC_MARKETS.find(x=>x.id!==m.id);
    expect(createAaveUsdcHistory(other.id,other.chainId).loadAaveHistoryFor(OWNER)).toHaveLength(0);
    expect(localStorage.getItem('fbt-aave-base-history-v1')).toBeNull();
  });
});
