import {
  evidenceIdentity,
  evidenceObservations,
  assessReportEvidence,
} from "./evidenceIntegrity.js";
import {
  guidedReportProfiles,
  goldProfile,
  automaticOrdersProfile,
} from "./guidedReportProfiles.js";

const arr = (v) => (Array.isArray(v) ? v : []);
const n = (v) =>
  v == null || typeof v === "boolean" || String(v).trim() === ""
    ? null
    : Number.isFinite(Number(v))
      ? Number(v)
      : null;
const clean = (v) => String(v ?? "").slice(0, 700);
const sensitive =
  /secret|private.?key|seed|mnemonic|api.?key|access.?token|refresh.?token|signature|credential|authorization|headers|(?:^|[. ·])raw|request|typedPermit/i;
const labels = {
  sandbox: [
    "محصول آزمایشی؛ نه پوشش واقعی",
    "Sandbox product, not real coverage",
  ],
  providerStatus: ["وضعیت ارائه‌دهنده", "Provider status"],
  localWatchCount: [
    "پایش محلی ثبت‌شده؛ نیازمند تأیید",
    "Recorded local watchers; confirmation required",
  ],
  keeperRecordCount: [
    "رکورد محلی keeper؛ نه وضعیت زنده",
    "Local keeper records; not live state",
  ],
  perpRecordCount: [
    "رکورد محلی سفارش پرپچوال",
    "Local perpetual-order records",
  ],
  handoffCount: [
    "جفت‌های ذخیره‌شدهٔ سولانا؛ نه سفارش فعال",
    "Saved Solana pairs; not active orders",
  ],
  unknownStateCount: [
    "سفارش‌های نیازمند تطبیق با ونوو",
    "Orders requiring venue reconciliation",
  ],
  truncated: ["نمایش محدود/نمونه‌برداری‌شده", "Bounded or truncated sample"],
  checkedOrderCount: [
    "سفارش‌های نمونه با پاسخ ونوو",
    "Sample orders with venue responses",
  ],
  venueOpenCount: [
    "باز طبق پاسخ ونوو؛ نه تضمین اجرا",
    "Open per venue response; not execution assurance",
  ],
  venueFulfilledCount: [
    "پرشده طبق ونوو؛ نه حسابداری تأییدشده",
    "Fulfilled per venue; not verified accounting",
  ],
  venueClosedCount: ["لغو/منقضی طبق ونوو", "Cancelled/expired per venue"],
  absentFromOpenListCount: [
    "پیدانشده در نمونه؛ وضعیت نهایی نامشخص",
    "Absent from sample; final state unknown",
  ],
  mid: ["قیمت میانی بازار؛ واحد جفت", "Market mid; pair quote unit"],
  bid: ["بهترین قیمت خرید بازار", "Market bid"],
  ask: ["بهترین قیمت فروش بازار", "Market ask"],
  priceChange24hPct: ["تغییر ۲۴ساعته", "24-hour change"],
  referenceId: ["شناسه مرجع بازار", "Market reference ID"],
  marketId: ["شناسه بازار در ارائه‌دهنده", "Provider market ID"],
  tokenAddress: ["قرارداد توکن", "Token contract"],
  priceUsd: ["قیمت هر واحد", "Price per unit"],
  usdPrice: ["قیمت هر واحد", "Price per unit"],
  price: ["قیمت گزارش‌شده", "Reported price"],
  oraclePrice: ["قیمت اوراکل", "Oracle price"],
  markPrice: ["قیمت مارک", "Mark price"],
  liquidityUsd: ["نقدینگی گزارش‌شده", "Reported liquidity"],
  liquidity: ["نقدینگی گزارش‌شده", "Reported liquidity"],
  tvlUsd: ["ارزش قفل‌شده", "Total value locked"],
  volume: ["حجم گزارش‌شده؛ دوره منبع", "Reported volume; source period"],
  volume24h: ["حجم ۲۴ساعته", "24-hour volume"],
  volume24hUsd: ["حجم ۲۴ساعته", "24-hour volume"],
  mcap: ["ارزش بازار", "Market cap"],
  marketCap: ["ارزش بازار", "Market cap"],
  marketCapUsd: ["ارزش بازار", "Market cap"],
  openInterest: ["بهره باز؛ واحد منبع", "Open interest; source unit"],
  openInterestUsd: ["ارزش دلاری بهره باز", "Open interest (USD)"],
  change24h: ["تغییر قیمت ۲۴ساعته", "24-hour price change"],
  change24hPct: ["تغییر قیمت ۲۴ساعته", "24-hour price change"],
  change1dPct: ["تغییر یک‌روزه", "1-day change"],
  change7dPct: ["تغییر هفت‌روزه", "7-day change"],
  changePct: ["تغییر قیمت؛ دوره منبع", "Price change; source period"],
  mcapChange: [
    "تغییر ارزش بازار؛ دوره منبع",
    "Market-cap change; source period",
  ],
  btcDominance: ["سهم بیت‌کوین از ارزش بازار", "Bitcoin market-cap dominance"],
  apy: ["بازده سالانه‌شده APY؛ متغیر", "Annualized APY; variable"],
  apyBase: ["APY پایه", "Base APY"],
  apyReward: ["APY پاداش", "Reward APY"],
  fundingRate: [
    "نرخ خام فاندینگ؛ طبق قرارداد منبع",
    "Raw funding rate; source convention",
  ],
  nextFundingRate: ["نرخ خام فاندینگ بعدی", "Next raw funding rate"],
  fundingIntervalHours: ["دوره پرداخت فاندینگ", "Funding interval"],
  spreadPct: ["فاصله نرخ؛ واحد درصد", "Rate spread; percentage points"],
  perUsd: ["واحد ارز به ازای یک دلار", "Currency units per USD"],
  score: ["امتیاز مدل؛ نه احتمال موفقیت", "Model score, not win probability"],
  riskScore: [
    "امتیاز ریسک منبع؛ مقیاس منبع",
    "Source risk score; source scale",
  ],
  risk: ["ریسک گزارش‌شده", "Reported risk"],
  riskLevel: ["سطح ریسک گزارش‌شده", "Reported risk level"],
  severity: ["شدت یافته", "Finding severity"],
  verdict: ["نتیجه بررسی منبع", "Source assessment"],
  reason: ["دلیل / محدودیت منبع", "Source reason / limitation"],
  description: ["توضیح منبع", "Source description"],
  detail: ["جزئیات منبع", "Source detail"],
  summary: ["جمع‌بندی منبع", "Source summary"],
  headline: ["عنوان خبر منبع", "Source headline"],
  answer: ["پاسخ راهنما", "Guide answer"],
  body: ["متن راهنما", "Guide text"],
  text: ["متن منبع", "Source text"],
  impact: ["اثر گزارش‌شده؛ نه قطعیت", "Reported impact; not certainty"],
  status: ["وضعیت پاسخ منبع", "Source response status"],
  state: ["وضعیت گزارش‌شده", "Reported state"],
  dataStatus: ["وضعیت داده", "Data status"],
  configured: [
    "پیکربندی شده؛ نه اثبات اجرا",
    "Configured, not execution proof",
  ],
  operational: [
    "عملیاتی طبق گزارش سرویس",
    "Operational as reported by service",
  ],
  enabled: ["فعال در تنظیمات", "Enabled in configuration"],
  available: ["دسترسی گزارش‌شده", "Reported availability"],
  supported: ["پشتیبانی گزارش‌شده", "Reported support"],
  canQuote: ["امکان درخواست پیش‌فاکتور", "Quote capability"],
  canPurchase: ["امکان درخواست خرید", "Purchase capability"],
  marketOpen: ["باز بودن بازار طبق منبع", "Market open per source"],
  partial: ["پوشش ناقص", "Partial coverage"],
  stale: ["قدیمی بودن داده", "Stale data"],
  value: ["مقدار؛ واحد منبع", "Value; source unit"],
  count: ["تعداد گزارش‌شده", "Reported count"],
  total: ["مجموع گزارش‌شده", "Reported total"],
  balance: ["موجودی؛ واحد منبع", "Balance; source unit"],
  points: ["امتیاز برنامه؛ نه پول نقد", "Program points, not cash"],
  xp: ["تجربه آموزشی", "Learning XP"],
  level: ["سطح آموزشی", "Learning level"],
  paperTrades: ["تعداد معاملات آزمایشی", "Paper trade count"],
  lessonsDone: ["درس‌های تکمیل‌شده", "Completed lessons"],
  progress: ["پیشرفت گزارش‌شده", "Reported progress"],
  target: ["هدف گزارش‌شده", "Reported target"],
  done: ["تکمیل طبق منبع", "Completion per source"],
  coverage: ["پوشش؛ تعریف منبع", "Coverage; source definition"],
  premium: ["حق بیمه؛ واحد منبع", "Premium; source unit"],
  exclusions: ["استثناهای بیمه", "Coverage exclusions"],
  holders: ["دارندگان گزارش‌شده", "Reported holders"],
  holdersCount: ["تعداد دارندگان", "Holder count"],
  chain: ["شبکه", "Chain"],
  chainId: ["شناسه شبکه", "Chain ID"],
  venue: ["محل بازار", "Market venue"],
  unit: ["واحد ابزار در کاتالوگ", "Catalog instrument unit"],
  kind: ["نوع ابزار / داده", "Instrument / data type"],
  assetKind: ["طبقه ابزار", "Instrument class"],
  freezeAuthority: ["اختیار مسدودسازی ناشر", "Issuer freeze authority"],
  mint: ["قرارداد توکن در سولانا", "Solana token mint"],
  address: ["آدرس موضوع بررسی", "Subject address"],
  provider: ["ارائه‌دهنده", "Provider"],
  providerName: ["ارائه‌دهنده", "Provider"],
  source: ["منبع گزارش‌شده", "Reported source"],
  quoteSource: ["خوراک قیمت", "Quote feed"],
  timeBasis: ["مبنای زمان منبع", "Source time basis"],
};
Object.assign(labels, {
  periodChangePct: [
    "تغییر قیمت مرجع در بازه نمونه",
    "Reference-price change over sampled interval",
  ],
  sampledDrawdownPct: [
    "بیشترین افت از اوج در نمونه مرجع",
    "Maximum drawdown in reference samples",
  ],
  sampleCount: ["تعداد نمونه تاریخچه", "History sample count"],
  spanDays: ["طول واقعی بازه، روز", "Actual interval length, days"],
  periodStart: ["آغاز بازه تاریخچه", "History interval start"],
  periodEnd: ["پایان بازه تاریخچه", "History interval end"],

  note: ["یادداشت و محدودیت منبع", "Source note & limitation"],
  label: ["توصیف منبع", "Source description"],
  direction: [
    "جهت مدل؛ نه دستور معامله",
    "Model direction, not a trade instruction",
  ],
  signal: ["طبقه‌بندی شواهد", "Evidence classification"],
  classification: ["روش طبقه‌بندی", "Classification method"],
  confidence: [
    "اطمینان مدل منبع؛ کالیبراسیون اثبات نشده",
    "Source model confidence; calibration not established",
  ],
  aiConfidence: [
    "اطمینان مدل؛ نه احتمال برد",
    "Model confidence, not win probability",
  ],
  independentVotes: ["آرای مستقل گزارش‌شده", "Reported independent votes"],
  netFlowUsd: ["جریان خالص گزارش‌شده", "Reported net flow"],
  accumulationUsd: [
    "ورود سرمایه طبق روش منبع",
    "Capital entering per source method",
  ],
  distributionUsd: [
    "خروج سرمایه طبق روش منبع",
    "Capital exiting per source method",
  ],
  valueUsd: ["ارزش دلاری گزارش‌شده", "Reported USD value"],
  netUsd: ["خالص دلاری گزارش‌شده", "Reported USD net"],
  exchangeInflowUsd: [
    "ورود به صرافی؛ نه اثبات فروش",
    "Exchange inflow, not proof of selling",
  ],
  exchangeOutflowUsd: [
    "خروج از صرافی؛ نه اثبات خرید",
    "Exchange outflow, not proof of buying",
  ],
  up: ["تعداد صعودی", "Advancing count"],
  advancing: ["تعداد صعودی", "Advancing count"],
  declining: ["تعداد نزولی", "Declining count"],
  avgChange: ["میانگین تغییر؛ طبق دامنه منبع", "Average change; source scope"],
  avgChangePct: ["میانگین تغییر درصدی", "Average percentage change"],
  turnoverPct: ["نسبت گردش", "Turnover ratio"],
  n: ["تعداد نمونه هم‌تراز", "Paired sample count"],
  r: ["ضریب همبستگی نمونه", "Sample correlation"],
  regime: ["رژیم مدل", "Model regime"],
  coMovement: ["نسبت هم‌جهتی طبقات", "Asset-class co-movement ratio"],
  basis: ["مبنای محاسبه منبع", "Source calculation basis"],
  window: ["بازه مشاهده", "Observation window"],
  healthySources: [
    "منابع سالم سرویس؛ نه نتیجه بازار",
    "Healthy service sources, not market findings",
  ],
  degradedSources: ["منابع با اختلال", "Degraded sources"],
  downSources: ["منابع قطع", "Down sources"],
  scope: ["دامنه پوشش", "Coverage scope"],
  events: ["تعداد رویداد", "Event count"],
  windowCoverage: [
    "پوشش بازه؛ تعریف منبع",
    "Window coverage; source definition",
  ],
  voting: ["کیف پول‌های رأی‌دهنده", "Voting wallets"],
  admitted: ["کیف پول‌های پذیرفته‌شده", "Admitted wallets"],
  analysed: ["کیف پول‌های تحلیل‌شده", "Analyzed wallets"],
  opportunityScore: [
    "امتیاز فرصت مدل؛ نه بازده",
    "Model opportunity score, not return",
  ],
  riskLabel: ["برچسب ریسک", "Risk label"],
  timeframe: ["افق؛ واحد منبع", "Horizon; source unit"],
  feeBps: ["کارمزد بر حسب واحد پایه", "Fee in basis points"],
  maxLeverage: [
    "حداکثر اهرم اعلام‌شده؛ نه پیشنهاد",
    "Stated maximum leverage, not a recommendation",
  ],
  size: ["اندازه؛ واحد منبع", "Size; source unit"],
  sizeUsd: ["اندازه دلاری", "Size in USD"],
  collateralUsd: ["وثیقه دلاری", "Collateral in USD"],
  leverage: ["اهرم گزارش‌شده", "Reported leverage"],
  liquidationPrice: ["قیمت لیکویید گزارش‌شده", "Reported liquidation price"],
  unrealizedPnlUsd: [
    "سود/زیان تحقق‌نیافته منبع",
    "Source-reported unrealized P&L",
  ],
  realizedPnlUsd: ["سود/زیان تحقق‌یافته منبع", "Source-reported realized P&L"],
  healthFactor: ["ضریب سلامت حساب", "Account health factor"],
  debtUsd: ["بدهی دلاری", "Debt in USD"],
  totalCollateralUsd: ["وثیقه کل دلاری", "Total collateral in USD"],
  amount: ["مقدار؛ واحد منبع", "Amount; source unit"],
  expiresAt: ["انقضا طبق منبع", "Expiry per source"],
  spender: ["دارنده مجوز خرج‌کرد", "Spender"],
  allowance: ["مجوز خرج‌کرد؛ واحد قرارداد", "Allowance; contract unit"],
  isUnlimited: ["نامحدود طبق منبع", "Unlimited per source"],
  isHoneypot: ["هانی‌پات طبق منبع", "Honeypot per source"],
  isProxy: ["قرارداد قابل‌واگذاری طبق منبع", "Proxy contract per source"],
  isVerified: [
    "تأیید هویت طبق منبع؛ نه تضمین امنیت",
    "Identity verified per source, not a safety guarantee",
  ],
});
const groups = {
  globalIntelligence: ["وضعیت بازارهای جهانی", "Global market context"],
  crossAsset: ["روابط بین بازارها", "Cross-asset context"],
  smart_money: ["پول هوشمند", "Smart money"],
  whales: ["جریان نهنگ‌ها", "Whale flows"],
  onchain: ["وضعیت آن‌چین", "On-chain context"],
  news: ["خبرهای زمان‌دار", "Dated news"],
  macro: ["اقتصاد کلان", "Macro economy"],
  stocks: ["سهام", "Equities"],
  forex: ["ارزهای جهانی", "Foreign exchange"],
  commodities: ["طلا و کالاها", "Gold & commodities"],
  rwa: ["دارایی‌های دنیای واقعی", "Real-world assets"],
  crypto: ["بازار رمزارز", "Crypto market"],
  regime: ["رژیم مدل بازار", "Market-regime model"],
  curve: ["منحنی نرخ", "Yield curve"],
  providers: ["ارائه‌دهندگان", "Providers"],
  capabilities: ["قابلیت‌های محصول", "Product capabilities"],
  tools: ["ابزارها", "Tools"],
  products: ["محصول پوشش", "Coverage product"],
  missions: ["مأموریت", "Mission"],
  alerts: ["هشدار", "Alert"],
  positions: ["پوزیشن حساب", "Account position"],
  markets: ["ابزار بازار", "Market instrument"],
  fx: ["نرخ ارز مرجع", "Reference FX"],
  quotes: ["خوانش شاخص", "Indicator reading"],
  instruments: ["ابزار مالی", "Financial instrument"],
};
Object.assign(groups, {
  sentiment: ["احساسات مدل بازار", "Market sentiment model"],
  risk: ["ریسک مدل", "Model risk"],
  momentum: ["مومنتوم مدل", "Momentum model"],
  volatility: ["نوسان مدل", "Volatility model"],
  liquidity: ["عمق و گردش بازار", "Market depth & turnover"],
  breadth: ["پهنای بازار", "Market breadth"],
  smartMoney: ["شواهد پول هوشمند", "Smart-money evidence"],
  whaleTransferProxy: [
    "انتقال‌های بزرگ؛ فقط نماینده جریان",
    "Large transfers; flow proxy only",
  ],
  voters: ["پوشش کیف پول‌های رأی‌دهنده", "Voting-wallet coverage"],
  coverage: ["دامنه پوشش", "Coverage scope"],
  outlook: ["چشم‌انداز مدل؛ نه پیش‌بینی قطعی", "Model outlook, not a forecast"],
  currentState: ["مشاهدات همین snapshot", "This snapshot’s observations"],
  correlations: ["همبستگی نمونه تاریخی", "Historical-sample correlation"],
  divergences: ["واگرایی بین بازارها", "Cross-market divergence"],
  top: ["صعودی‌تر در نمونه خوانده‌شده", "Stronger in the observed sample"],
  bottom: ["نزولی‌تر در نمونه خوانده‌شده", "Weaker in the observed sample"],
});
const valueNames = {
  OK: [
    "پاسخ سرویس دریافت شد؛ نه تأیید کامل تحلیل",
    "Service responded; not complete analytical validation",
  ],
  PARTIAL: ["داده ناقص", "Partial data"],
  UNAVAILABLE: ["داده در دسترس نیست", "Data unavailable"],
  OFFLINE: ["آفلاین", "Offline"],
  STALE: ["قدیمی", "Stale"],
  ACTIVE: ["فعال طبق منبع", "Active per source"],
  LIVE: ["زنده طبق منبع", "Live per source"],
  HIGH: ["بالا", "High"],
  LOW: ["پایین", "Low"],
  MEDIUM: ["متوسط", "Medium"],
  CRITICAL: ["بحرانی", "Critical"],
  ounce: [
    "واحد اونس در کاتالوگ؛ حقوق پشتوانه باید بررسی شود",
    "Catalog ounce unit; verify backing rights",
  ],
  etf: [
    "توکن سهم صندوق ETF؛ نه یک اونس طلا",
    "Tokenized ETF share; not one ounce of gold",
  ],
  commodity: ["توکن مرتبط با کالا", "Commodity-related token"],
  equity: ["توکن سهام", "Equity token"],
  index: ["شاخص / سبد", "Index / basket"],
  percent: ["درصد", "Percent"],
  pct: ["درصد", "Percent"],
  bps: ["واحد پایه", "Basis points"],
};
Object.assign(valueNames, {
  RISK_ON: ["مدل ریسک‌پذیر", "Risk-on model"],
  RISK_ON_LEANING: ["مدل متمایل به ریسک‌پذیری", "Risk-on leaning model"],
  RISK_OFF: ["مدل ریسک‌گریز", "Risk-off model"],
  RISK_OFF_LEANING: ["مدل متمایل به احتیاط", "Risk-off leaning model"],
  MIXED: ["شواهد مختلط", "Mixed evidence"],
  ACCUMULATION: ["انباشت طبق روش منبع", "Accumulation per source method"],
  DISTRIBUTION: ["توزیع طبق روش منبع", "Distribution per source method"],
  NEUTRAL: ["خنثی در مدل", "Model neutral"],
  BULLISH: ["گرایش صعودی مدل", "Bullish model bias"],
  BEARISH: ["گرایش نزولی مدل", "Bearish model bias"],
  HEALTHY: ["سرویس سالم", "Service healthy"],
  DEGRADED: ["سرویس با اختلال", "Service degraded"],
  DOWN: ["سرویس قطع", "Service down"],
  high: ["بالا", "High"],
  medium: ["متوسط", "Medium"],
  low: ["پایین", "Low"],
  up: ["صعودی در مدل", "Model up"],
  down: ["نزولی در مدل", "Model down"],
  flat: ["خنثی در مدل", "Model flat"],
  live: ["زنده طبق منبع", "Live per source"],
  unavailable: ["در دسترس نیست", "Unavailable"],
});
const timeKeys = [
  "quoteAt",
  "quotedAt",
  "priceAt",
  "lastUpdated",
  "updatedAt",
  "asOf",
  "at",
  "timestamp",
  "observedAt",
];
export function reportTime(value) {
  if (value == null || value === "" || typeof value === "boolean") return null;
  const num = n(value),
    t = num != null ? (num < 1e11 ? num * 1000 : num) : Date.parse(value);
  return Number.isFinite(t) && t > 946684800000 && t < 8640000000000000
    ? t
    : null;
}
const timeOf = (o) =>
  timeKeys.map((k) => reportTime(o?.[k])).find((v) => v != null) ?? null;
