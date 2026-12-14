/* Deliberately bounded grammar. Unsupported natural-language assumptions are
 * exposed, never guessed. Percent values are not executable quantities. */
import { finite } from "./financialReview.js";
const aliases = {
  ETH: "ETH",
  ethereum: "ETH",
  اتریوم: "ETH",
  BTC: "BTC",
  bitcoin: "BTC",
  بیتکوین: "BTC",
  "بیت کوین": "BTC",
  SOL: "SOL",
  solana: "SOL",
  سولانا: "SOL",
  USDC: "USDC",
  USDT: "USDT",
};
const aliasPattern = Object.keys(aliases)
  .sort((a, b) => b.length - a.length)
  .join("|");
const sym = (v) =>
  aliases[
    Object.keys(aliases).find(
      (a) => a.toLowerCase() === String(v).toLowerCase(),
    )
  ] || String(v).toUpperCase();
const numberWords = {
  ده: "10",
  بیست: "20",
  سی: "30",
  چهل: "40",
  پنجاه: "50",
  پنج: "5",
  یک: "1",
  دو: "2",
  سه: "3",
  چهار: "4",
};
const normalize = (s) =>
  String(s)
    .replace(
      /(^|\s)(ده|بیست|سی|چهل|پنجاه|پنج|یک|دو|سه|چهار)\s+درصد/g,
      (_, prefix, word) => `${prefix}${numberWords[word]} درصد`,
    )
    .normalize("NFKC")
    .replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
    .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/[\u200c\u200f]/g, " ")
    .replace(/٪/g, "%")
    .replace(/٫/g, ".");
function resolve(symbol, rows, { group = false } = {}) {
  const matches = rows.filter((r) => r.symbol.toUpperCase() === symbol);
  if (!matches.length) return { keys: [], reason: "ASSET_NOT_OBSERVED" };
  if (
    matches.length > 1 &&
    (!group ||
      !matches[0].coingeckoId ||
      matches.some((r) => r.coingeckoId !== matches[0].coingeckoId))
  )
    return { keys: [], reason: "AMBIGUOUS_ASSET_IDENTITY" };
  return { keys: matches.map((r) => r.key) };
}
export function parseFinancialReviewAssumptions(
  text = "",
  portfolio = { rows: [] },
) {
  const s = normalize(text),
    rows = portfolio.rows || [],
    warnings = [],
    shocks = {},
    recognized = [];
  const pattern = new RegExp(
    `(${aliasPattern})\\s*(?:اگر\\s*)?([+-]?\\d+(?:\\.\\d+)?)\\s*(?:%|درصد)\\s*(افت|ریزش|کاهش|رشد|افزایش|صعود|drop|fall|rise|gain|down|up)`,
    "gi",
  );
  let match;
  while ((match = pattern.exec(s))) {
    const symbol = sym(match[1]),
      resolved = resolve(symbol, rows, { group: true });
    if (!resolved.keys.length) {
      warnings.push(`${resolved.reason}:${symbol}`);
      continue;
    }
    const n = finite(match[2]),
      pct = /افت|ریزش|کاهش|drop|fall|down/i.test(match[3])
        ? -Math.abs(n)
        : Math.abs(n);
    if (pct < -100 || pct > 10000) {
      warnings.push("INVALID_SHOCK");
      continue;
    }
    for (const key of resolved.keys) shocks[key] = pct;
    recognized.push({ symbol, pct });
  }
  const broad = s.match(
    /(?:همه دارایی ها|کل سبد|کل پرتفوی|all assets|whole portfolio)\s*([+-]?\d+(?:\.\d+)?)\s*(?:%|درصد)\s*(افت|ریزش|کاهش|رشد|افزایش|drop|fall|rise|gain|down|up)/i,
  );
  let allPct = null;
  if (broad) {
    const v = Number(broad[1]);
    allPct = /افت|ریزش|کاهش|drop|fall|down/i.test(broad[2])
      ? -Math.abs(v)
      : Math.abs(v);
    if (allPct < -100 || allPct > 10000) {
      warnings.push("INVALID_SHOCK");
      allPct = null;
    }
  }
  const transfer = s.match(
    new RegExp(
      `(?:انتقال|transfer)\\s*(\\d+(?:\\.\\d+)?)\\s*(?:%|درصد)\\s*(?:از|of|from)\\s*(${aliasPattern})\\s*(?:به|to)\\s*(${aliasPattern})`,
      "i",
    ),
  );
  let transferSpec = null;
  if (transfer) {
    const from = resolve(sym(transfer[2]), rows),
      to = resolve(sym(transfer[3]), rows),
      pct = Number(transfer[1]);
    if (
      from.keys.length === 1 &&
      to.keys.length === 1 &&
      from.keys[0] !== to.keys[0] &&
      pct > 0 &&
      pct <= 100
    )
      transferSpec = { fromKey: from.keys[0], toKey: to.keys[0], pct };
    else warnings.push("TRANSFER_NEEDS_UNAMBIGUOUS_ASSETS_AND_PERCENT");
  }
  const targetPattern = new RegExp(
      `(${aliasPattern})\\s*(\\d+(?:\\.\\d+)?)\\s*(?:%|درصد)`,
      "gi",
    ),
    targets = {};
  const targetHeader =
    /وزن هدف|تخصیص هدف|target weights|rebalance to|بالانس به/i.exec(s);
  const targetText = targetHeader
    ? s
        .slice(targetHeader.index + targetHeader[0].length)
        .split(/[؛;!?]|و اگر|what if/i)[0]
    : "";
  if (targetHeader)
    while ((match = targetPattern.exec(targetText))) {
      const r = resolve(sym(match[1]), rows);
      if (r.keys.length === 1) targets[r.keys[0]] = Number(match[2]);
      else warnings.push(`TARGET_ASSET_AMBIGUOUS:${sym(match[1])}`);
    }
  if (
    /اگر|what if|what.if|شبیه|سناریو/i.test(s) &&
    !recognized.length &&
    allPct == null &&
    !transferSpec
  )
    warnings.push("SCENARIO_NOT_PARSED_USE_EXPLICIT_CONTROLS");
  return {
    shocks,
    allPct,
    recognized,
    transferSpec,
    targets,
    warnings: [...new Set(warnings)],
    hasShock: recognized.length > 0 || allPct != null,
    grammar:
      "asset + percent + rise/drop; transfer percent of source to target; target weights asset percent",
  };
}
