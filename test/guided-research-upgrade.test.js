import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildGuidedResearchEvidence, attachGuidedResearchEvidence, applyGuidedResearchGate } from '../src/lib/intent-ai/guidedResearchEvidence.js';
import { normalizeStockInstrument } from '../src/lib/intent-ai/guidedStockResearch.js';
import { runGuidedAnalysis } from '../src/lib/intent-ai/guidedAnalysisRuntime.js';
import { validateGroundedReport, validateGroundedReply, createGroundedReportHandler } from '../server/guidedReportChat.js';

const NOW = Date.now(), DAY = 86400000;
const from = { key: 'a', symbol: 'AAA', coingeckoId: 'asset-a', address: `0x${'1'.repeat(40)}`, decimals: 6 };
const to = { key: 'b', symbol: 'BBB', coingeckoId: 'asset-b', address: `0x${'2'.repeat(40)}`, decimals: 6 };
const state = { category: 'swap', action: 'swap', values: { from: 'a', to: 'b', chain: '1', amount: '100' } };
const catalog = { tokens: [from, to], destinationTokens: [], chains: [{ id: '1', name: 'Ethereum' }], chainName: 'Ethereum' };
const history = () => Array.from({ length: 241 }, (_, i) => ({ t: NOW - (240 - i) * 3600000, p: i < 120 ? 100 + i / 10 : 124 - i / 10 }));
const asset = (token, extra = {}) => ({ symbol: token.symbol, address: token.address, referenceId: token.coingeckoId,
  chain: '1', price: 100, priceAt: NOW, points: history(), ...extra });
const report = () => ({ pairAnalysis: { assets: [asset(from), asset(to)], quote: { output: 99, provider: 'fixture-route', quoteAt: NOW, reportedCostUsd: 2 } } });
const packet = () => ({ schema: 'fbt.grounded-report.v1', locale: 'en', privateTopic: false,
  request: { category: 'swap', action: 'swap', assets: [{ role: 'from', symbol: 'AAA' }] },
  evidenceGate: { verdict: 'CONDITIONAL_REVIEW', canExecute: false }, facts: [
    { id: 'E1-priceUsd', title: 'AAA current quote', source: 'fixture-feed', at: NOW, key: 'priceUsd', value: 1245, unit: 'USD', eligible: true, reasons: [] },
    { id: 'E2-change24hPct', title: 'AAA daily move', source: 'fixture-feed', at: NOW, key: 'change24hPct', value: -2.5, unit: 'percent', eligible: true, reasons: [] },
  ], reads: [], truncated: false });
const reply = (text = 'Observed price is 1245 USD; this does not establish fair value.', evidenceIds = ['E1-priceUsd']) => ({ conclusion: { text, evidenceIds }, findings: [], limitations: ['No execution or future return is verified.'] });
const check = (r, p = packet()) => validateGroundedReply(JSON.stringify(r), validateGroundedReport(p));
afterEach(() => vi.useRealTimers());