function quality(o) {
  const s = String(
    o?.dataStatus ||
      o?.meta?.freshness ||
      o?.freshness?.status ||
      o?.dataProvenance ||
      o?.status ||
      "",
  ).toLowerCase();
  return o?.stale === true || o?.meta?.stale === true || /stale|offline/.test(s)
    ? "stale"
    : o?.ok === false ||
        o?.live === false ||
        o?.unavailable === true ||
        /unavailable|error|failed/.test(s)
      ? "unavailable"
      : o?.partial === true || ["partial", "degraded"].includes(s)
        ? "partial"
        : null;
}
function fieldValue(key, v, context, fa) {
  const pick = (a) => a[fa ? 0 : 1],
    x = n(v);
  if (v == null || v === "") return pick(["گزارش نشده", "Not reported"]);
  if (["periodStart", "periodEnd"].includes(key)) {
    const time = reportTime(v);
    return time
      ? new Date(time).toLocaleString(fa ? "fa-IR" : "en-US")
      : pick(["گزارش نشده", "Not reported"]);
  }
  if (typeof v === "boolean")
    return v
      ? pick(["بله، طبق منبع", "Yes, per source"])
      : pick(["خیر، طبق منبع", "No, per source"]);
  if (
    [
      "freezeAuthority",
      "mint",
      "address",
      "spender",
      "chainId",
      "expiresAt",
    ].includes(key)
  )
    return clean(v);
  if (
    [
      "price",
      "priceUsd",
      "usdPrice",
      "oraclePrice",
      "markPrice",
      "mid",
      "bid",
      "ask",
    ].includes(key) &&
    x != null &&
    x <= 0
  )
    return pick(["قیمت معتبر گزارش نشده", "No valid price reported"]);
  if (
    typeof v === "number" ||
    (x != null && typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v))
  ) {
    const f =
      Math.abs(x) > Number.MAX_SAFE_INTEGER && Number.isInteger(x)
        ? clean(v)
        : x.toLocaleString(
            fa ? "fa-IR" : "en-US",
            x !== 0 && Math.abs(x) < 0.01
              ? { maximumSignificantDigits: 6 }
              : { maximumFractionDigits: 2 },
          );
    const price = [
      "price",
      "priceUsd",
      "usdPrice",
      "oraclePrice",
      "markPrice",
      "mid",
      "bid",
      "ask",
    ].includes(key);
    if (price && /^(percent|pct|%|bps|index|ratio)$/i.test(context.unit || ""))
      return `${f} ${valueNames[context.unit] ? pick(valueNames[context.unit]) : context.unit}`;
    if (/Usd$/.test(key) || ["usdPrice", "liquidity"].includes(key))
      return `${f} USD`;
    if (
      /^(priceChange24hPct|change24h|change24hPct|change1dPct|change7dPct|changePct|mcapChange|btcDominance|apy|apyBase|apyReward|avgChange|avgChangePct|turnoverPct|periodChangePct|sampledDrawdownPct)$/.test(
        key,
      )
    )
      return `${f}٪`.replace("٪", fa ? "٪" : "%");
    if (key === "fundingIntervalHours")
      return `${f} ${pick(["ساعت", "hours"])}`;
    return f;
  }
  return valueNames[String(v)] ? pick(valueNames[String(v)]) : clean(v);
}

