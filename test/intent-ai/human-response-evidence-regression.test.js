import { describe, it, expect } from 'vitest';
import { understandIntent } from '../../src/lib/intent-ai/os/intentUnderstanding.js';
import { buildHumanResponse } from '../../src/lib/intent-ai/os/humanResponse.js';

const intent = () => understandIntent('Can you explain why BTC dropped today?');
const results = () => ({
  token: { ok: true, dataStatus: 'live', symbol: 'BTC', priceUsd: 60000, change24hPct: -2 },
  news: { ok: true, dataStatus: 'live', news: [{ title: 'BTC market flows changed', source: 'Offline fixture' }] },
});
describe('completed market reads are usable, not perpetual placeholders', () => {
  it('reports the retrieved asset and leads without claiming causality', () => {
    const out = buildHumanResponse({ intent: intent(), results: results(), locale: 'en' });
    expect(out.deferToServer).not.toBe(true);
    expect(out.message).toContain('BTC market flows changed');
    expect(out.message).toContain('not proof of causation');
  });
  it.each(['unavailable', 'stale', 'cached'])('keeps deeper routing when the token feed is %s', status => {
    const r = results(); r.token.dataStatus = status;
    expect(buildHumanResponse({ intent: intent(), results: r, locale: 'en' }).deferToServer).toBe(true);
  });
  it('does not use a different asset as the basis for the explanation', () => {
    const r = results(); r.token.symbol = 'SOL';
    expect(buildHumanResponse({ intent: intent(), results: r, locale: 'en' }).deferToServer).toBe(true);
  });
  it('does not replace deep research with price-only output when news is missing', () => {
    const r = results(); r.news.news = [];
    expect(buildHumanResponse({ intent: intent(), results: r, locale: 'en' }).deferToServer).toBe(true);
  });
});
