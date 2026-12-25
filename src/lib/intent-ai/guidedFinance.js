import { brandSlug } from '../shopLinks.js';
import {
  guidedSurfaces,
  surfaceAliases,
  surfaceFor,
  surfaceSteps,
} from "./guidedSurfaces.js";
/* Read-only conversational planner. It never signs, approves or broadcasts. */
export const GUIDED_VERSION = 1;
export const guidedMenus = {
  ...Object.fromEntries(
    Object.entries(guidedSurfaces).map(([key, actions]) => [
      key,
      Object.keys(actions),
    ]),
  ),
  swap: ["explain", "swap"],
  bridge: ["explain", "bridge"],
  loan: ["borrow", "supply", "repay", "position"],
  farm: [
    "withdraw",
    "deposit",
    "bestPools",
    "findPool",
    "tokenNeeds",
    "yieldGoal",
    "opportunity",
  ],
  wallet: [
    "withdraw",
    "deposit",
    "address",
    "analysis",
    "intelligence",
    "goal",
    "counterfactual",
    "month",
    "whaleBehavior",
  ],
  whales: [
    "topWhale",
    "topWallet",
    "topTrades",
    "topCoin",
    "solanaCoin",
    "macro",
    "coinBehavior",
    "whaleBehavior",
    "losers",
    "hundred",
  ],
};
export function guidedNewsEntry(raw) {
  const s = String(raw || '').normalize('NFKC').replace(/[\u200c\u200f]/g, ' ').trim().toLowerCase().replace(/[؟?!.,،]+$/g, '');
  if (['اخبار', 'خبر', 'news'].includes(s)) return null;
  if (/^(?:اخبار|خبرهای|تازه ترین اخبار|آخرین اخبار|(?:latest |today.s |today )?(?:crypto |cryptocurrency )?news)\b/u.test(s) === false && !/^(?:اخبار|خبرهای|آخرین اخبار|تازه ترین اخبار)(?:\s|$)/u.test(s)) return null;
  const topic = s.replace(/^(?:اخبار|خبرهای|آخرین اخبار|تازه ترین اخبار|(?:latest |today.s |today )?(?:crypto |cryptocurrency )?news)\s*/u, '').replace(/\b(?:today|latest|crypto|cryptocurrency|news|the|of|on)\b/g, '').replace(/امروز|تازه|جدید|کریپتو|ارزهای دیجیتال|رمزارزها|رمز ارزها/g, '').trim();
  const action = !topic ? 'headlines' : /^(?:بیت ?کوین|bitcoin|btc)$/.test(topic) ? 'bitcoin' : /^(?:قانون گذاری|قانونگذاری|مقررات|policy|regulation)$/.test(topic) ? 'policy' : null;
  return action ? { category: 'news', action } : null;
}
export function guidedEntry(raw) {
  const news = guidedNewsEntry(raw);
  if (news) return news;
  const text = String(raw || "")
    .normalize("NFKC")
    .replace(/[\u200c\u200f]/g, " ")
    .trim()
    .toLowerCase()
    .replace(/[؟?!]+$/g, "")
    .trim();
  const aliases = {
    ...surfaceAliases,
    swap: ["swap", "سواپ", "تبدیل ارز"],
    bridge: ["bridge", "بریج", "پل", "پل بین شبکه ای"],
    loan: ["loan", "lending", "وام", "وام گرفتن", "وام دادن", "بازپرداخت"],
    farm: ["farm", "farming", "فارم", "ییلد"],
    wallet: ["wallet", "کیف پول"],
    whales: ["whales", "whale", "نهنگ", "نهنگ ها", "اسمارت مانی", "smart money", "smartmoney"],
  };
  for (const [category, words] of Object.entries(aliases))
    if (words.includes(text))
      return {
        category,
        action:
          { "وام گرفتن": "borrow", "وام دادن": "supply", بازپرداخت: "repay" }[
            text
          ] || null,
      };
  if (
    /^(?:سواپ|بریج) (?:میخواهم|می خواهم)(?: (?:بزنم|انجام بدم|انجام بدهم))?$/.test(
      text,
    )
  )
    return {
      category: text.startsWith("سواپ") ? "swap" : "bridge",
      action: text.startsWith("سواپ") ? "swap" : "bridge",
    };
  return null;
}
const decimalInput = (raw) =>
  String(raw ?? "")
    .trim()
    .replace(/[۰-۹٠-٩]/g, (d) =>
      String(
        "۰۱۲۳۴۵۶۷۸۹".includes(d)
          ? "۰۱۲۳۴۵۶۷۸۹".indexOf(d)
          : "٠١٢٣٤٥٦٧٨٩".indexOf(d),
      ),
    )
    .replace(/٫/g, ".");