/** Explicit field projection; never retain a raw response or arbitrary key paths.
 * Bounded traversal reaches real global-intel domain.data.instruments rows. */
export function guidedEvidenceBlocks(
  payload,
  {
    locale = "en",
    title = "Evidence",
    reader = "",
    now = Date.now(),
    maxBlocks = 30,
  } = {},
) {
  const fa = locale.startsWith("fa"),
    pick = (a) => a[fa ? 0 : 1],
    blocks = [];
  let visited = 0,
    truncated = false;
  const walk = (o, context = {}, depth = 0) => {
    if (!o || typeof o !== "object") return;
    if (depth > 9 || visited++ >= 500 || blocks.length >= maxBlocks) {
      truncated = true;
      return;
    }
    if (Array.isArray(o)) {
      if (o.length > 10) truncated = true;
      for (const row of o.slice(0, 10)) walk(row, context, depth + 1);
      return;
    }
    const ownTime = timeOf(o),
      at = ownTime ?? context.at ?? null;
    const reportedQuality = [
      "stale",
      "unavailable",
      "partial",
      "historical",
    ].includes(context.quality)
      ? context.quality
      : quality(o) || context.quality || "reported";
    const q =
      Object.hasOwn(o, "periodChangePct") &&
      !["stale", "unavailable"].includes(reportedQuality)
        ? "historical"
        : at != null && (now - at > 300000 || at > now + 60000)
          ? "stale"
          : reportedQuality;
    const futuresReader = [
      "futures",
      "perpMarkets",
      "dydx",
      "derivatives",
      "horizon",
    ].includes(reader);
    const venue = [o.providerId, o.provider, context.venue].find(
      (value) => typeof value === "string" && /^[a-z0-9_-]{1,40}$/i.test(value),
    );
    const reportedSource = [
      o.source,
      o.quoteSource,
      o.marketProvider,
      futuresReader ? venue : null,
    ].find((value) => typeof value === "string" && value.trim());
    const referenceProvider =
      typeof o.marketProvider === "string" &&
      /^[a-z0-9_-]{1,40}$/i.test(o.marketProvider)
        ? o.marketProvider
        : context.referenceProvider;
    const marketReader =
      ["markets", "rwaTokens"].includes(reader) || context.marketReader;
    const identity = evidenceIdentity(o, context.chainId, {
      marketReader,
      referenceProvider,
      venue: futuresReader ? venue : null,
    });
    const ctx = {
      ...context,
      chainId: identity.chainId,
      marketReader,
      referenceProvider,
      venue,
      expiresAt:
        o.expiresAt != null ? reportTime(o.expiresAt) : context.expiresAt,
      invalidExpiry:
        (o.expiresAt != null && reportTime(o.expiresAt) == null) ||
        context.invalidExpiry === true,
      at,
      quality: q,
      source: reportedSource ? clean(reportedSource) : context.source,
      unit: typeof o.unit === "string" ? o.unit : context.unit,
    };
    const name = [o.name, o.title, o.symbol, o.ticker, o.ccy].find(
      (v) => typeof v === "string" && v.trim(),
    );
    const heading = name
      ? `${clean(name)}${o.symbol && o.symbol !== name ? ` · ${clean(o.symbol)}` : ""}`
      : context.title || title;
    const fieldKeys = [
      ...new Set(["unit", "kind", "assetKind", ...Object.keys(labels)]),
    ];
    const fields = fieldKeys
      .filter(
        (k) =>
          Object.hasOwn(o, k) &&
          !sensitive.test(k) &&
          (["string", "number", "boolean"].includes(typeof o[k]) ||
            o[k] === null),
      )
      .slice(0, 16)
      .map((key) => ({
        key,
        label: pick(labels[key]),
        value: fieldValue(key, o[key], ctx, fa),
      }));
    const notes = [];
    if (
      q !== "historical" &&
      (q === "stale" || (at != null && (now - at > 300000 || at > now + 60000)))
    )
      notes.push(
        pick([
          "زمان داده برای ادعای قیمت لحظه‌ای کافی نیست؛ زمان نمایش‌داده‌شده را بررسی کن.",
          "The data timestamp does not establish a current quote; check the displayed time.",
        ]),
      );
    if (!at)
      notes.push(
        pick([
          "زمان دادهٔ منبع گزارش نشده؛ زمان دریافت گزارش، زمان قیمت نیست.",
          "Source data time was not reported; report retrieval time is not quote time.",
        ]),
      );
    if (q === "unavailable")
      notes.push(
        pick([
          "این بخش خطا یا عدم دسترسی دارد؛ اعداد احتمالی آن تأیید نشده‌اند.",
          "This section reports failure/unavailability; any numbers in it are not verified.",
        ]),
      );
    if (Object.hasOwn(o, "fundingRate") || Object.hasOwn(o, "nextFundingRate"))
      notes.push(
        pick([
          "نرخ فاندینگ بدون قرارداد واحد و دوره، به درصد سالانه یا هزینه حساب تبدیل نمی‌شود.",
          "Funding is not converted to an annual rate or account cost without its unit convention and interval.",
        ]),
      );
    if (Object.hasOwn(o, "freezeAuthority"))
      notes.push(
        pick(
          o.freezeAuthority
            ? [
                "اختیار freeze برای این توکن گزارش شده؛ انتقال می‌تواند توسط صاحب اختیار محدود شود.",
                "A freeze authority is reported for this token; transfers can be restricted.",
              ]
            : [
                "این فیلد مرجع freeze گزارش نمی‌کند؛ نبود سایر اختیارهای مدیریتی ثابت نشده است.",
                "This field reports no freeze authority; absence of other admin powers is not established.",
              ],
        ),
      );
    if (reader === "equityGold" && ["ounce", "etf"].includes(o.unit))
      notes.push(
        pick(
          o.unit === "etf"
            ? [
                "قیمت این سهم صندوق را مستقیماً با قیمت یک اونس یا گرم طلا مقایسه نکن.",
                "Do not directly compare this fund-share price with an ounce or gram of gold.",
              ]
            : [
                "واحد اونس از کاتالوگ آمده است؛ برابری بازخرید و پشتوانه در این خواندن مستقلاً ممیزی نشده است.",
                "The ounce unit comes from the catalog; redemption parity and backing were not independently audited in this read.",
              ],
        ),
      );
    const move = n(
      o.priceChange24hPct ?? o.change24hPct ?? o.change24h ?? o.change1dPct,
    );
    if (move != null && name)
      notes.unshift(
        pick(
          move > 0
            ? [
                "تغییر گزارش‌شده در این بازه مثبت است؛ این مشاهده، پیش‌بینی ادامه رشد نیست.",
                "The reported interval move is positive; this is not a forecast of continued gains.",
              ]
            : move < 0
              ? [
                  "تغییر گزارش‌شده در این بازه منفی است؛ این مشاهده به‌تنهایی دلیل ارزندگی یا ادامه افت نیست.",
                  "The reported interval move is negative; this alone proves neither value nor further decline.",
                ]
              : [
                  "منبع تغییر صفر گزارش کرده؛ نبود نوسان آینده از آن نتیجه نمی‌شود.",
                  "The source reports zero change; future stability does not follow.",
                ],
        ),
      );
    const meaningful = fields.some(
      (f) =>
        o[f.key] != null &&
        ![
          "status",
          "state",
          "source",
          "provider",
          "providerName",
          "quoteSource",
          "timeBasis",
        ].includes(f.key),
    );
    if ((fields.length && fields.some((f) => o[f.key] != null)) || name) {
      blocks.push({
        title: heading,
        symbol: typeof o.symbol === "string" ? clean(o.symbol) : null,
        at,
        timeBasis: ownTime ? "row" : "snapshot",
        source: ctx.source || null,
        quality: q,
        fields,
        notes,
        meaningful,
        identity,
        observations: evidenceObservations(o),
        expiresAt: ctx.expiresAt ?? null,
        invalidExpiry: ctx.invalidExpiry,
      });
    }
    for (const [key, value] of Object.entries(o)) {
      if (
        sensitive.test(key) ||
        !value ||
        typeof value !== "object" ||
        ["meta", "freshness"].includes(key)
      )
        continue;
      const group = groups[key] ? pick(groups[key]) : null;
      walk(
        value,
        { ...ctx, title: group || context.title || title },
        depth + 1,
      );
    }
  };
  walk(payload, { title });
  return { blocks, truncated };
}

