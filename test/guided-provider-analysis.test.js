import { describe, expect, it, vi } from "vitest";
import { guidedEvidenceBlocks } from "../src/lib/intent-ai/guidedReportModel.js";
import { assessReportEvidence } from "../src/lib/intent-ai/evidenceIntegrity.js";
import {
  buildGuidedEvidenceAnalysis,
  buildGroundedReportPayload,
  guidedMetricUnit,
  summarizeProviderHealth,
} from "../src/lib/intent-ai/guidedEvidenceAnalysis.js";
import {
  createGroundedReportHandler,
  validateGroundedReply,
  validateGroundedReport,
} from "../server/guidedReportChat.js";
import { runGuidedAnalysis } from "../src/lib/intent-ai/guidedAnalysisRuntime.js";
import { executeGroundedReport } from "../src/lib/aiGatewayClient.js";
const now = Date.now();
const address = "0x" + "1".repeat(40);
const state = {
  category: "farm",
  action: "yieldGoal",
  values: {
    chain: "1",
    from: "eth",
    amount: "1200",
    days: "90",
    targetApy: "4.5",
  },
};
const catalog = {
  chainName: "Ethereum",
  chains: [{ id: "1", name: "Ethereum" }],
  tokens: [{ key: "eth", symbol: "ETH", address }],
  destinationTokens: [],
};
const row = (extra = {}) => ({
  name: "ETH",
  symbol: "ETH",
  chainId: 1,
  tokenAddress: address,
  source: "named-feed",
  at: now,
  priceUsd: 1245,
  change24hPct: -2,
  ...extra,
});
function modelFor(rows, reads = []) {
  const blocks = guidedEvidenceBlocks(rows, { now }).blocks;
  return {
    title: "Ethereum yield goal",
    blocks,
    integrity: assessReportEvidence(blocks, { now, reads }),
    context: { assets: [{ role: "from", symbol: "ETH" }] },
    connections: reads.map((r) => ({ title: r.name, status: r.status })),
  };
}
const packetFor = (rows = row()) => {
  const m = modelFor(rows);
  return buildGroundedReportPayload(
    state,
    catalog,
    m,
    buildGuidedEvidenceAnalysis(m, { now }),
  );
};
const replyFor = (p) =>
  JSON.stringify({
    conclusion: {
      text: `Observed value ${p.facts[0]?.value ?? ""}; evidence remains bounded.`,
      evidenceIds: p.facts.length ? [p.facts[0].id] : [],
    },
    findings: [],
    limitations: ["No execution or independent consensus was verified."],
  });