export const numeric = (raw) => {
  const s = decimalInput(raw);
  if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
export function decimalQuantity(raw) {
  if (numeric(raw) == null) return null;
  const [whole, fraction = ""] = decimalInput(raw).split(".");
  const tail = fraction.replace(/0+$/, "");
  return `${whole.replace(/^0+(?=\d)/, "")}${tail ? `.${tail}` : ""}`;
}
export function guidedSteps(category, action) {
  if (guidedSurfaces[category]) return surfaceSteps({ category, action });
  if (action === "explain") return [];
  if (category === "swap") return ["chain", "from", "to", "amount"];
  if (category === "bridge")
    return ["chain", "toChain", "from", "to", "amount"];
  if (category === "loan")
    return action === "position"
      ? ["chain", "from"]
      : action === "borrow"
        ? ["chain", "from", "amount", "collateral", "collateralAmount", "days"]
        : ["chain", "from", "amount", "days"];
  if (category === "farm")
    return [
      "chain",
      "from",
      "amount",
      "days",
      ...(action === "yieldGoal" ? ["targetApy"] : []),
    ];
  if (category === "wallet")
    return ["withdraw", "deposit", "address"].includes(action)
      ? ["chain"]
      : action === "month"
        ? ["budget", "monthlyReturn"]
        : action === "goal"
          ? ["budget", "days", "targetApy"]
          : action === "counterfactual"
            ? ["budget", "days"]
            : ["chain", "address"];
  if (
    category === "whales" &&
    ["topCoin", "solanaCoin", "macro", "losers"].includes(action)
  )
    return [];
  if (category === "whales" && action === "hundred") return ["budget"];
  return ["chain", ...(action === "coinBehavior" ? ["from"] : [])];
}
export function createGuidedState(category, action = null) {
  if (!guidedMenus[category]) return null;
  return {
    version: GUIDED_VERSION,
    category,
    action,
    phase:
      action === "explain"
        ? "explain"
        : action
          ? guidedSteps(category, action).length
            ? "form"
            : "review"
          : "menu",
    step: 0,
    values: {},
    report: null,
  };
}
export function validateGuidedField(field, value, { state, catalog }) {
  const v = String(value ?? "").trim(),
    values = state.values || {};
  if (["chain", "toChain"].includes(field)) {
    const list = catalog?.chains || [];
    return (
      list.some((c) => String(c.id) === v) &&
      (field !== "toChain" || v !== String(values.chain))
    );
  }
  if (["from", "to", "collateral"].includes(field)) {
    if (['stocks', 'futures', 'shop'].includes(state.category) && !v.startsWith(`${state.action}:`)) return false;
    const list =
      field === "to" && state.category === "bridge"
        ? catalog?.destinationTokens
        : catalog?.tokens;
    if (!list?.some((t) => String(t.key) === v)) return false;
    if (field === "to" && state.category === "swap" && v === values.from)
      return false;
    return true;
  }
  if (field === "address")
    return (
      v === "connected" ||
      /^0x[a-fA-F0-9]{40}$/.test(v) ||
      /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v)
    );
  if (field === 'country') return /^[A-Z]{2}$/.test(v) && !!catalog?.countries?.some(r => r.id === v);
  const n = numeric(v);
  if (n == null) return false;
  if (
    ["amount", "collateralAmount"].includes(field) &&
    ["swap", "bridge", "loan"].includes(state.category)
  ) {
    const key = field === "collateralAmount" ? values.collateral : values.from;
    const token = catalog?.tokens?.find((t) => t.key === key);
    const precision = decimalQuantity(v)?.split(".")[1]?.length || 0;
    if (Number.isInteger(token?.decimals) && precision > token.decimals)
      return false;
  }

  if (field === 'leverage') {
    const market = catalog?.tokens?.find(t => t.key === values.from);
    return n >= 1 && n <= Math.min(market?.maxLeverage || 100, 100);
  }
  if (field === "monthlyReturn") return n <= 100;
  if (field === "days") return n > 0 && n <= 3650;
  if (field === "targetApy") return n > 0 && n <= 1000;
  return n > 0 && n <= 1e12;
}
export function answerGuided(state, value, catalog) {
  const steps = guidedSteps(state.category, state.action),
    field = steps[state.step];
  if (
    state.phase !== "form" ||
    !field ||
    !validateGuidedField(field, value, { state, catalog })
  )
    return null;
  const values = {
    ...state.values,
    [field]: [
      "amount",
      "collateralAmount",
      "budget",
      "leverage",
      "days",
      "targetApy",
      "monthlyReturn",
    ].includes(field)
      ? decimalQuantity(value)
      : String(value),
  };
  const step = state.step + 1;
  return {
    ...state,
    values,
    step,
    phase: step >= steps.length ? "review" : "form",
    report: null,
  };
}
export function handoffRoute(state, catalog) {
  const surface = surfaceFor(state);
  if (surface && ["analysis", "review"].includes(state.phase)) {
    if (
      !catalog ||
      guidedSteps(state.category, state.action).some(
        (field) =>
          !validateGuidedField(field, state.values?.[field], {
            state,
            catalog,
          }),
      )
    )
      return null;
    let [path, query = ""] = surface.route.split("?");
    const params = new URLSearchParams(query);
    if (["contract", "tokenSecurity", "approvals"].includes(surface.reader))
      params.set("chain", state.values.chain);
    if (["contract", "tokenSecurity"].includes(surface.reader)) {
      const token = catalog.tokens?.find((t) => t.key === state.values.from);
      if (!token?.address) return null;
      params.set("addr", token.address);
    }
    if (state.category === 'futures' && !['positions', 'spot'].includes(state.action) && state.values.from) {
      const token = catalog.tokens?.find(t => t.key === state.values.from);
      if (!token) return null;
      path = token.provider === 'ostium' ? '/ostium' : '/perp';
      params.delete('ptab');
      if (token.provider === 'ostium') params.delete('tab');
      else params.set('tab', token.provider === 'dydx' ? 'dydx' : 'onchain');
      params.set('market', token.instrumentId); params.set('provider', token.provider);
      if (['long', 'short'].includes(state.action)) params.set('side', state.action);
    }
    if (state.category === 'shop' && state.values.country) {
      params.set('c', state.values.country);
      const token = catalog.tokens?.find(t => t.key === state.values.from);
      if (token?.family) params.set('b', brandSlug(token.family));
    }
    return `${path}${params.size ? "?" + params.toString() : ""}`;
  }
  if (
    !catalog ||
    guidedSteps(state.category, state.action).some(
      (field) =>
        !validateGuidedField(field, state.values?.[field], { state, catalog }),
    )
  )
    return null;
  const v = state.values || {},
    token = (catalog?.tokens || []).find((t) => t.key === v.from),
    to = (
      state.category === "bridge"
        ? catalog?.destinationTokens
        : catalog?.tokens || []
    )?.find((t) => t.key === v.to);
  const p = new URLSearchParams();
  if (state.category === "swap" && token && to && token.key !== to.key) {
    p.set("chain", v.chain);
    p.set("from", token.symbol);
    p.set("to", to.symbol);
    p.set("amount", v.amount);
    if (v.chain === "solana") {
      p.set("fromMint", token.mint);
      p.set("toMint", to.mint);
    } else {
      if (token.address) p.set("fromAddress", token.address);
      if (to.address) p.set("toAddress", to.address);
    }
    return `/swap?${p}`;
  }
  if (state.category === "bridge" && token && to && v.chain !== v.toChain) {
    p.set("fromChain", v.chain);
    p.set("toChain", v.toChain);
    p.set("token", token.symbol);
    p.set("toToken", to.symbol);
    p.set("amount", v.amount);
    return `/bridge?${p}`;
  }
  if (state.category === "loan") {
    p.set("chain", v.chain);
    p.set(
      "tab",
      state.action === "borrow"
        ? "borrow"
        : ["position", "repay"].includes(state.action)
          ? "positions"
          : "supply",
    );
    if (token) p.set("asset", token.symbol);
    if (v.amount) p.set("amount", v.amount);
    if (v.collateralAmount) p.set("collateral", v.collateralAmount);
    const collateral = catalog?.tokens?.find((t) => t.key === v.collateral);
    if (collateral) p.set("collateralAsset", collateral.symbol);
    // Repayment requires choosing a verified existing debt on the positions tab.
    return `/loan?${p}`;
  }
  if (state.category === "farm" && state.report?.selectedPool) {
    p.set("pool", state.report.selectedPool);
    p.set("amount", v.amount);
    return `/farm?${p}`;
  }
  if (state.category === "wallet")
    return `/wallet${state.action === "withdraw" ? "?tab=send" : ""}`;
  return null;
}
export function yieldScenario(principal, apy, days) {
  const p = numeric(principal),
    r = Number(apy),
    d = numeric(days);
  if (
    p == null ||
    apy == null ||
    String(apy).trim() === "" ||
    !Number.isFinite(r) ||
    r <= -100 ||
    d == null ||
    d > 3650
  )
    return null;
  const gain = p * (Math.pow(1 + r / 100, d / 365) - 1);
  return Number.isFinite(gain)
    ? { principal: p, gain, total: p + gain, days: d, apy: r }
    : null;
}
export function stressHealth(account, dropPct, extraDebt = 0) {
  if (
    !account?.ok ||
    account.unknown ||
    ![
      account.totalCollateralUsd,
      account.totalDebtUsd,
      account.liquidationThresholdPct,
      dropPct,
      extraDebt,
    ].every(Number.isFinite)
  )
    return null;
  if (
    account.totalCollateralUsd < 0 ||
    account.totalDebtUsd < 0 ||
    account.liquidationThresholdPct < 0 ||
    account.liquidationThresholdPct > 100 ||
    dropPct < 0 ||
    dropPct > 100 ||
    extraDebt < 0
  )
    return null;
  const debt = account.totalDebtUsd + extraDebt;
  if (debt <= 0) return null;
  return (
    (account.totalCollateralUsd *
      (1 - dropPct / 100) *
      (account.liquidationThresholdPct / 100)) /
    debt
  );
}
export function rankPools(pools, { chainName, symbol, targetApy } = {}) {
  return (pools || [])
    .filter(
      (p) =>
        p &&
        !p.offline &&
        !p.stale &&
        p.ok !== false &&
        !/stale|offline|unavailable/i.test(
          String(
            p.dataStatus ||
              p.dataProvenance ||
              p.freshness?.status ||
              p.freshness ||
              "",
          ),
        ) &&
        Number.isFinite(p.apy) &&
        p.apy >= 0 &&
        Number.isFinite(p.tvlUsd) &&
        p.tvlUsd > 0 &&
        (!chainName ||
          String(p.chain).toLowerCase() === chainName.toLowerCase()) &&
        (!symbol ||
          String(p.symbol)
            .toUpperCase()
            .split(/[-/ +]/)
            .includes(symbol.toUpperCase())) &&
        (!targetApy || p.apy >= Number(targetApy)),
    )
    .map((p) => ({
      ...p,
      researchScore:
        Math.log10(Math.max(1, p.tvlUsd)) * 10 +
        Math.min(p.apy, 20) -
        (p.ilRisk === "yes" || p.ilRisk === true ? 15 : 0) -
        (p.apy > 100 ? 25 : 0),
    }))
    .sort((a, b) => b.researchScore - a.researchScore)
    .slice(0, 5);
}

