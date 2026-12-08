// Shared browser/server arithmetic. Counts never become financial observations,
// model weights, probabilities of profit, or proof of hardware/entanglement.
export const BELL_COUNTS_SCHEMA = "fbt.quantum-counts.v1";
export const MAX_COUNTS_BYTES = 32768;
const STATES = ["00", "01", "10", "11"];
export function analyzeBellCounts(input) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("COUNTS_INVALID");
  const keys = Object.keys(input);
  if (
    !keys.length ||
    keys.length > 4 ||
    keys.some((key) => !STATES.includes(key))
  )
    throw Error("COUNTS_INVALID");
  const counts = Object.fromEntries(
    STATES.map((state) => [
      state,
      Object.hasOwn(input, state) ? input[state] : 0,
    ]),
  );
  if (
    Object.values(counts).some(
      (value) => !Number.isSafeInteger(value) || value < 0 || value > 1000000,
    )
  )
    throw Error("COUNTS_INVALID");
  const shots = Object.values(counts).reduce((a, b) => a + b, 0);
  if (shots < 1 || shots > 1000000) throw Error("COUNTS_INVALID");
  const probabilities = Object.fromEntries(
    STATES.map((state) => [state, counts[state] / shots]),
  );
  const equalBitFraction = probabilities["00"] + probabilities["11"];
  return {
    schema: BELL_COUNTS_SCHEMA,
    counts,
    shots,
    probabilities,
    uniqueStates: STATES.filter((state) => counts[state] > 0).length,
    equalBitFraction,
    unequalBitFraction: (counts["01"] + counts["10"]) / shots,
    entropyBits: -Object.values(probabilities).reduce(
      (sum, p) => sum + (p > 0 ? p * Math.log2(p) : 0),
      0,
    ),
    scope: "two-bit-experiment-only",
    jobId: null,
    backend: null,
    executedAt: null,
    qpuExecutionVerified: false,
    entanglementVerified: false,
    quantumAdvantageClaimed: false,
    financialResearchConnected: false,
    changesCouncilVerdict: false,
    jobSubmissionEnabled: false,
    canExecute: false,
    canSign: false,
    canMoveFunds: false,
  };
}
export function parseBellCounts(text) {
  if (
    typeof text !== "string" ||
    new TextEncoder().encode(text).length > MAX_COUNTS_BYTES
  )
    throw Error("COUNTS_INVALID");
  try {
    return analyzeBellCounts(JSON.parse(text));
  } catch {
    throw Error("COUNTS_INVALID");
  }
}
