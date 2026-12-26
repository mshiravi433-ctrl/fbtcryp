// @vitest-environment jsdom
import React from 'react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, act } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key, opt) => opt?.returnObjects ? ['one', 'two'] : typeof opt === 'string' ? opt : key, i18n: { language: 'en', resolvedLanguage: 'en' } }) }));
vi.mock('../src/context/TelegramContext', () => ({ useTelegram: () => ({ haptic: vi.fn() }) }));
vi.mock('../src/components/AnimatedIcon', () => ({ useStill: () => true }));
vi.mock('../src/store/useAppStore', () => ({ useAppStore: { getState: () => ({ awardProduct: vi.fn() }) } }));
vi.mock('../src/lib/lab/marketData', async original => ({ ...(await original()), getPrices: vi.fn(async ids => Object.fromEntries(ids.map(id => [id, id === 'bitcoin' ? 100 : 10]))), tickPrice: (_, price) => price }));
import Lab from '../src/pages/Lab';
import PaperTrade from '../src/components/Lab/PaperTrade';
import StrategyLab from '../src/components/Lab/StrategyLab';
import { useLabStore, LAB_START_BALANCE } from '../src/store/useLabStore';
import { getPrices } from '../src/lib/lab/marketData';

const state = () => useLabStore.getState();
const ticket = { symbol: 'ethereum', side: 'buy', entry: 10, qty: 10, leverage: 5, stop: 9, tp: 12 };
beforeEach(() => { localStorage.clear(); state().resetLab(); vi.clearAllMocks(); getPrices.mockImplementation(async ids => Object.fromEntries(ids.map(id => [id, id === 'bitcoin' ? 100 : 10]))); });
afterEach(cleanup);
function Probe() { const loc = useLocation(), nav = useNavigate(); return <><output data-testid="route">{loc.pathname}{loc.search}</output><button onClick={() => nav(-1)}>History back</button><button onClick={() => nav(1)}>History forward</button></>; }
const mount = url => render(<MemoryRouter initialEntries={[url]}><Probe/><Lab/></MemoryRouter>);

