// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, act, waitFor } from '@testing-library/react';
import Summary from '../src/components/PortfolioResearchSummary.jsx';
import Card from '../src/components/FinancialReviewCard.jsx';
import { runFinancialReview } from '../src/lib/intent-ai/financialReviewRuntime.js';
const fixture=()=>({id:'one',generatedAt:Date.now(),portfolio:{rows:[{key:'1:eth',symbol:'ETH',chainId:1,valueUsd:6000,weightPct:60},{key:'1:usdc',symbol:'USDC',chainId:1,valueUsd:4000,weightPct:40}],complete:true,fresh:true,totalValueUsd:10000,pricedSubtotalUsd:10000,costCoverage:0,pnlUsd:null,realizedPnlUsd:null,unpriced:[]},history:{points:[{t:Date.now()-86400000,p:9800},{t:Date.now(),p:10000}]},performance:{returns:{d1:2,d7:-3},attribution:[{symbol:'ETH',change1d:2,change7d:-3,move1dUsd:100}]},risk:{score:{value:40}},opportunities:{opportunities:[]},accounts:{alerts:[]}});
afterEach(cleanup);
it.each(['en','fa'])('renders concise wallet-specific allocation and unknown P&L honestly in %s',locale=>{
 render(<Summary report={fixture()} locale={locale}/>);expect(screen.getByRole('tab',{name:locale==='fa'?'ترکیب و اقدام بهتر':'Allocation & actions'}).getAttribute('aria-selected')).toBe('true');expect(screen.getByRole('tabpanel').textContent).toContain('ETH');expect(screen.getAllByText('— USD')).toHaveLength(2);expect(screen.queryByRole('checkbox')).toBeNull();
});
it('performance distinguishes reconstructed history from observed account values and cash-flow adjusted returns',()=>{
 const r=fixture(),{rerender}=render(<Summary report={r}/>);fireEvent.click(screen.getByRole('tab',{name:'Performance'}));expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/reconstruction/);expect(screen.getByRole('table').textContent).toContain('ETH');
 rerender(<Summary report={{...r,observedValues:[{t:1,p:9000},{t:2,p:10000}]}}/>);expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/deposits and withdrawals/);
});
it('external review cannot start before affirmative summary-sharing consent',async()=>{
 const send=vi.fn(async()=>({ok:true,provider:'kilofree',text:'Review the concentration and liquidity of this allocation before changing it.'}));render(<Summary report={fixture()} sendCommentary={send}/>);
 fireEvent.click(screen.getByRole('tab',{name:'Analysts'}));const button=screen.getByRole('button',{name:'Request allocation review'});expect(button.disabled).toBe(true);expect(send).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(button);expect(await screen.findByTestId('portfolio-consented-advice')).toBeTruthy();expect(send).toHaveBeenCalledOnce();
});
it('in-flight provider replies from an old report do not attach to a replacement report',async()=>{
 let resolve;const send=vi.fn(()=>new Promise(r=>{resolve=r;})),r=fixture();const{rerender}=render(<Summary report={r} sendCommentary={send}/>);
 fireEvent.click(screen.getByRole('tab',{name:'Analysts'}));fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(screen.getByRole('button',{name:'Request allocation review'}));
 await waitFor(()=>expect(send).toHaveBeenCalledOnce());
 rerender(<Summary report={{...r,id:'two'}} sendCommentary={send}/>);await act(async()=>resolve({ok:true,provider:'kilofree',text:'Old private allocation review.'}));expect(screen.queryByText('Old private allocation review.')).toBeNull();expect(screen.getByRole('checkbox').checked).toBe(false);
});
it('all legacy financial tools remain available but their diagnostics are collapsed by default',async()=>{
 const r=await runFinancialReview({context:{},services:{readers:{}}});const {container}=render(<Card report={r}/>);expect(screen.getByTestId('portfolio-research-summary')).toBeTruthy();const advanced=container.querySelector('.frc-advanced');expect(advanced.open).toBe(false);fireEvent.click(advanced.querySelector('summary'));expect(advanced.open).toBe(true);
});
