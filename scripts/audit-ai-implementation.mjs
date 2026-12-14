#!/usr/bin/env node
/* Reproducible static inventory, not a security certification or live probe.
 * Reads source files only: never .env, credentials, personal state or network. */
import {
  readFileSync,
  readdirSync,
  writeFileSync,
  mkdirSync,
  existsSync,
} from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { parse } from "@babel/parser";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = [];
function walk(dir) {
  for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const p = path.posix.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(?:js|jsx|mjs|ts|tsx)$/.test(p) && !p.endsWith(".d.ts"))
      files.push(p);
  }
}
for (const dir of ["src", "server", "api"]) walk(dir);
files.sort();
const all = new Set(files),
  graph = new Map(),
  details = new Map(),
  parseErrors = [];
const ioNames = new Set([
  "fetch",
  "getLogs",
  "getBlock",
  "getTransactionReceipt",
  "sendTransaction",
  "signTypedData",
  "waitForTransaction",
  "estimateGas",
  "getBalance",
  "storeGet",
  "storeSet",
  "storeGetFresh",
  "request",
  "readFileSync",
  "writeFileSync",
]);
function resolve(from, spec) {
  if (!spec.startsWith(".")) return null;
  const base = path.posix.normalize(
    path.posix.join(path.posix.dirname(from), spec),
  );
  return (
    [
      base,
      ...[".js", ".jsx", ".mjs", ".ts", ".tsx", "/index.js", "/index.jsx"].map(
        (e) => base + e,
      ),
    ].find((p) => all.has(p)) || null
  );
}
function visit(node, fn) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const n of node) visit(n, fn);
    return;
  }
  if (node.type) fn(node);
  for (const [k, v] of Object.entries(node))
    if (
      ![
        "loc",
        "start",
        "end",
        "extra",
        "comments",
        "tokens",
        "errors",
      ].includes(k)
    )
      visit(v, fn);
}
for (const file of files) {
  const source = readFileSync(path.join(root, file), "utf8"),
    imports = new Set(),
    boundaries = [],
    claims = [],
    random = [],
    unknownDynamic = [];
  let ast;
  try {
    ast = parse(source, {
      sourceType: "unambiguous",
      plugins: [
        "jsx",
        ...(file.endsWith(".ts") || file.endsWith(".tsx")
          ? ["typescript"]
          : []),
      ],
    });
  } catch (e) {
    parseErrors.push({
      file,
      line: e.loc?.line || null,
      reason: String(e.reasonCode || "PARSE_FAILED"),
    });
    continue;
  }
  visit(ast, (n) => {
    let spec = null;
    if (
      [
        "ImportDeclaration",
        "ExportNamedDeclaration",
        "ExportAllDeclaration",
      ].includes(n.type)
    )
      spec = n.source?.value;
    if (n.type === "CallExpression" && n.callee?.type === "Import") {
      if (n.arguments[0]?.type === "StringLiteral") spec = n.arguments[0].value;
      else unknownDynamic.push(n.loc.start.line);
    }
    if (spec) {
      const p = resolve(file, spec);
      if (p) imports.add(p);
    }
    if (n.type === "CallExpression") {
      const name =
        n.callee?.type === "Identifier"
          ? n.callee.name
          : n.callee?.type === "MemberExpression" ||
              n.callee?.type === "OptionalMemberExpression"
            ? n.callee.property?.name
            : null;
      if (ioNames.has(name)) boundaries.push({ name, line: n.loc.start.line });
      if (
        n.callee?.object?.name === "Math" &&
        n.callee?.property?.name === "random"
      )
        random.push(n.loc.start.line);
    }
    if (
      n.type === "ObjectProperty" &&
      [
        "live",
        "operational",
        "ready",
        "implemented",
        "immutable",
        "chainValid",
      ].includes(n.key.name || n.key.value) &&
      n.value.type === "BooleanLiteral" &&
      n.value.value === true
    )
      claims.push({ key: n.key.name || n.key.value, line: n.loc.start.line });
  });
  graph.set(file, imports);
  details.set(file, {
    file,
    sha256: createHash("sha256").update(source).digest("hex"),
    lines: source.split("\n").length,
    imports: [...imports].sort(),
    boundaries,
    positiveLiteralClaims: claims,
    randomCalls: random,
    unresolvedDynamicImports: unknownDynamic,
  });
}
const roots = ["src/main.jsx", "server/index.js", "api/index.js"],
  reachable = new Set();
