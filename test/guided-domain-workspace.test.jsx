// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, act } from '@testing-library/react';
import Card from '../src/components/GuidedFinanceCard.jsx';
import Futures from '../src/components/GuidedFuturesReport.jsx';
import Domain from '../src/components/GuidedDomainReport.jsx';
import Lab from '../src/components/GuidedLabWorkspace.jsx';
import { createGuidedState } from '../src/lib/intent-ai/guidedFinance.js';
import { loadFuturesResearchCatalog, readGuidedFuturesResearch } from '../src/lib/intent-ai/guidedFuturesResearch.js';
import { buildDomainResearch } from '../src/lib/intent-ai/guidedDomainResearch.js';
vi.mock('../src/components/Lab/PaperTrade.jsx', () => ({ default: ({ onBack }) => <div data-testid="actual-paper-tool">ACTUAL_LAB_COMPONENT<button onClick={onBack}>Paper back</button></div> }));
afterEach(() => { cleanup(); vi.useRealTimers(); });
const fixture = () => ({
  futuresCatalog: async () => ({ markets:[{marketId:'7',symbol:'BTC/USDC',mid:100,maxLeverage:10,priceAt:Date.now(),isMarketOpen:true}]}),
  futuresHistory: async () => ({provider:'drift',marketId:'7',resolution:'60',candles:Array.from({length:40},(_,i)=>({startedAt:Date.now()-(42-i)*3600000,close:90+i/3}))})
});
function Harness({ locale }) {
  const [state,setState] = useState(createGuidedState('futures','long'));
  const loaders=fixture();
  return <Card state={state} onChange={setState} locale={locale} services={{catalog:s=>loadFuturesResearchCatalog(s,{loaders}),analyze:async(s,c)=>({...await readGuidedFuturesResearch(s,c,{loaders,locale}),lines:['OLD_REPEATED_PROSE']})}} />;
}
it.each(['en','fa'])('futures in %s selects an exact market and renders independent two-sided research rather than generic prose', async locale => {
  render(<Harness locale={locale}/>);
  const picker=screen.getByRole('combobox'); await waitFor(()=>expect(picker.disabled).toBe(false));
  fireEvent.click(picker);fireEvent.click(screen.getAllByRole('option')[0]);
  fireEvent.click(screen.getByRole('button',{name:locale==='fa'?'بعدی':'Next'}));
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'100'}});
  fireEvent.click(screen.getByRole('button',{name:locale==='fa'?'بعدی':'Next'}));
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'2'}});
  fireEvent.click(screen.getByRole('button',{name:locale==='fa'?'بعدی':'Next'}));
  const report=await screen.findByTestId('guided-futures-report');
  expect(report.textContent).toContain('BTC/USDC');
  expect(report.textContent).toContain(locale==='fa'?'لانگ و شورت':'Long & short');
  expect(screen.queryByText('OLD_REPEATED_PROSE')).toBeNull();
  expect(report.querySelectorAll('svg polyline').length).toBe(1);
  expect(report.querySelectorAll('tbody tr').length).toBe(5);
});
it('futures quote aging withdraws the current scenario table rather than leaving stale scenarios as current', async()=>{
  vi.useFakeTimers();const loaders=fixture(),s=createGuidedState('futures','long'),c=await loadFuturesResearchCatalog(s,{loaders});
  s.values={from:c.tokens[0].key,budget:'100',leverage:'2'};
  const report=await readGuidedFuturesResearch(s,c,{loaders});render(<Futures report={report}/>);
  expect(screen.getByRole('table')).toBeTruthy();
  act(()=>vi.advanceTimersByTime(330000));
  expect(screen.queryByRole('table')).toBeNull();expect(screen.getByText(/Quote freshness is not verified/)).toBeTruthy();
});
it.each(['en','fa'])('news in %s renders attributed publication time and original links, not APY warnings',locale=>{
  const now=Date.now();const domain=buildDomainResearch({category:'news',action:'headlines'},{items:[{title:'A sourced headline',summary:'Reported event',source:'Example desk',at:now,url:'https://example.com/story'}]},{locale});
  const {container}=render(<Domain domain={domain} locale={locale}/>);
  expect(screen.getByText('A sourced headline')).toBeTruthy();expect(screen.getByRole('link').href).toBe('https://example.com/story');
  expect(container.textContent).not.toContain('APY');expect(container.textContent).not.toContain('raw.');
});
it('saved untrusted report links cannot become executable javascript or credential URLs',()=>{
  const domain={category:'news',sections:[{title:'Desk',entries:[{title:'Bad',url:'javascript:alert(1)'},{title:'Cred',url:'https://user:pass@example.com'}]}],charts:[],missing:[],conclusion:'Unknown'};
  render(<Domain domain={domain}/>);expect(screen.queryAllByRole('link')).toHaveLength(0);
});
it('Lab requires an explicit local open, mounts the existing component, and can close without changing routes',async()=>{
  render(<Lab action="paper"/>);expect(screen.queryByTestId('actual-paper-tool')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Open this exercise in chat'}));
  expect(await screen.findByTestId('actual-paper-tool', {}, { timeout: 5000 })).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Paper back'}));
  expect(screen.queryByTestId('actual-paper-tool')).toBeNull();
});
it('disabled Lab sessions cannot open an interactive exercise',()=>{
  render(<Lab action="paper" disabled/>);expect(screen.getByRole('button').disabled).toBe(true);
});
it('global and security use domain headings and findings rather than boilerplate financial metrics',()=>{
  const security=buildDomainResearch({category:'security',action:'contracts'},{data:{checks:[{label:'Upgradeable',status:'HIGH',detail:'An admin can replace logic',source:'fixture scanner',checkedAt:new Date().toISOString()}]}});
  render(<Domain domain={security}/>);expect(screen.getByText('Upgradeable')).toBeTruthy();expect(screen.getByText(/An admin can replace logic/)).toBeTruthy();
  expect(screen.getByText('Local security risk triage')).toBeTruthy();
});

it('an already-open exercise becomes inert when its chat card is disabled, and is restored when enabled',async()=>{
  const ui=render(<Lab action="paper"/>);
  fireEvent.click(screen.getByRole('button',{name:'Open this exercise in chat'}));
  const tool=await screen.findByTestId('actual-paper-tool',{}, {timeout:5000});
  expect(tool.closest('.lab2').hasAttribute('inert')).toBe(false);
  ui.rerender(<Lab action="paper" disabled/>);
  expect(tool.closest('.lab2').getAttribute('inert')).toBe('');expect(tool.closest('fieldset').disabled).toBe(true);
  ui.rerender(<Lab action="paper"/>);
  expect(tool.closest('.lab2').hasAttribute('inert')).toBe(false);expect(tool.closest('fieldset').disabled).toBe(false);
});
