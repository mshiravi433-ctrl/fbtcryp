import { afterEach, expect, it, vi } from 'vitest';
import { guidedEntry } from '../src/lib/intent-ai/guidedFinance.js';
import { normalizeFinancialPortfolio, isFinancialReviewRequest } from '../src/lib/intent-ai/financialReview.js';
import { portfolioPriceStatus } from '../src/lib/portfolioQuoteQuality.js';
import { awaitPortfolioContext, buildPortfolioActions, observePortfolioValue, requestPortfolioCommentary } from '../src/lib/intent-ai/portfolioResearch.js';
import { readGuidedDomainResearch } from '../src/lib/intent-ai/guidedDomainResearch.js';
import { runFinancialReview } from '../src/lib/intent-ai/financialReviewRuntime.js';
const now=Date.now(), row={symbol:'ETH',chainId:1,address:'0xPRIVATE',coingeckoId:'ethereum',amount:2,priceUsd:3000,valueUsd:6000,priceProvenance:'live',priceObservedAt:now,balanceObservedAt:now,balanceFreshness:'live'};
const snapshot={holdings:[row],fetchedAt:now,dataStatus:'live',priceDataStatus:'live',partial:false};
const market={id:'ethereum',symbol:'ETH',price:3000,change24h:-2,change7d:3,volume:1e9,mcap:1e11,dataProvenance:'live',lastUpdated:now};
const report=()=>({id:'report',generatedAt:now,portfolio:normalizeFinancialPortfolio(snapshot,{now}),risk:{score:{value:50}},performance:{attribution:[{symbol:'ETH',change1d:-2,move1dUsd:-122}]},accounts:{alerts:[]}});
afterEach(()=>vi.useRealTimers());
it.each(['اخبار امروز کریپتو','اخبار امروز ارزهای دیجیتال','آخرین اخبار کریپتو','crypto news today','latest crypto news','news today'])('routes the actual news suggestion %s to sourced news, not empty web search',text=>expect(guidedEntry(text)).toEqual({category:'news',action:'headlines'}));
it.each([['اخبار بیت‌کوین','bitcoin'],['اخبار امروز بیت کوین','bitcoin'],['latest news bitcoin','bitcoin'],['اخبار مقررات','policy']])('keeps %s on the relevant news desk',(text,action)=>expect(guidedEntry(text)).toEqual({category:'news',action}));
it('retains bare News menu and leaves explicit web search and unsupported topics to existing routing',()=>{
 expect(guidedEntry('news')).toMatchObject({category:'news',action:null});
 expect(guidedEntry('search crypto today')).toBeNull();expect(guidedEntry('اخبار فوتبال')).toBeNull();
});
it('news suggestion consumes the actual news adapter and renders attributed, dated reports',async()=>{
 const state={...guidedEntry('اخبار امروز کریپتو'),values:{}}, news=vi.fn(async()=>({items:[{title:'Fresh fixture',source:'Fixture desk',url:'https://example.com/news',at:now}]}));
 const r=await readGuidedDomainResearch(state,{}, {loaders:{news}});expect(news).toHaveBeenCalledOnce();expect(r.domainResearch.sections[0].entries[0].title).toBe('Fresh fixture');
});
it('prices successful chains even when a different chain failed; total wealth remains unknown',()=>{
 const p=normalizeFinancialPortfolio({...snapshot,dataStatus:'partial',partial:true,chains:[{chainId:1},{chainId:56,failed:true,stale:true}],holdings:[row,{...row,address:'0xOTHER',chainId:56,balanceFreshness:'stale'}]},{now});
 expect(p.pricedSubtotalUsd).toBe(6000);expect(p.totalValueUsd).toBeNull();expect(p.complete).toBe(false);expect(p.rows[1].valueUsd).toBeNull();
});
it('partial quote coverage retains independently timed live quotes, never values stale siblings',()=>{
 const p=normalizeFinancialPortfolio({...snapshot,priceDataStatus:'partial',partial:true,holdings:[row,{...row,address:'bad',priceProvenance:'offline'}]},{now});
 expect(p.pricedSubtotalUsd).toBe(6000);expect(p.rows[1].valueUsd).toBeNull();
});
it.each([{balanceObservedAt:now-3600000},{priceObservedAt:now-3600000},{balanceObservedAt:now+3600000},{priceObservedAt:now+3600000},{balanceFreshness:'stale'}])('does not promote stale or future row timestamps %j',patch=>{
 expect(normalizeFinancialPortfolio({...snapshot,holdings:[{...row,...patch}]},{now}).pricedSubtotalUsd).toBeNull();
});
it('does not infer price freshness from receiving a balance',()=>{
 expect(normalizeFinancialPortfolio({...snapshot,holdings:[{...row,priceObservedAt:null}],marketRows:[]},{now}).pricedSubtotalUsd).toBeNull();
});
it('unrelated offline market rows do not poison wallet price status; live-bff is valid',()=>{
 expect(portfolioPriceStatus([{amount:2,priceProvenance:'live-bff'},{amount:0,priceProvenance:'offline'}],true)).toBe('live');
 expect(portfolioPriceStatus([{amount:2,priceProvenance:'live'},{amount:1,priceProvenance:'offline'}],true)).toBe('partial');
 expect(portfolioPriceStatus([{amount:1,priceProvenance:'offline'}],true)).toBe('unavailable');
});
it('waits for refreshed React context instead of analyzing the captured stale snapshot',async()=>{
 const old={wallet:{connected:true,address:'a'},portfolio:{dataStatus:'partial'}},fresh={...old,portfolio:{dataStatus:'live'}};let current=old;
 const refresh=vi.fn(async()=>{current={...old,portfolio:{dataStatus:'pending',hydrating:true}};});
 const result=await awaitPortfolioContext({getContext:()=>current,refresh,pause:async()=>{current=fresh;}});expect(refresh).toHaveBeenCalledOnce();expect(result).toBe(fresh);
});
it('disconnected wallets do not trigger chain refresh and account switches abort the old report',async()=>{
 const refresh=vi.fn();expect(await awaitPortfolioContext({getContext:()=>({wallet:{connected:false}}),refresh})).toEqual({wallet:{connected:false}});expect(refresh).not.toHaveBeenCalled();
 let first=true;await expect(awaitPortfolioContext({getContext:()=>({wallet:{connected:true,address:first?(first=false,'a'):'b'}}),pause:async()=>{}})).rejects.toThrow('PORTFOLIO_ACCOUNT_CHANGED');
});
it('local observed values are account-isolated, bounded and never claim cash-flow adjusted returns',()=>{
 const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)},p=report().portfolio;
 expect(observePortfolioValue({account:'a',portfolio:p,storage,now})).toHaveLength(1);
 expect(observePortfolioValue({account:'a',portfolio:{...p,at:now+1000,totalValueUsd:6500},storage,now:now+1000})).toHaveLength(2);
 expect(observePortfolioValue({account:'b',portfolio:p,storage,now})).toHaveLength(1);
 expect(observePortfolioValue({account:'a',portfolio:{...p,complete:false},storage,now})).toEqual([]);
});
it('internal improvements name this wallet concentration and downside without inventing a trade',()=>{
 const actions=buildPortfolioActions(report());expect(actions.map(a=>a.code)).toEqual(['CONCENTRATION','COST_BASIS','DOWNSIDE']);expect(actions[0].asset).toBe('ETH');
});
it('default review retains usable valuation, local actions and a history chart despite unrelated source failures',async()=>{
 const r=await runFinancialReview({context:{wallet:{address:'a'},portfolio:{...snapshot,marketRows:[market]}},services:{readers:{stocks:async()=>{throw Error('OFFLINE');}},history:async()=>Array.from({length:31},(_,i)=>({t:now-(31-i)*86400000,c:2000+i*10}))},now});
 expect(r.portfolio.pricedSubtotalUsd).toBe(6000);expect(r.history.points.length).toBeGreaterThan(20);expect(r.localActions[0].asset).toBe('ETH');expect(r.execution.canExecute).toBe(false);
});
it('external allocation review requires explicit consent and a current report',async()=>{
 const send=vi.fn();await expect(requestPortfolioCommentary(report(),{send})).rejects.toThrow('CONSENT');expect(send).not.toHaveBeenCalled();
 await expect(requestPortfolioCommentary({...report(),generatedAt:now-600000},{send,consent:true})).rejects.toThrow('REFRESH');expect(send).not.toHaveBeenCalled();
});
it('consented external review sends only allowlisted allocation, never balances, addresses, lots or raw report',async()=>{
 const send=vi.fn(async()=>({ok:true,provider:'kilofree',text:'Review concentration and liquidity before changing your allocation.'}));
 const r=await requestPortfolioCommentary({...report(),accountScope:'PRIVATE',request:'INJECT',transactions:['SECRET']},{send,consent:true,locale:'en'});
 expect(r.status).toBe('observed');const input=JSON.parse(send.mock.calls[0][0].user);expect(input.assets).toEqual([{symbol:'ETH',weightPct:100}]);expect(JSON.stringify(send.mock.calls)).not.toMatch(/PRIVATE|SECRET|INJECT|6000|3000/);expect(r.canExecute).toBe(false);
});
it.each([{provider:'internal',text:'An internal fallback.'},{provider:'kilofree',text:'Buy now for 100 percent profit.'},{provider:'kilofree',text:'سود تضمینی می‌شود.'}])('does not present fallback, unverified numbers or wrong language as an external review: %j',async response=>{
 const r=await requestPortfolioCommentary(report(),{consent:true,locale:'en',send:async()=>({ok:true,...response})});expect(r.status).not.toBe('observed');
});

