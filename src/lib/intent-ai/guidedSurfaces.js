/* Read-only entry points mapped to the actual page/tab contracts. No execution tools. */
const item = (en, fa, route, reader, subject = en) => ({
  en,
  fa,
  route,
  reader,
  subject,
});
export const guidedSurfaces = {
  protection: {
    overview: item(
      "Protection review",
      "بررسی محافظت",
      "/security?tab=dashboard",
      "securityOverview",
      "wallet protection and transaction safety",
    ),
    approvals: item(
      "Token permissions",
      "مجوزهای توکن",
      "/security?tab=approvals",
      "approvals",
      "token approvals and revocation risks",
    ),
    policy: item(
      "Protection limits",
      "محدودیت‌های محافظت",
      "/security?tab=policy",
      "knowledge",
      "non-custodial protection and MEV limitations",
    ),
  },
  insurance: {
    dashboard: item(
      "Insurance overview",
      "داشبورد بیمه",
      "/insurance",
      "insuranceCapabilities",
    ),
    marketplace: item(
      "Coverage marketplace",
      "بازار پوشش بیمه",
      "/insurance/marketplace",
      "insuranceProducts",
    ),
    coverage: item(
      "My coverage",
      "پوشش‌های من",
      "/insurance/coverage",
      "insuranceCoverage",
    ),
    claims: item("Claims", "خسارت‌ها", "/insurance/claims", "insuranceClaims"),
    risk: item(
      "Insurance risks",
      "ریسک بیمه",
      "/insurance/risk",
      "insuranceCapabilities",
      "insurance exclusions, eligibility and claim settlement",
    ),
    providers: item(
      "Coverage providers",
      "ارائه‌دهندگان بیمه",
      "/insurance/providers",
      "insuranceProviders",
    ),
  },
  security: {
    dashboard: item(
      "Security dashboard",
      "داشبورد امنیت",
      "/security?tab=dashboard",
      "securityOverview",
    ),
    contracts: item(
      "Contract analysis",
      "تحلیل قرارداد دارایی",
      "/security?tab=contracts",
      "contract",
    ),
    tokens: item(
      "Token security",
      "امنیت توکن",
      "/security?tab=tokens",
      "tokenSecurity",
    ),
    approvals: item(
      "Wallet approvals",
      "مجوزهای کیف پول",
      "/security?tab=approvals",
      "approvals",
    ),
    protocols: item(
      "Protocol risks",
      "ریسک پروتکل‌ها",
      "/security?tab=protocols",
      "protocols",
    ),
    alerts: item(
      "Security alerts",
      "هشدارهای امنیتی",
      "/security?tab=alerts",
      "securityAlerts",
    ),
    activity: item(
      "Security activity",
      "فعالیت امنیتی",
      "/security?tab=activity",
      "securityActivity",
    ),
    policy: item(
      "Security policy",
      "سیاست امنیت",
      "/security?tab=policy",
      "knowledge",
      "FBT security policy fees and custody",
    ),
  },
  learn: {
    help: item(
      "Questions & answers",
      "پرسش و پاسخ",
      "/learn?tab=help",
      "faq",
      "wallet swap bridge help",
    ),
    docs: item(
      "Product guides",
      "راهنمای محصول",
      "/learn?tab=docs",
      "docs",
      "FBT supported capabilities and limitations",
    ),
    videos: item(
      "Video academy",
      "آکادمی ویدئویی",
      "/learn?tab=videos",
      "videos",
      "FBT video academy and learning",
    ),
  },
  lab: {
    predict: item(
      "Prediction practice",
      "تمرین پیش‌بینی",
      "/lab?tab=practice&child=predict",
      "lab",
      "prediction practice is not a price forecast",
    ),
    paper: item(
      "Paper trading",
      "معاملهٔ آزمایشی",
      "/lab?tab=practice&child=paper",
      "lab",
      "paper trading simulation and transaction costs",
    ),
    invest: item(
      "Investment simulation",
      "شبیه‌سازی سرمایه‌گذاری",
      "/lab?tab=practice&child=invest",
      "lab",
    ),
    guide: item(
      "App guide",
      "راهنمای برنامه",
      "/lab?tab=practice&child=guide",
      "knowledge",
    ),
    challenges: item(
      "Challenges",
      "چالش‌ها",
      "/lab?tab=learn&child=challenges",
      "lab",
    ),
    lessons: item(
      "Lessons",
      "درس‌ها",
      "/lab?tab=learn&child=lessons",
      "knowledge",
      "risk management and diversification",
    ),
    risk: item(
      "Risk trainer",
      "تمرین مدیریت ریسک",
      "/lab?tab=learn&child=risk",
      "lab",
    ),
    glossary: item(
      "Glossary",
      "واژه‌نامه",
      "/lab?tab=learn&child=glossary",
      "knowledge",
      "DeFi risk glossary",
    ),
    strategy: item(
      "Strategy lab",
      "آزمایشگاه استراتژی",
      "/lab?tab=advanced&child=strategy",
      "lab",
    ),
    defi: item(
      "DeFi simulator",
      "شبیه‌ساز دیفای",
      "/lab?tab=advanced&child=defi",
      "lab",
    ),
    whatif: item(
      "What-if scenarios",
      "سناریوهای چه می‌شد اگر",
      "/lab?tab=advanced&child=whatif",
      "lab",
    ),
    compare: item(
      "Compare portfolios",
      "مقایسهٔ سبدها",
      "/lab?tab=practice&tool=compare",
      "lab",
    ),
    level: item(
      "Learning level",
      "سطح یادگیری",
      "/lab?tab=practice&tool=level",
      "lab",
    ),
    leaderboard: item(
      "Lab leaderboard",
      "جدول آزمایشگاه",
      "/lab?tab=practice&tool=leaderboard",
      "lab",
    ),
  },
  rewards: {
    earn: item(
      "Ways to earn points",
      "راه‌های کسب امتیاز",
      "/rewards?tab=earn",
      "rewards",
    ),
    points: item("My points", "امتیاز من", "/rewards?tab=rewards", "rewards"),
    missions: item(
      "Missions",
      "مأموریت‌ها",
      "/rewards?tab=rewards&section=missions",
      "missions",
    ),
    referral: item(
      "Referrals",
      "دعوت دوستان",
      "/rewards?tab=rewards&section=referral",
      "referral",
    ),
  },
  developers: {
    capabilities: item(
      "APIs & capabilities",
      "API و قابلیت‌ها",
      "/developers",
      "capabilities",
    ),
    tools: item(
      "Available AI tools",
      "ابزارهای واقعی هوش مصنوعی",
      "/developers",
      "tools",
    ),
    providers: item(
      "Provider health",
      "سلامت ارائه‌دهندگان",
      "/developers",
      "providerHealth",
    ),
  },
  global: {
    stocks: item("Global equities", "سهام جهانی", "/global", "global"),
    forex: item("Global FX", "ارزهای جهانی", "/global", "global"),
    commodities: item("Commodities", "کالاها", "/global", "global"),
    rwa: item("Global RWA", "دارایی‌های واقعی جهانی", "/global", "global"),
    overview: item(
      "Global market context",
      "وضعیت جهانی بازار",
      "/global",
      "global",
    ),
    macro: item(
      "Macro scenarios",
      "سناریوهای اقتصاد کلان",
      "/global",
      "global",
      "global economy rates inflation and liquidity: distinguish dated facts from scenarios",
    ),
  },
  signals: {
    automatic: item(
      "Automatic-order readiness",
      "آمادگی سفارش خودکار",
      "/orders",
      "automaticOrders",
      "automatic orders: local watchers, signed keepers, venue reconciliation and signal validity are distinct",
    ),
    overview: item("Market signals", "سیگنال‌های بازار", "/signals", "signals"),
    solana: item("Solana radar", "رادار سولانا", "/signals", "solanaRadar"),
    risk: item(
      "Signal reliability",
      "اعتبار و ریسک سیگنال",
      "/signals",
      "signals",
      "signal evidence horizon calibration and invalidation",
    ),
  },
  news: {
    headlines: item("Latest sourced headlines", "تازه‌ترین خبرهای منبع‌دار", "/news?tab=read", "news"),
    policy: item("Regulation & policy", "قانون‌گذاری و سیاست", "/news?tab=read&cat=policy", "news"),
    events: item("Events & catalysts", "رویدادها و محرک‌ها", "/news?tab=read&cat=events", "news"),
    future: item("Technology & research", "فناوری و پژوهش", "/news?tab=read&cat=future", "news"),
    bitcoin: item("Bitcoin headlines", "خبرهای بیت‌کوین", "/news?tab=read&cat=bitcoin", "news"),
  },
  shop: {
    catalogue: item("Country catalogue", "کاتالوگ کشور", "/shop", "shopCatalogue"),
    products: item("Products & redemption", "محصولات و شرایط استفاده", "/shop", "shopProducts"),
    readiness: item("Payment service readiness", "آمادگی سرویس پرداخت", "/shop", "shopReadiness"),
  },
  futures: {
    long: item("Long-side research", "بررسی موقعیت لانگ", "/perp?tab=onchain", "futures"),
    short: item("Short-side research", "بررسی موقعیت شورت", "/perp?tab=onchain", "futures"),
    terminal: item(
      "Full trading terminal",
      "ترمینال کامل معامله",
      "/perp?tab=overview&ptab=terminal",
      "perpMarkets",
    ),
    spot: item("Spot", "اسپات", "/perp?tab=spot", "markets"),
    overview: item(
      "Perpetual terminal",
      "ترمینال پرپچوال",
      "/perp?tab=overview",
      "perpMarkets",
    ),
    dydx: item("dYdX markets", "بازارهای dYdX", "/perp?tab=dydx", "dydx"),
    onchain: item(
      "On-chain futures",
      "فیوچرز آن‌چین",
      "/perp?tab=onchain",
      "futures",
    ),
    positions: item(
      "Positions & account",
      "موقعیت‌ها و حساب",
      "/perp?tab=onchain&panel=positions",
      "futuresPositions",
    ),
  },
  stocks: {
    tokenized: item(
      "Tokenized equities",
      "سهام توکنی",
      "/stocks?tab=equity&equity=tokenized",
      "equities",
    ),
    robinhood: item(
      "Robinhood Chain",
      "شبکهٔ رابین‌هود",
      "/stocks?tab=equity&equity=robinhood",
      "robinhood",
    ),
    gold: item(
      "Gold & metals",
      "طلا و فلزات",
      "/stocks?tab=equity&equity=gold",
      "equityGold",
    ),
    assets: item(
      "RWA assets",
      "دارایی‌های دنیای واقعی",
      "/stocks?tab=rwa&rwa=assets",
      "rwa",
    ),
    tokens: item(
      "RWA sector tokens",
      "توکن‌های حوزهٔ RWA",
      "/stocks?tab=rwa&rwa=tokens",
      "rwaTokens",
    ),
    ostium: item(
      "Global horizon",
      "افق جهانی",
      "/stocks?tab=ostium",
      "horizon",
    ),
    derivatives: item(
      "Derivatives",
      "مشتقات",
      "/stocks?tab=derivatives",
      "derivatives",
    ),
  },
};
export const surfaceFor = (state) =>
  guidedSurfaces[state.category]?.[state.action] || null;
