import { guidedSourceState, guidedTemporalState } from "./guidedReadQuality.js";
import { enrichGuidedInstrumentHistory } from "./guidedInstrumentHistory.js";
import { buildGuidedReportModel } from "./guidedReportModel.js";
import { apiBase } from "../apiBase.js";
import { surfaceFor } from "./guidedSurfaces.js";
import { boundedRead } from "./guidedFinanceData.js";
import { guidedToken } from "./guidedFinanceCatalog.js";

const list = (v) => (Array.isArray(v) ? v : []);
// Never stringify an arbitrary server response into the UI or into an AI prompt.
const visibleKey =
  /^(name|title|symbol|ticker|status|verdict|detail|state|source|provider|providerName|configured|localWatchCount|keeperRecordCount|perpRecordCount|handoffCount|unknownStateCount|sandbox|providerStatus|verdict|code|severity|risk|riskLevel|riskScore|value|score|points|xp|balance|level|price|priceUsd|usdPrice|oraclePrice|markPrice|fundingRate|nextFundingRate|fundingIntervalHours|openInterest|liquidityUsd|tvlUsd|apy|chain|chainId|description|reason|label|message|enabled|available|supported|count|total|progress|target|done|coverage|premium|exclusions|freshness|updatedAt|dataStatus|canQuote|canPurchase|answer|body|text|summary|headline|impact|mcap|volume|mcapChange|btcDominance)$/i;
