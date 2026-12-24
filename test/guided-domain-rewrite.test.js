import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { guidedEntry, guidedMenus, guidedSteps, createGuidedState, answerGuided, handoffRoute, validateGuidedField } from '../src/lib/intent-ai/guidedFinance.js';
import { guidedSurfaces } from '../src/lib/intent-ai/guidedSurfaces.js';
import { normalizeFuturesInstrument, loadFuturesResearchCatalog, readGuidedFuturesResearch, futuresHistory, futuresScenarios } from '../src/lib/intent-ai/guidedFuturesResearch.js';
import { buildDomainResearch, readGuidedDomainResearch, loadShopResearchCatalog, readWhaleDomainResearch } from '../src/lib/intent-ai/guidedDomainResearch.js';
import { attachDomainContext, publicDomainContext } from '../src/lib/intent-ai/guidedDomainContext.js';
import { assessSelectedMarketOpportunity } from '../src/lib/intent-ai/guidedOpportunityResearch.js';
import { runGuidedAnalysis } from '../src/lib/intent-ai/guidedAnalysisRuntime.js';
import { validateGroundedReport } from '../server/guidedReportChat.js';
const now = Date.now();
const state = (category, action, values = {}) => ({ ...createGuidedState(category, action), values });
const market = (extra = {}) => ({ marketId: '7', symbol: 'BTC/USDC', mid: 100, maxLeverage: 10, priceAt: Date.now(), isMarketOpen: true, openInterestUsd: 100000, volume24hUsd: 1000000, fundingAprPct: 5, fundingBasis: 'adapter-reported', ...extra });
const candles = () => ({ provider: 'drift', marketId: '7', candles: Array.from({ length: 40 }, (_, i) => ({ startedAt: Date.now() - (42 - i) * 3600000, close: 90 + i / 3 })) });
const loaders = () => ({ futuresCatalog: async provider => ({ provider, markets: [market(), market({ marketId: '8', symbol: 'ETH/USDC', mid: 200 })] }), futuresHistory: async () => candles() });
const catalog = async (action = 'long', options = loaders()) => loadFuturesResearchCatalog(state('futures', action), { loaders: options });
afterEach(() => vi.unstubAllGlobals());

