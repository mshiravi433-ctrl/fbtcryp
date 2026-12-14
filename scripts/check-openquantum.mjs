#!/usr/bin/env node
// Trusted operator CLI. Environment credentials only; never CLI secret flags.
import { createOpenQuantumClient } from "../server/openQuantumClient.js";
const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--check-connection") || args.length > 1) {
  console.error(
    "Usage: node [--env-file=.env.openquantum] scripts/check-openquantum.mjs [--check-connection]",
  );
  process.exitCode = 2;
} else {
  const client = createOpenQuantumClient();
  const result = args.includes("--check-connection")
    ? await client.checkConnection()
    : client.status();
  console.log(JSON.stringify(result, null, 2));
  process.exitCode =
    result.configured && result.status !== "unavailable" ? 0 : 1;
}