it('validates deep links instead of rendering a blank unknown child or tool', async () => {
  mount('/lab?tab=wrong&child=undefined&tool=bad');
  expect(screen.getByTestId('lab-overview')).toBeTruthy();
  expect(screen.getByText('lab2.cards.paper.title')).toBeTruthy();
});
it('back and forward restore the child as well as the tab, without undefined query values', async () => {
  mount('/lab');
  fireEvent.click(screen.getByText('lab2.cards.paper.title'));
  await screen.findByText('lab2.screens.paper.title');
  expect(screen.getByTestId('route').textContent).toContain('child=paper');
  fireEvent.click(screen.getByText('History back'));
  await screen.findByTestId('lab-overview');
  fireEvent.click(screen.getByText('History forward'));
  await screen.findByText('lab2.screens.paper.title');
  fireEvent.click(document.querySelector('.lab2-back'));
  await screen.findByTestId('lab-overview');
  expect(screen.getByTestId('route').textContent).not.toContain('undefined');
});
it('same-tab exits tools and tabs support keyboard navigation with a labelled panel', async () => {
  mount('/lab?tab=practice&tool=level');
  fireEvent.click(screen.getByRole('tab', { name: 'lab2.practice' }));
  await screen.findByTestId('lab-overview');
  const practice = screen.getByRole('tab', { name: 'lab2.practice' });
  fireEvent.keyDown(practice, { key: 'ArrowRight' });
  await waitFor(() => expect(screen.getByRole('tab', { name: 'lab2.learn' }).getAttribute('aria-selected')).toBe('true'));
  expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe('lab-tab-learn');
});
it('overview uses settled-only accuracy and links search results to the right group', async () => {
  useLabStore.setState({ predictions: [{settled:true,correct:true},{settled:false}], lessons: {completed:['intro'],scores:{intro:100}} });
  mount('/lab');
  expect(screen.getByTestId('lab-overview').textContent).toContain('100%');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'strategy' } });
  fireEvent.click(document.querySelector('.lab-overview-results button'));
  await screen.findByText('lab2.screens.strategy.title');
  expect(screen.getByTestId('route').textContent).toContain('tab=advanced');
});
it('paper store reserves margin, releases it once, and isolates losses', () => {
  const id = state().openPaperTrade(ticket);
  expect(state().balance).toBe(LAB_START_BALANCE - 20);
  expect(state().openPaperTrade(ticket)).toBeNull();
  state().closePaperTrade(id, 11, {symbol:'bitcoin'});
  expect(state().paperTrades[0].closed).toBe(false);
  state().closePaperTrade(id, 11, {symbol:'ethereum'});
  expect(state().balance).toBe(LAB_START_BALANCE + 10);
  state().closePaperTrade(id, 12);
  expect(state().balance).toBe(LAB_START_BALANCE + 10);
  const second = state().openPaperTrade({...ticket, side:'sell',stop:11,tp:8});
  state().closePaperTrade(second, 1000);
  expect(state().balance).toBe(LAB_START_BALANCE - 10);
  expect(state().paperTrades[0].lossCapped).toBe(true);
});
it('legacy open trades close without crediting unreserved principal', () => {
  useLabStore.setState({ paperTrades: [{...ticket,id:'legacy',closed:false}] });
  state().closePaperTrade('legacy', 11);
  expect(state().balance).toBe(LAB_START_BALANCE + 10);
});
it('statistics and lesson XP are bounded by actual outcomes, not retry clicks', () => {
  state().completeLesson('intro', 80); const xp = state().xp;
  state().completeLesson('intro', 80); expect(state().xp).toBe(xp);
  state().completeLesson('intro', 100); expect(state().xp).toBe(25);
  for(const value of [Infinity, NaN, -10]) { state().addXp(value); state().creditBalance(value); state().debitBalance(value); }
  expect(state().balance).toBe(LAB_START_BALANCE); expect(state().xp).toBe(25);
  useLabStore.setState({ predictions:[{settled:true,correct:true},{settled:false}],correctPredictions:999,winningTrades:999,paperTrades:[{closed:true,pnl:1},{closed:true,pnl:-1}] });
  expect(state().accuracy()).toBe(100); expect(state().winRate()).toBe(50);
  state().syncLeaderboard(); state().resetLab(); expect(state().leaderboard.find(r=>r.isYou).xp).toBe(0);
});
it('paper resumes the persisted assets mark, blocks invalid size, and never fetches BTC for an ETH position', async () => {
  state().openPaperTrade(ticket);
  render(<PaperTrade onBack={()=>{}}/>);
  await waitFor(() => expect(getPrices).toHaveBeenCalledWith(['ethereum']));
  await waitFor(() => expect(document.querySelector('.lab2-result-figure').textContent).toContain('$0.00'));
  expect(state().paperTrades[0].closed).toBe(false);
  expect(getPrices.mock.calls.some(([ids])=>ids.includes('bitcoin'))).toBe(false);
});
it('strategy uses its equity curve, invalidates edited results, and handoff creates no live order', async () => {
  render(<MemoryRouter initialEntries={['/lab']}><Probe/><StrategyLab onBack={()=>{}}/></MemoryRouter>);
  fireEvent.click(screen.getByRole('button',{name:/lab2.strategy.runBacktest/}));
  await screen.findByTestId('strategy-deploy-orders');
  const saved=state().strategies[0]; expect(saved.backtest.source).toBe('synthetic'); expect(saved.backtest.equity[0]).toBe(10000);
  fireEvent.click(screen.getByRole('button',{name:/lab2.strategy.runBacktest/}));
  expect(state().strategies).toHaveLength(1);
  fireEvent.click(screen.getByTestId('strategy-deploy-orders'));
  expect(screen.getByTestId('route').textContent).toBe('/orders');
  expect(Object.keys(localStorage).some(k=>/order/i.test(k))).toBe(false);
  const slider=screen.getByRole('slider',{name:'lab2.strategy.buyWhenRsi'});
  fireEvent.change(slider,{target:{value:'35'}});
  await waitFor(()=>expect(screen.queryByTestId('strategy-deploy-orders')).toBeNull());
});

