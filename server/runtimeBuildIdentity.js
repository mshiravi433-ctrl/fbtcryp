import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const HASH = /^[0-9a-f]{40}$/i;
// Capture once at process startup: fetching a new checkout cannot make an old
// running API claim the new commit before it has actually restarted.
export function resolveRuntimeCommit({
  env = process.env,
  readGit = () =>
    execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 1000,
    }),
} = {}) {
  for (const key of ["VERCEL_GIT_COMMIT_SHA", "GITHUB_SHA"]) {
    const value = String(env[key] || "").trim();
    if (HASH.test(value)) return { commit: value, commitSource: "environment" };
  }
  try {
    const value = String(readGit()).trim();
    if (HASH.test(value))
      return { commit: value, commitSource: "git-at-startup" };
  } catch {
    /* Source archives and hosts without git stay explicitly unknown. */
  }
  return { commit: null, commitSource: "unknown" };
}
export const runtimeBuildIdentity = Object.freeze(resolveRuntimeCommit());