describe('richer exact-instrument research reaches the model without raising its authority', () => {
  it('exports sampled changes, downside, counts and indicative route facts with explicit scope and units', () => {
    const brief = buildGuidedResearchEvidence(state, catalog, report(), { now: NOW });
    expect(brief.subjects.map(row => row.symbol)).toEqual(['AAA', 'BBB']);
    expect(brief.verdict).toBe('CONDITIONAL_REVIEW');
    expect(brief.checks).toEqual(['VERIFY_COSTS']);
    expect(brief.limits).toContain('REFERENCE_NOT_CONTRACT');
    const p = attachGuidedResearchEvidence(packet(), brief), validated = validateGroundedReport(p);
    expect(validated.facts.filter(row => row.scope === 'reference-history')).toHaveLength(10);
    expect(validated.facts.find(row => row.key === 'sampledDrawdownPct').value).toBeGreaterThan(0);
    expect(validated.facts.find(row => row.key === 'historySpanDays')).toMatchObject({ value: 10, unit: 'days', eligible: false });
    expect(validated.facts.find(row => row.key === 'sampleCount')).toMatchObject({ value: 241, unit: 'count', eligible: false });
    expect(validated.facts.find(row => row.key === 'indicativeOutput')).toMatchObject({ value: 99, unit: 'asset-unit', eligible: false });
    expect(validated.facts.find(row => row.key === 'reportedCostUsd')).toMatchObject({ value: 2, unit: 'USD', eligible: false });
    expect(validated.evidenceGate.verdict).toBe('CONDITIONAL_REVIEW');
    expect(JSON.stringify(validated)).not.toContain(from.address);
  });
  it('never promotes an abstaining gate or manufactures current facts from history', () => {
    const p = packet(); p.evidenceGate.verdict = 'ABSTAIN'; p.facts = [];
    const brief = buildGuidedResearchEvidence(state, catalog, report(), { now: NOW });
    expect(validateGroundedReport(attachGuidedResearchEvidence(p, brief)).evidenceGate.verdict).toBe('ABSTAIN');
    p.evidenceGate.verdict = 'CONDITIONAL_REVIEW';
    const malicious = attachGuidedResearchEvidence(p, brief);
    malicious.facts.forEach(f => { f.eligible = true; });
    const result = validateGroundedReport(malicious);
    expect(result.facts.every(f => !f.eligible)).toBe(true);
    expect(result.evidenceGate.verdict).toBe('ABSTAIN');
  });
  it('tightens the gate when a route has expired although the price is still current', () => {
    const r = report(); r.pairAnalysis.quote.quoteAt = NOW - 180000;
    const brief = buildGuidedResearchEvidence(state, catalog, r, { now: NOW });
    expect(brief.checks).toContain('REFRESH_ROUTE');
    expect(brief.facts.some(f => f.scope === 'indicative-route')).toBe(false);
    expect(validateGroundedReport(attachGuidedResearchEvidence(packet(), brief)).evidenceGate.verdict).toBe('ABSTAIN');
  });
  it.each([null, NOW - DAY, NOW + DAY])('asks for a price refresh when quote time is %s', priceAt => {
    const r = report(); r.pairAnalysis.assets[1].priceAt = priceAt;
    const brief = buildGuidedResearchEvidence(state, catalog, r, { now: NOW });
    expect(brief.checks).toContain('REFRESH_PRICES');
    expect(brief.verdict).toBe('ABSTAIN');
  });
  it('fails closed on mismatched contract identity and omits all derived facts', () => {
    const r = report(); r.pairAnalysis.assets[1].address = from.address;
    const brief = buildGuidedResearchEvidence(state, catalog, r, { now: NOW });
    expect(brief.checks).toContain('IDENTITY_MISMATCH');
    expect(brief.facts).toEqual([]);
  });
  it('reports missing/stale history and never manufactures weekly return from a short sample', () => {
    const r = report(); r.pairAnalysis.assets[0].points = [];
    r.pairAnalysis.assets[1].points = [{ t: NOW - DAY, p: 100 }, { t: NOW - 12 * 3600000, p: 102 }];
    const brief = buildGuidedResearchEvidence(state, catalog, r, { now: NOW });
    expect(brief.checks).toEqual(expect.arrayContaining(['LOAD_HISTORY', 'REFRESH_HISTORY']));
    expect(brief.facts.some(f => ['change7dPct', 'sampledDrawdownPct'].includes(f.key))).toBe(false);
  });
  it('does not revive offline or conflicting history as descriptive model facts', () => {
    const r = report();
    r.pairAnalysis.assets[0].points = history().map(row => ({ ...row, offline: true }));
    r.pairAnalysis.assets[1].points = [{ t: NOW, p: 100 }, { t: NOW, p: 200 }];
    const brief = buildGuidedResearchEvidence(state, catalog, r, { now: NOW });
    expect(brief.checks).toContain('LOAD_HISTORY');
    expect(brief.facts.some(f => f.scope === 'reference-history')).toBe(false);
  });
  it('preserves bridge destination selection and never confuses same-symbol contracts across chains', () => {
    const s = { ...state, category: 'bridge', action: 'bridge', values: { ...state.values, toChain: '8453' } };
    const c = { ...catalog, tokens: [from], destinationTokens: [to] };
    const r = report(); r.pairAnalysis.assets[1].chain = '8453';
    expect(buildGuidedResearchEvidence(s, c, r, { now: NOW }).subjects[1].chain).toBe('8453');
    r.pairAnalysis.assets[1].chain = '1';
    expect(buildGuidedResearchEvidence(s, c, r, { now: NOW }).checks).toContain('IDENTITY_MISMATCH');
  });
  it('bounds serialized payloads and preserves private-topic omission', () => {
    const brief = buildGuidedResearchEvidence(state, catalog, report(), { now: NOW });
    const p = packet(); p.facts = Array.from({ length: 32 }, (_, i) => ({ ...p.facts[0], id: `E${i + 1}-priceUsd`, title: 'a'.repeat(160), source: 'b'.repeat(160) }));
    const bounded = attachGuidedResearchEvidence(p, brief);
    expect(JSON.stringify(bounded).length).toBeLessThanOrEqual(6000);
    expect(bounded.truncated).toBe(true);
    expect(() => validateGroundedReport(bounded)).not.toThrow();
    const privatePacket = { ...p, privateTopic: true };
    expect(attachGuidedResearchEvidence(privatePacket, brief)).toBe(privatePacket);
    expect(buildGuidedResearchEvidence({ ...state, category: 'wallet' }, catalog, report())).toBeNull();
  });
  it('sends real computed history in the runtime packet, not only a symbol and last price', async () => {
    const gateway = vi.fn(async () => ({ ok: false }));
    const result = await runGuidedAnalysis(state, catalog, { gateway, loaders: {
      quote: async () => ({ amountOut: '99', source: 'fixture-route', quotedAt: NOW }),
      pairMarket: async ({ assetId }) => ({ id: assetId, price: 100, dataProvenance: 'live', lastUpdated: NOW }),
      pairChart: async () => history(),
    } });
    const p = gateway.mock.calls[0][0].packet;
    expect(p.research.kind).toBe('selected-pair');
    expect(p.facts.some(f => f.key === 'sampledDrawdownPct')).toBe(true);
    expect(p.research.subjects.map(s => s.referenceId)).toEqual(['asset-a', 'asset-b']);
    expect(result.researchBrief.facts.length).toBeGreaterThan(0);
    expect(result.advisory?.external).not.toBe(true);
    expect(() => validateGroundedReport(p)).not.toThrow();
  });
  it.each(['reference', 'venue', 'token-samples'])('preserves stock history scope %s without claiming an exact token return', scope => {
    const instrument = normalizeStockInstrument({ symbol: 'STOCK', id: 'selected', referenceId: 'selected', price: 100, quoteAt: NOW, chainId: 'reference' }, 'gold');
    const s = { category: 'stocks', action: 'gold', values: { from: instrument.key } }, c = { tokens: [instrument] };
    const stockAnalysis = { instrument, historyScope: scope, history: scope === 'token-samples' ? [{ t: 0, p: 100 }, { t: 1, p: 90 }, { t: 2, p: 95 }] : history(), verdict: 'CONDITIONAL_REVIEW' };
    const brief = buildGuidedResearchEvidence(s, c, { stockAnalysis }, { now: NOW });
    expect(brief.subjects[0].historyScope).toBe({ reference: 'reference-history', venue: 'venue-history', 'token-samples': 'undated-token-samples' }[scope]);
    if (scope === 'token-samples') {
      expect(brief.checks).toContain('DATED_HISTORY_REQUIRED');
      expect(brief.facts.every(f => f.at === null)).toBe(true);
      expect(brief.verdict).toBe('ABSTAIN');
    }
    instrument.marketOpen = false;
    expect(buildGuidedResearchEvidence(s, c, { stockAnalysis }, { now: NOW }).checks).toContain('MARKET_CLOSED');
  });
  it('rejects invalid date ranges before a provider call is possible', () => {
    const p = packet(); p.facts[0].at = 1e100;
    expect(() => validateGroundedReport(p)).toThrow('REPORT_INPUT_INVALID');
  });
  it('keeps UI analysis, gateway verdict and server verdict consistent without changing evidence coverage', () => {
    const r = report(); r.pairAnalysis.quote = null;
    const brief = buildGuidedResearchEvidence(state, catalog, r, { now: NOW });
    const gate = { verdict: 'CONDITIONAL_REVIEW', reasons: [], rows: [{ eligible: true }] };
    const tightened = applyGuidedResearchGate(gate, brief);
    expect(tightened.verdict).toBe('ABSTAIN');
    expect(tightened.reasons).toContain('RESEARCH_REFRESH_ROUTE');
    expect(tightened.rows).toBe(gate.rows);
    expect(gate.verdict).toBe('CONDITIONAL_REVIEW');
  });
  it('does not accept a client that changes only the declared research verdict while gaps remain', () => {
    const r = report(); r.pairAnalysis.quote = null;
    const p = attachGuidedResearchEvidence(packet(), buildGuidedResearchEvidence(state, catalog, r, { now: NOW }));
    p.research.verdict = 'CONDITIONAL_REVIEW'; p.evidenceGate.verdict = 'CONDITIONAL_REVIEW';
    expect(validateGroundedReport(p).evidenceGate.verdict).toBe('ABSTAIN');
  });
  it('tightens a complete-but-expired research packet on the server', () => {
    const p = attachGuidedResearchEvidence(packet(), buildGuidedResearchEvidence(state, catalog, report(), { now: NOW }));
    p.research.validUntil = NOW - 1;
    expect(validateGroundedReport(p).evidenceGate.verdict).toBe('ABSTAIN');
    p.research.validUntil = NOW + DAY;
    expect(() => validateGroundedReport(p)).toThrow('REPORT_INPUT_INVALID');
  });
  it('allows a model to cite descriptive history numerically without claiming it is fresh trade evidence', () => {
    const p = attachGuidedResearchEvidence(packet(), buildGuidedResearchEvidence(state, catalog, report(), { now: NOW }));
    const f = p.facts.find(f => f.key === 'historySpanDays');
    expect(() => check(reply(`The dated sample spans ${f.value} days; it is not a forecast.`, [f.id]), p)).not.toThrow();
    expect(validateGroundedReport(p).facts.find(row => row.id === f.id).eligible).toBe(false);
  });
  it.each([
    p => { p.research.kind = 'wallet'; },
    p => { p.research.checks = ['INVENTED_CHECK']; },
    p => { p.research.subjects[0].historyScope = 'contract-audit'; },
    p => { p.facts.at(-1).scope = 'live-price'; },
    p => { p.facts.at(-1).key = 'privateBalance'; },
    p => { p.facts.at(-1).scope = 'reference-history'; },
  ])('rejects malformed extra context or metric scope %#', change => {
    const p = attachGuidedResearchEvidence(packet(), buildGuidedResearchEvidence(state, catalog, report(), { now: NOW }));
    change(p);
    expect(() => validateGroundedReport(p)).toThrow('REPORT_INPUT_INVALID');
  });
});