export const surfaceSteps = (state) => {
  if (state.category === "stocks" && guidedSurfaces.stocks[state.action]) return ["from"];
  if (state.category === "futures" && !["positions", "spot"].includes(state.action) && guidedSurfaces.futures[state.action]) return ["from", "budget", "leverage"];
  if (state.category === "shop" && state.action !== "readiness" && guidedSurfaces.shop[state.action]) return state.action === "products" ? ["country", "from"] : ["country"];
  const reader = surfaceFor(state)?.reader;
  if (["contract", "tokenSecurity"].includes(reader)) return ["chain", "from"];
  if (reader === "approvals") return ["chain"];
  return [];
};
export const surfaceAliases = {
  protection: ["محافظت", "حفاظت", "protection"],
  insurance: ["بیمه", "insurance"],
  security: ["امنیت", "security"],
  learn: ["یادگیری", "آموزش", "learn"],
  lab: ["آزمایشگاه", "ازمایشگاه", "lab"],
  rewards: ["امتیاز", "امتیازها", "پاداش", "rewards"],
  developers: ["توسعه دهنده", "توسع دهنده", "توسعه دهندگان", "developers"],
  global: ["جهانی", "اقتصاد جهانی", "global"],
  signals: ["سیگنال", "سیگنال ها", "signals"],
  futures: ["فیوچرز", "فیوجرز", "فیوچرزها", "futures"],
  stocks: ["سهام", "stocks"],
  news: ["خبر", "اخبار", "news"],
  shop: ["فروشگاه", "shop", "store"],
};
export const surfaceNames = {
  protection: ["Protection", "محافظت"],
  insurance: ["Insurance", "بیمه"],
  security: ["Security", "امنیت"],
  learn: ["Learn", "یادگیری"],
  lab: ["Laboratory", "آزمایشگاه"],
  rewards: ["Points & rewards", "امتیاز و پاداش"],
  developers: ["Developers", "توسعه‌دهندگان"],
  global: ["Global", "جهانی"],
  signals: ["Signals", "سیگنال"],
  futures: ["Futures", "فیوچرز"],
  stocks: ["Stocks", "سهام"],
  news: ["News", "اخبار"],
  shop: ["Shop", "فروشگاه"],
};