/** Bind short answers only. Unrelated prose must remain a new conversation. */
export function guidedReplyValue(state, raw, catalog) {
  if (state?.phase !== "form" || !catalog) return null;
  const field = guidedSteps(state.category, state.action)[state.step];
  const normalize = (s) =>
    String(s || "")
      .normalize("NFKC")
      .replace(/[\u200c\u200f]/g, " ")
      .trim()
      .toLowerCase();
  const text = normalize(raw);
  if (text.length > 100) return null;
  if (["chain", "toChain"].includes(field)) {
    const aliases = {
      ...surfaceAliases,
      اتریوم: "1",
      اربیتروم: "42161",
      آربیتروم: "42161",
      بیس: "8453",
      پالیگان: "137",
      "بی ان بی": "56",
      بایننس: "56",
      سولانا: state.category === "loan" ? "900001" : "solana",
      bsc: "56",
      bnb: "56",
      solana: state.category === "loan" ? "900001" : "solana",
    };
    const option = catalog.chains?.find(
      (c) =>
        String(c.id) === aliases[text] ||
        String(c.id) === text ||
        normalize(c.name) === text ||
        normalize(c.name).split(" · ")[0] === text,
    );
    return option &&
      validateGuidedField(field, String(option.id), { state, catalog })
      ? String(option.id)
      : null;
  }
  if (["from", "to", "collateral"].includes(field)) {
    const rows =
      field === "to" && state.category === "bridge"
        ? catalog.destinationTokens
        : catalog.tokens;
    const options = (rows || []).filter(
      (t) =>
        normalize(t.symbol) === text ||
        normalize(t.name) === text ||
        String(t.key) === String(raw).trim(),
    );
    return options.length === 1 &&
      validateGuidedField(field, options[0].key, { state, catalog })
      ? options[0].key
      : null;
  }
  if (
    field === "address" &&
    ["connected", "متصل", "کیف پول متصل"].includes(text)
  )
    return "connected";
  return validateGuidedField(field, raw, { state, catalog })
    ? String(raw).trim()
    : null;
}