function reach(f) {
  if (reachable.has(f)) return;
  reachable.add(f);
  for (const next of graph.get(f) || []) reach(next);
}
for (const r of roots) reach(r);
const candidates = [...details.values()]
  .filter(
    (r) =>
      r.file.startsWith("src/lib/intent-ai/") ||
      /^server\/(?:ai|intent|centralBrain|universalLedger)/i.test(r.file),
  )
  .map((r) => ({
    ...r,
    moduleReachable: reachable.has(r.file),
    staticClassification: !reachable.has(r.file)
      ? "not-found-on-literal-import-path"
      : r.boundaries.length
        ? "has-boundary-calls-not-live-proof"
        : "model-or-helper-no-direct-boundary",
  }));
const findings = [
  {
    id: "GUIDED-RAW-REPORTS",
    severity: "high",
    status: "fixed",
    file: "src/lib/intent-ai/guidedReportModel.js",
    check: "fbt.guided-readable-report.v1",
    detail:
      "Replaced default raw key-path tables with localized scoped evidence, instrument units/timestamps, domain-specific method/risks/gaps for all 17 menus; deep global evidence and explicit-reference history are readable without an external model. Live inference and omitted upstream data remain unproven.",
  },
  {
    id: "INTERNAL-FABRICATION",
    severity: "critical",
    status: "fixed",
    file: "server/aiInternalFallback.js",
    check: "NO_VERIFIED_MODEL_OR_MARKET_DATA",
    detail:
      "Removed internal templates that invented directional bias, numeric confidence, market/onchain evidence, agreement and completed analysis. JSON now explicitly unavailable; safe conceptual rules are labelled.",
  },

  {
    id: "AUDIT-VERIFY",
    severity: "critical",
    status: "fixed",
    file: "server/intentAuditLog.js",
    check: "verifyAuditSnapshot",
    detail:
      "Previous verifier recomputed hashes but never compared chain links, root or count and could return chainValid for tampered data. Now fail-closed.",
  },
  {
    id: "AUDIT-IMMUTABLE",
    severity: "critical",
    status: "claim-corrected-infrastructure-required",
    file: "server/intentSelfProbe.js",
    check: "AUDIT_IMMUTABILITY_UNPROVEN",
    detail:
      "Mutable Blob/KV self-write cannot attest durable-immutable-audit. No WORM/CAS backend configured by this change.",
  },
  {
    id: "SIGNER-FLAGS",
    severity: "high",
    status: "fixed",
    file: "src/lib/intent-ai/phase25SignerGuardianOps.js",
    check: "policyChecksPass",
    detail:
      "Passing supplied policy flags does not exercise a production signer or independent Guardian; live/operational remain false.",
  },
  {
    id: "LAUNCH-FREEZE",
    severity: "critical",
    status: "fixed",
    file: "src/lib/intent-ai/phase30LaunchControlPlane.js",
    check: "LAUNCH_FREEZE_ACTIVE",
    detail:
      "Explicit launch freeze is enforced even with passing attestations.",
  },
  {
    id: "CAPABILITY-CONFIG",
    severity: "high",
    status: "fixed",
    file: "src/lib/intent-ai/capabilityScanner.js",
    check: "configuration-only-not-operational-evidence",
    detail:
      "Boolean/config-only inputs no longer imply operational availability.",
  },
  {
    id: "LP-LIFETIME",
    severity: "high",
    status: "implemented-bounded-read-path",
    file: "src/lib/intent-ai/financialLpLifecycle.js",
    check: "lifetimePositionFeesRaw",
    detail:
      "NFT discovery and mint-to-snapshot reconciliation are implemented with bounded ranges, ownership checks and null on incomplete history; no all-protocol claim.",
  },
  {
    id: "PERMIT2",
    severity: "high",
    status: "implemented-bounded-read-and-revoke",
    file: "src/lib/intent-ai/financialOnchain.js",
    check: "permit2Allowance",
    detail:
      "Canonical AllowanceTransfer event discovery and current allowance reads; bounded lockdown revokes the current allowance, not unused off-chain signatures.",
  },
  {
    id: "AUDIT-PORTABILITY",
    severity: "high",
    status: "implemented-read-only-verifier",
    file: "src/lib/intent-ai/financialAuditVerifier.js",
    check: "verifyFinancialAudit",
    detail:
      "Export signatures, hash chain, externally retained head and canonical receipt/accounting can be independently rechecked; no auditor attestation is fabricated.",
  },
  {
    id: "GENERAL-LIVE",
    severity: "high",
    status: "blocked-pending-development",
    file: "src/components/IntentAIUnified.jsx",
    check: "BOUNDED_STRATEGY_MANDATE_REQUIRED",
    detail:
      "General unattended strategy orders lack a complete bounded strategy mandate and remain blocked; per-action collect/revoke is not general autonomy.",
  },
  {
    id: "EXTERNAL-AI",
    severity: "high",
    status: "runtime-connection-required",
    file: "server/aiGateway.js",
    check: "",
    detail:
      "Provider routing exists, but configuration/fixtures are not successful inference. Current runtime health and per-response provenance must be checked; no live success claimed by this static report.",
  },
  {
    id: "SELL-OFFRAMP",
    severity: "medium",
    status: "adapter-required",
    file: "src/lib/intent-ai/os/toolRegistry.js",
    check: "SELL_UNAVAILABLE",
    detail:
      "Fiat sell quote is explicitly unavailable; approved off-ramp, settlement and jurisdiction adapters are missing.",
  },
  {
    id: "GLOBAL-LEDGER",
    severity: "high",
    status: "rolling-events-not-wallet-accounting",
    file: "server/universalLedger.js",
    check: "",
    detail:
      "Application-event list is not a complete wallet ledger; a read endpoint and helper do not prove receipt ingestion, cost basis or tax accounting.",
  },
  {
    id: "PHASE-MODELS",
    severity: "high",
    status: "runtime-evidence-required",
    file: "src/lib/intent-ai/controlPlaneActivation.js",
    check: "",
    detail:
      "Phase evaluators model policy inputs; module reachability and test fixtures do not deploy registries, independent Guardians, simulators, venues, KMS or external agent networks.",
  },
];
for (const f of findings) {
  const source = existsSync(path.join(root, f.file))
    ? readFileSync(path.join(root, f.file), "utf8")
    : null;
  f.evidenceLine =
    source && f.check
      ? source.slice(0, source.indexOf(f.check)).split("\n").length
      : null;
  f.evidencePresent = source != null && (!f.check || source.includes(f.check));
  delete f.check;
}
const report = {
  schema: "fbt.ai-implementation-audit.v1",
  roots,
  method:
    "AST literal-import reachability and boundary/claim inventory; curated source findings; no network or secrets read",
  limits: [
    "module-reachability-does-not-prove-function-invocation",
    "dynamic-import-variables-require-manual-review",
    "absence-of-direct-io-does-not-mean-stub",
    "literal-true-is-review-evidence-not-automatically-a-bug",
    "not-a-security-certification-or-runtime-health-probe",
  ],
  counts: {
    sourceFiles: files.length,
    aiFiles: candidates.length,
    reachableAiModules: candidates.filter((r) => r.moduleReachable).length,
    noDirectBoundary: candidates.filter((r) => !r.boundaries.length).length,
    notOnLiteralPath: candidates.filter((r) => !r.moduleReachable).length,
    parseErrors: parseErrors.length,
  },
  findings,
  parseErrors,
  modules: candidates,
};
const output = process.argv[2] || "docs/AI-IMPLEMENTATION-INVENTORY.json";
if (path.isAbsolute(output) || output.split(/[\\/]/).includes(".."))
  throw Error("WORKSPACE_RELATIVE_OUTPUT_REQUIRED");
mkdirSync(path.dirname(path.join(root, output)), { recursive: true });
writeFileSync(path.join(root, output), JSON.stringify(report, null, 2) + "\n");
console.log(
  JSON.stringify(
    {
      output,
      counts: report.counts,
      findings: findings.length,
      evidenceMissing: findings
        .filter((f) => !f.evidencePresent)
        .map((f) => f.id),
    },
    null,
    2,
  ),
);
if (parseErrors.length || findings.some((f) => !f.evidencePresent))
  process.exitCode = 1;