it.each([['اخبار','news'],['فروشگاه','shop'],['پل','bridge'],['smart money','whales'],['فیوجرز','futures']])('routes %s to its own guided family', (input, category) => expect(guidedEntry(input).category).toBe(category));
it('every futures research section asks for exact market, hypothetical margin and leverage', () => {
  for (const action of guidedMenus.futures.filter(a => !['positions','spot'].includes(a))) expect(guidedSteps('futures', action)).toEqual(['from','budget','leverage']);
  expect(guidedSteps('futures','positions')).toEqual([]);
  expect(guidedSteps('shop','products')).toEqual(['country','from']);
  expect(guidedSteps('stocks','gold')).toEqual(['from']);
});
it('keeps same tickers on different venues distinct and duplicate identities excluded', async () => {
  const c = await catalog('terminal');
  expect(c.tokens).toHaveLength(4);
  expect(new Set(c.tokens.map(r => r.key)).size).toBe(4);
  const bad = await catalog('long', { futuresCatalog: async () => ({ markets: [market(),market()] }) });
  expect(bad.tokens).toHaveLength(0);
});
it.each([{ dataStatus:'stale' }, { live:false }, { ok:false }, { expiresAt: now - 1 }, { at: now - 600000 }])('rejects invalid futures envelopes %j', async bad => {
  const c = await catalog('long', { futuresCatalog: async () => ({ markets: [market()], ...bad }) });
  expect(c.tokens).toEqual([]);
});
it('normalizes missing funding and OI as unknown, never a free holding claim', () => {
  const r = normalizeFuturesInstrument(market({ fundingAprPct: null, openInterestUsd: null }), 'drift', 'long');
  expect(r.fundingAprPct).toBeNull(); expect(r.openInterestUsd).toBeNull();
  expect(normalizeFuturesInstrument(market({ marketId: '<bad>' }), 'drift', 'long')).toBeNull();
});
it('normalizes Persian leverage, rejects venue-over-limit and preserves the selected handoff', async () => {
  const c = await catalog();
  let s = createGuidedState('futures','long');
  expect(answerGuided(s, 'short:drift:7', c)).toBeNull();
  s = answerGuided(s, c.tokens[0].key, c); s = answerGuided(s, '۱۰۰', c);
  expect(answerGuided(s, '11', c)).toBeNull();
  s = answerGuided(s, '۲', c);
  expect(s.values.leverage).toBe('2'); expect(s.phase).toBe('review');
  const url = new URL(handoffRoute(s, c), 'https://fixture.invalid');
  expect(url.searchParams.get('market')).toBe('7'); expect(url.searchParams.get('provider')).toBe('drift'); expect(url.searchParams.get('side')).toBe('long');
});
it('re-reads only the selected market identity and exact venue candles', async () => {
  const l = loaders(), history = vi.fn(l.futuresHistory); l.futuresHistory = history;
  const c = await catalog('long', l), s = state('futures','long',{ from:c.tokens[0].key,budget:'100',leverage:'2' });
  const report = await readGuidedFuturesResearch(s,c,{ loaders:l });
  expect(history.mock.calls[0][0].instrumentId).toBe('7'); expect(history.mock.calls[0][0].provider).toBe('drift');
  expect(report.futuresAnalysis.verdict).toBe('CONDITIONAL_REVIEW');
  expect(report.futuresAnalysis.scenarios.find(r => r.move === 5)).toMatchObject({ longUsd:10, shortUsd:-10 });
  expect(report.futuresAnalysis.liquidationPrice).toBeNull(); expect(report.futuresAnalysis.canExecute).toBe(false);
  expect(JSON.stringify(report.presentation)).not.toContain('ETH/USDC');
});
it.each([{ priceAt: now - 600000 }, { isMarketOpen:false }, { maxLeverage:null }])('abstains for inadequate selected venue evidence %j', async bad => {
  const c = await catalog(), l = loaders(); l.futuresCatalog = async () => ({ markets:[market(bad)] });
  const r = await readGuidedFuturesResearch(state('futures','long',{from:c.tokens[0].key,budget:'100',leverage:'2'}), c, {loaders:l});
  expect(r.futuresAnalysis.verdict).toBe('ABSTAIN');
});
it('a missing refreshed identity cannot reuse its old price', async () => {
  const c = await catalog();
  const r = await readGuidedFuturesResearch(state('futures','long',{from:c.tokens[0].key,budget:'100',leverage:'2'}),c,{loaders:{ futuresCatalog:async()=>({markets:[]}),futuresHistory:async()=>candles() }});
  expect(r.futuresAnalysis.instrument.price).toBeNull(); expect(r.futuresAnalysis.scenarios).toEqual([]);
});
it('candles reject another venue/market, duplicate conflicts, open candles and unavailable data', () => {
  const instrument = { instrumentId:'7',provider:'drift' };
  expect(futuresHistory({...candles(), marketId:'8'},instrument)).toEqual([]);
  expect(futuresHistory({...candles(), provider:'ostium'},instrument)).toEqual([]);
  const body = candles(), c = body.candles[0]; body.candles.push({...c,close:999});
  expect(futuresHistory(body,instrument)).toEqual([]);
  expect(futuresHistory({ candles:[{startedAt:Date.now(),close:100}] },instrument)).toEqual([]);
  expect(futuresHistory({...candles(),live:false},instrument)).toEqual([]);
});
it('accepts actual dYdX decimal-string closes and ISO observation times', () => {
  const points = futuresHistory({ ticker: 'BTC-USD', resolution: '1HOUR', candles: [{ startedAt: new Date(now - 7200000).toISOString(), close: '100.25' }, { startedAt: new Date(now - 3601000).toISOString(), close: '101.50' }] }, { provider: 'dydx', instrumentId: 'BTC-USD' });
  expect(points.map(p => p.p)).toEqual([100.25, 101.5]);
});
it.each([NaN, Infinity, -1, 0])('does not compute scenarios with invalid inputs %s', invalid => expect(futuresScenarios({margin:invalid,leverage:2,price:100})).toEqual([]));
it('the real read-only runtime sends selected-venue context through the server validator, with no unrelated cortex tick', async () => {
  const c = await catalog(), cortexTick = vi.fn();
  const gateway = vi.fn(async ({packet}) => { const p = validateGroundedReport(packet); expect(p.domainContext.items[0].title).toContain('BTC/USDC'); expect(p.request.assets).not.toContainEqual(expect.objectContaining({symbol:'ETH/USDC'})); return {ok:false,error:'FIXTURE_NO_MODEL'}; });
  const r = await runGuidedAnalysis(state('futures','long',{from:c.tokens[0].key,budget:'100',leverage:'2'}), c, {loaders:loaders(),gateway,cortexTick});
  expect(gateway).toHaveBeenCalledOnce(); expect(cortexTick).not.toHaveBeenCalled(); expect(r.advisory?.external).not.toBe(true);
});

