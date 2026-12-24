import { guidedSourceState, guidedTimestamp } from './guidedReadQuality.js';
import { boundedRead } from './guidedFinanceData.js';
import { buildGuidedReportModel } from './guidedReportModel.js';
import { readBoardQuality } from '../verifiedEvidence.js';
const rows = v => Array.isArray(v) ? v : [];
const number = v => typeof v === 'number' && Number.isFinite(v) ? v : null;
const clip = (v, max = 180) => String(v ?? '').slice(0, max);
const publicURL = value => { try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null; } catch { return null; } };
const fresh = (body, maxAge, now) => {
  const at = guidedTimestamp(body?.indexedAt ?? body?.at ?? body?.updatedAt ?? body?.meta?.updatedAt);
  return guidedSourceState(body) !== 'unavailable' && at && at <= now + 60000 && now - at <= maxAge;
};
const fmt = n => number(n) == null ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: 4 });
const base = (state, locale) => ({ schema: 'fbt.guided-domain.v1', category: state.category, action: state.action,
  locale, sections: [], missing: [], charts: [], canExecute: false, sourceAttested: false });
export async function loadShopResearchCatalog(state, { loaders = {} } = {}) {
  const catalog = { chains: [], tokens: [], countries: [], destinationTokens: [] };
  try {
    const api = loaders.shopCountries && loaders.shopCatalogue ? {} : await import('../shop.js');
    const countries = await boundedRead(() => loaders.shopCountries ? loaders.shopCountries() : api.fetchShopCountries());
    if (guidedSourceState(countries) === 'unavailable') return catalog;
    catalog.countries = rows(countries.rows).filter(r => /^[A-Z]{2}$/.test(r.code)).map(r => ({ id: r.code, name: clip(r.name) }));
    if (state.values?.country && catalog.countries.some(c => c.id === state.values.country)) {
      const body = await boundedRead(() => loaders.shopCatalogue ? loaders.shopCatalogue(state.values.country) : api.fetchShopCatalogue(state.values.country));
      if (guidedSourceState(body) !== 'unavailable') catalog.tokens = rows(body.rows).filter(r => r.family && (!r.country || r.country === state.values.country))
        .map(r => ({ key: `${state.action}:${state.values.country}:${encodeURIComponent(r.family)}`, family: clip(r.family), symbol: clip(r.name || r.family), name: clip(r.name || r.family) }));
    }
  } catch { catalog.catalogUnavailable = true; }
  return catalog;
}
export function buildDomainResearch(state, data, { locale = 'en', now = Date.now() } = {}) {
  const result = base(state, locale), fa = locale.startsWith('fa'), say = (en, faText) => fa ? faText : en;
  const section = (title, entries, note) => result.sections.push({ title, entries, note });
  if (state.category === 'news') {
    const seen = new Set();
    const items = guidedSourceState(data) === 'unavailable' || data?.generated === true ? [] : rows(data?.items).filter(r => {
      const at = guidedTimestamp(r.at), url = publicURL(r.url);
      const match = state.action === 'headlines' || (state.action === 'bitcoin' ? /\bbitcoin\b|\bbtc\b|بیت.?کوین/i.test(`${r.title} ${r.summary}`) : rows(r.cats).includes(state.action) || r.sourceCat === state.action);
      if (!match || !at || now - at > 3 * 86400000 || at > now + 60000 || !url || !r.source || r.digest || seen.has(url)) return false;
      seen.add(url); return true;
    }).sort((a, b) => guidedTimestamp(b.at) - guidedTimestamp(a.at)).slice(0, 12);
    section(say('Reported headlines · publication times', 'خبرهای گزارش‌شده · زمان انتشار'), items.map(r => ({ title: clip(r.title, 280), detail: clip(r.summary, 500), source: clip(r.source), at: guidedTimestamp(r.at), url: publicURL(r.url) })),
      say('Headlines are source claims, not independently verified events. Publication time is not retrieval time.', 'تیترها ادعای منبع‌اند، نه رویداد راستی‌آزمایی‌شدهٔ مستقل. زمان انتشار با زمان دریافت متفاوت است.'));
    section(say('Local catalyst & risk review', 'بررسی محلی محرک و ریسک'), items.filter(r => /hack|exploit|ban|lawsuit|حمله|هک|ممنوع|شکایت/i.test(`${r.title} ${r.summary}`)).map(r => ({ title: clip(r.title), detail: say('Security/regulatory terms detected; verify the original report before attributing a market move.', 'عبارت امنیتی/قانون‌گذاری شناسایی شد؛ پیش از نسبت‌دادن حرکت بازار، اصل گزارش را بررسی کن.') })),
      say('Text screening only, not sentiment alpha, a forecast or causal proof.', 'فقط غربال متن؛ نه مزیت معاملاتی، پیش‌بینی یا اثبات علت.'));
    if (!items.length) result.missing.push(say('No dated, sourced headlines for this desk. A generated market digest is not substituted.', 'خبر تاریخ‌دار و منبع‌دار این بخش موجود نیست؛ خلاصهٔ تولیدشدهٔ بازار جایگزین خبر نمی‌شود.'));
    result.conclusion = say(`${items.length} dated reports are available for source review; price impact and profitable trades are not established.`, `${items.length} گزارش تاریخ‌دار برای بررسی منبع موجود است؛ اثر قیمت یا معاملهٔ سودآور اثبات نشده است.`);
  } else if (state.category === 'shop') {
    const usable = guidedSourceState(data) !== 'unavailable';
    if (state.action === 'readiness') {
      section(say('Actual payment integration', 'اتصال واقعی پرداخت'), usable ? [{ title: say('Provider configuration', 'پیکربندی ارائه‌دهنده'), detail: data.whitelabelConfigured === true ? say('Configured; this is not payment settlement or a balance.', 'پیکربندی شده؛ نه تسویهٔ پرداخت یا موجودی.') : say('Not configured; no working checkout is claimed.', 'پیکربندی نشده؛ کارکردن تسویه ادعا نمی‌شود.') }] : []);
    } else {
      const products = usable ? rows(data?.rows).filter(r => !r.country || r.country === state.values.country).slice(0, 16) : [];
      section(`${state.values.country} · ${say('Provider catalogue', 'کاتالوگ ارائه‌دهنده')}`, products.map(r => ({ title: clip(r.name || r.family || r.title || r.label || r.id),
        detail: [r.currency, r.min, r.max, r.denomination, number(r.coinAmount) != null ? `${fmt(r.coinAmount)} ${clip(r.coin, 12)}` : null, r.outOfStock === true ? say('Out of stock', 'ناموجود') : say('Availability requires checkout refresh', 'موجودی نیازمند بررسی مجدد در پرداخت')].filter(v => v != null).map(v => clip(v, 60)).join(' · ') })));
      if (state.action === 'products') section(say('Redemption & content language', 'شرایط استفاده و زبان محتوا'), [{ title: clip(data?.note, 1200), detail: clip(data?.howTo, 1200) }], clip(data?.contentLocale || say('Language not reported', 'زبان گزارش نشده')));
      if (!products.length) result.missing.push(say('No matching provider products; no invented prices or stock.', 'محصول منطبق از ارائه‌دهنده موجود نیست؛ قیمت یا موجودی ساخته نمی‌شود.'));
    }
    result.conclusion = say('Compare redemption country, denomination currency, final provider price and refund terms. Product availability is not investment profit; no purchase was submitted.', 'کشور مصرف، ارز اعتبار، قیمت نهایی و شرایط استرداد را مقایسه کن. موجودی محصول سود سرمایه‌گذاری نیست؛ هیچ خریدی ثبت نشد.');
  } else if (['security', 'protection'].includes(state.category)) {
    const usable = guidedSourceState(data) !== 'unavailable', d = data?.data ?? data;
    const findings = [...rows(d?.findings ?? d?.checks ?? d?.score?.factors ?? d?.risks ?? d?.alerts ?? d?.items ?? d?.components)];
    for (const token of rows(d?.approvals)) for (const approval of rows(token.approvals)) findings.push({ name: `${token.symbol || token.name || ''} · ${approval.spenderName || approval.spender || ''}`, description: approval.riskWhy, status: approval.risk, source: d?.coverage });
    section(say('Source-scoped security findings', 'یافته‌های امنیتی در دامنهٔ منبع'), usable ? findings.slice(0, 16).map(r => ({ title: clip(r.title || r.name || r.label || r.type || r.spender), detail: `${clip(r.status || r.severity, 30)} · ${clip(r.description || r.detail || r.reason || r.message || r.severity, 600)}`, source: clip(r.source), at: guidedTimestamp(r.checkedAt || r.at) })) : []);
    if (!findings.length) result.missing.push(say('No detailed findings were returned. This is not a clean security audit or proof of no approvals.', 'یافتهٔ تفصیلی بازنگشت؛ این به معنی ممیزی پاک یا نبود مجوز نیست.'));
    const high = usable ? findings.filter(r => ['HIGH', 'CRITICAL', 'DOWN'].includes(String(r.status || r.severity).toUpperCase())).length : null;
    section(say('Local security risk triage', 'اولویت‌بندی محلی ریسک امنیتی'), usable ? [{ title: say('High-severity returned findings', 'یافته‌های پرشدت بازگشتی'), detail: high == null ? '—' : String(high) }] : [], say('Counts cover returned checks only. Unknown checks and missing scans never mean safe.', 'شمارش فقط بررسی‌های بازگشتی است. بررسی نامشخص و اسکن مفقود هرگز به معنی امن‌بودن نیست.'));
    result.conclusion = say('Separate contract findings, mutable authorities, token sellability and spending approvals. Any revocation needs a separate wallet confirmation; this report cannot certify safety.', 'یافتهٔ قرارداد، اختیارهای قابل‌تغییر، امکان فروش توکن و مجوز خرج‌کرد را جدا بررسی کن. لغو مجوز به تأیید مستقل کیف پول نیاز دارد؛ این گزارش گواهی امنیت نیست.');
  } else if (state.category === 'global') {
    const domains = data?.globalIntelligence?.domains || data?.domains || {}, cross = data?.crossAsset;
    for (const key of ['macro', 'stocks', 'forex', 'commodities', 'rwa', 'crypto'].filter(k => !['macro', 'stocks', 'forex', 'commodities', 'rwa'].includes(state.action) || k === state.action)) {
      const envelope = domains[key], payload = envelope?.data ?? envelope;
      const instruments = rows(payload?.instruments ?? payload?.assets ?? payload);
      const usable = guidedSourceState(envelope) !== 'unavailable' && guidedSourceState(payload) !== 'unavailable';
      section(say(key, { macro: 'اقتصاد کلان', stocks: 'سهام', forex: 'ارزها', commodities: 'کالاها', rwa: 'دارایی واقعی', crypto: 'کریپتو' }[key]), usable ? instruments.slice(0, 8).map(r => ({ title: clip(r.name || r.symbol || r.id),
        detail: `${say('Reported quote', 'قیمت گزارش‌شده')}: ${fmt(r.price ?? r.priceUsd ?? r.value)} ${clip(r.currency || r.unit || (number(r.priceUsd) != null ? 'USD' : 'source unit unknown'), 24)} · ${say('Reported change', 'تغییر گزارش‌شده')}: ${fmt(r.change24hPct ?? r.change24h)}%`, source: clip(r.source || envelope?.source), at: guidedTimestamp(r.at ?? r.updatedAt ?? envelope?.at) })) : [],
        say('Comparisons require matching units and timestamps; absent stations are not neutral.', 'مقایسه نیازمند واحد و زمان همسان است؛ منبع ناموجود خنثی فرض نمی‌شود.'));
    }
    if (cross) section(say('Cross-asset engine', 'موتور بین‌دارایی'), [{ title: clip(typeof cross.regime === 'string' ? cross.regime : cross.regime?.label || cross.regime?.name || cross.status), detail: clip(cross.summary || cross.explanation, 700) }]);
    result.conclusion = say('Local review separates macro transmission, observed asset moves and data gaps. These data do not rank the world’s most profitable countries or prove future winners.', 'بررسی محلی سازوکار کلان، حرکت دارایی و کمبود داده را جدا می‌کند. این داده‌ها سودآورترین کشورهای جهان یا برندگان آینده را ثابت نمی‌کنند.');
  }
  return result;
}
export async function readGuidedDomainResearch(state, catalog, { locale = 'en', loaders = {} } = {}) {
  const report = { metrics: [], lines: [], warnings: [], followups: [], charts: [], pools: [], sources: [], reads: [], readAt: Date.now() };
  const name = state.category === 'news' ? 'news' : state.action === 'readiness' ? 'shopReadiness' : state.action === 'products' ? 'shopProducts' : 'shopCatalogue';
  let data = null;
  try {
    data = await boundedRead(async () => {
      if (loaders[name]) return loaders[name](state.values);
      if (state.category === 'news') return (await import('../news.js')).getNews({ force: true, coins: [], lang: locale });
      const api = await import('../shop.js');
      if (state.action === 'readiness') return api.fetchShopReadiness();
      if (!catalog.countries?.some(r => r.id === state.values.country)) throw Error('COUNTRY_REQUIRED');
      if (state.action === 'catalogue') return api.fetchShopCatalogue(state.values.country);
      const token = catalog.tokens?.find(r => r.key === state.values.from);
      if (!token) throw Error('PRODUCT_FAMILY_REQUIRED');
      return api.fetchShopProducts(state.values.country, token.family, { lang: locale, coin: 'USDC' });
    }, 20000);
    report.reads.push({ name, status: guidedSourceState(data) === 'unavailable' ? 'unavailable' : 'observed' });
  } catch { report.reads.push({ name, status: 'unavailable' }); }
  report.domainResearch = buildDomainResearch(state, data, { locale });
  report.sources = report.reads.filter(r => r.status === 'observed').map(r => r.name);
  report.presentation = buildGuidedReportModel(state, report, { locale, catalog,
    spec: { en: `${state.category} · ${state.action}`, fa: `${state.category} · ${state.action}`, reader: name }, data: {} });
  return report;
}
export async function readWhaleDomainResearch(state, { locale = 'en', loaders = {} } = {}) {
  const result = base(state, locale), reads = [], now = Date.now(), fa = locale.startsWith('fa'), say = (en, f) => fa ? f : en;
  const read = async (name, fn) => {
    try { const body = await boundedRead(loaders[name] || fn, 20000); const ok = fresh(body, 24 * 3600000, now); reads.push({ name, status: ok ? 'observed' : 'unavailable' }); return ok ? body : null; }
    catch { reads.push({ name, status: 'unavailable' }); return null; }
  };
  const [verified, intel] = await Promise.all([
    read('verifiedWallets', async () => (await import('../smartMoneyClient.js')).fetchVerifiedWallets()),
    read('smartIntelligence', async () => (await import('../smartMoneyClient.js')).fetchIntelligence('24h', undefined, { includePrices: true }))
  ]);
  const chain = state.action === 'solanaCoin' ? 'solana' : state.values?.chain, matches = r => !chain || String(r.chain) === String(chain);
  const board = readBoardQuality({ wallets: rows(verified?.wallets).filter(matches) });
  result.sections.push({ kind: 'wallets', title: say('Top wallets · evidence-adjusted ranking', 'کیف پول‌های برتر · رتبهٔ تعدیل‌شده با شواهد'),
    entries: board.rows.slice(0, 8).map(r => ({ title: clip(r.label || r.address), detail: `${r.chain} · ${say('Evidence score', 'امتیاز شواهد')}: ${fmt(r.evidence.adjustedScore)} · ${say('Observed days', 'روز مشاهده')}: ${fmt(r.sample?.observedDays)} · ${say('Closed trades', 'معاملهٔ بسته')}: ${fmt(r.closedTrades)}` })),
    note: say('Not a comparable 24h realized-profit ranking; observation windows differ.', 'رتبه‌بندی سود تحقق‌یافتهٔ قابل‌مقایسهٔ ۲۴ ساعت نیست؛ بازهٔ مشاهده‌ها متفاوت است.') });
  if (board.rows.length >= 2) result.charts.push({ kind: 'wallets', label: say('Wallet evidence scores by sample rank · not price history', 'امتیاز شواهد به ترتیب رتبهٔ نمونه · نه تاریخچه قیمت'), points: board.rows.slice(0, 8).filter(r => number(r.evidence.adjustedScore) != null).map((r, i) => ({ t: i + 1, p: r.evidence.adjustedScore })) });
  const observedTrades = rows(intel?.observed?.windowSwaps).filter(matches).filter(r => { const at = guidedTimestamp(r.at); return at && now - at <= 86400000 && at <= now + 60000; });
  const profitableCloses = observedTrades.filter(r => r.side === 'sell' && number(r.realizedRoiPct) != null && r.qualified === true).sort((a, b) => b.realizedRoiPct - a.realizedRoiPct);
  result.sections.push({ kind: 'realized', title: say('Measured closed-trade ROI · sampled window', 'بازده معاملات بستهٔ اندازه‌گیری‌شده · پنجرهٔ نمونه'), entries: profitableCloses.slice(0, 8).map(r => ({ title: clip(r.symbol), detail: `${fmt(r.realizedRoiPct)}% · ${say('Trade time', 'زمان معامله')}`, at: guidedTimestamp(r.at) })),
    note: say('Only supplied realized ROI is ranked. Transfer size and trade notional are never treated as profit. Costs and full ledger coverage may be incomplete.', 'فقط ROI تحقق‌یافتهٔ گزارش‌شده مرتب می‌شود. اندازه انتقال و ارزش معامله سود محسوب نمی‌شوند؛ هزینه و پوشش کامل دفتر معاملات ممکن است ناقص باشد.') });
  try {
    const all = await boundedRead(loaders.markets || (async () => (await import('../api.js')).getMarkets({ perPage: 40 })), 15000);
    const live = rows(all).filter(r => ['live', 'live-bff'].includes(r.dataProvenance) && !r.offline && number(r.change24h) != null && fresh({ at: r.lastUpdated }, 300000, now));
    for (const up of [true, false]) result.sections.push({ kind: up ? 'gainers' : 'losers', title: up ? say('Reference market gainers · 24h price return, not wallet profit', 'برندگان بازار مرجع · بازده قیمت ۲۴ ساعت، نه سود کیف پول') : say('Reference market losers · 24h price return, not realized losses', 'بازندگان بازار مرجع · بازده قیمت ۲۴ ساعت، نه زیان تحقق‌یافته'), entries: live.filter(r => up ? r.change24h > 0 : r.change24h < 0).sort((a,b) => up ? b.change24h - a.change24h : a.change24h - b.change24h).slice(0, 6).map(r => ({ title: clip(r.symbol), detail: `${fmt(r.change24h)}%`, at: guidedTimestamp(r.lastUpdated), source: clip(r.marketProvider || 'market adapter') })) });
    reads.push({ name: 'reference-market-movers', status: live.length ? 'observed' : 'unavailable' });
  } catch { reads.push({ name: 'reference-market-movers', status: 'unavailable' }); }
  const entries = rows(intel?.earlyEntries).filter(matches).filter(r => number(r.changePct) != null);
  for (const up of [true, false]) result.sections.push({ kind: up ? 'entry-gainers' : 'entry-losers', title: up ? say('Highest entry-to-current changes · not realized P&L', 'بیشترین رشد از ورود تا اکنون · نه سود محقق') : say('Lowest entry-to-current changes · not realized P&L', 'کمترین تغییر از ورود تا اکنون · نه زیان محقق'),
    entries: entries.filter(r => up ? r.changePct > 0 : r.changePct < 0).sort((a, b) => up ? b.changePct - a.changePct : a.changePct - b.changePct).slice(0, 6).map(r => ({ title: clip(r.symbol), detail: `${fmt(r.changePct)}% · ${say('Liquidity', 'نقدینگی')}: ${fmt(r.liquidityUsd)} USD · ${say('Observed wallets', 'کیف پول مشاهده‌شده')}: ${fmt(r.wallets)}` })) });
  const flows = rows(intel?.observed?.flow).filter(matches).filter(r => number(r.netUsd) != null);
  result.sections.push({ kind: 'flows', title: say('Local flow opportunity & concentration review', 'بررسی محلی فرصت جریان و تمرکز'), entries: flows.slice(0, 8).map(r => ({ title: clip(r.symbol), detail: `${say('Observed net flow', 'جریان خالص مشاهده‌شده')}: ${fmt(r.netUsd)} USD · ${say('Wallets', 'کیف پول')}: ${fmt(r.wallets)}` })),
    note: say('Positive flow is a research candidate, not a buy signal. Check depth, sellability, holder concentration and indexed coverage.', 'جریان مثبت فقط نامزد پژوهش است، نه سیگنال خرید. عمق، امکان فروش، تمرکز دارنده و پوشش شاخص را بررسی کن.') });
  if (['topWhale', 'topTrades', 'whaleBehavior'].includes(state.action) && !profitableCloses.length) result.missing.push(say('No qualified realized-ROI closes in this sample. No most-profitable transaction is invented.', 'معاملهٔ بستهٔ واجد شرایط با ROI تحقق‌یافته در این نمونه نیست؛ سودآورترین تراکنش ساخته نمی‌شود.'));
  if (entries.length >= 2) result.charts.push({ kind: 'entries', label: say('Observed entry-to-current returns by sample · not realized P&L or time series', 'بازده مشاهده‌شده ورود تا اکنون به ترتیب نمونه · نه سود محقق یا سری زمانی'), points: entries.slice(0, 8).map((r, i) => ({ t: i + 1, p: r.changePct })) });
  const focus = { topWallet: ['wallets'], topWhale: ['wallets', 'realized'], topTrades: ['realized'], topCoin: ['gainers', 'entry-gainers', 'flows'], losers: ['losers', 'entry-losers'], solanaCoin: ['entry-gainers', 'entry-losers', 'flows'], whaleBehavior: ['flows', 'realized', 'wallets'] }[state.action];
  if (focus) result.sections = result.sections.filter(s => focus.includes(s.kind));
  if (focus) result.charts = result.charts.filter(c => c.kind === 'wallets' ? focus.includes('wallets') : focus.some(k => k.startsWith('entry-')));
  result.conclusion = say('Wallet evidence, realized trade ROI, marked token moves and flow are separate measurements. None establishes copy-trading returns or the globally best wallet.', 'شواهد کیف پول، ROI معاملهٔ محقق، تغییر قیمت توکن و جریان چهار سنجهٔ جدا هستند؛ هیچ‌کدام بازده کپی‌ترید یا بهترین کیف پول جهان را ثابت نمی‌کنند.');
  return { domain: result, reads };
}