describe("request-specific evidence synthesis", () => {
  it("changes with measured prices and excludes stale rows from the score", () => {
    const a = buildGuidedEvidenceAnalysis(
      modelFor([
        row(),
        row({ at: now - 600000, symbol: "STALE", priceUsd: 12 }),
      ]),
      { now },
    );
    expect(a.evidenceCoverageScore).toBe(50);
    expect(a.counts).toEqual({ checked: 2, eligible: 1, excluded: 1 });
    expect(a.sampleMoves).toEqual({
      count: 1,
      advancing: 0,
      declining: 1,
      unchanged: 0,
    });
    expect(a.observations[1].reasons).toContain("SOURCE_TIME_STALE");
    const b = buildGuidedEvidenceAnalysis(
      modelFor(row({ priceUsd: 1540, change24hPct: 3 })),
      { now },
    );
    expect(b.observations[0].price.value).toBe(1540);
    expect(b.sampleMoves.advancing).toBe(1);
    expect(b.evidenceCoverageScore).toBe(100);
    expect(b.canExecute).toBe(false);
  });
  it("never gives a fabricated zero score or breadth for absent observations", () => {
    const a = buildGuidedEvidenceAnalysis(modelFor({ status: "enabled" }), {
      now,
    });
    expect(a.evidenceCoverageScore).toBeNull();
    expect(a.sampleMoves.count).toBe(0);
    expect(a.verdict).toBe("ABSTAIN");
  });
  it("excludes both sides of a contemporaneous identity/price conflict", () => {
    const a = buildGuidedEvidenceAnalysis(
      modelFor([row(), row({ priceUsd: 2000 })]),
      { now },
    );
    expect(a.counts.eligible).toBe(0);
    expect(a.evidenceCoverageScore).toBe(0);
  });
  it("does not turn model health failure into bad market data", () => {
    const m = modelFor(row(), [
      { name: "ai-provider-health", status: "unavailable" },
    ]);
    expect(m.integrity.verdict).toBe("CONDITIONAL_REVIEW");
    expect(buildGuidedEvidenceAnalysis(m).counts.eligible).toBe(1);
  });
  it("uses correct per-metric units, never USD for percentage or yield", () => {
    expect(guidedMetricUnit("priceUsd")).toBe("USD");
    expect(guidedMetricUnit("change24hPct")).toBe("percent");
    expect(guidedMetricUnit("apy")).toBe("percent-per-year");
    expect(guidedMetricUnit("oraclePrice")).toBe("source-unit");
    expect(packetFor().facts.find((f) => f.key === "change24hPct").unit).toBe(
      "percent",
    );
  });
  it("keeps distinct amount/horizon/target request parameters in complete bounded JSON", () => {
    const m = modelFor(
      Array.from({ length: 120 }, (_, i) =>
        row({ name: `Asset ${i} `.repeat(20), source: "provider".repeat(30) }),
      ),
    );
    const a = buildGuidedEvidenceAnalysis(m, { now });
    const p = buildGroundedReportPayload(state, catalog, m, a);
    expect(p.request).toMatchObject({
      amount: "1200",
      days: "90",
      targetApy: "4.5",
    });
    expect(p.request.assets[0].symbol).toBe("ETH");
    const json = JSON.stringify(p);
    expect(json.length).toBeLessThanOrEqual(6000);
    expect(JSON.parse(json).facts.length).toBeGreaterThan(0);
    expect(p.truncated).toBe(true);
    expect(() => validateGroundedReport(p)).not.toThrow();
    const q = buildGroundedReportPayload(
      { ...state, values: { ...state.values, days: "365" } },
      catalog,
      m,
      a,
    );
    expect(q.request.days).toBe("365");
    expect(JSON.stringify(q)).not.toBe(json);
  });
  it("retains bridge destination chain and safe request identity", () => {
    const m = modelFor(row()),
      a = buildGuidedEvidenceAnalysis(m);
    const p = buildGroundedReportPayload(
      {
        ...state,
        category: "bridge",
        values: { ...state.values, toChain: "1" },
      },
      catalog,
      m,
      a,
    );
    expect(p.request.destinationChain).toBe("Ethereum");
  });
  it("omits private account data and request values before external transmission", () => {
    const m = modelFor(row({ name: address })),
      a = buildGuidedEvidenceAnalysis(m);
    const p = buildGroundedReportPayload(
      { ...state, category: "wallet" },
      catalog,
      m,
      a,
      { privateTopic: true },
    );
    expect(p.facts).toEqual([]);
    expect(p.score).toBeNull();
    expect(p.request.amount).toBeUndefined();
    expect(JSON.stringify(p)).not.toContain(address);
    expect(JSON.stringify(p)).not.toContain("1245");
  });
  it("distinguishes configured/healthy seats from actual report responses or consensus", () => {
    const h = summarizeProviderHealth({
      ok: true,
      providers: [
        { id: "kilofree", configured: true, verdict: "HEALTHY" },
        { id: "groq", configured: false, verdict: "UNCONFIGURED" },
        { id: "internal", configured: true, verdict: "HEALTHY" },
      ],
    });
    expect(h.configured).toBe(1);
    expect(h.healthy).toEqual(["kilofree"]);
    expect(h.reportReplies).toBe(0);
    expect(h.consensusVerified).toBe(false);
  });
});
describe("dedicated report interpreter", () => {
  it("reprojects input and strips unknown fields, addresses and private facts server-side", () => {
    const p = packetFor();
    p.secret = "never forward";
    p.request.address = address;
    p.request.subject = address;
    p.facts[0].extra = "secret";
    const validated = validateGroundedReport(p);
    expect(JSON.stringify(validated)).not.toContain(address);
    expect(JSON.stringify(validated)).not.toContain("never forward");
    expect(validated.facts[0].extra).toBeUndefined();
    const privatePacket = validateGroundedReport({
      ...packetFor(),
      request: { ...p.request, category: "wallet" },
    });
    expect(privatePacket.facts).toEqual([]);
    expect(privatePacket.request.amount).toBeUndefined();
    expect(privatePacket.evidenceGate.verdict).toBe("ABSTAIN");
  });
  it.each([
    (p) => ({ ...p, schema: "bad" }),
    (p) => ({ ...p, facts: [{ ...p.facts[0], value: Infinity }] }),
    (p) => ({ ...p, facts: [{ ...p.facts[0], key: "balance" }] }),
    (p) => ({ ...p, facts: [p.facts[0], p.facts[0]] }),
    (p) => ({ ...p, facts: Array(33).fill(p.facts[0]) }),
    (p) => ({ ...p, request: { ...p.request, action: "<script>" } }),
  ])("rejects invalid and oversized packets", (change) => {
    expect(() => validateGroundedReport(change(packetFor()))).toThrow(
      "REPORT_INPUT_INVALID",
    );
  });
  it("rechecks timestamp freshness and cannot be made current by client eligible flag", () => {
    const p = packetFor();
    p.facts = p.facts.map((f) => ({ ...f, at: now - 700000, eligible: true }));
    const v = validateGroundedReport(p);
    expect(v.evidenceGate.verdict).toBe("ABSTAIN");
    expect(v.facts.every((f) => !f.eligible)).toBe(true);
  });
  it("only accepts complete JSON with valid fact citations", () => {
    const p = validateGroundedReport(packetFor());
    expect(
      validateGroundedReply(replyFor(p), p).conclusion.evidenceIds,
    ).toEqual([p.facts[0].id]);
    expect(() =>
      validateGroundedReply("Evidence-based commentary.", p),
    ).toThrow();
    expect(() =>
      validateGroundedReply(
        replyFor(p).replace(p.facts[0].id, "E99-priceUsd"),
        p,
      ),
    ).toThrow();
  });
  it("rejects boilerplate that pastes a fact ID but interprets no measured value", () => {
    const p = validateGroundedReport(packetFor());
    const raw = JSON.parse(replyFor(p));
    raw.conclusion.text =
      "This is a financial platform. Please diversify and review risks.";
    expect(() => validateGroundedReply(JSON.stringify(raw), p)).toThrow(
      "REPORT_REPLY_UNGROUNDED",
    );
  });
  it("accepts Persian digits in an actually grounded response", () => {
    const p = validateGroundedReport(packetFor()),
      r = JSON.parse(replyFor(p));
    r.conclusion.text = "قیمت مشاهده‌شده ۱۲۴۵ است؛ این عدد مجوز معامله نیست.";
    expect(
      validateGroundedReply(JSON.stringify(r), p).conclusion.text,
    ).toContain("۱۲۴۵");
  });
  it("refuses an affirmative trade recommendation when the evidence gate abstains", () => {
    const p = validateGroundedReport({
        ...packetFor(),
        evidenceGate: { verdict: "ABSTAIN" },
      }),
      r = JSON.parse(replyFor(p));
    r.conclusion.text = "Buy now at 1245. The trend is guaranteed.";
    expect(() => validateGroundedReply(JSON.stringify(r), p)).toThrow(
      "REPORT_GATE_OVERRIDE",
    );
  });
  async function invoke(result, packet = packetFor()) {
    const chat = vi.fn(async () => result),
      cleanup = vi.fn(),
      signal = new AbortController().signal;
    const handler = createGroundedReportHandler({
      chat,
      lifetime: () => ({ signal, cleanup }),
    });
    const res = {
      statusCode: 200,
      set: vi.fn(),
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(value) {
        this.body = value;
        return this;
      },
    };
    await handler({ body: packet }, res);
    return { res, chat, cleanup, signal };
  }
  it("calls the real provider dispatcher directly, no product lookup/tools/internal fallback", async () => {
    const p = packetFor(),
      out = await invoke(
        { provider: "kilofree", model: "free-model", text: replyFor(p) },
        p,
      );
    expect(out.res.statusCode).toBe(200);
    expect(out.res.body).toMatchObject({
      ok: true,
      provider: "kilofree",
      independentVotes: 1,
      consensusVerified: false,
      canExecute: false,
    });
    expect(out.res.body.text).toContain(`[${p.facts[0].id}]`);
    expect(out.chat.mock.calls[0][0]).toMatchObject({
      json: true,
      allowInternalFallback: false,
      signal: out.signal,
      intelligence: "balanced",
    });
    expect(JSON.parse(out.chat.mock.calls[0][0].user).request.days).toBe("90");
    expect(out.cleanup).toHaveBeenCalledOnce();
  });
  it.each(["internal", "verified-knowledge", "test-provider"])(
    "does not call %s a verified external report",
    async (provider) => {
      const { res } = await invoke({ provider, text: replyFor(packetFor()) });
      expect(res.statusCode).toBe(503);
      expect(res.body.ok).toBe(false);
    },
  );
  it("does not accept degraded external responses", async () => {
    const { res } = await invoke({
      provider: "kilofree",
      degraded: true,
      text: replyFor(packetFor()),
    });
    expect(res.statusCode).toBe(503);
  });
  it("does not leak raw provider errors or call a model on bad input", async () => {
    const { res, chat } = await invoke({}, {});
    expect(res.statusCode).toBe(400);
    expect(chat).not.toHaveBeenCalled();
  });
});
it("browser report client calls the dedicated endpoint, not the product chat shortcut", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue({
    ok: true,
    text: async () => JSON.stringify({ ok: true }),
  });
  try {
    await executeGroundedReport(packetFor());
    expect(fetch.mock.calls[0][0]).toContain("/v1/ai/gateway/report");
    expect(JSON.parse(fetch.mock.calls[0][1].body).request.amount).toBe("1200");
  } finally {
    fetch.mockRestore();
  }
});
it("runtime uses current numeric source evidence for its synthesis even if the model fails", async () => {
  const r = await runGuidedAnalysis(
    { category: "futures", action: "onchain", values: {} },
    catalog,
    {
      gateway: async () => ({ ok: false, error: "MODEL_OFFLINE" }),
      loaders: {
        futures: async () => ({
          ok: true,
          data: {
            available: true,
            live: true,
            markets: [
              {
                symbol: "SOL-PERP",
                marketId: 0,
                price: 150,
                priceAt: Date.now(),
                source: "Drift",
                provider: "drift",
              },
            ],
          },
        }),
        providerHealth: async () => ({
          ok: true,
          providers: [{ id: "kilofree", configured: true, verdict: "HEALTHY" }],
        }),
      },
    },
  );
  expect(r.analysis.observations.length).toBeGreaterThan(0);
  expect(r.analysis.observations[0].price.value).toBe(150);
  expect(r.analysis).toBeTruthy();
  expect(r.presentation.analysis).toBe(r.analysis);
  expect(r.providerHealth.reportReplies).toBe(0);
  expect(
    r.reads.find((r) => r.name === "evidence-gated-ai-gateway").status,
  ).toBe("unavailable");
});
it("production runtime sends real per-report facts to the dedicated interpreter and records one reply", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url, init) => {
      if (String(url).endsWith("/gateway/health"))
        return new Response(
          JSON.stringify({
            ok: true,
            providers: [
              { id: "kilofree", configured: true, verdict: "HEALTHY" },
            ],
          }),
        );
      if (String(url).endsWith("/gateway/report")) {
        const packet = JSON.parse(init.body);
        expect(packet.facts.some((f) => f.value === 150)).toBe(true);
        expect(packet.request).toMatchObject({
          category: "futures",
          action: "onchain",
        });
        const commentary = JSON.parse(replyFor(packet));
        return new Response(
          JSON.stringify({
            ok: true,
            schema: "fbt.grounded-report-reply.v1",
            provider: "kilofree",
            text: commentary.conclusion.text,
            commentary,
          }),
        );
      }
      throw Error(`UNEXPECTED_SOURCE_READ ${url}`);
    });
  try {
    const r = await runGuidedAnalysis(
      { category: "futures", action: "onchain", values: {} },
      catalog,
      {
        loaders: {
          futures: async () => ({
            ok: true,
            data: {
              available: true,
              live: true,
              markets: [
                {
                  symbol: "SOL-PERP",
                  marketId: 0,
                  price: 150,
                  priceAt: Date.now(),
                  source: "Drift",
                  provider: "drift",
                },
              ],
            },
          }),
          "verified-product-knowledge": async () => [],
        },
      },
    );
    expect(r.providerHealth.reportReplies).toBe(1);
    expect(r.providerHealth.healthy).toEqual(["kilofree"]);
    expect(r.advisory.external).toBe(true);
    expect(r.advisory.commentary.conclusion.evidenceIds.length).toBeGreaterThan(
      0,
    );
    expect(
      fetch.mock.calls.some(([u]) => String(u).endsWith("/gateway/chat")),
    ).toBe(false);
  } finally {
    fetch.mockRestore();
  }
});
it("report packets preserve non-English supported locales instead of silently asking for English", () => {
  const m = modelFor(row()),
    a = buildGuidedEvidenceAnalysis(m);
  for (const locale of ["fa-IR", "en-GB", "ar", "tr", "fr", "ru"]) {
    const p = buildGroundedReportPayload(state, catalog, m, a, { locale });
    expect(validateGroundedReport(p).locale).toBe(locale.split("-")[0]);
  }
});
