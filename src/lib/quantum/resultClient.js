import { apiBase } from "../apiBase.js";
import {
  analyzeBellCounts,
  BELL_COUNTS_SCHEMA,
  MAX_COUNTS_BYTES,
} from "./bellCounts.js";

// One bounded application GET, never a provider call or a credential check.
export async function loadPublishedQuantumResult({
  signal,
  fetchImpl = fetch,
  timeoutMs = 8000,
} = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  let reader, timer;
  const run = async () => {
    const response = await fetchImpl(
      `${apiBase()}/research/openquantum/result`,
      {
        signal: controller.signal,
        cache: "no-store",
        headers: { accept: "application/json" },
      },
    );
    if (
      !response.ok ||
      Number(response.headers.get("content-length")) > MAX_COUNTS_BYTES
    )
      throw Error();
    reader = response.body?.getReader();
    if (!reader) throw Error();
    const chunks = [];
    let size = 0;
    while (true) {
      if (controller.signal.aborted) throw Error();
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_COUNTS_BYTES) throw Error();
      chunks.push(value);
    }
    if (controller.signal.aborted) throw Error();
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    const raw = payload?.result;
    if (
      payload?.ok !== true ||
      raw?.schema !== BELL_COUNTS_SCHEMA ||
      raw?.sourceMode !== "published-user-import" ||
      !/^[a-f0-9]{64}$/.test(raw.rawCountsSha256)
    )
      throw Error();
    return {
      ...analyzeBellCounts(raw.counts),
      sourceMode: "published-user-import",
      rawCountsSha256: raw.rawCountsSha256,
    };
  };
  try {
    return await Promise.race([
      run(),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => {
            abort();
            reject(Error());
          },
          Number.isFinite(timeoutMs)
            ? Math.max(100, Math.min(8000, timeoutMs))
            : 8000,
        );
      }),
    ]);
  } catch {
    throw Error("QUANTUM_RESULT_UNAVAILABLE");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    controller.abort();
    if (reader) void reader.cancel().catch(() => {});
  }
}