export function evidenceRows(payload, prefix = "", depth = 0) {
  if (depth > 3 || payload == null) return [];
  if (Array.isArray(payload))
    return payload
      .slice(0, 6)
      .flatMap((r, i) => evidenceRows(r, `${prefix}${i + 1}. `, depth + 1));
  if (typeof payload !== "object") return [];
  const rows = [];
  for (const [key, value] of Object.entries(payload)) {
    if (rows.length >= 28) break;
    if (
      value != null &&
      visibleKey.test(key) &&
      ["string", "number", "boolean"].includes(typeof value)
    ) {
      if (typeof value === "number" && !Number.isFinite(value)) continue;
      rows.push({
        label: `${prefix}${key}`,
        value: String(value).slice(0, 500),
      });
    } else if (
      value &&
      typeof value === "object" &&
      !/secret|privateKey|apiKey|accessToken|refreshToken|signature|credential|raw|request|headers/i.test(
        key,
      )
    ) {
      rows.push(...evidenceRows(value, `${prefix}${key} · `, depth + 1));
    }
  }
  return rows.slice(0, 32);
}
export const sourceState = guidedSourceState;
export async function readGuidedSurface(
  state,
  catalog,
  { locale = "en", wallet = null, solanaAddress = null, loaders = {} } = {},
) {
  if (state.category === 'stocks' && state.values?.from) return (await import('./guidedStockResearch.js')).readGuidedStockResearch(state, catalog, { locale, wallet, solanaAddress, loaders });
  if (state.category === 'futures' && String(state.values?.from || '').startsWith(`${state.action}:`)) return (await import('./guidedFuturesResearch.js')).readGuidedFuturesResearch(state, catalog, { locale, wallet, solanaAddress, loaders });
  if (['news', 'shop'].includes(state.category)) return (await import('./guidedDomainResearch.js')).readGuidedDomainResearch(state, catalog, { locale, loaders });
  const spec = surfaceFor(state),
    fa = locale.startsWith("fa");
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
  };
  if (!spec) return report;
  const read = async (name, fn, kind = "observed") => {
    const started = Date.now();
    try {
      const value = await boundedRead(loaders[name] || fn, 20000);
      let status =
        kind === "observed" ? guidedTemporalState(value) : sourceState(value);
      const primary = value?.data ?? value;
      if (
        status === "observed" &&
        ["futures", "perpMarkets", "dydx", "derivatives"].includes(name) &&
        Array.isArray(primary?.markets) &&
        !primary.markets.length
      )
        status = "partial";
      if (
        status === "observed" &&
        name === "signals" &&
        primary?.breadth?.total === 0
      )
        status = "unavailable";
      report.reads.push({
        name,
        status: status === "observed" ? kind : status,
        durationMs: Date.now() - started,
      });
      if (status === "unavailable") return null;
      if (status === "partial")
        report.warnings.push(
          fa
            ? "منبع پاسخ داد اما پوشش داده ناقص است؛ نبود رکورد به معنی نبود ریسک یا موجودی نیست."
            : "Source responded with partial coverage; missing records do not prove zero risk or balances.",
        );
      report.sources.push(`${name} · ${kind}`);
      return value;
    } catch (error) {
      report.reads.push({
        name,
        status: "unavailable",
        code: String(error?.code || error?.message || "READ_FAILED").slice(
          0,
          70,
        ),
        durationMs: Date.now() - started,
      });
      return null;
    }
  };
  const token = guidedToken(state, catalog),
    v = state.values;
  const evmAddress = /^0x[a-fA-F0-9]{40}$/.test(wallet?.address || "")
    ? wallet.address
    : null;
  const needWallet = () =>
    report.warnings.push(
      fa
        ? "برای اطلاعات شخصی باید کیف پول شبکهٔ درست متصل باشد؛ موجودی یا پوشش حدس زده نمی‌شود."
        : "Connect the matching wallet for personal data; balances and coverage are not inferred.",
    );
  const needsAccount = [
    "approvals",
    "insuranceCoverage",
    "insuranceClaims",
    "futuresPositions",
  ].includes(spec.reader);
  let data = null;
  if (
    needsAccount &&
    !(spec.reader === "futuresPositions" ? solanaAddress : evmAddress)
  ) {
    needWallet();
    report.reads.push({
      name: spec.reader,
      status: "not-consulted",
      code: "MATCHING_WALLET_REQUIRED",
    });
  } else
    data = await read(
      spec.reader,
      async () => {
        switch (spec.reader) {
          case "securityOverview":
            return (await import("../intelApi.js")).securityApi.overview();
          case "securityAlerts":
            return (await import("../intelApi.js")).securityApi.alerts(
              evmAddress ? { wallet: evmAddress } : {},
            );
          case "securityActivity":
            return (await import("../intelApi.js")).securityApi.activity();
          case "protocols":
            return (await import("../intelApi.js")).exploreApi.protocols();
          case "approvals":
            if (!Number.isInteger(Number(v.chain)) || Number(v.chain) <= 0)
              throw new Error("MATCHING_CHAIN_REQUIRED");
            return (await import("../intelApi.js")).securityApi.approvals(
              evmAddress,
              { chain: Number(v.chain) },
            );
          case "contract":
          case "tokenSecurity": {
            if (!token?.address || token.native || v.chain === "solana")
              throw new Error("CONTRACT_CHECK_NOT_SUPPORTED");
            const { securityApi } = await import("../intelApi.js");
            return securityApi[
              spec.reader === "contract" ? "contract" : "token"
            ](token.address, { chain: Number(v.chain) });
          }
          case "insuranceCapabilities":
            return (
              await import("../insuranceClient.js")
            ).insuranceApi.capabilities();
          case "insuranceProducts":
            return (
              await import("../insuranceClient.js")
            ).insuranceApi.productsReport();
          case "insuranceProviders":
            return (
              await import("../insuranceClient.js")
            ).insuranceApi.providersReport();
          case "insuranceCoverage":
            return (
              await import("../insuranceClient.js")
            ).insuranceApi.coverageReport(evmAddress);
          case "insuranceClaims":
            return (
              await import("../insuranceClient.js")
            ).insuranceApi.claimsReport(evmAddress);
          case "rewards":
            return (await import("../rewards/rewardsApi.js")).rewardsSummary();
          case "missions":
            return (await import("../rewards/rewardsApi.js")).rewardsMissions();
          case "referral":
            return (await import("../rewards/rewardsApi.js")).rewardsReferral();
          case "providerHealth":
            return (
              await import("../aiGatewayClient.js")
            ).fetchAiGatewayHealth();
          case "tools":
            return (await import("../aiGatewayClient.js")).fetchAiTools();
          case "capabilities":
            return {
              capabilities: (
                await import("./os/appCapabilities.js")
              ).APP_CAPABILITIES.map((c) => ({
                name: c.name,
                description: c.description,
              })),
            };
          case "automaticOrders":
            return (
              await import("./guidedAutomaticOrders.js")
            ).readAutomaticOrdersReport({ locale, wallet, solanaAddress });
          case "signals":
            return (await import("../signalApi.js")).getSignalPulse();
          case "solanaRadar":
            return (await import("../signalApi.js")).getSolanaRadar(6);
          case "markets":
            return {
              markets: (
                await (await import("../api.js")).getMarkets({ perPage: 40 })
              ).filter((r) => r.dataProvenance === "live" && !r.offline),
            };
          case "perpMarkets": {
            const { getFuturesMarkets } = await import("../futuresClient.js");
            const answers = await Promise.all(
              ["drift", "ostium"].map((id) => getFuturesMarkets(id)),
            );
            return {
              dataStatus: answers.every((r) => sourceState(r) === "observed")
                ? "live"
                : "partial",
              venues: answers.filter((r) => sourceState(r) !== "unavailable"),
            };
          }
          case "futures":
            return (await import("../futuresClient.js")).getFuturesMarkets(
              "drift",
            );
          case "futuresPositions":
            return (await import("../futuresClient.js")).getFuturesPositions(
              solanaAddress,
              "drift",
            );
          case "dydx":
          case "derivatives":
            return (await import("../dydx.js")).getDydxMarkets();
          case "horizon":
            return (await import("../ostium.js")).getOstiumMarkets();
          case "equityGold": {
            const data = await (
              await import("../solanaAssetsClient.js")
            ).getSolanaAssets();
            return solanaListedEvidence(data, "commodities");
          }
          case "equities": {
            const data = await (
              await import("../solanaAssetsClient.js")
            ).getSolanaAssets();
            return solanaListedEvidence(data, "equities");
          }
          case "robinhood": {
            const { loadStockTokenUniverse } = await import(
              "../stockTokens.js"
            );
            const tokens = await loadStockTokenUniverse({ chainId: 4663 });
            const { loadStockTokenPrices } = await import("../stockPrices.js");
            const prices = await loadStockTokenPrices(
              list(tokens).slice(0, 6),
              { chainId: 4663 },
            );
            return {
              tokens: list(tokens)
                .slice(0, 6)
                .map((t) => ({
                  name: t.name,
                  symbol: t.symbol,
                  price: prices[String(t.address).toLowerCase()]?.price ?? null,
                  change24h:
                    prices[String(t.address).toLowerCase()]?.change24h ?? null,
                  quoteSource:
                    prices[String(t.address).toLowerCase()]?.source ?? null,
                  quoteAt: prices[String(t.address).toLowerCase()]?.at ?? null,
                  address: t.address,
                  chainId: 4663,
                })),
            };
          }
          case "rwa":
            return {
              catalog: await (
                await import("../rwaTokens.js")
              ).fetchRwaMarketplace(),
            };
          case "rwaTokens":
            return {
              markets: (
                await (
                  await import("../api.js")
                ).getCategory("rwa", { perPage: 20, strict: true })
              ).filter((r) => r.dataProvenance === "live" && !r.offline),
            };
          case "global": {
            const request = async (path) => {
              const ctrl = new AbortController(),
                timer = setTimeout(() => ctrl.abort(), 15000);
              try {
                const res = await fetch(
                  `${apiBase()}/ai/global/${path}?lang=${fa ? "fa" : "en"}${path === "cross-asset" ? "&commentary=0" : ""}`,
                  {
                    signal: ctrl.signal,
                    headers: { accept: "application/json" },
                  },
                );
                if (!res.ok) throw Error(`HTTP_${res.status}`);
                const result = await res.json();
                if (result?.ok === false)
                  throw Error("GLOBAL_READ_UNAVAILABLE");
                return result;
              } finally {
                clearTimeout(timer);
              }
            };
            // Same two read-only endpoints as the world console. A failed desk
            // cannot hide a successful one or be silently counted as healthy.
            const paths = ["intelligence", "cross-asset"];
            const results = await Promise.allSettled(paths.map(request));
            for (let i = 0; i < results.length; i++)
              report.reads.push({
                name: `global-${paths[i]}`,
                status:
                  results[i].status === "fulfilled"
                    ? "observed"
                    : "unavailable",
                ...(results[i].status === "rejected"
                  ? { code: "GLOBAL_DESK_UNAVAILABLE" }
                  : {}),
              });
            if (results.every((r) => r.status === "rejected"))
              throw Error("GLOBAL_DESKS_UNAVAILABLE");
            return Object.assign(
              {},
              ...results
                .filter((r) => r.status === "fulfilled")
                .map((r) => r.value),
            );
          }
          case "docs":
          case "videos": {
            const content = fa
              ? (await import("../../i18n/locales/fa.json")).default
              : (await import("../../i18n/locales/en.json")).default;
            const items =
              spec.reader === "docs" ? content.docs : content.aparat.courses;
            return {
              items: Object.values(items)
                .filter((r) => r && typeof r === "object" && r.title)
                .map((r) => ({
                  title: r.title,
                  description: r.sub || r.desc,
                  body: Object.entries(r)
                    .filter(([k]) => /^step\d$/.test(k))
                    .map(([, text]) => text)
                    .join(" "),
                })),
            };
          }
          case "faq":
            return {
              items: (await import("../faqLocal.js"))
                .faqList(locale)
                .slice(0, 4)
                .map((q) => ({ title: q.id, answer: q.answer })),
            };
          case "lab": {
            const { useLabStore } = await import("../../store/useLabStore.js");
            const s = useLabStore.getState();
            const { guidedLabEvidence } = await import(
              "./guidedLabEvidence.js"
            );
            return guidedLabEvidence(s, state.action);
          }
          case "knowledge":
            return { topic: spec.subject };
          default:
            throw new Error("READER_NOT_REGISTERED");
        }
      },
      ["knowledge", "capabilities", "rwa", "faq", "docs", "videos"].includes(
        spec.reader,
      )
        ? "static"
        : ["lab", "automaticOrders"].includes(spec.reader)
          ? "local"
          : "observed",
    );
  if (spec.reader === "automaticOrders" && Array.isArray(data?.venueReads)) {
    report.reads.push(
      ...data.venueReads.map(({ name, status, code }) => ({
        name,
        status,
        ...(code ? { code } : {}),
      })),
    );
    // Diagnostics belong in the technical drawer, not the readable evidence tree.
    const { venueReads, ...readableData } = data;
    data = readableData;
  }
  if (['global', 'security', 'protection'].includes(state.category)) {
    const { buildDomainResearch } = await import('./guidedDomainResearch.js');
    report.domainResearch = buildDomainResearch(state, data, { locale });
  }
  await enrichGuidedInstrumentHistory(data, report, {
    reader: spec.reader,
    locale,
    loaders,
  });
  report.metrics = evidenceRows(data);
  if (
    !report.metrics.length &&
    !report.reads.some((r) => r.status === "not-consulted")
  )
    report.warnings.push(
      fa
        ? "منبع پاسخ قابل‌نمایشی نداد. وضعیت اتصال زیر را ببین و دوباره تلاش کن؛ دادهٔ نمایشی ساخته نمی‌شود."
        : "No displayable evidence returned. Check source diagnostics below and retry; no demo data is substituted.",
    );
  // Retrieval is the same stable corpus used by the internal product brain.
  const knowledge = await read(
    "verified-product-knowledge",
    async () => {
      const { searchKnowledge } = await import("./os/knowledgeCenter.js");
      return searchKnowledge(spec.subject, { locale, limit: 2 }).filter(
        (k) => k.status === "verified",
      );
    },
    "static",
  );
  for (const k of list(knowledge)) report.lines.push(`${k.title}: ${k.body}`);
  if (spec.reader === "knowledge")
    report.warnings.push(
      fa
        ? "این گزینه راهنمای ثابت محصول است؛ بررسی زندهٔ حساب یا اجرای قابلیت نیست."
        : "This option is static product guidance, not a live account check or executed capability.",
    );
  if (state.category === "lab")
    report.warnings.push(
      fa
        ? "اطلاعات آزمایشگاه آموزشی/محلی است؛ موجودی شبیه‌سازی‌شده پول واقعی و قیمت آفلاین قیمت زنده نیست."
        : "Lab data is local educational simulation; virtual balances are not money and offline prices are not live prices.",
    );
  if (["rwa", "robinhood"].includes(spec.reader))
    report.warnings.push(
      fa
        ? "فهرست دارایی ممکن است کاتالوگ ثابت باشد؛ وجود نام، اثبات قیمت زنده، نقدینگی یا امکان معامله نیست."
        : "Asset lists may be static catalogs; listing is not proof of a live price, liquidity or executable route.",
    );
  if (spec.reader === "automaticOrders" && data?.truncated === true)
    report.warnings.push(
      fa
        ? "حجم سوابق دستگاه بیش از سقف خواندن است؛ شمارش‌ها فقط نمونهٔ محدود را پوشش می‌دهند."
        : "Device records exceed the read limit; counts cover only a bounded sample.",
    );
  if (spec.reader === "automaticOrders")
    report.warnings.push(
      fa
        ? "گزارش از سوابق همین دستگاه و حداکثر نمونهٔ محدود ونوو برای کیف پول متصل استفاده می‌کند؛ نبودن در فهرست باز، اثبات پرشدن نیست. دفتر کامل اجرا، همگام‌سازی مانیتور و اعتبار سیگنال تأیید نشده‌اند. سفارش، امضا یا مجوز خودکار ایجاد نمی‌شود."
        : "Device records and at most a bounded owner-matched venue sample were read. Absence from an open list is not proof of a fill. Full execution accounting, monitor sync and signal validity are not verified. No order, signature or autonomous permission is created.",
    );
  if (
    state.category === "insurance" &&
    list(data?.data?.products).some((p) => p?.sandbox === true)
  )
    report.warnings.push(
      fa
        ? "این پاسخ شامل محصولات sandbox/آزمایشی است؛ فهرست‌شدن یا سلامت سرویس، بیمهٔ واقعی یا تعهد پرداخت خسارت را ثابت نمی‌کند."
        : "This response includes sandbox products. Listing or service health does not establish real insurance coverage or a payout commitment.",
    );
  if (state.category === "insurance")
    report.warnings.push(
      fa
        ? "پوشش، استثناها و پرداخت خسارت تابع شرایط واقعی ارائه‌دهنده است؛ این بررسی خرید یا فعال‌سازی بیمه نیست."
        : "Coverage, exclusions and claim settlement depend on provider terms; this read does not purchase or activate insurance.",
    );
  report.lines.unshift(
    fa
      ? `بررسی ${spec.fa} از منبع همان صفحه؛ مشاهدهٔ داده به معنی اجرای عملیات نیست.`
      : `${spec.en}: read from the page's own data adapter. Observing data is not execution.`,
  );
  report.followups.push(
    fa
      ? `داده‌ها و محدودیت‌های ${spec.fa} را عمیق‌تر بررسی کن؛ شواهد تازه را از دانش ثابت جدا کن.`
      : `Analyze ${spec.subject} in depth; separate fresh evidence from stable product knowledge.`,
  );
  report.presentation = buildGuidedReportModel(state, report, {
    locale,
    data,
    spec,
    catalog,
  });
  return report;
}

