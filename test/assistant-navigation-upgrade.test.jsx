// @vitest-environment jsdom
import React, {useState} from 'react';
import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import {render,screen,fireEvent,cleanup,within,act} from '@testing-library/react';
import {readFileSync} from 'node:fs';
const flags=vi.hoisted(()=>({trade:true}));
vi.mock('../src/lib/features',()=>({get AI_TRADE_ENABLED(){return flags.trade;}}));
import AssistantNavigation from '../src/components/intent-neural/AssistantNavigation.jsx';
import AssistantConnectionStatus from '../src/components/intent-neural/AssistantConnectionStatus.jsx';
import {shouldSubmitAssistantMessage} from '../src/lib/assistantComposer.js';
const languages=['en','fa','ar','fr','es','pt','tr','ru','zh','hi','ur','id'];
const dictionaries=Object.fromEntries(languages.map(lang=>[lang,JSON.parse(readFileSync(`src/i18n/locales/${lang}.json`,'utf8'))]));
const translator=lang=>key=>key.split('.').reduce((v,k)=>v?.[k],dictionaries[lang]) ?? key;
const props=(lang='en')=>({locale:lang,t:translator(lang),aiTab:'chat',onClose:vi.fn(),onTab:vi.fn(),onNavigate:vi.fn(),onCortex:vi.fn(),onActions:vi.fn()});
beforeEach(()=>{flags.trade=true;});
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();document.body.style.overflow='';});
it.each(languages)('puts localized AI Trade in the menu header, keeps home in the footer (%s)',lang=>{
  const p=props(lang);render(<AssistantNavigation {...p}/>);
  const dialog=screen.getByRole('dialog');
  expect(dialog.dir).toBe(['fa','ar','ur'].includes(lang)?'rtl':'ltr');
  const trade=screen.getByTestId('intent-ai-menu-trade');
  expect(trade.textContent).toBe(dictionaries[lang].intentAIOS.navigation.trade);
  expect(trade.closest('.iaos-nav-head')).toBeTruthy();
  expect(within(dialog.querySelector('.iaos-nav-head')).queryByText(dictionaries[lang].intentAIOS.navigation.back)).toBeNull();
  expect(screen.getByText(dictionaries[lang].intentAIOS.navigation.back).closest('.iaos-nav-footer')).toBeTruthy();
  expect(dialog.textContent).not.toContain('intentAIOS.');
  fireEvent.click(trade);expect(p.onClose).toHaveBeenCalledOnce();expect(p.onNavigate).toHaveBeenCalledExactlyOnceWith('/ai-trade');
});
it('honors the restricted-build kill switch rather than exposing an unavailable trading route',()=>{
  flags.trade=false;render(<AssistantNavigation {...props()}/>);
  expect(screen.queryByTestId('intent-ai-menu-trade')).toBeNull();
  expect(screen.getByText('Return to main app')).toBeTruthy();
});
it('routes every existing navigation action without a dead button',()=>{
  const p=props();render(<AssistantNavigation {...p}/>);
  for(const [label,tab] of [['Chat','chat'],['Agent workspace','work'],['Agents','agents'],['Activity','activity'],['More','more']]){
    fireEvent.click(screen.getByRole('button',{name:label}));expect(p.onTab).toHaveBeenLastCalledWith(tab);
  }
  fireEvent.click(screen.getByRole('button',{name:'Cortex'}));expect(p.onCortex).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button',{name:'Actions'}));expect(p.onActions).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button',{name:'Return to main app'}));expect(p.onNavigate).toHaveBeenLastCalledWith('/');
});
it('traps keyboard focus, closes on Escape and restores focus/scroll without losing the draft',()=>{
  function Harness(){const[open,setOpen]=useState(false);return <><textarea aria-label="draft" defaultValue="keep my draft"/><button onClick={()=>setOpen(true)}>open</button>{open&&<AssistantNavigation {...props()} onClose={()=>setOpen(false)}/>}</>;}
  document.body.style.overflow='auto';render(<Harness/>);
  const opener=screen.getByRole('button',{name:'open'});opener.focus();fireEvent.click(opener);
  const dialog=screen.getByRole('dialog'),buttons=within(dialog).getAllByRole('button');
  expect(document.activeElement).toBe(screen.getByRole('button',{name:'Close'}));expect(document.body.style.overflow).toBe('hidden');
  buttons.at(-1).focus();fireEvent.keyDown(document,{key:'Tab'});expect(document.activeElement).toBe(buttons[0]);
  fireEvent.keyDown(document,{key:'Tab',shiftKey:true});expect(document.activeElement).toBe(buttons.at(-1));
  screen.getByRole('textbox').focus();expect(dialog.contains(document.activeElement)).toBe(true);
  fireEvent.keyDown(document,{key:'Escape'});expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(opener);expect(document.body.style.overflow).toBe('auto');
  expect(screen.getByRole('textbox').value).toBe('keep my draft');
});
it('closes only on the backdrop, not clicks inside the dialog',()=>{
  const p=props();const{container}=render(<AssistantNavigation {...p}/>);
  fireEvent.click(screen.getByRole('dialog'));expect(p.onClose).not.toHaveBeenCalled();
  fireEvent.click(container.querySelector('.iaos-nav-overlay'));expect(p.onClose).toHaveBeenCalledOnce();
});
it.each([
  [null,null,'unknown'],[true,null,'unknown'],[true,1000000,'online'],[false,1000000,'offline'],
  [true,1,'unknown'],[true,1000001,'unknown']
])('reports only recent observed connectivity (%s/%s)',(reachable,checkedAt,state)=>{
  const{container}=render(<AssistantConnectionStatus reachable={reachable} checkedAt={checkedAt} now={1000000} t={translator('en')}/>);
  expect(screen.getByTestId('intent-ai-connection-status').dataset.state).toBe(state);
  expect(container.querySelector('.iaos-live-dot').dataset.live).toBe(String(state==='online'));
  expect(container.textContent).not.toMatch(/Live|Ready/);
});
it('expires the green status after two minutes without extending the evidence timestamp',async()=>{
  vi.useFakeTimers();vi.setSystemTime(1000000);
  render(<AssistantConnectionStatus reachable checkedAt={1000000} t={translator('en')}/>);
  expect(screen.getByRole('status').dataset.state).toBe('online');
  await act(async()=>{vi.advanceTimersByTime(150000);});
  expect(screen.getByRole('status').dataset.state).toBe('unknown');
});
it.each([
  [{key:'Enter'},true],[{key:'Enter',shiftKey:true},false],[{key:'Enter',isComposing:true},false],
  [{key:'Enter',nativeEvent:{isComposing:true}},false],[{key:'Enter',nativeEvent:{keyCode:229}},false],
  [{key:'Enter',keyCode:229},false],[{key:'Enter',defaultPrevented:true},false],[{key:'a'},false]
])('does not submit unfinished IME composition or a newline (%j)',(event,expected)=>{
  expect(shouldSubmitAssistantMessage(event)).toBe(expected);
});

it('shows a newly completed health read immediately, not one shared-clock tick later',()=>{
  vi.useFakeTimers();vi.setSystemTime(1000000);
  const ui=render(<AssistantConnectionStatus reachable={null} checkedAt={null} t={translator('en')}/>);
  vi.setSystemTime(1000100);
  ui.rerender(<AssistantConnectionStatus reachable checkedAt={1000100} t={translator('en')}/>);
  expect(screen.getByRole('status').dataset.state).toBe('online');
});
it('keeps browser polling read-only and retains the explicit monitor evaluation action',()=>{
  const ui=readFileSync('src/components/IntentAIUnified.jsx','utf8');
  const poll=ui.slice(ui.indexOf('const stopPoll = pollWhileVisible'),ui.indexOf('const openEcosystem'));
  expect(poll).toContain('refreshMonitors()');expect(poll).toContain('refreshStatus()');expect(poll).not.toContain('apiEvaluateMonitor');
  expect(ui).toContain("action === 'evaluate') out = await apiEvaluateMonitor(m.id)");
});
