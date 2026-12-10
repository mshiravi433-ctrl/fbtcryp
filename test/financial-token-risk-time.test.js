import { afterEach, it, expect, vi } from "vitest";
import { fetchTokenRisk } from "../src/lib/tokenRisk.js";
afterEach(() => vi.unstubAllGlobals());
const response = (observedAt) =>
  new Response(
    JSON.stringify({
      observedAt,
      report: { honeypot: false, openSource: true },
    }),
  );
it("preserves the upstream observation time across browser cache hits, not request time", async () => {
  const at = Date.now() - 240000;
  const fetch = vi.fn().mockResolvedValue(response(at));
  vi.stubGlobal("fetch", fetch);
  const req = { chainId: 1, address: "0x" + "5".repeat(40) };
  expect((await fetchTokenRisk(req)).observedAt).toBe(at);
  expect((await fetchTokenRisk(req)).observedAt).toBe(at);
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("does not manufacture an observation timestamp for an older response without one", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(undefined)));
  expect(
    (await fetchTokenRisk({ chainId: 1, address: "0x" + "6".repeat(40) }))
      .observedAt,
  ).toBeNull();
});
it("rejects the stale response header even when the report looks successful", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            observedAt: Date.now(),
            report: { honeypot: false },
          }),
          { headers: { "x-data-stale": "1" } },
        ),
      ),
  );
  expect(
    (await fetchTokenRisk({ chainId: 1, address: "0x" + "7".repeat(40) }))
      .unknown,
  ).toBe(true);
});
