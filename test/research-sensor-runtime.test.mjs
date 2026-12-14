import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  readQuantumResearch,
  setQuantumResearchSource,
  quantumResearchSourceAttached,
} from "../server/researchSensorRuntime.js";
import { quantumCortexRead } from "../server/quantumBridge.js";
const now = Date.now();
function fixture() {
  const patch = JSON.parse(
    fs.readFileSync(
      new URL("../quantum/fixtures/quantum-patch-sample.json", import.meta.url),
    ),
  );
  return { ...patch, at: now, symbol: "ETH" };
}
test("production has no sample or remote feed fallback", async () => {
  assert.equal(quantumResearchSourceAttached(), false);
  assert.equal(
    (await readQuantumResearch({ assets: ["ETH"] })).code,
    "QUANTUM_SOURCE_NOT_ATTACHED",
  );
});
test("trusted-code injection can be attached and detached without storing a patch", async () => {
  setQuantumResearchSource(async () => fixture());
  assert.equal(quantumResearchSourceAttached(), true);
  const result = await readQuantumResearch({ assets: ["ETH"] }, { now });
  assert.equal(result.status, "descriptive");
  assert.equal(result.changesCouncilVerdict, false);
  assert.equal(result.canExecute, false);
  assert.equal(result.canSign, false);
  assert.equal(result.qpuAccessVerified, false);
  setQuantumResearchSource(null);
  assert.equal(quantumResearchSourceAttached(), false);
});
test("freshness, future time and exact single-asset matching gate the sensor", async () => {
  const read = (patch, assets = ["ETH"]) =>
    readQuantumResearch({ assets }, { now, source: async () => patch });
  assert.equal(
    (await read({ ...fixture(), at: now - 300001 })).code,
    "QUANTUM_TIME_INVALID",
  );
  assert.equal(
    (await read({ ...fixture(), at: now + 60001 })).code,
    "QUANTUM_TIME_INVALID",
  );
  assert.equal(
    (await read({ ...fixture(), symbol: "BTC" })).code,
    "QUANTUM_ASSET_MISMATCH",
  );
  assert.equal(
    (await read(fixture(), ["ETH", "BTC"])).code,
    "QUANTUM_EXACT_ASSET_REQUIRED",
  );
  assert.equal(
    (await read(fixture(), [])).code,
    "QUANTUM_EXACT_ASSET_REQUIRED",
  );
});
test("partial approximate patches with null entropies no longer throw or claim a direction", async () => {
  const patch = fixture();
  patch.readout.entropyHalf = null;
  patch.readout.entropyOneAvg = null;
  patch.provenance.exact = false;
  patch.provenance.engine = "classical-approx";
  patch.honesty.approximation = "none of the quantum state was observed";
  assert.doesNotThrow(() => quantumCortexRead(patch));
  assert.equal(quantumCortexRead(patch).usable, false);
  assert.equal(
    (
      await readQuantumResearch(
        { assets: ["ETH"] },
        { now, source: async () => patch },
      )
    ).code,
    "QUANTUM_DESCRIPTIVE_OR_APPROXIMATE",
  );
});
test("malformed patches, unsafe execution laws, hung sources and thrown secrets fail closed", async () => {
  const patch = fixture();
  patch.laws.canExecute = true;
  for (const source of [
    async () => patch,
    async () => ({ invalid: true }),
    async () => {
      throw new Error("secret-token-do-not-echo");
    },
  ]) {
    const result = await readQuantumResearch(
      { assets: ["ETH"] },
      { now, source },
    );
    assert.equal(result.code, "QUANTUM_PATCH_INVALID_OR_SOURCE_FAILED");
    assert.ok(!JSON.stringify(result).includes("secret-token"));
  }
  assert.equal(
    (
      await readQuantumResearch(
        { assets: ["ETH"] },
        { now, timeoutMs: 5, source: () => new Promise(() => {}) },
      )
    ).code,
    "QUANTUM_SOURCE_TIMEOUT",
  );
});
test("central brain passes the classified asset to the gated supplement without changing its verdict", async () => {
  const { createCentralBrain } = await import(
    "../src/lib/intent-ai/orchestrator/centralBrain.js"
  );
  let assetsSeen;
  const message = "Analyze ETH market trend today";
  const withSensor = await createCentralBrain({
    cortexReader: async ({ assets }) => {
      assetsSeen = assets;
      return {
        usable: false,
        quantum: await readQuantumResearch(
          { assets },
          { now, source: async () => fixture() },
        ),
      };
    },
  }).run({
    owner: "research-supplement-test",
    message,
    recordTurnMemory: false,
  });
  const without = await createCentralBrain({}).run({
    owner: "research-supplement-test",
    message,
    recordTurnMemory: false,
  });
  assert.deepEqual(assetsSeen, ["ETH"]);
  assert.equal(withSensor.cortex.read.quantum.status, "descriptive");
  assert.equal(withSensor.cortex.read.quantum.canExecute, false);
  assert.equal(withSensor.answer, without.answer);
  assert.equal(
    withSensor.decision?.verdict ?? null,
    without.decision?.verdict ?? null,
  );
});
test("malformed asset lists and invalid clocks cannot bypass freshness checks", async () => {
  const source = async () => fixture();
  assert.equal(
    (await readQuantumResearch({ assets: "ETH" }, { now, source })).code,
    "QUANTUM_EXACT_ASSET_REQUIRED",
  );
  assert.equal(
    (await readQuantumResearch({ assets: ["ETH"] }, { now: NaN, source })).code,
    "QUANTUM_TIME_INVALID",
  );
});
