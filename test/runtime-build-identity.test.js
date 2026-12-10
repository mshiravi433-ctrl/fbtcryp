import { expect, it, vi } from "vitest";
import { resolveRuntimeCommit } from "../server/runtimeBuildIdentity.js";
import { summarizePublicRead } from "../scripts/check-guided-public-data.mjs";
const sha = "a".repeat(40);
it("reports a real local git revision when the VM has no hosted-CI env", () => {
  expect(resolveRuntimeCommit({ env: {}, readGit: () => sha + "\n" })).toEqual({
    commit: sha,
    commitSource: "git-at-startup",
  });
});
it("does not run git when a valid build SHA was supplied by CI", () => {
  const readGit = vi.fn();
  expect(
    resolveRuntimeCommit({ env: { GITHUB_SHA: sha }, readGit }).commit,
  ).toBe(sha);
  expect(readGit).not.toHaveBeenCalled();
});
it("ignores invalid env and never returns a guessed revision", () => {
  expect(
    resolveRuntimeCommit({
      env: { GITHUB_SHA: "bad" },
      readGit: () => {
        throw Error();
      },
    }),
  ).toEqual({ commit: null, commitSource: "unknown" });
});
it("reports sandbox-only insurance as incomplete operational readiness", () => {
  expect(
    summarizePublicRead(
      "/api/insurance/products",
      { ok: true, data: { products: [{ sandbox: true }] } },
      200,
    ),
  ).toMatchObject({
    quality: "partial",
    readiness: "sandbox-only",
    executionVerified: false,
  });
});
it("separates provider configuration from coverage and successful purchases", () => {
  expect(
    summarizePublicRead(
      "/api/insurance/capabilities",
      { ok: true, data: { liveProviders: [] } },
      200,
    ),
  ).toMatchObject({ quality: "partial", readiness: "no-live-provider-listed" });
  expect(
    summarizePublicRead(
      "/api/insurance/products",
      { ok: true, data: { products: [{ providerStatus: "LIVE" }] } },
      200,
    ),
  ).toMatchObject({
    readiness: "live-products-listed-not-coverage",
    executionVerified: false,
  });
});
it("accepts only Git-shaped runtime revision in the safe probe output", () => {
  expect(
    summarizePublicRead("/api/version", { commit: sha }, 200).runtimeCommit,
  ).toBe(sha);
  expect(
    summarizePublicRead("/api/version", { commit: "not-a-revision" }, 200)
      .runtimeCommit,
  ).toBeNull();
});
