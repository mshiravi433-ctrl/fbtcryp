/** Bounded inference response transport. Limits cover headers AND body reads,
 * including custom transports that ignore AbortSignal. No retry or billing here.
 */
export const AI_RESPONSE_MAX_BYTES = 2 * 1024 * 1024;
const failure = code => Object.assign(new Error(code), { code });
export async function readAiProviderResponse(url, options = {}, {
  timeoutMs = 35000, signal = null, fetchImpl = globalThis.fetch,
  maxBytes = AI_RESPONSE_MAX_BYTES,
} = {}) {
  const controller = new AbortController();
  let timer, reader, rejectAbort;
  const aborted = new Promise((_, reject) => { rejectAbort = reject; });
  const abort = () => { controller.abort(); rejectAbort(failure('ABORTED')); };
  const deadline = Number.isFinite(timeoutMs) ? Math.max(1, Math.min(55000, timeoutMs)) : 35000;
  if (signal?.aborted) throw failure('ABORTED');
  signal?.addEventListener('abort', abort, { once: true });
  const run = async () => {
    const response = await fetchImpl(url, { ...options, redirect: 'error', signal: controller.signal });
    if (controller.signal.aborted) throw failure('ABORTED');
    const limit = Math.min(AI_RESPONSE_MAX_BYTES, Number.isFinite(maxBytes) ? Math.max(1, maxBytes) : AI_RESPONSE_MAX_BYTES);
    reader = response.body?.getReader?.();
    if (Number(response.headers?.get?.('content-length')) > limit) throw failure('AI_RESPONSE_TOO_LARGE');
    let text, value;
    if (reader) {
      const chunks = []; let size = 0;
      for (;;) {
        const { value: bytes, done } = await reader.read();
        if (controller.signal.aborted) throw failure('ABORTED');
        if (done) break;
        size += bytes.byteLength;
        if (size > limit) throw failure('AI_RESPONSE_TOO_LARGE');
        chunks.push(bytes);
      }
      text = Buffer.concat(chunks).toString('utf8');
    } else if (typeof response.text === 'function') {
      // Compatibility for injected transports without a ReadableStream.
      text = await response.text();
    } else {
      try { value = await response.json(); text = JSON.stringify(value); }
      catch { throw failure('AI_RESPONSE_INVALID_JSON'); }
    }
    if (controller.signal.aborted) throw failure('ABORTED');
    if (typeof text !== 'string' || Buffer.byteLength(text) > limit) throw failure('AI_RESPONSE_TOO_LARGE');
    if (value === undefined) {
      try { value = JSON.parse(text); }
      catch { if (response.ok) throw failure('AI_RESPONSE_INVALID_JSON'); }
    }
    return { ok: response.ok, status: response.status, headers: response.headers, value, text };
  };
  try {
    return await Promise.race([run(), aborted, new Promise((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(failure('AI_PROVIDER_TIMEOUT')); }, deadline);
    })]);
  } catch (error) {
    if (['ABORTED', 'AI_PROVIDER_TIMEOUT', 'AI_RESPONSE_TOO_LARGE', 'AI_RESPONSE_INVALID_JSON'].includes(error?.code)) throw error;
    if (controller.signal.aborted) throw failure(signal?.aborted ? 'ABORTED' : 'AI_PROVIDER_TIMEOUT');
    throw failure('AI_PROVIDER_NETWORK');
  } finally {
    clearTimeout(timer); signal?.removeEventListener('abort', abort);
    controller.abort();
    if (reader) void reader.cancel().catch(() => {});
  }
}

/** Keep semantic diagnostics, but never echo credential headers in errors. */
export function safeAiHttpError(status, text, requestHeaders = {}) {
  let safe = String(text || '');
  const entries = typeof requestHeaders.entries === 'function' ? [...requestHeaders.entries()] : Object.entries(requestHeaders);
  for (const [name, value] of entries) {
    if (!/authorization|api[-_]?key|token|secret/i.test(name) || !value) continue;
    const full = String(value);
    for (const secret of [full, full.replace(/^Bearer\s+/i, '')]) {
      if (secret) safe = safe.split(secret).join('[REDACTED]');
    }
  }
  safe = safe.replace(/\b(?:sk-|gsk_|sk-ant-)[A-Za-z0-9_-]{8,}/g, '[REDACTED]');
  const error = new Error(`HTTP ${status}: ${safe.slice(0, 300)}`);
  error.status = status;
  return error;
}