// Called again after optional readers/LLM finish, not just at initial projection.
export function guidedReportConnections(
  reads = [],
  { reader, title, locale = "en" } = {},
) {
  const fa = locale.startsWith("fa"),
    pick = (a) => a[fa ? 0 : 1];
  const names = {
    "global-intelligence": ["خوانش حوزه‌های جهانی", "Global domain read"],
    "global-cross-asset": ["موتور بین‌بازارها", "Cross-asset engine"],
    "closed-candle-analysis": [
      "تحلیل شمع دارایی انتخاب‌شده",
      "Selected-reference candle analysis",
    ],
    "ai-provider-health": ["وضعیت ناوگان مدل‌های خارجی", "External model fleet health"],
    "device-cortex": ["فرضیهٔ کورتکس دستگاه", "Device Cortex hypothesis"],
    "guided-readonly-report": [
      "ساخت گزارش فقط‌خواندنی",
      "Read-only report construction",
    ],
    "evidence-gated-ai-gateway": [
      "تفسیر مدل خارجی",
      "External model commentary",
    ],
    "shared-opportunity-engine-v2": [
      "موتور مقایسهٔ فرصت‌ها",
      "Opportunity comparison engine",
    ],
    "shared-ten-family-risk-engine": ["موتور بررسی ریسک", "Risk review engine"],
  };
  return reads
    .filter((row) => row.name !== "verified-product-knowledge")
    .slice(0, 20)
    .map(({ name, status }) => ({
      title:
        name === reader
          ? title
          : names[name]
            ? pick(names[name])
            : groups[name]
              ? pick(groups[name])
              : clean(name).replace(/[-_]/g, " "),
      status,
    }));
}