it('paper blocks negative size and refreshes default levels for a short ticket', async () => {
  render(<PaperTrade onBack={()=>{}}/>);
  const execute = await screen.findByRole('button', { name: /lab2.paper.execute/ });
  await waitFor(()=>expect(execute.disabled).toBe(false));
  fireEvent.change(document.querySelector('#paper-qty'),{target:{value:'-2'}});
  expect(execute.disabled).toBe(true); expect(state().paperTrades).toHaveLength(0);
  fireEvent.change(document.querySelector('#paper-qty'),{target:{value:'1'}});
  fireEvent.click(screen.getByRole('button',{name:'lab2.paper.sellShort'}));
  await waitFor(()=>expect(execute.disabled).toBe(false));
  fireEvent.click(execute);
  expect(state().paperTrades[0]).toMatchObject({symbol:'bitcoin',side:'sell',entry:100,stop:103,tp:92});
  expect(state().balance).toBe(LAB_START_BALANCE-100);
});
it('a late quote for the previous asset cannot price or close a new virtual position', async () => {
  let release;
  getPrices.mockImplementation(ids=>ids[0]==='bitcoin' ? new Promise(resolve=>{release=resolve;}) : Promise.resolve({ethereum:10}));
  render(<PaperTrade onBack={()=>{}}/>);
  fireEvent.click(screen.getByRole('button',{name:'ETH'}));
  const execute = screen.getByRole('button',{name:/lab2.paper.execute/});
  await waitFor(()=>expect(execute.disabled).toBe(false));
  fireEvent.click(execute);
  await act(async()=>release({bitcoin:999999}));
  expect(state().paperTrades[0]).toMatchObject({symbol:'ethereum',entry:10,closed:false});
});

it('investment rejects oversized allocations, normalizes explicitly, and clears stale results on edits', async () => {
  const { default: InvestmentSim } = await import('../src/components/Lab/InvestmentSim');
  render(<InvestmentSim />);
  const run = screen.getByRole('button', { name: 'lab2.invest.runSimulation' });
  fireEvent.change(screen.getByTestId('sim-alloc-BTC-slider'), { target: { value: '100' } });
  expect(run.disabled).toBe(true);
  expect(screen.getByRole('status').textContent).toContain('exceed');
  fireEvent.click(screen.getByRole('button', { name: 'lab2.invest.normalise' }));
  expect(run.disabled).toBe(false);
  fireEvent.click(run);
  expect(screen.getByText('lab2.invest.finalValue')).toBeTruthy();
  expect(state().portfolios[0].source).toBe('synthetic');
  fireEvent.change(screen.getByTestId('sim-alloc-BTC-slider'), { target: { value: '30' } });
  expect(screen.queryByText('lab2.invest.finalValue')).toBeNull();
});
it('comparison rejects overweight portfolios and invalidates the old winner on any edit', async () => {
  const { default: ComparePortfolios } = await import('../src/components/Lab/ComparePortfolios');
  render(<ComparePortfolios />);
  const run = screen.getByRole('button', { name: 'lab2.compare.compare' });
  fireEvent.click(run);
  expect(screen.getByText('lab2.compare.equityCurves')).toBeTruthy();
  fireEvent.change(screen.getByTestId('compare-a-ETH-slider'), { target: { value: '10' } });
  expect(run.disabled).toBe(true);
  expect(screen.queryByText('lab2.compare.equityCurves')).toBeNull();
});