describe('per-claim numerical grounding instead of one-number laundering', () => {
  it('rejects invented numerical forecasts alongside a correct quoted price', () => {
    const r = reply('Price is 1245 USD and next month’s return is 80%.');
    expect(() => check(r)).toThrow('REPORT_REPLY_UNSUPPORTED_NUMBER');
  });
  it('requires every finding’s numbers to match its own citations, not another sentence’s', () => {
    const r = reply(); r.findings.push({ text: 'The daily move is -2.5%.', evidenceIds: ['E1-priceUsd'] });
    expect(() => check(r)).toThrow('REPORT_REPLY_UNSUPPORTED_NUMBER');
    r.findings[0].evidenceIds = ['E2-change24hPct'];
    expect(() => check(r)).not.toThrow();
  });
  it('does not let an unsupported profit figure hide in limitations', () => {
    const r = reply(); r.limitations.push('Expected upside could be 80%.');
    expect(() => check(r)).toThrow('REPORT_REPLY_UNSUPPORTED_NUMBER');
  });
  it.each(['Observed price is 1245%.', 'Observed price is 1245 درصد.', 'Observed price is percent 1245.'])('rejects price-to-percent unit confusion: %s', value => {
    expect(() => check(reply(value))).toThrow('REPORT_REPLY_UNIT_MISMATCH');
  });
  it.each(['Daily change is -2.5 USD.', 'Daily change is USD -2.5.'])('rejects treating a percentage as a dollar amount: %s', line => {
    expect(() => check(reply(line, ['E2-change24hPct']))).toThrow('REPORT_REPLY_UNIT_MISMATCH');
  });
  it('preserves negative signs and supports Persian and Arabic digits and decimal separators', () => {
    expect(() => check(reply('تغییر گزارش‌شده −۲٫۵٪ است؛ پیش‌بینی نیست.', ['E2-change24hPct']))).not.toThrow();
    expect(() => check(reply('القيمة المسجلة ١٢٤٥ دولار وليست ضمانا.'))).not.toThrow();
    expect(() => check(reply('Daily change is +2.5%.', ['E2-change24hPct']))).toThrow('REPORT_REPLY_UNSUPPORTED_NUMBER');
  });
  it('accepts bounded display rounding and zero without accepting materially different figures', () => {
    const p = packet(); p.facts[0].value = 1245.126;
    expect(() => check(reply('Observed price is 1245.13 USD.'), p)).not.toThrow();
    expect(() => check(reply('Observed price is 1246.01 USD.'), p)).toThrow('REPORT_REPLY_UNSUPPORTED_NUMBER');
    p.facts[0].value = 0;
    expect(() => check(reply('Reported value is 0 USD; this is not an absent value.'), p)).not.toThrow();
  });
  it('does not mistake a named daily window or numeric asset symbol for an unsupported forecast', () => {
    const p = packet(); p.request.assets[0].symbol = '1INCH';
    expect(() => check(reply('The 24-hour price for 1INCH is 1245 USD.'), p)).not.toThrow();
    expect(() => check(reply('The price is 1245 USD with 24% profit.'), p)).toThrow('REPORT_REPLY_UNSUPPORTED_NUMBER');
  });
  it('rejects invented numeric content when there are no facts and still rejects boilerplate citations', () => {
    const p = packet(); p.facts = [];
    expect(() => check(reply('The forecast profit is 80%.', []), p)).toThrow('REPORT_REPLY_UNSUPPORTED_NUMBER');
    expect(() => check(reply('Evidence is missing; no financial result can be stated.', []), p)).not.toThrow();
    expect(() => check(reply('This platform supports financial research.'))).toThrow('REPORT_REPLY_UNGROUNDED');
  });
  it('ignores legitimate rendered citation IDs but not numerical claims next to them', () => {
    expect(() => check(reply('Observed price is 1245 USD [E1-priceUsd].'))).not.toThrow();
    expect(() => check(reply('Observed price is 1245 USD [E1-priceUsd] with 80% profit.'))).toThrow('REPORT_REPLY_UNSUPPORTED_NUMBER');
  });
  it('surfaces validation failure without relabeling it as successful model commentary', async () => {
    const handler = createGroundedReportHandler({ chat: async () => ({ provider: 'kilofree', text: JSON.stringify(reply('Price is 1245 USD with 80% future profit.')) }),
      lifetime: () => ({ signal: new AbortController().signal, cleanup: vi.fn() }) });
    const res = { statusCode: 200, set() {}, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await handler({ body: packet() }, res);
    expect(res.statusCode).toBe(503);
    expect(res.body).toMatchObject({ ok: false, error: 'REPORT_REPLY_UNSUPPORTED_NUMBER', canExecute: false });
  });
});