export function buildGuidedReportModel(
  state,
  report,
  {
    locale = "en",
    data = null,
    spec = null,
    catalog = {},
    now = Date.now(),
  } = {},
) {
  const fa = locale.startsWith("fa"),
    pick = (a) => a[fa ? 0 : 1];
  const profile =
    spec?.reader === "automaticOrders"
      ? automaticOrdersProfile
      : spec?.reader === "equityGold"
        ? goldProfile
        : guidedReportProfiles[state.category];
  if (!profile) throw Error("GUIDED_REPORT_PROFILE_REQUIRED");
  const title = spec
    ? pick([spec.fa, spec.en])
    : pick(["بررسی مالی با دامنه مشخص", "Scoped financial review"]);
  const domains = data?.globalIntelligence?.domains || data?.domains;
  const cross = data?.crossAsset;
  const projection = data
    ? guidedEvidenceBlocks(data, { locale, title, reader: spec?.reader, now })
    : {
        blocks: arr(report.evidenceBlocks),
        truncated: report.evidenceTruncated === true,
      };
  // A noisy first domain must not crowd out every later domain. Each gets its
  // own bounded slice; the caller sees that the display is a sample.
  if (domains && typeof domains === "object") {
    const slices = Object.entries(domains)
      .slice(0, 12)
      .map(([key, value]) =>
        guidedEvidenceBlocks(value, {
          locale,
          title: groups[key] ? pick(groups[key]) : title,
          reader: spec?.reader,
          now,
          maxBlocks: 5,
        }),
      );
    projection.blocks = slices.flatMap((s) => s.blocks);
    projection.truncated =
      slices.some((s) => s.truncated) || Object.keys(domains).length > 12;
  } else if (cross?.classes) {
    const slices = Object.entries(cross.classes)
      .slice(0, 6)
      .map(([key, value]) =>
        guidedEvidenceBlocks(value, {
          locale,
          title: groups[key] ? pick(groups[key]) : title,
          reader: spec?.reader,
          now,
          maxBlocks: 5,
        }),
      );
    if (cross.macro)
      slices.push(
        guidedEvidenceBlocks(cross.macro, {
          locale,
          title: pick(groups.macro),
          reader: spec?.reader,
          now,
          maxBlocks: 8,
        }),
      );
    projection.blocks = slices.flatMap((s) => s.blocks);
    projection.truncated = slices.some((s) => s.truncated);
  }
  const blocks = projection.blocks;
  const usable = blocks.filter(
    (b) =>
      b.meaningful &&
      !["stale", "unavailable", "partial", "historical"].includes(b.quality),
  );
  const meaningful = blocks.filter((b) => b.meaningful);
  const unavailable = report.reads?.some(
    (r) =>
      r.name === spec?.reader &&
      ["unavailable", "not-consulted"].includes(r.status),
  );
  const interpretation = [];
  if (spec?.reader === "equityGold")
    interpretation.push(
      pick([
        "این قیمت‌ها به ابزارهای جداگانه تعلق دارند؛ اختلاف عدد قیمت XAUt0 و GLDx حباب یا سود آربیتراژ را ثابت نمی‌کند.",
        "These quotes belong to different instruments; a price difference between XAUt0 and GLDx does not establish a premium or arbitrage profit.",
      ]),
    );
  for (const read of report.reads || []) {
    if (
      ["global-intelligence", "global-cross-asset"].includes(read.name) &&
      read.status === "unavailable"
    )
      interpretation.push(
        pick([
          read.name === "global-intelligence"
            ? "میز جزئیات حوزه‌های جهانی پاسخ نداد؛ این قسمت از پوشش ناقص است."
            : "موتور محاسبات بین‌بازارها پاسخ نداد؛ جمع‌بندی عددی آن در این گزارش وجود ندارد.",
          read.name === "global-intelligence"
            ? "The global domain desk did not respond; that coverage is missing."
            : "The cross-asset engine did not respond; its numerical synthesis is absent from this report.",
        ]),
      );
  }
  if (domains && typeof domains === "object") {
    const entries = Object.entries(domains).slice(0, 20),
      responded = entries.filter(([, d]) => d?.status === "OK");
    interpretation.push(
      fa
        ? `از ${entries.length.toLocaleString("fa-IR")} حوزه گزارش‌شده، ${responded.length.toLocaleString("fa-IR")} حوزه وضعیت دریافت پاسخ دارند. این شمارش سلامت سرویس است، نه امتیاز بازار یا کامل‌بودن داده.`
        : `${responded.length} of ${entries.length} reported domains returned OK. This counts service responses, not market strength or evidence completeness.`,
    );
    for (const [id, d] of entries) {
      const domain = groups[id]
        ? pick(groups[id])
        : pick(["حوزه گزارش‌شده", "Reported domain"]);
      const source = d?.source ? ` (${clean(d.source)})` : "";
      if (d?.status !== "OK" || d?.data?.stale === true)
        interpretation.push(
          `${domain}${source}: ${pick(["داده کافی و تازه تأیید نشده؛ در نتیجه‌گیری لحاظ نشود.", "Sufficient fresh evidence is not established; exclude it from conclusions."])}`,
        );
    }
  }
  const hasMetrics = !spec && arr(report.metrics).length > 0;
  return {
    schema: "fbt.guided-readable-report.v1",
    generatedAt: now,
    context: {
      category: state.category,
      action: state.action,
      reader: spec?.reader || null,
      subject: title,
      chain: catalog.chainName ? clean(catalog.chainName) : null,
      assets: ["from", "to"].flatMap((key) => {
        const tokens =
          key === "to" && state.category === "bridge"
            ? catalog.destinationTokens
            : catalog.tokens;
        const token = tokens?.find((row) => row.key === state.values?.[key]);
        return token
          ? [
              {
                role: key,
                symbol: clean(token.symbol),
                name: clean(token.name),
                referenceId: token.coingeckoId || null,
              },
            ]
          : [];
      }),
    },
    integrity: assessReportEvidence(blocks, {
      state,
      catalog,
      reads: report.reads || [],
      reader: spec?.reader,
      now,
    }),
    connections: guidedReportConnections(report.reads, {
      reader: spec?.reader,
      title,
      locale,
    }),
    title,
    blocks,
    truncated: projection.truncated,
    overview: unavailable
      ? pick([
          "منبع اصلی پاسخ قابل استفاده نداد یا حساب لازم متصل نیست. بخش روش و ریسک در ادامه دانش ثابت است، نه تحلیل زنده.",
          "The primary source did not supply usable evidence or the required account is not attached. The method and risks below are static guidance, not live analysis.",
        ])
      : meaningful.length
        ? fa
          ? `${meaningful.length.toLocaleString("fa-IR")} بخش داده قابل خواندن دریافت شد؛ ${usable.length.toLocaleString("fa-IR")} بخش علامت قدیمی/ناقص/تاریخی ندارد؛ این شمارش تأیید قیمت یا هویت نیست و هر خوانش جداگانه بررسی می‌شود.`
          : `${meaningful.length} readable evidence sections returned; ${usable.length} have no stale/partial/historical flag; this count does not verify prices or identity, and each reading is checked separately.`
        : hasMetrics
          ? pick([
              "محاسبات و مشاهدات این درخواست در ادامه آمده‌اند؛ نتیجه فقط در دامنه ورودی‌ها معتبر است.",
              "This request’s calculations and observations follow; conclusions apply only within the input scope.",
            ])
          : pick([
              "پاسخ فعلی بیشتر وضعیت اتصال یا راهنمای ثابت دارد؛ داده مالی کافی برای نتیجه جهت‌دار در دست نیست.",
              "This response mainly contains connection status or static guidance; there is insufficient financial evidence for a directional conclusion.",
            ]),
    interpretation,
    sourceSummary:
      spec?.reader === "global" &&
      typeof cross?.narrative?.[fa ? "fa" : "en"] === "string"
        ? {
            text: cross.narrative[fa ? "fa" : "en"].slice(0, 6000),
            at: timeOf(cross),
            source: "FBT cross-asset deterministic engine",
          }
        : null,
    sections: [
      {
        id: "method",
        title: pick(["تفسیر و روش بررسی", "Interpretation & method"]),
        items: [pick(profile.method)],
      },
      {
        id: "risks",
        title: pick(["ریسک‌های مخصوص این بخش", "Domain-specific risks"]),
        items: [pick(profile.risks)],
      },
      {
        id: "missing",
        title: pick(["چه چیزهایی هنوز معلوم نیست؟", "What is still unknown?"]),
        items: [pick(profile.missing)],
      },
      {
        id: "next",
        title: pick([
          "مقایسه و گام بعدی؛ بدون اجرا",
          "Comparison & next checks — no execution",
        ]),
        items: [pick(profile.next)],
      },
    ],
    canExecute: false,
  };
}

/** Upgrade the display of already-saved legacy cards without pretending to
 * have rerun a reader. Only the legacy allowlisted leaf fields are recovered. */
export function legacyGuidedEvidence(metrics) {
  const rows = new Map();
  for (const m of arr(metrics).slice(0, 32)) {
    if (typeof m?.label !== "string" || sensitive.test(m.label)) continue;
    const match = m.label.match(/^(.*?)([A-Za-z][A-Za-z0-9_]*)$/);
    if (!match) continue;
    const [, path, key] = match;
    if (
      !Object.hasOwn(labels, key) &&
      !["name", "title", "symbol", "ticker"].includes(key)
    )
      continue;
    if (!rows.has(path)) rows.set(path, {});
    rows.get(path)[key] = m.value;
  }
  return { items: [...rows.values()] };
}