/** Compact factual context for later chat turns; UI renders the card, not this ledger. */
export function guidedContextText(state) {
  const values = Object.entries(state.values || {})
    .map(([key, value]) => `${key}: ${String(value).slice(0, 100)}`)
    .join("; ");
  const measured = (state.report?.metrics || [])
    .slice(0, 12)
    .map((r) => `${r.label}: ${r.value}`)
    .join("; ");
  const limits = (state.report?.warnings || []).slice(0, 3).join(" ");
  return `Read-only ${state.category}/${state.action || "menu"} (${state.phase}). Inputs: ${values}. Observations: ${measured || "not read yet"}. Limits: ${limits || "not an execution or profit promise"}`.slice(
    0,
    3500,
  );
}

export function withGuidedLabels(state, catalog) {
  const labels = {};
  for (const [field, value] of Object.entries(state.values || {})) {
    if (["chain", "toChain"].includes(field))
      labels[field] =
        catalog?.chains?.find((c) => String(c.id) === value)?.name ||
        state.labels?.[field] ||
        value;
    else if (["from", "to", "collateral"].includes(field))
      labels[field] =
        (field === "to" && state.category === "bridge"
          ? catalog?.destinationTokens
          : catalog?.tokens
        )?.find((t) => t.key === value)?.symbol ||
        state.labels?.[field] ||
        value;
  }
  return { ...state, labels };
}
