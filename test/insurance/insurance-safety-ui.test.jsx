// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import en from '../../src/i18n/locales/en.json';
import fa from '../../src/i18n/locales/fa.json';
const m = vi.hoisted(() => ({ language: 'en', coverageStatus: 'ACTIVE', renew: vi.fn(), activate: vi.fn(), submit: vi.fn(), prepare: vi.fn(), notify: vi.fn() }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key, params = {}) => {
  const dict = m.language === 'fa' ? fa : en;
  const get = (k) => k.split('.').reduce((o, p) => o?.[p], dict);
  const value = get(key) ?? get(`${key}_other`) ?? key;
  return String(value).replace(/\{\{(\w+)\}\}/g, (_, p) => String(params[p] ?? ''));
}, i18n: { language: m.language } }) }));
const owner = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const hash = `0x${'1'.repeat(64)}`;
const quote = { quoteId: 'q-safe', protectionType: 'lending', providerName: 'Nexus Mutual', chainId: 1,
  coverageAmountMicro: '1000000000', totalCostMicro: '1000000', durationDays: 28, currency: 'usdc', premiumUsd: '1', totalCostUsd: '1', exclusions: [], termsHash: 'terms' };
vi.mock('../../src/lib/insuranceClient.js', () => ({ usd: (v) => String(Number(v || 0) / 1e6), insuranceApi: {
  quoteById: async () => ({ ok: true, data: { quote } }), purchaseIntent: (...a) => m.prepare(...a), activate: (...a) => m.activate(...a), renew: (...a) => m.renew(...a),
  coverageById: async () => ({ coverage: { ...quote, coverageId: 'cover-safe', owner, status: m.coverageStatus, productId: 'nexus-97', expiresAt: Date.now() + 86400000 } })
} }));
vi.mock('../../src/lib/insuranceExecution.js', () => ({ submitInsurancePurchase: (...args) => m.submit(...args) }));
import InsuranceQuote from '../../src/pages/insurance/InsuranceQuote.jsx';
import { InsuranceCoverageDetail } from '../../src/pages/insurance/InsuranceCoverage.jsx';
function Target() { const l = useLocation(); return <div data-testid="review-location">{l.pathname}{l.search}</div>; }
function Layout({ context }) { const nav = useNavigate(); return <><button onClick={() => nav('/insurance/quote/q-next')}>Next quote</button><Outlet context={context} /></>; }
function mount(path) {
  const context = { wallet: owner, connected: true, chainId: 1, chainLabel: 'Ethereum', notify: m.notify, confirm: async () => true, getEip1193Provider: () => ({ request: vi.fn() }) };
  return render(<MemoryRouter initialEntries={[path]}><Routes><Route element={<Layout context={context} />}>
    <Route path="/insurance/quote/:quoteId" element={<InsuranceQuote />} />
    <Route path="/insurance/coverage/:id" element={<InsuranceCoverageDetail />} />
    <Route path="/insurance/marketplace" element={<Target />} />
  </Route></Routes></MemoryRouter>);
}
beforeEach(() => {
  vi.clearAllMocks(); m.language = 'en'; m.coverageStatus = 'ACTIVE';
  m.prepare.mockResolvedValue({ ok: true, data: { coverageId: 'cover-safe', prepared: { sandbox: false, tx: { to: owner, from: owner, data: '0x1234', chainId: 1 } } } });
  m.submit.mockImplementation(async ({ onHash }) => { onHash(hash); return hash; });
});
afterEach(cleanup);
describe('insurance safety user flows', () => {
  it.each(['en', 'fa'])('renewal opens reviewed purchase, not a success toast (%s)', async (language) => {
    m.language = language;
    const dict = language === 'fa' ? fa : en;
    m.renew.mockResolvedValue({ data: { requiresPurchase: true, renewed: false, reviewPath: '/insurance/marketplace?type=lending&product=nexus-97&duration=28' } });
    mount('/insurance/coverage/cover-safe');
    fireEvent.click(await screen.findByRole('button', { name: dict.insurance.coverage.renew }));
    expect((await screen.findByTestId('review-location')).textContent).toContain('product=nexus-97');
    expect(m.notify).toHaveBeenCalledWith(dict.insurance.coverage.renewReview, 'info');
    expect(m.notify.mock.calls.some(([, tone]) => tone === 'success')).toBe(false);
  });
  it('ignores a stale preparation response after navigating to another quote', async () => {
    let resolve;
    m.prepare.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    mount('/insurance/quote/q-safe');
    fireEvent.click(await screen.findByRole('button', { name: en.insurance.quote.confirmPrepare }));
    await waitFor(() => expect(m.prepare).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('button', { name: 'Next quote' }));
    await screen.findByRole('button', { name: en.insurance.quote.confirmPrepare });
    resolve({ ok: true, data: { coverageId: 'stale-cover', prepared: { sandbox: false, tx: {} } } });
    await waitFor(() => expect(screen.queryByRole('button', { name: en.insurance.quote.signLive })).toBeNull());
    expect(m.notify).not.toHaveBeenCalled();
    expect(m.submit).not.toHaveBeenCalled();
  });
  it('a pending coverage can recover its purchase after the original quote expired', async () => {
    m.coverageStatus = 'PENDING';
    m.activate.mockResolvedValue({ ok: true, data: { coverage: { ...quote, coverageId: 'cover-safe', status: 'ACTIVE' } } });
    mount('/insurance/coverage/cover-safe');
    fireEvent.change(await screen.findByLabelText(en.insurance.quote.recoveryHash), { target: { value: hash } });
    fireEvent.click(screen.getByRole('button', { name: en.insurance.quote.verifyExisting }));
    await waitFor(() => expect(m.activate).toHaveBeenCalledOnce());
    expect(m.activate.mock.calls[0][0]).toEqual({ coverageId: 'cover-safe', owner, chainId: 1, txHash: hash });
    expect(m.prepare).not.toHaveBeenCalled(); expect(m.submit).not.toHaveBeenCalled();
    await screen.findByRole('button', { name: en.insurance.coverage.renew });
  });
  it('manual receipt recovery verifies an existing hash without opening the wallet', async () => {
    m.activate.mockResolvedValue({ ok: true, data: { coverage: { status: 'ACTIVE' } } });
    mount('/insurance/quote/q-safe');
    fireEvent.click(await screen.findByRole('button', { name: en.insurance.quote.confirmPrepare }));
    const field = await screen.findByLabelText(en.insurance.quote.recoveryHash);
    fireEvent.change(field, { target: { value: hash } });
    fireEvent.click(screen.getByRole('button', { name: en.insurance.quote.verifyExisting }));
    await waitFor(() => expect(m.activate).toHaveBeenCalledOnce());
    expect(m.activate.mock.calls[0][0].txHash).toBe(hash);
    expect(m.submit).not.toHaveBeenCalled();
  });
  it('activation retry checks the known receipt without signing or buying again', async () => {
    m.activate.mockRejectedValueOnce(Object.assign(new Error('COVERAGE_NOT_VERIFIED'), { code: 'COVERAGE_NOT_VERIFIED' }))
      .mockResolvedValueOnce({ ok: true, data: { coverage: { status: 'ACTIVE' } } });
    mount('/insurance/quote/q-safe');
    fireEvent.click(await screen.findByRole('button', { name: en.insurance.quote.confirmPrepare }));
    const sign = await screen.findByRole('button', { name: en.insurance.quote.signLive });
    fireEvent.click(sign);
    const retry = await screen.findByRole('button', { name: en.insurance.quote.retryVerification });
    fireEvent.click(retry);
    await waitFor(() => expect(m.activate).toHaveBeenCalledTimes(2));
    expect(m.submit).toHaveBeenCalledOnce();
    expect(m.activate.mock.calls[0][0].txHash).toBe(hash);
    expect(m.activate.mock.calls[1][0].txHash).toBe(hash);
    expect(m.prepare.mock.calls[0][0].idempotencyKey).toBe('buy-q-safe');
  });
});
