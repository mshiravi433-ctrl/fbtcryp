#!/usr/bin/env node
import { readFileSync, statSync } from "node:fs";
import { verifyFinancialAudit } from "../src/lib/intent-ai/financialAuditVerifier.js";
const args = process.argv.slice(2),
  file = args[0],
  head = args.includes("--head") ? args[args.indexOf("--head") + 1] : null;
try {
  if (!file || file.startsWith("--"))
    throw Error(
      "Usage: node scripts/verify-financial-audit.mjs export.json [--head 0x...]",
    );
  if (statSync(file).size > 10000000) throw Error("AUDIT_FILE_MAX_10MB");
  const document = JSON.parse(readFileSync(file, "utf8"));
  let providerForChain = null;
  if (process.env.FINANCIAL_AUDIT_RPC) {
    const u = new URL(process.env.FINANCIAL_AUDIT_RPC);
    if (u.protocol !== "https:") throw Error("HTTPS_READ_RPC_REQUIRED");
    const { JsonRpcProvider } = await import("ethers");
    const p = new JsonRpcProvider(u.href);
    providerForChain = async (chainId) => {
      if (chainId !== 1) throw Error("UNSUPPORTED_AUDIT_CHAIN");
      return p;
    };
  }
  const result = await verifyFinancialAudit({
    document,
    providerForChain,
    expectedHead: head,
  });
  console.log(JSON.stringify(result, null, 2));
  if (result.unverifiedReceipts) process.exitCode = 1;
} catch (error) {
  console.error(
    JSON.stringify({ ok: false, code: String(error.message).slice(0, 180) }),
  );
  process.exitCode = 1;
}
