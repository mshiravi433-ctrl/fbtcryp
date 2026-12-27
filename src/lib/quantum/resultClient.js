import { apiBase } from "../apiBase.js";
import {
  analyzeBellCounts,
  BELL_COUNTS_SCHEMA,
  MAX_COUNTS_BYTES,
} from "./bellCounts.js";

// Bounded same-application GETs only; never credentials or provider URLs.
async function readQuantumJson(path, { signal, fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  let reader, timer;
  const run = async () => {
    const response = await fetchImpl(
      `${apiBase()}/research/openquantum/${path}`,
      {
        signal: controller.signal,
        cache: "no-store",
        redirect: "error",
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
    return JSON.parse(new TextDecoder().decode(bytes));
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
    throw Error("QUANTUM_READ_UNAVAILABLE");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    controller.abort();
    if (reader) void reader.cancel().catch(() => {});
  }
}

export async function loadPublishedQuantumResult(options = {}) {
  try {
    const payload = await readQuantumJson('result', options);
    const raw = payload?.result;
    if (payload?.ok !== true || raw?.schema !== BELL_COUNTS_SCHEMA
      || raw?.sourceMode !== 'published-user-import'
      || !/^[a-f0-9]{64}$/.test(raw.rawCountsSha256)) throw Error();
    return {
      ...analyzeBellCounts(raw.counts),
      sourceMode: 'published-user-import',
      rawCountsSha256: raw.rawCountsSha256,
    };
  } catch { throw Error('QUANTUM_RESULT_UNAVAILABLE'); }
}

export async function loadQuantumConnectionSummary(options = {}) {
  try {
    const payload = await readQuantumJson('connection-summary', options);
    const raw = payload?.summary;
    if (payload?.ok !== true || raw?.schema !== 'fbt.openquantum-summary.v1'
      || raw?.sourceMode !== 'cached-operator-check') throw Error();
    const project = (entry, isJob) => {
      if (!['not-checked', 'metadata-verified', 'stale', 'unavailable'].includes(entry?.status)) throw Error();
      if (entry.checkedAt !== null && (!Number.isFinite(entry.checkedAt) || entry.checkedAt <= 0 || entry.checkedAt > 8640000000000000)) throw Error();
      const fresh = Number.isFinite(entry.checkedAt) && entry.checkedAt <= Date.now()
        && Date.now() - entry.checkedAt < 300000;
      const status = entry.status === 'metadata-verified' && !fresh ? 'stale' : entry.status;
      if (isJob && status === 'metadata-verified'
        && !['Pending', 'Queued', 'Running', 'Completed', 'Failed', 'Canceled'].includes(entry.providerState)) throw Error();
      return { status, checkedAt: entry.checkedAt,
        providerState: isJob && status === 'metadata-verified' ? entry.providerState : null };
    };
    return {
      schema: 'fbt.openquantum-summary.v1', sourceMode: 'cached-operator-check',
      connection: project(raw.connection, false), job: project(raw.job, true),
      countsMatched: false, qpuExecutionVerified: false,
      financialResearchConnected: false, jobSubmissionEnabled: false,
      canExecute: false, canSign: false, canMoveFunds: false,
    };
  } catch { throw Error('QUANTUM_SUMMARY_UNAVAILABLE'); }
}