// Keep instrument identity, units and source timestamps. A quote read is not an
// audit of underlying reserves and must not turn an ETF share into an ounce.
export function solanaListedEvidence(data, bucket) {
  const eligible = list(data?.[bucket]).filter(
    (a) =>
      guidedTemporalState(a) !== "unavailable" &&
      Number.isFinite(Number(a.liquidity)) &&
      Number(a.liquidity) >= 25000,
  );
  return {
    at: data?.at ?? null,
    ...(data?.ok === false ? { ok: false } : {}),
    ...(data?.offline === true ? { offline: true } : {}),
    ...(data?.stale === true ? { stale: true } : {}),
    dataStatus:
      data?.dataStatus ??
      data?.dataProvenance ??
      (eligible.length ? null : "insufficient-evidence"),
    meta: {
      stale: data?.meta?.stale === true,
      freshness: data?.meta?.freshness ?? null,
    },
    [bucket]: eligible.map((a) => ({
      name: a.name,
      symbol: a.symbol,
      priceUsd: a.usdPrice ?? null,
      liquidityUsd: a.liquidity ?? null,
      change24h: a.change24h ?? null,
      unit: a.unit ?? null,
      kind: a.kind ?? null,
      assetKind: a.assetKind ?? null,
      mint: a.mint ?? null,
      referenceId: a.coingeckoId ?? null,
      chain: "Solana",
      ...(Object.hasOwn(a, "freezeAuthority")
        ? { freezeAuthority: a.freezeAuthority }
        : {}),
      quoteAt: a.quoteAt ?? a.updatedAt ?? null,
      source: "Jupiter Tokens v2 via FBT /solana/assets",
    })),
  };
}
