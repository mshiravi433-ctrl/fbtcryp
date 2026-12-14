// Optional, trusted-code-injected research sensor. No HTTP write route, remote
// URL fetch, fixture fallback, wallet data, signing, or self-modifying code.
import { validateQuantumPatch, quantumCortexRead } from "./quantumBridge.js";
let patchSource = null;
export function setQuantumResearchSource(source) {
  patchSource = typeof source === "function" ? source : null;
  return patchSource !== null;
}
export function quantumResearchSourceAttached() {
  return patchSource !== null;
}
export async function readQuantumResearch(
  { assets = [] } = {},
  { now = Date.now(), timeoutMs = 800, source = patchSource } = {},
) {
  const unavailable = (code) => ({
    schema: "fbt.quantum-supplement.v1",
    status: "unavailable",
    code,
    canExecute: false,
    canSign: false,
    canMoveFunds: false,
  });
  if (typeof source !== "function")
    return unavailable("QUANTUM_SOURCE_NOT_ATTACHED");
  if (!Number.isFinite(now)) return unavailable("QUANTUM_TIME_INVALID");
  if (!Array.isArray(assets)) return unavailable("QUANTUM_EXACT_ASSET_REQUIRED");
  const selected = [
    ...new Set(
      assets.filter(
        (asset) =>
          typeof asset === "string" && /^[A-Z0-9_-]{2,24}$/.test(asset),
      ),
    ),
  ];
  if (selected.length !== 1) return unavailable("QUANTUM_EXACT_ASSET_REQUIRED");
  let timer;
  try {
    const patch = await Promise.race([
      Promise.resolve().then(() => source({ assets: selected })),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("QUANTUM_SOURCE_TIMEOUT")),
          Math.max(1, Math.min(2000, timeoutMs)),
        );
      }),
    ]);
    validateQuantumPatch(patch);
    if (patch.symbol !== selected[0])
      return unavailable("QUANTUM_ASSET_MISMATCH");
    const at =
      typeof patch.at === "number"
        ? patch.at
        : typeof patch.at === "string"
          ? Date.parse(patch.at)
          : NaN;
    if (
      !Number.isFinite(at) ||
      at <= 0 ||
      now - at > 300000 ||
      at > now + 60000
    )
      return unavailable("QUANTUM_TIME_INVALID");
    const read = quantumCortexRead(patch);
    if (!read.usable) return unavailable("QUANTUM_DESCRIPTIVE_OR_APPROXIMATE");
    return {
      schema: "fbt.quantum-supplement.v1",
      status: "descriptive",
      symbol: patch.symbol,
      at,
      direction: read.directional,
      probability: read.probability,
      quantumAdvantageClaimed: false,
      qpuAccessVerified: false,
      changesCouncilVerdict: false,
      canExecute: false,
      canSign: false,
      canMoveFunds: false,
    };
  } catch (error) {
    return unavailable(
      error?.message === "QUANTUM_SOURCE_TIMEOUT"
        ? error.message
        : "QUANTUM_PATCH_INVALID_OR_SOURCE_FAILED",
    );
  } finally {
    clearTimeout(timer);
  }
}
