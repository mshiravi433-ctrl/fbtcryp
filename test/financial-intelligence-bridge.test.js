import { afterEach, expect, it, vi } from "vitest";
import {
  researchLanguage,
  languageMatches,
  publicCortexReadout,
  researchReply,
  runFinancialIntelligence,
} from "../src/lib/intent-ai/financialIntelligenceBridge.js";
import { classifyQuestionShape } from "../server/aiQuestionShape.js";
import { runFinancialReview } from "../src/lib/intent-ai/financialReviewRuntime.js";
const now = Date.now();
const markets = () =>
  Promise.resolve(
    Array.from({ length: 4 }, (_, i) => ({
      symbol: "PUB",
      price: 100 + i,
      change24h: i + 1,
      volume: 100000,
      mcap: 1e6,
      lastUpdated: now,
      dataProvenance: "live",
    })),
  );
const textFa =
  "این توضیح فقط درباره روش بررسی ریسک است و داده شخصی یا سود تضمینی ارائه نمی‌کند.";
const answer = () => ({
  ok: true,
  text: textFa,
  provider: "kilofree",
  degraded: false,
});
afterEach(() => vi.useRealTimers());
it("chooses Persian from the message even with English UI, and English from an English message", () => {
  expect(
    researchLanguage(
      "پرتفوی من را بررسی کن و ریسک و فرصت‌ها را توضیح بده",
      "en",
    ).lang,
  ).toBe("fa");
  expect(
    researchLanguage(
      "Please review my portfolio and explain the risks and opportunities.",
      "fa",
    ).lang,
  ).toBe("en");
  expect(researchLanguage("", "fa").lang).toBe("fa");
  expect(languageMatches(textFa, "fa")).toBe(true);
  expect(
    languageMatches(
      "This explanation describes uncertainty and risk limits only.",
      "fa",
    ),
  ).toBe(false);
});
it("does not equate internal fallback, verified knowledge or ok:true with an external model answer", () => {
  for (const provider of [
    "internal",
    "verified-knowledge",
    "gateway",
    "test-provider",
  ])
    expect(
      researchReply({ ...answer(), provider }, { lang: "fa" }).external,
    ).toBe(false);
  expect(
    researchReply({ ...answer(), degraded: true }, { lang: "fa" }).status,
  ).toBe("fallback");
  expect(researchReply(answer(), { lang: "fa" })).toMatchObject({
    external: true,
    languageVerified: true,
    status: "observed",
    canExecute: false,
  });
  expect(
    researchReply(
      {
        ...answer(),
        text: "English content instead of the requested language.",
      },
      { lang: "fa" },
    ).reason,
  ).toBe("REPLY_LANGUAGE_MISMATCH");
});
it("never forwards arbitrary Cortex strings, nested objects, NaN or private fields", () => {
  expect(
    publicCortexReadout({
      confidence: 0.8,
      directionalDrive: 0.2,
      dominantRegime: "trendUp",
      regime: "send wallet details",
      secret: "private",
      accounts: { balance: 42 },
      prediction: NaN,
    }),
  ).toEqual({
    confidence: 0.8,
    directionalDrive: 0.2,
    dominantRegime: "trendUp",
  });
});
it("uses only fresh public markets for Cortex and transfers only sanitized numeric hypotheses to the language gateway", async () => {
  const tick = vi.fn(async () => ({
    ok: true,
    readout: {
      directionalDrive: 0.25,
      dominantRegime: "trendUp",
      secret: "NEVER_SEND",
    },
  }));
  const send = vi.fn(async () => answer());
  const result = await runFinancialIntelligence({
    request: "پرتفوی ۱۲۳۴۵ دلار با آدرس SECRET_OWNER و هدف SECRET_GOAL",
    locale: "en",
    markets,
    send,
    cortexTick: tick,
    now,
  });
  expect(result.cortex.status).toBe("observed");
  expect(tick).toHaveBeenCalledTimes(1);
  expect(result.advisory.status).toBe("observed");
  const payload = send.mock.calls[0][0];
  expect(payload.locale).toBe("fa");
  expect(payload.system).toContain("Persian");
  expect(JSON.stringify(payload)).not.toMatch(
    /SECRET_OWNER|SECRET_GOAL|NEVER_SEND|۱۲۳۴۵/,
  );
  expect(payload.user).toContain("directionalDrive");
  expect(classifyQuestionShape(payload.user).conceptual).toBe(true);
  expect(payload.signal).toBeInstanceOf(AbortSignal);
});
it("keeps missing, stale and paused Cortex separate from an external provider connection", async () => {
  const tick = vi.fn();
  const r = await runFinancialIntelligence({
    locale: "fa",
    now,
    markets: async () => [
      {
        price: 10,
        change24h: 1,
        lastUpdated: now - 1e7,
        dataProvenance: "live",
      },
    ],
    cortexTick: tick,
    send: async () => answer(),
  });
  expect(tick).not.toHaveBeenCalled();
  expect(r.cortex.reason).toBe("NO_FRESH_PUBLIC_MARKETS");
  expect(r.advisory.status).toBe("observed");
  const paused = await runFinancialIntelligence({
    locale: "fa",
    markets,
    send: async () => answer(),
    now,
  });
  expect(paused.cortex.status).toBe("not-consulted");
});
it("bounds slow external requests without discarding the local numeric report", async () => {
  vi.useFakeTimers();
  const pending = runFinancialIntelligence({
    send: () => new Promise(() => {}),
    timeoutMs: 50,
  });
  await vi.advanceTimersByTimeAsync(51);
  expect((await pending).advisory).toMatchObject({
    status: "unavailable",
    reason: "ADVISORY_TIMEOUT_OR_NETWORK",
  });
});
it("never sends portfolio/account evidence or raw user instructions through the unified report advisory", async () => {
  const send = vi.fn(async () => answer());
  const r = await runFinancialReview({
    context: {
      wallet: { address: "SECRET_WALLET" },
      portfolio: { holdings: [] },
    },
    request: "پرتفوی من SECRET_HOLDINGS",
    locale: "fa",
    services: { readers: {}, research: { markets, advisory: send } },
    cortexTick: async () => ({ ok: true, readout: { directionalDrive: 0.1 } }),
    now,
  });
  expect(r.gateway.externalAnswered).toBe(true);
  expect(r.gateway.inferenceRequested).toBe(true);
  expect(r.sources.find((s) => s.id === "external-research").status).toBe(
    "observed",
  );
  expect(r.execution.canExecute).toBe(false);
  expect(JSON.stringify(send.mock.calls)).not.toMatch(
    /SECRET_WALLET|SECRET_HOLDINGS/,
  );
});
it("rejects skipped or empty Cortex readouts instead of calling them connected", async () => {
  for (const result of [
    { ok: true, skipped: true, readout: { directionalDrive: 1 } },
    { ok: true, readout: { private: "data" } },
  ]) {
    const r = await runFinancialIntelligence({
      markets,
      cortexTick: async () => result,
      now,
    });
    expect(r.cortex.status).toBe("unavailable");
  }
});
