import { readPairAnalysis } from './guidedPairAnalysis.js';
import {
  buildGuidedReportModel,
  guidedEvidenceBlocks,
} from "./guidedReportModel.js";
import {
  guidedSourceState,
  guidedTimestamp,
  guidedTemporalState,
} from "./guidedReadQuality.js";
import {
  numeric,
  rankPools,
  stressHealth,
  yieldScenario,
} from "./guidedFinance.js";
import { guidedToken } from "./guidedFinanceCatalog.js";
import { feePercentString } from "../feeBps.js";

export const boundedRead = (read, timeout = 18000) => {
  let timer;
  return Promise.race([
    Promise.resolve().then(read),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("READ_TIMEOUT")), timeout);
    }),
  ]).finally(() => clearTimeout(timer));
};
const number = (v, d = 2) =>
  Number.isFinite(v)
    ? v !== 0 && Math.abs(v) < 10 ** -d
      ? v.toExponential(4)
      : v.toLocaleString("en-US", { maximumFractionDigits: d })
    : "—";
const live = (r) =>
  r &&
  !r.offline &&
  r.dataProvenance === "live" &&
  Number.isFinite(r.price) &&
  r.price > 0;
export function freshMarketObservation(row, now = Date.now()) {
  const at = guidedTimestamp(row?.quoteAt ?? row?.priceAt ?? row?.lastUpdated);
  return (
    live(row) &&
    !row.stale &&
    at != null &&
    at > 0 &&
    at <= now + 60000 &&
    now - at <= 300000
  );
}
export function marketCandidates(rows, action, now = Date.now()) {
  const eligible = (rows || [])
    .filter((row) => freshMarketObservation(row, now))
    .filter((r) => Number.isFinite(r.change24h));
  return [...eligible]
    .sort((a, b) =>
      action === "losers"
        ? a.change24h - b.change24h
        : b.change24h - a.change24h,
    )
    .slice(0, 5);
}
export function observedChart(rows) {
  return (rows || [])
    .filter(
      (p) =>
        p &&
        !p.offline &&
        p.dataProvenance !== "offline" &&
        p.dataProvenance !== "stale" &&
        Number.isFinite(p.t) &&
        Number.isFinite(p.p) &&
        p.p > 0,
    )
    .sort((a, b) => a.t - b.t)
    .slice(-721);
}
export async function analyzeGuided(
  state,
  catalog,
  {
    locale = "en",
    wallet = null,
    portfolio = null,
    solanaMarket = null,
    solanaAddress = null,
    loaders = {},
  } = {},
) {
  const fa = locale.startsWith("fa"),
    v = state.values,
    token = guidedToken(state, catalog),
    to = guidedToken(state, catalog, "to");
  const say = (en, faText) => (fa ? faText : en);
  const report = {
    metrics: [],
    lines: [],
    warnings: [],
    followups: [],
    charts: [],
    pools: [],
    sources: [],
    reads: [],
    readAt: Date.now(),
    evidenceBlocks: [],
  };
  const metric = (label, value) =>
    report.metrics.push({ label, value: String(value) });
  const warn = (en, f) => report.warnings.push(say(en, f));
  const source = (value) => report.sources.push(value);
  const load = async (name, fn, context) => {
    const start = Date.now();
    try {
      const result = await boundedRead(() => loaders[name] ? loaders[name](context) : fn());
      const status =
        name === "quote"
          ? guidedTemporalState(result, 30000)
          : guidedSourceState(result);
      const unavailable = status === "unavailable";
      report.reads.push({
        name,
        status,
        durationMs: Date.now() - start,
        ...(unavailable
          ? {
              code: String(
                result?.error?.code ||
                  result?.error ||
                  result?.reason ||
                  "NO_USABLE_EVIDENCE",
              ).slice(0, 80),
            }
          : {}),
      });
      if (!unavailable && result) {
        const projection = guidedEvidenceBlocks(result, {
          locale,
          title: name,
          reader: name,
        });
        const room = Math.max(0, 90 - report.evidenceBlocks.length);
        report.evidenceBlocks.push(...projection.blocks.slice(0, room));
        report.evidenceTruncated ||=
          projection.truncated || projection.blocks.length > room;
      }
      return unavailable ? null : result;
    } catch (error) {
      report.reads.push({
        name,
        status: "unavailable",
        code: String(error?.code || error?.message || "READ_FAILED").slice(
          0,
          80,
        ),
        durationMs: Date.now() - start,
      });
      return null;
    }
  };
  const markets = () =>
    load("markets", async () => {
      const api = await import("../api.js");
      return api.getMarkets({ perPage: 100 });
    });
  const chart = async (id, label) => {
    if (!id) return;
    const rows = await load("chart", async () => {
      const api = await import("../api.js");
      return api.getChart(id, 30);
    });
    const points = observedChart(rows);
    if (points.length > 1) {
      report.charts.push({ label, points });
      source("market/chart");
    }
  };
  if (state.category === "swap" || state.category === "bridge") {
    let pairQuote = null;
    metric(say("Pair", "جفت"), `${token?.symbol} → ${to?.symbol}`);
    metric(say("Amount in", "مقدار ورودی"), `${v.amount} ${token?.symbol}`);
    metric(
      say(
        "Configured platform fee; final quote may differ",
        "کارمزد تنظیم‌شده؛ مرجع نهایی پیش‌فاکتور",
      ),
      `${feePercentString()}%`,
    );
    if (state.category === "swap" && v.chain !== "solana") {
      const quote = await load("quote", async () => {
        const { getQuote } = await import("../swap.js");
        const provider = await wallet?.getReadProvider?.(Number(v.chain));
        return getQuote({
          provider,
          chainId: Number(v.chain),
          fromToken: token,
          toToken: to,
          amountIn: v.amount,
          fromAddress: wallet?.address || null,
        });
      });
      const out = Number(quote?.amountOut);
      if (quote && !quote.error && Number.isFinite(out) && out > 0) {
        metric(
          say(
            "Indicative output, not execution",
            "خروجی تخمینی؛ نه اجرای معامله",
          ),
          `${number(out, 8)} ${to.symbol}`,
        );
        source(quote.selectedSolver || quote.source || "swap quote");
        pairQuote = { output: out, provider: String(quote.selectedSolver || quote.source || 'swap quote').slice(0, 80),
          quoteAt: guidedTimestamp(quote.quotedAt ?? quote.quoteAt ?? quote.timestamp), indicative: true };
      } else
        warn(
          "An executable quote could not be read here. Output and all-in cost remain unknown until the swap page requotes.",
          "پیش‌فاکتور قابل‌اجرا اینجا خوانده نشد؛ خروجی و هزینهٔ کل تا بررسی دوباره در صفحهٔ سواپ نامشخص است.",
        );
    } else {
      const quote = await load("quote", async () => {
        if (state.category === "bridge") {
          if (!/^0x[a-fA-F0-9]{40}$/.test(wallet?.address || "")) return null;
          const [{ crossChainService }, { toBaseUnits }] = await Promise.all([
            import("../../services/cross-chain/index.js"),
            import("../bridge.js"),
          ]);
          return crossChainService.getQuote({
            fromChain: Number(v.chain),
            toChain: Number(v.toChain),
            fromToken: token.address,
            toToken: to.address,
            fromAddress: wallet.address,
            fromAmount: toBaseUnits(v.amount, token.decimals),
            slippage: 0.005,
          });
        }
        const sol = await import("../solana.js");
        const order = await sol.getSolanaOrder({
          inputMint: token.mint,
          outputMint: to.mint,
          amount: sol.toBaseUnits(v.amount, token.decimals),
          slippageBps: 50,
        });
        return {
          toAmount: sol.orderQuote(order)?.outAmount,
          tool: "Solana quote",
        };
      });
      if (
        quote?.toAmount &&
        /^\d+$/.test(String(quote.toAmount)) &&
        BigInt(quote.toAmount) > 0n
      ) {
        const { fromBaseUnits } = await import("../bridge.js");
        metric(
          say(
            "Indicative output, not execution",
            "خروجی تخمینی؛ نه اجرای معامله",
          ),
          `${fromBaseUnits(quote.toAmount, to.decimals)} ${to.symbol}`,
        );
        if (Number.isFinite(quote.totalCostUsd))
          metric(
            say("Quoted total cost (USD)", "هزینهٔ کل پیش‌فاکتور، دلار"),
            number(quote.totalCostUsd),
          );
        source(quote.toolName || quote.tool || "cross-chain quote");
        pairQuote = { output: Number(fromBaseUnits(quote.toAmount, to.decimals)),
          provider: String(quote.toolName || quote.tool || 'cross-chain quote').slice(0, 80),
          quoteAt: guidedTimestamp(quote.quotedAt ?? quote.quoteAt ?? quote.timestamp),
          reportedCostUsd: Number.isFinite(quote.totalCostUsd) ? quote.totalCostUsd : null, indicative: true };
      } else
        warn(
          "The execution page must obtain a live route and itemized costs; no output amount is invented in this chat. A bridge quote may require the connected account.",
          "صفحهٔ اجرا باید مسیر زنده و هزینه‌های تفکیک‌شده بگیرد؛ مقدار خروجی در چت حدس زده نمی‌شود. پیش‌فاکتور بریج ممکن است به حساب متصل نیاز داشته باشد.",
        );
    }
    report.pairAnalysis = await readPairAnalysis(state, catalog, { read: load, loaders, quote: pairQuote });
    for (const asset of report.pairAnalysis.assets) {
      metric(`${asset.symbol} / USD`, number(asset.price, 8));
      metric(`${asset.symbol} ${say('24h change (%)', 'تغییر روزانه (٪)')}`, number(asset.change24h));
      metric(`${asset.symbol} ${say('7d change (%)', 'تغییر هفتگی (٪)')}`, number(asset.change7d));
      if (asset.points.length) report.charts.push({ label: `${asset.symbol} / USD`, points: asset.points });
    }
    report.lines.push(
      say(
        "Compare net output after ALL costs, liquidity and price impact. A swap changes exposure, not guaranteed wealth; a bridge by itself earns no yield.",
        "خروجی خالص پس از همهٔ هزینه‌ها، نقدینگی و اثر قیمت را مقایسه کن. سواپ ترکیب ریسک را عوض می‌کند، نه اینکه الزاماً سود بسازد؛ بریج به‌خودی‌خود سود ندارد.",
      ),
    );
    warn(
      "Charts are reference market history, not the DEX pair or an execution price. Check token contracts and keep source-network gas.",
      "نمودارها تاریخچهٔ مرجع بازارند، نه نمودار جفت DEX یا قیمت اجرا. قرارداد توکن‌ها را بررسی و گس مبدأ را نگه دار.",
    );
    if (state.category === "bridge")
      warn(
        "Allow for bridge/relayer failure, delayed settlement and destination gas. Do not bridge an emergency reserve.",
        "خرابی پل/رله، تأخیر تسویه و گس مقصد را در نظر بگیر؛ ذخیرهٔ ضروری را بریج نکن.",
      );
  }
  if (state.category === "loan") {
    const result = await load("lending", async () => {
      const lending = await import("../lending.js");
      if (Number(v.chain) === lending.SOLANA_LENDING_CHAIN_ID)
        return { reserve: token, account: solanaMarket?.account };
      const provider = await wallet?.getReadProvider?.(Number(v.chain));
      const [reserve, account] = await Promise.all([
        lending.readReserve({
          provider,
          chainId: Number(v.chain),
          asset: token,
        }),
        wallet?.address
          ? lending.readUserAccount({
              provider,
              chainId: Number(v.chain),
              user: wallet.address,
            })
          : null,
      ]);
      return { reserve, account };
    });
    const reserve =
        guidedTemporalState(result?.reserve) === "unavailable"
          ? null
          : result?.reserve,
      account =
        guidedTemporalState(result?.account) === "unavailable"
          ? null
          : result?.account;
    for (const [name, value] of [
      ["reserve", reserve],
      ["account", account],
    ])
      report.reads.push({
        name: `lending-${name}`,
        status: guidedSourceState(value),
      });
    const halted =
      reserve?.status === "paused" ||
      reserve?.listed === false ||
      (["supply", "borrow"].includes(state.action) &&
        ["frozen", "inactive", "obsolete"].includes(reserve?.status)) ||
      (state.action === "borrow" && reserve?.borrowingEnabled === false);
    if (halted) {
      report.executionBlocked = true;
      warn(
        "The protocol reports this action disabled for the selected reserve. A displayed APY is not permission to deposit or borrow. Existing positions may have separate exit rules.",
        "پروتکل این اقدام را برای دارایی انتخابی غیرفعال گزارش کرده است. وجود APY اجازهٔ سپرده یا وام نیست؛ خروج از موقعیت موجود ممکن است قواعد جدا داشته باشد.",
      );
    }

    const rate =
      state.action === "supply" ? reserve?.supplyApyPct : reserve?.borrowApyPct;
    metric(say("Asset", "دارایی"), token?.symbol || "—");
    if (Number.isFinite(rate) && reserve?.ok !== false) {
      metric(
        state.action === "supply"
          ? say("Observed supply APY", "APY سپردهٔ مشاهده‌شده")
          : say("Observed borrow APY", "APY وام مشاهده‌شده"),
        `${number(rate)}%`,
      );
      source("protocol reserve");
      const modeled = halted ? null : yieldScenario(v.amount, rate, v.days);
      if (modeled) {
        metric(
          say(
            "Constant-rate gross interest (token units)",
            "بهرهٔ ناخالص فرضی با نرخ ثابت، واحد توکن",
          ),
          `${number(modeled.gain, 8)} ${token.symbol}`,
        );
        report.charts.push({
          label: say(
            "Constant-APY scenario, not price history",
            "سناریوی APY ثابت؛ نه تاریخچهٔ قیمت",
          ),
          scenario: true,
          points: [0, 0.25, 0.5, 0.75, 1].map((f) => ({
            t: f * Number(v.days),
            p:
              f === 0
                ? Number(v.amount)
                : yieldScenario(v.amount, rate, String(Number(v.days) * f))
                    ?.total || Number(v.amount),
          })),
        });
      }
    } else
      warn(
        "Live protocol rates are unavailable; neither profit nor borrowing cost is assumed to be zero.",
        "نرخ زندهٔ پروتکل در دسترس نیست؛ نه سود و نه هزینهٔ وام صفر فرض نمی‌شود.",
      );
    if (account?.ok && !account.unknown) {
      metric(
        say("Existing collateral (USD)", "وثیقهٔ موجود، دلار"),
        number(account.totalCollateralUsd),
      );
      metric(
        say("Existing debt (USD)", "بدهی موجود، دلار"),
        number(account.totalDebtUsd),
      );
      source("protocol account");
      for (const drop of [0, 10, 20, 30]) {
        const hf = stressHealth(account, drop);
        if (hf != null)
          metric(
            say(
              `Existing-position HF after ${drop}% collateral shock`,
              `HF موقعیت موجود پس از افت ${drop}٪ وثیقه`,
            ),
            number(hf),
          );
      }
      warn(
        "Health-factor stress tests cover the EXISTING account, not approval for this proposed loan; new collateral, asset oracle prices and debt must be re-evaluated in Loan.",
        "آزمون HF فقط موقعیت موجود را پوشش می‌دهد، نه تأیید وام پیشنهادی؛ وثیقهٔ جدید، قیمت اوراکل و بدهی باید در صفحهٔ وام دوباره بررسی شوند.",
      );
    } else
      warn(
        "A verified account position was not available. Connect the correct wallet on the Loan page to read collateral, debt and liquidation risk.",
        "موقعیت تأییدشدهٔ حساب در دسترس نبود. در صفحهٔ وام کیف پول درست را برای خواندن وثیقه، بدهی و ریسک لیکوییدشدن متصل کن.",
      );
    report.lines.push(
      say(
        "Borrowing is a liability, not income. Compare borrowing APR/APY with conservative after-cost yield; a positive spread can reverse. Lower debt and extra eligible collateral can improve health factor, while price falls and rate increases can worsen it.",
        "وام‌گرفتن بدهی است، نه درآمد. هزینهٔ وام را با بازده محتاطانهٔ پس از هزینه مقایسه کن؛ اختلاف مثبت می‌تواند منفی شود. کاهش بدهی و افزودن وثیقهٔ واجدشرایط می‌تواند HF را بهتر کند؛ افت قیمت و افزایش نرخ می‌تواند بدترش کند.",
      ),
    );
    if (state.action === "repay")
      warn(
        "Repayment reduces an existing debt only. Select the verified debt on the Positions tab; the chat does not assume an outstanding balance.",
        "بازپرداخت فقط بدهی موجود را کاهش می‌دهد. بدهی تأییدشده را در تب موقعیت‌ها انتخاب کن؛ چت وجود بدهی را فرض نمی‌کند.",
      );
    report.followups.push(
      say(
        "Analyze how my portfolio concentration affects liquidation risk; distinguish missing balances from zero.",
        "اثر تمرکز پرتفوی من بر ریسک لیکوییدشدن وام را تحلیل کن و موجودی نامشخص را صفر فرض نکن.",
      ),
    );
  }
  if (state.category === "farm") {
    const data = await load("yields", async () => {
      const { getYields } = await import("../yields.js");
      return getYields();
    });
    const age = Date.now() - Number(data?.at);
    if (
      data &&
      data.freshness !== "STALE" &&
      Number.isFinite(age) &&
      age >= -60000 &&
      age < 2 * 3600000
    ) {
      const ranked = rankPools(data.pools, {
        chainName: catalog.yieldChain,
        symbol: token?.symbol,
        targetApy: v.targetApy,
      });
      report.pools = ranked.map((p) => ({
        id: String(p.id || p.pool),
        symbol: p.symbol,
        project: p.project,
        chain: p.chain,
        apy: p.apy,
        tvlUsd: p.tvlUsd,
        apyBase: p.apyBase ?? null,
        apyReward: p.apyReward ?? null,
        ilRisk: p.ilRisk || null,
        stablecoin: p.stablecoin === true,
      }));
      source("yields");
      report.observedAt = data.at;
      report.inputUnit = token?.symbol || null;
      if (ranked.length && token?.coingeckoId) {
        const observations = await load("capitalMarket", async () =>
          (await import("../api.js")).getMarkets({ perPage: 100 }),
        );
        const matches = (
          Array.isArray(observations) ? observations : []
        ).filter(
          (r) =>
            r.id === token.coingeckoId &&
            live(r) &&
            guidedTemporalState(r) !== "unavailable" &&
            guidedTimestamp(r.lastUpdated ?? r.quoteAt ?? r.at) != null,
        );
        if (matches.length === 1) {
          report.capitalUsd = Number(v.amount) * matches[0].price;
          if (!Number.isFinite(report.capitalUsd) || report.capitalUsd <= 0)
            delete report.capitalUsd;
          else {
            metric(
              say(
                "Input reference valuation, not an executable quote (USD)",
                "ارزش‌گذاری مرجع ورودی؛ نه پیش‌فاکتور اجرا، دلار",
              ),
              number(report.capitalUsd),
            );
            source(`reference valuation: ${token.coingeckoId}`);
          }
        }
      }
      report.lines.push(
        say(
          "Ranking balances TVL, capped yield and reported impermanent-loss risk; it is NOT an audited safety score. Choose a pool below for the full rate scenario.",
          "رتبه‌بندی ترکیبی از TVL، بازده محدودشده و ریسک گزارش‌شدهٔ زیان ناپایدار است؛ امتیاز ایمنی حسابرسی‌شده نیست. برای سناریوی کامل نرخ، یک استخر را انتخاب کن.",
        ),
      );
      if (!ranked.length)
        warn(
          "No fresh observed pool matches this network/token/goal. Lower the goal or change inputs; absence in this sample is not proof that none exists.",
          "استخر تازه‌ای مطابق شبکه/توکن/هدف در نمونه پیدا نشد. هدف یا اطلاعات را تغییر بده؛ نبودن در این نمونه به معنی نبودن مطلق استخر نیست.",
        );
    } else
      warn(
        "Fresh pool data is unavailable; old APY is not presented as an executable opportunity.",
        "دادهٔ تازهٔ استخر موجود نیست؛ APY قدیمی فرصت قابل‌اجرا معرفی نمی‌شود.",
      );
    if (state.action === "withdraw")
      warn(
        "This is pool research, not proof you own LP/vault shares. Withdrawal requires your actual position and a supported adapter on the farm page.",
        "این بررسی استخر است، نه اثبات مالکیت LP/سهم خزانهٔ شما. برداشت نیازمند موقعیت واقعی و آداپتور پشتیبانی‌شده در صفحهٔ فارم است.",
      );
    warn(
      "Separate base yield from temporary rewards, and allow for withdrawal queues, impermanent loss, stablecoin depegs and gas. APY is variable.",
      "بازده پایه را از پاداش موقت جدا کن؛ صف برداشت، زیان ناپایدار، ازدست‌رفتن برابری استیبل‌کوین و گس را در نظر بگیر. APY متغیر است.",
    );
  }
  if (state.category === "wallet") {
    const isSolana = String(v.chain) === "solana";
    const own = isSolana ? solanaAddress : wallet?.address,
      asked = v.address === "connected" ? own : v.address;
    const sameAddress = (a, b) =>
      !!a && !!b && (isSolana ? a === b : a.toLowerCase() === b.toLowerCase());
    if (["deposit", "withdraw", "address"].includes(state.action)) {
      const address = own;
      if (address)
        metric(
          say(
            isSolana
              ? "Connected Solana receive address"
              : "Connected EVM receive address",
            isSolana ? "آدرس دریافت سولانا متصل" : "آدرس دریافت EVM متصل",
          ),
          address,
        );
      else
        warn(
          "No verified address for this selected network is available here. Open Wallet, select the network, and verify its receive address.",
          "آدرس تأییدشدهٔ شبکهٔ انتخابی اینجا موجود نیست. کیف پول را باز کن، شبکه را انتخاب و آدرس دریافت را بررسی کن.",
        );
      warn(
        "Sending on the wrong network can permanently lose funds. A token contract is NOT a receive address. No seed phrase is needed.",
        "ارسال روی شبکهٔ اشتباه می‌تواند دارایی را غیرقابل‌بازیابی کند. قرارداد توکن آدرس دریافت نیست؛ عبارت بازیابی لازم نیست.",
      );
    } else if (state.action === "month") {
      const budget = numeric(v.budget),
        move = numeric(v.monthlyReturn);
      for (const sign of [-1, 0, 1])
        metric(
          say(
            `30d what-if ${sign * move}%`,
            `اگر در ۳۰ روز ${sign * move}٪ تغییر کند`,
          ),
          `$${number(budget * (1 + (sign * move) / 100))}`,
        );
      warn(
        "These are user-specified price shocks, not probability-weighted forecasts. Without the actual holdings, no personalized P&L forecast is possible.",
        "این‌ها شوک‌های قیمت با فرض خود کاربرند، نه پیش‌بینی احتمالاتی. بدون ترکیب واقعی دارایی، پیش‌بینی شخصی سود و زیان ممکن نیست.",
      );
    } else if (state.action === "goal") {
      const scenario = yieldScenario(v.budget, v.targetApy, v.days);
      if (scenario)
        metric(
          say(
            "Goal scenario gross gain (USD)",
            "سود ناخالص در سناریوی هدف، دلار",
          ),
          number(scenario.gain),
        );
      warn(
        "This goal is a draft, not a saved automation or an achievable-rate claim. Higher required yield raises risk; reduce the goal or extend time rather than increasing leverage blindly.",
        "این هدف پیش‌نویس است، نه اتوماسیون ذخیره‌شده یا ادعای دست‌یافتنی‌بودن نرخ. بازده موردنیاز بیشتر ریسک را بالا می‌برد؛ به‌جای اهرم بی‌حساب، هدف را کمتر یا زمان را بیشتر کن.",
      );
      report.followups.push(
        say(
          `Help me revise my goal: budget $${v.budget}, horizon ${v.days} days, desired annual yield ${v.targetApy}%. Ask my loss tolerance before proposing a saved goal.`,
          `کمک کن هدفم را تغییر بدهم: بودجه ${v.budget} دلار، افق ${v.days} روز و سود سالانهٔ مطلوب ${v.targetApy} درصد. پیش از پیشنهاد هدف ذخیره‌شده تحمل زیانم را بپرس.`,
        ),
      );
    } else if (state.action === "counterfactual") {
      report.lines.push(
        say(
          "An honest counterfactual needs dated trades, fees, cash flows and a benchmark chosen before comparing. Without that history I cannot claim you would have earned more. Check turnover costs, concentration and avoid hindsight-only winners.",
          "برای مقایسهٔ «چه کار بهتر بود» به معاملات تاریخ‌دار، کارمزد، ورود/خروج سرمایه و معیار مقایسهٔ مشخص نیاز است. بدون تاریخچه نمی‌توانم ادعا کنم سود بیشتری می‌کردی. هزینهٔ گردش معامله، تمرکز و انتخاب برنده‌ها فقط با نگاه به گذشته را بررسی کن.",
        ),
      );
      report.followups.push(
        say(
          "Analyze my actual wallet history and compare holding versus trading, with costs and missing-history caveats.",
          "تاریخچهٔ واقعی کیف پولم را تحلیل کن و نگهداری را با معامله، همراه با هزینه‌ها و محدودیت تاریخچه مقایسه کن.",
        ),
      );
    } else if (
      asked &&
      own &&
      sameAddress(asked, own) &&
      !isSolana &&
      portfolio &&
      !portfolio.loading
    ) {
      const snapshotAt = guidedTimestamp(portfolio.updatedAt);
      const stale =
        portfolio.fromSnapshot ||
        !snapshotAt ||
        Date.now() - snapshotAt > 300000 ||
        snapshotAt > Date.now() + 60000;
      report.reads.push({
        name: "connected-wallet-balances",
        status: stale
          ? "unavailable"
          : portfolio.partial
            ? "partial"
            : "observed",
      });
      if (stale)
        warn(
          "Wallet snapshot is cached or its freshness is unproven; refresh before relying on this valuation.",
          "تصویر کیف پول ذخیره‌شده است یا تازگی آن مشخص نیست؛ پیش از اتکا به ارزش‌گذاری آن را تازه کن.",
        );
      if (snapshotAt) report.observedAt = snapshotAt;
      const rows = (portfolio.rows || []).filter(
        (r) =>
          (!v.chain || String(r.chainId) === String(v.chain)) &&
          Number.isFinite(r.value) &&
          r.value > 0,
      );
      const total = rows.reduce((s, r) => s + r.value, 0);
      metric(
        say(
          "Priced observed value (USD)",
          "ارزش مشاهده‌شدهٔ بخش قیمت‌دار، دلار",
        ),
        number(total),
      );
      source(
        stale
          ? "cached wallet snapshot; freshness unproven"
          : "connected wallet snapshot",
      );
      const sorted = [...rows].sort((a, b) => b.value - a.value);
      if (total > 0 && sorted[0]?.value / total >= 0.4)
        warn(
          "The largest observed holding is at least 40% of the priced snapshot; this is concentration risk, not a sell instruction. Consider diversification only after costs and tax review.",
          "بزرگ‌ترین دارایی مشاهده‌شده حداقل ۴۰٪ بخش قیمت‌دار سبد است؛ این ریسک تمرکز است، نه دستور فروش. تنوع را پس از بررسی هزینه و مالیات بسنج.",
        );
      for (const r of sorted.slice(0, 5))
        metric(
          `${r.symbol || r.name} · ${say("share", "سهم")}`,
          `${number(total ? (r.value / total) * 100 : 0)}%`,
        );
      if (portfolio.partial)
        warn(
          "Wallet coverage is partial or stale; totals are not complete net worth.",
          "پوشش کیف پول ناقص یا قدیمی است؛ جمع نمایش‌داده‌شده کل ثروت نیست.",
        );
      if (!rows.length)
        warn(
          "No priced positive balance was read; this does not prove every account and network is empty.",
          "موجودی مثبت قیمت‌دار خوانده نشد؛ این به معنی خالی‌بودن همهٔ حساب‌ها و شبکه‌ها نیست.",
        );
    } else if (
      !["analysis", "intelligence", "whaleBehavior"].includes(state.action)
    )
      warn(
        "A verified balance snapshot for this address is unavailable here. Use the address-specific intelligence follow-up; no balance is guessed.",
        "تصویر موجودی تأییدشدهٔ این آدرس اینجا موجود نیست. ادامهٔ هوشمندی مختص آدرس را انتخاب کن؛ موجودی حدس زده نمی‌شود.",
      );
    // Address-specific history uses the same GET adapter as Smart Money, never the AI gateway.
    if (
      ["analysis", "intelligence", "whaleBehavior"].includes(state.action) &&
      asked
    ) {
      const validAddress = isSolana
        ? /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(asked)
        : /^0x[0-9a-fA-F]{40}$/.test(asked);
      if (v.chain && validAddress) {
        const data = await load("walletIntelligence", async () =>
          (await import("../smartMoneyClient.js")).fetchWallet(
            isSolana ? "solana" : Number(v.chain),
            asked,
          ),
        );
        if (
          data &&
          sameAddress(data.address, asked) &&
          String(data.chain) === String(v.chain)
        ) {
          source("address-specific sampled wallet history");
          for (const [key, status] of Object.entries(data.sources || {}))
            report.reads.push({
              name: `wallet-${key}`,
              status: ["live", "observed"].includes(status)
                ? "observed"
                : status === "partial"
                  ? "partial"
                  : "unavailable",
            });
          if (Number.isFinite(data.txCount))
            metric(
              say(
                "Transactions in loaded sample",
                "تراکنش در نمونهٔ خوانده‌شده",
              ),
              number(data.txCount, 0),
            );
          const history = data.sources?.history;
          if (["live", "partial"].includes(history)) {
            if (Array.isArray(data.verifiedSwaps))
              metric(
                say(
                  "Verified swap rows in loaded sample",
                  "ردیف سواپ تأییدشده در نمونه",
                ),
                number(data.verifiedSwaps.length, 0),
              );
            if (Array.isArray(data.observedSwaps))
              metric(
                say("Observed-only swap rows", "ردیف سواپ صرفاً مشاهده‌شده"),
                number(data.observedSwaps.length, 0),
              );
          }
          warn(
            "Address history is sampled, not a complete account ledger. Transfers are not realized profit; observed-only swaps are not verified whale trades. No P&L or profitability rank is inferred.",
            "تاریخچهٔ آدرس نمونه‌برداری‌شده است، نه دفتر کامل حساب. انتقال سود محقق‌شده نیست و سواپ صرفاً مشاهده‌شده معاملهٔ تأییدشدهٔ نهنگ نیست؛ سود یا رتبهٔ سوددهی استنتاج نمی‌شود.",
          );
        } else {
          if (data) {
            const read = report.reads.findLast(
              (r) => r.name === "walletIntelligence",
            );
            if (read) {
              read.status = "unavailable";
              read.code = "RESPONSE_IDENTITY_MISMATCH";
            }
          }
          warn(
            "Address-specific history is unavailable or its network/address did not match the request.",
            "تاریخچهٔ اختصاصی آدرس موجود نیست یا شبکه/آدرس پاسخ با درخواست تطبیق ندارد.",
          );
        }
      } else
        warn(
          "Choose the matching network and address before reading wallet history; no balance is guessed.",
          "پیش از خواندن تاریخچه، شبکه و آدرس منطبق را انتخاب کن؛ موجودی حدس زده نمی‌شود.",
        );
    }
    if (
      ["analysis", "intelligence", "whaleBehavior"].includes(state.action) &&
      !asked
    )
      warn(
        "Connect a wallet on the selected network or enter its public address.",
        "کیف پول شبکهٔ انتخابی را متصل کن یا آدرس عمومی آن را وارد کن.",
      );
    if (state.action === "whaleBehavior")
      report.followups.push(
        say(
          `Analyze verified whale activity involving wallet ${asked || "connected"}; distinguish transfers, paired swaps and missing history.`,
          `فعالیت نهنگ‌های تأییدشده در ارتباط با کیف پول ${asked || "متصل"} را تحلیل کن؛ انتقال، سواپ جفت‌شده و تاریخچهٔ مفقود را جدا کن.`,
        ),
      );
    if (asked)
      report.followups.push(
        say(
          `Analyze wallet ${asked} with its supported chain history, distinguish transfers from realized trading P&L and disclose missing data.`,
          `کیف پول ${asked} را با تاریخچهٔ شبکهٔ پشتیبانی‌شده تحلیل کن؛ انتقال را از سود محقق‌شدهٔ معامله جدا و دادهٔ مفقود را مشخص کن.`,
        ),
      );
  }
  if (state.category === "whales") {
    if (["topWallet", "topWhale", "whaleBehavior"].includes(state.action)) {
      const data = await load("whales", async () => {
        const sm = await import("../smartMoneyClient.js");
        return sm.fetchVerifiedWallets();
      });
      const stamp =
        guidedTimestamp(data?.indexedAt) || guidedTimestamp(data?.at);
      const fresh =
        !["stale", "unavailable"].includes(
          String(data?.dataStatus).toLowerCase(),
        ) &&
        stamp &&
        Date.now() - stamp >= -60000 &&
        Date.now() - stamp < 24 * 3600000;
      const rows = fresh
        ? (data?.wallets || [])
            .filter(
              (w) =>
                String(w.chain) === String(v.chain) &&
                Number.isFinite(w.evidence?.adjustedScore ?? w.score),
            )
            .sort(
              (a, b) =>
                (b.evidence?.adjustedScore ?? b.score) -
                (a.evidence?.adjustedScore ?? a.score),
            )
            .slice(0, 5)
        : [];
      for (const w of rows)
        metric(
          w.label || w.address,
          `${say("Evidence score", "امتیاز شواهد")} ${number(w.evidence?.adjustedScore ?? w.score)} · ${say("Observed days", "روز مشاهده")} ${w.sample?.observedDays ?? "—"}`,
        );
      if (rows.length) {
        source("verified wallet index");
        report.observedAt = stamp;
      } else
        warn(
          "No fresh verified wallet ranking for this network is available. A large transfer or raw wallet score is not proof of profitability.",
          "رتبه‌بندی تازهٔ کیف پول تأییدشده برای این شبکه موجود نیست. انتقال بزرگ یا امتیاز خام، اثبات سوددهی نیست.",
        );
      if (state.action === "topWhale")
        warn(
          "The index is sampled and scores are based on their documented observation history, not verified 24h profit. A best-24h-profit winner cannot be asserted from this data.",
          "شاخص نمونه‌برداری‌شده است و امتیازها از تاریخچهٔ مشاهدهٔ خودشان می‌آیند، نه سود تأییدشدهٔ ۲۴ ساعته. از این داده برندهٔ قطعی سود ۲۴ ساعت معرفی نمی‌شود.",
        );
      report.followups.push(
        say(
          "Analyze observed whale behavior over 24h using verified paired swaps, not just large transfers; disclose index coverage.",
          "رفتار نهنگ‌ها را در ۲۴ ساعت با سواپ‌های جفت‌شدهٔ تأییدشده، نه صرفاً انتقال بزرگ، تحلیل کن و پوشش شاخص را بگو.",
        ),
      );
    } else if (state.action === "macro") {
      const data = await load("global", async () => {
        const api = await import("../api.js");
        return api.getGlobal();
      });
      if (data?.dataProvenance === "live") {
        for (const [key, en, faText, unit] of [
          [
            "mcap",
            "Crypto market capitalization",
            "ارزش کل بازار کریپتو",
            "USD",
          ],
          ["volume", "24h crypto volume", "حجم ۲۴ ساعتهٔ کریپتو", "USD"],
          [
            "mcapChange",
            "24h market cap change",
            "تغییر ۲۴ ساعتهٔ ارزش بازار",
            "%",
          ],
          [
            "btcDominance",
            "Bitcoin market share",
            "سهم بیت‌کوین از بازار",
            "%",
          ],
        ])
          if (Number.isFinite(data[key]))
            metric(say(en, faText), `${number(data[key])} ${unit}`);
        source("global crypto market");
      }
      warn(
        "Crypto breadth and dominance do not identify the best national economy. Country ranking needs a date, GDP/inflation/employment data and an explicit criterion; do not infer it from crypto prices.",
        "وسعت بازار کریپتو و دامیننس، بهترین اقتصاد کشورها را مشخص نمی‌کند. رتبه‌بندی کشور نیازمند تاریخ، آمار تولید/تورم/اشتغال و معیار مشخص است؛ از قیمت کریپتو استنتاج نمی‌شود.",
      );
      report.followups.push(
        say(
          "Compare global macro scenarios for crypto: rates, dollar strength, inflation and liquidity. Separate dated facts from scenarios; ask which country/horizon I mean.",
          "سناریوهای اقتصاد جهانی برای کریپتو را از نظر نرخ بهره، قدرت دلار، تورم و نقدینگی مقایسه کن؛ واقعیت تاریخ‌دار را از سناریو جدا کن و کشور و افق موردنظر را بپرس.",
        ),
      );
    } else if (state.action === "hundred") {
      metric(say("Research budget (USD)", "بودجهٔ بررسی، دلار"), v.budget);
      report.lines.push(
        say(
          "For a small budget, gas and fixed bridge fees can dominate returns. First keep an emergency reserve and define maximum acceptable loss; compare a single low-cost action with doing nothing. Avoid splitting into many pools or borrowing just to chase APY.",
          "برای سرمایهٔ کم، گس و هزینهٔ ثابت بریج می‌تواند سود را مصرف کند. اول ذخیرهٔ ضروری و حداکثر زیان قابل‌تحمل را تعیین کن؛ یک اقدام کم‌هزینه را با هیچ‌کاری‌نکردن مقایسه کن. سرمایه را بین استخرهای زیاد خرد نکن و صرفاً برای تعقیب APY وام نگیر.",
        ),
      );
      report.followups.push(
        say(
          `Compare spot holding, a stablecoin supply and no trade for $${v.budget}. Ask my time horizon and loss tolerance; use current fees and rates or disclose unavailable data.`,
          `نگهداری نقدی، سپردهٔ استیبل‌کوین و معامله‌نکردن را برای ${v.budget} دلار مقایسه کن. افق و تحمل زیانم را بپرس و هزینه و نرخ فعلی یا نبود داده را بگو.`,
        ),
      );
    } else if (state.action === "solanaCoin") {
      const data = await load("solanaTokens", async () => {
        const sm = await import("../smartMoneyClient.js");
        return sm.fetchIntelligence("24h", undefined, { includePrices: true });
      });
      const at = guidedTimestamp(data?.indexedAt) || guidedTimestamp(data?.at);
      const rows =
        guidedSourceState(data) === "observed" &&
        Number.isFinite(at) &&
        Date.now() - at < 24 * 3600000 &&
        Date.now() - at >= -60000
          ? (data.earlyEntries || [])
              .filter(
                (e) =>
                  String(e.chain) === "solana" || Number(e.chain) === 900001,
              )
              .slice(0, 5)
          : [];
      for (const e of rows)
        metric(
          `${e.symbol} · ${String(e.token || "").slice(0, 10)}`,
          `${say("Observed wallets", "کیف پول مشاهده‌شده")}: ${e.wallets ?? "—"} · ${say("Entry-to-current change", "تغییر از ورود تا اکنون")}: ${number(e.changePct)}%`,
        );
      if (rows.length) {
        source("observed Solana wallet entries");
        report.observedAt = at;
      }
      report.lines.push(
        say(
          "Solana token discovery is not a profitability ranking. Mint authority, concentration, sellability and liquidity must be checked.",
          "کشف توکن سولانا رتبه‌بندی سوددهی نیست؛ اختیار مینت، تمرکز، امکان فروش و نقدینگی باید بررسی شوند.",
        ),
      );
      if (!rows.length)
        warn(
          "Fresh Solana discovery data is unavailable. No winner is fabricated.",
          "دادهٔ تازهٔ کشف توکن سولانا موجود نیست؛ برندهٔ ساختگی معرفی نمی‌شود.",
        );
      report.followups.push(
        say(
          "Find observed Solana token opportunities with liquidity, holder concentration and authority risks; do not rank by hype.",
          "فرصت‌های مشاهده‌شدهٔ توکن سولانا را با نقدینگی، تمرکز دارندگان و ریسک اختیار مینت پیدا کن؛ با هیجان رتبه‌بندی نکن.",
        ),
      );
    } else {
      const rows = await markets();
      if (state.action === "coinBehavior") {
        const hits = (rows || []).filter(
          (r) =>
            token?.coingeckoId &&
            freshMarketObservation(r) &&
            r.id === token.coingeckoId,
        );
        if (hits.length === 1) {
          await chart(hits[0].id, `${token.symbol} / USD`);
          metric(
            say("24h change", "تغییر ۲۴ ساعت"),
            `${number(hits[0].change24h)}%`,
          );
          report.followups.push(
            say(
              `Analyze the behavior of ${hits[0].id}: trend, volatility, volume confirmation and failure scenarios, not a guaranteed price target.`,
              `رفتار ${hits[0].id} را از نظر روند، نوسان، تأیید حجم و سناریوی نقض تحلیل کن؛ نه هدف قیمت تضمینی.`,
            ),
          );
        }
      } else {
        const ranked = marketCandidates(rows, state.action);
        for (const r of ranked)
          metric(
            `${r.name} (${r.symbol})`,
            `${number(r.change24h)}% · ${say("24h volume", "حجم ۲۴ ساعت")} $${number(r.volume, 0)}`,
          );
        if (ranked.length) source("markets");
        else
          warn(
            "No fresh comparable market observations are available.",
            "مشاهدات تازه و قابل‌مقایسهٔ بازار در دسترس نیست.",
          );
      }
      warn(
        "This is a 24h change ranking within the available market sample, not the best investment or a prediction. Survivorship and network coverage are limited.",
        "این رتبه‌بندی تغییر ۲۴ ساعته در نمونهٔ بازار موجود است، نه بهترین سرمایه‌گذاری یا پیش‌بینی. پوشش شبکه و سوگیری بازماندگان محدودیت دارند.",
      );
    }
  }
  return report;
}
export function poolScenarioReport(report, pool, values, locale = "en") {
  const fa = locale.startsWith("fa"),
    at = guidedTimestamp(report.observedAt),
    fresh =
      at != null &&
      Date.now() - at <= 2 * 3600000 &&
      at <= Date.now() + 60000 &&
      guidedTemporalState(pool, 2 * 3600000) !== "unavailable",
    r = fresh ? yieldScenario(values.amount, pool.apy, values.days) : null;
  const next = {
    ...report,
    presentation: null,
    ai: null,
    engineFindings: [],
    selectedPool: pool.id,
    warnings: [
      ...(report.warnings || []),
      ...(!fresh
        ? [
            fa
              ? "دادهٔ این استخر قدیمی است یا زمان منبع آن مشخص نیست؛ پیش از سناریوی نرخ، فهرست استخرها را تازه کن."
              : "Pool evidence is stale or its source time is unknown; refresh pools before modeling a rate scenario.",
          ]
        : []),
    ],
    // The form asks for token quantity, not a USD budget. No implicit $1 peg.
    inputUnit: report.inputUnit || null,
    poolDetail: pool,
    metrics: [
      {
        label: fa ? "استخر" : "Pool",
        value: `${pool.project} · ${pool.symbol}`,
      },
      { label: "APY", value: `${number(pool.apy)}%` },
      { label: "TVL (USD)", value: number(pool.tvlUsd) },
      ...(r
        ? [
            {
              label: fa
                ? "تغییر فرضی مقدار ورودی با نرخ ثابت؛ نه ارزش دلاری"
                : "Constant-rate input-unit scenario gain; not USD",
              value: number(r.gain),
            },
          ]
        : []),
    ],
    charts: r
      ? [
          {
            label: fa
              ? "سناریوی نرخ ثابت؛ نه پیش‌بینی"
              : "Constant-rate scenario; not a forecast",
            scenario: true,
            points: [0, 0.25, 0.5, 0.75, 1].map((f) => ({
              t: Number(values.days) * f,
              p:
                Number(values.amount) *
                Math.pow(1 + pool.apy / 100, (Number(values.days) * f) / 365),
            })),
          },
        ]
      : [],
    followups: [
      ...(report.followups || []),
      fa
        ? `تحلیل کامل استخر ${pool.id} در ${pool.chain} از پروتکل ${pool.project} را بده؛ APY پایه و پاداش، ریسک قرارداد، توکن‌های لازم، برداشت، هزینه‌ها و سناریوی افت قیمت را با دادهٔ تازه یا اعلام نبود آن بررسی کن.`
        : `Give a full analysis of pool ${pool.id} on ${pool.chain}, protocol ${pool.project}: base/reward APY, contract risk, token requirements, withdrawal, costs and price-shock scenarios with fresh evidence or explicit gaps.`,
    ],
    lines: [
      ...(report.lines || []),
      fa
        ? `سهم پایه: ${number(pool.apyBase)}٪؛ پاداش: ${number(pool.apyReward)}٪. نیاز توکنی: ${pool.symbol}. امکان واریز/برداشت و دارایی موردنیاز باید در مسیر پروتکل بررسی شود.`
        : `Base: ${number(pool.apyBase)}%; rewards: ${number(pool.apyReward)}%. Token exposure: ${pool.symbol}. Deposit/withdraw support and required assets must be checked at the protocol route.`,
    ],
  };
  next.presentation = buildGuidedReportModel(
    { category: "farm", action: "deposit", values },
    next,
    {
      locale,
      data: {
        ...pool,
        source: "yields; input units are not USD",
        at: report.observedAt ?? null,
      },
    },
  );
  return next;
}
