import { afterEach, expect, it, vi } from "vitest";
vi.mock("../src/lib/apiBase.js", () => ({ apiBase: () => "/api" }));
vi.mock("../src/lib/financialGoals.js", () => ({
  deviceScope: () => "test-device",
}));
import { rewardsSummary } from "../src/lib/rewards/rewardsApi.js";
afterEach(() => vi.unstubAllGlobals());
it("forwards cancellation to the read-only device-scoped rewards request", async () => {
  const controller = new AbortController();
  const fetch = vi
    .fn()
    .mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          data: { points: 12 },
          meta: { schema: "fbt.rewards.v1" },
        }),
      ),
    );
  vi.stubGlobal("fetch", fetch);
  const r = await rewardsSummary({ signal: controller.signal });
  expect(r.ok).toBe(true);
  expect(fetch).toHaveBeenCalledWith(
    "/api/v1/rewards/summary",
    expect.objectContaining({
      method: "GET",
      signal: controller.signal,
      headers: expect.objectContaining({ "x-fbt-device": "test-device" }),
    }),
  );
});
it("returns unavailable rather than a fabricated balance on abort", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockRejectedValue(new DOMException("Aborted", "AbortError")),
  );
  expect(await rewardsSummary({ signal: AbortSignal.abort() })).toMatchObject({
    ok: false,
    data: null,
  });
});