const news = (extra={}) => ({ at:now,items:[{title:'Bitcoin event',summary:'Reported announcement',url:'https://example.com/report',source:'fixture desk',at:now-1000,cats:['events']}],...extra });
it('news keeps dated sourced links, rejects javascript, duplicates, unknown times and generated digests', () => {
  const data = news(); data.items.push({...data.items[0]}, {...data.items[0],url:'javascript:alert(1)'}, {...data.items[0],url:'https://example.com/no-time',at:null}, {...data.items[0],url:'https://example.com/old',at:now-4*86400000});
  const r = buildDomainResearch(state('news','headlines'),data);
  expect(r.sections[0].entries).toHaveLength(1); expect(r.sections[0].entries[0].url).toBe('https://example.com/report');
  expect(buildDomainResearch(state('news','headlines'),news({generated:true})).sections[0].entries).toHaveLength(0);
  expect(buildDomainResearch(state('news','headlines'),news({stale:true})).sections[0].entries).toHaveLength(0);
});
it('news desks have different evidence instead of repeated market numbers', () => {
  expect(buildDomainResearch(state('news','policy'),news()).sections[0].entries).toEqual([]);
  expect(buildDomainResearch(state('news','events'),news()).sections[0].entries).toHaveLength(1);
  expect(buildDomainResearch(state('news','bitcoin'),news()).sections[0].entries).toHaveLength(1);
});
it('news runtime gives the provider source context even without numerical facts, without inventing prices', async () => {
  let packet;
  const r = await runGuidedAnalysis(state('news','events'),{tokens:[],chains:[]},{loaders:{news:async()=>news()},gateway:async input=>{packet=validateGroundedReport(input.packet);return {ok:false};}});
  expect(packet.domainContext.category).toBe('news'); expect(JSON.stringify(packet.domainContext)).toContain('Bitcoin event');
  expect(packet.facts).toEqual([]); expect(r.domainResearch.canExecute).toBe(false);
});
it('shop country and family are selected from actual provider lists, not location guesses', async () => {
  const l = {shopCountries:async()=>({rows:[{code:'NL',name:'Netherlands'},{code:'US',name:'United States'}]}),shopCatalogue:async()=>({live:true,rows:[{family:'Travel & Flights',name:'Travel & Flights',country:'NL'},{family:'Other',country:'US'}]})};
  const c = await loadShopResearchCatalog(state('shop','products',{country:'NL'}),{loaders:l});
  expect(c.tokens).toHaveLength(1);
  expect(validateGuidedField('country','GB',{state:state('shop','products'),catalog:c})).toBe(false);
  const s = {...state('shop','products',{country:'NL',from:c.tokens[0].key}),phase:'review'};
  expect(handoffRoute(s,c)).toContain('c=NL');
  expect(new URL(handoffRoute(s,c), 'https://fixture.invalid').searchParams.get('b')).toBe('travel_flights');
  const r = await readGuidedDomainResearch(s,c,{loaders:{shopProducts:async()=>({live:true,rows:[{id:'one',label:'€10',coinAmount:11,coin:'USDC'}],note:'Region NL only',howTo:'Redeem with provider',contentLocale:'en'})}});
  expect(JSON.stringify(r.domainResearch)).toContain('11 USDC'); expect(JSON.stringify(r.domainResearch)).toContain('Region NL only');
});
it('security missing findings do not certify clean approvals or safe contracts', () => {
  const r = buildDomainResearch(state('security','contracts'),{ok:true});
  expect(r.sections[0].entries).toEqual([]); expect(r.missing).toHaveLength(1); expect(r.canExecute).toBe(false);
});
it('global subsections show their own stations instead of the same global list', () => {
  const data={domains:{stocks:{data:{instruments:[{symbol:'AAPL',priceUsd:100}]}},forex:{data:{instruments:[{symbol:'EURUSD',price:1.1}]}}}};
  const r=buildDomainResearch(state('global','forex'),data);
  expect(JSON.stringify(r)).toContain('EURUSD'); expect(JSON.stringify(r)).not.toContain('AAPL');
});
it('wallet score, realized trade ROI and reference price returns remain separate; largest transfers never win by size', async () => {
  const l={verifiedWallets:async()=>({at:now,wallets:[{address:'wallet-a',chain:'1',score:90,closedTrades:5,sample:{observedDays:2,swaps:10},coverage:1},{address:'wallet-b',chain:'1',score:80,closedTrades:40,sample:{observedDays:60,swaps:100},coverage:1}]}),
    smartIntelligence:async()=>({at:now,observed:{windowSwaps:[{chain:'1',side:'sell',qualified:true,symbol:'REAL',realizedRoiPct:12,at:now},{chain:'1',side:'transfer',qualified:true,symbol:'NOT_PROFIT',valueUsd:999999999,at:now}]}}),markets:async()=>[]};
  const board=await readWhaleDomainResearch(state('whales','topWallet',{chain:'1'}),{loaders:l});
  expect(board.domain.sections[0].entries[0].title).toBe('wallet-b');
  const trades=await readWhaleDomainResearch(state('whales','topTrades',{chain:'1'}),{loaders:l});
  expect(trades.domain.sections).toHaveLength(1); expect(JSON.stringify(trades.domain.sections)).toContain('REAL'); expect(JSON.stringify(trades.domain.sections)).not.toContain('NOT_PROFIT');
});
it('stale wallet indexes and unknown P&L cannot manufacture a most-profitable winner', async () => {
  const r=await readWhaleDomainResearch(state('whales','topTrades'),{loaders:{verifiedWallets:async()=>({at:now-2*86400000,wallets:[]}),smartIntelligence:async()=>({at:now,observed:{windowSwaps:[{side:'sell',qualified:true,realizedRoiPct:null,valueUsd:1e9}]}}),markets:async()=>[]}});
  expect(r.domain.sections[0].entries).toEqual([]); expect(r.domain.missing.length).toBeGreaterThan(0);
});
it('all fourteen Lab components are the actual page tools, not duplicated simulations', () => {
  const source=readFileSync(new URL('../src/components/GuidedLabTools.jsx',import.meta.url),'utf8');
  for(const action of Object.keys(guidedSurfaces.lab)) expect(source).toContain(`${action}: `);
  expect(source).not.toMatch(/fetch\(|executeGroundedReport|gateway/);
});
it('selected-asset opportunity statistics do not return profit predictions or execution authority', () => {
  const r=assessSelectedMarketOpportunity({history:[{p:100},{p:80},{p:100}],priceFresh:true,scope:'reference'});
  expect(r.drawdownPct).toBeCloseTo(20); expect(r.blockers).toContain('REFERENCE_NOT_CONTRACT'); expect(r.expectedProfitUsd).toBeNull(); expect(r.canExecute).toBe(false);
});
const packet=category=>({schema:'fbt.grounded-report.v1',locale:'en',request:{category,action:'overview',subject:'fixture',assets:[]},evidenceGate:{verdict:'ABSTAIN',canExecute:false},facts:[],privateTopic:false,reads:[]});
it('domain context strips addresses, is byte bounded, and never leaves private topics', () => {
  const report={domainResearch:{sections:[{title:'Public',entries:Array.from({length:30},()=>({title:`0x${'1'.repeat(40)}`,detail:'x'.repeat(1000)}))}]}};
  const p=attachDomainContext(packet('whales'),report);
  expect(JSON.stringify(p).length).toBeLessThanOrEqual(6000); expect(JSON.stringify(p)).not.toContain('1'.repeat(40)); expect(validateGroundedReport(p).domainContext.canExecute).toBe(false);
  for(const category of ['lab','wallet','security','insurance','loan','rewards']) expect(publicDomainContext(report,{category,action:'overview'})).toBeNull();
});
it.each([{canExecute:true},{category:'stocks'},{action:'buy'},{items:[{title:'x',detail:'x',source:'x',at:Infinity}]}])('server rejects untrusted domain context mutation %j', bad => {
  const p=attachDomainContext(packet('news'),{domainResearch:{sections:[{title:'Desk',entries:[]}]}});
  p.domainContext={...p.domainContext,...bad}; expect(()=>validateGroundedReport(p)).toThrow(/REPORT_INPUT_INVALID/);
});
it('wallet and closed-trade views never inherit unrelated entry-return charts', async () => {
  const l={verifiedWallets:async()=>({at:now,wallets:[]}),smartIntelligence:async()=>({at:now,earlyEntries:[{symbol:'A',changePct:12},{symbol:'B',changePct:-3}],observed:{windowSwaps:[]}}),markets:async()=>[]};
  for(const action of ['topWallet','topTrades']) expect((await readWhaleDomainResearch(state('whales',action),{loaders:l})).domain.charts).toEqual([]);
});
it.each([['ostium','/ostium',null],['drift','/perp','onchain'],['dydx','/perp','dydx']])('selected %s research hands off to the actual venue, not an unrelated terminal', (provider,path,tab)=>{
  const action='terminal',token=normalizeFuturesInstrument(market(),provider,action),s={...state('futures',action,{from:token.key,budget:'100',leverage:'2'}),phase:'review'};
  const url=new URL(handoffRoute(s,{tokens:[token]}),'https://fixture.invalid');expect(url.pathname).toBe(path);expect(url.searchParams.get('tab')).toBe(tab);expect(url.searchParams.get('ptab')).toBeNull();
});
