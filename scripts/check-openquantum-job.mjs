#!/usr/bin/env node
// No CLI credential, URL or arbitrary job argument. Checks the user-selected job.
import { createOpenQuantumClient } from "../server/openQuantumClient.js";
if (process.argv.length !== 2) {
  console.error(
    "Usage: node [--env-file=.env.openquantum] scripts/check-openquantum-job.mjs",
  );
  process.exitCode = 2;
} else {
  const result = await createOpenQuantumClient().readSelectedJob();
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.providerMetadataVerified ? 0 : 1;
}