it.each(['تحلیل مرتفوی','پورتفوی من را تحلیل کن','تحلیل پرتفوی'])('recognizes the portfolio request %s before generic routing',text=>expect(isFinancialReviewRequest(text)).toBe(true));

it('same exact asset held on several networks retains measured returns; same ticker with unknown id is excluded',async()=>{
 const holdings=[row,{...row,chainId:8453,address:'second'}, {...row,chainId:56,address:'ambiguous',coingeckoId:'unknown-ethereum'}];
 const r=await runFinancialReview({context:{portfolio:{...snapshot,holdings,marketRows:[market]}},services:{readers:{}},now});
 expect(r.performance.attribution.filter(a=>a.change1d===-2)).toHaveLength(2);
 expect(r.performance.attribution.find(a=>a.chainId===56).change1d).toBeNull();
 expect(r.performance.returns.d1).toBe(-2);expect(r.portfolio.pnlUsd).toBeNull();
});

it('internal improvement priorities aggregate the same identified asset across chains',()=>{
 const r=report();r.portfolio.rows=[{...row,key:'a',weightPct:35,valueUsd:3500},{...row,key:'b',chainId:8453,weightPct:35,valueUsd:3500}];r.exposures={assets:[{symbol:'ETH',valueUsd:7000,weightPct:70}]};
 expect(buildPortfolioActions(r)[0]).toMatchObject({code:'CONCENTRATION',asset:'ETH',weightPct:70});
});
