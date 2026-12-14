/** Server-only OpenModel Responses transport. No SDK or retries inside this transport; gateway owns model rotation. */
export const OPENMODEL_RESPONSES_URL = 'https://api.openmodel.ai/v1/responses';

function bounded(value, fallback, ceiling) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.max(1, Math.min(Math.floor(n), ceiling)) : fallback;
}

export async function callOpenModelResponses({
  apiKey, model, system = '', user = '', maxTokens = 800, json = false,
  timeout = 12000, signal = null, env = process.env, fetchImpl = globalThis.fetch
}) {
  if (!apiKey || !model) throw new Error('OPENMODEL_CONFIG_REQUIRED');
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  if (signal?.aborted) ctrl.abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const timeoutMs = Math.min(bounded(timeout, 12000, 30000), bounded(env.OPENMODEL_TIMEOUT_MS, 12000, 30000));
  const outputCap = bounded(env.OPENMODEL_MAX_OUTPUT_TOKENS, 800, 4096);
  const timer = setTimeout(abort, timeoutMs);
  try {
    const res = await fetchImpl(OPENMODEL_RESPONSES_URL, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model, instructions: system, input: user, stream: false, store: false,
        max_output_tokens: Math.min(bounded(maxTokens, 800, 4096), outputCap),
        ...(json ? { text: { format: { type: 'json_object' } } } : {})
      })
    });
    // Do not log upstream bodies: an error can echo prompts or credentials.
    if (!res.ok) {
      const error = new Error(`OpenModel HTTP ${res.status}`);
      error.status = res.status;
      // Inspect only machine-readable model scope; never log arbitrary error text.
      if (res.status === 429 || res.status === 403) {
        let detail;
        try { detail = (await res.json())?.error; } catch { /* unknown scope: stop */ }
        const code = detail?.code;
        const modelCode = ['model_quota_exceeded', 'model_rate_limit_exceeded', 'model_token_limit_exceeded'].includes(code);
        const scopedCode = detail?.scope === 'model' && ['quota_exceeded', 'rate_limit_exceeded', 'token_limit_exceeded'].includes(code);
        error.modelQuota = detail?.scope !== 'account' && (modelCode || scopedCode);
        const delay = Number(res.headers.get('retry-after'));
        error.retryAfterSeconds = Number.isFinite(delay) && delay > 0 ? Math.min(delay, 600) : 60;
      }
      throw error;
    }
    let raw;
    try { raw = await res.json(); } catch { throw new Error('OPENMODEL_INVALID_JSON_RESPONSE'); }
    if (!raw || raw.error || (raw.status && raw.status !== 'completed')) throw new Error('OPENMODEL_RESPONSE_NOT_COMPLETED');
    const content = (Array.isArray(raw.output) ? raw.output : [])
      .filter(item => item.type === 'message' && item.role === 'assistant')
      .flatMap(item => Array.isArray(item.content) ? item.content : []);
    if (content.some(part => part.type === 'refusal')) throw new Error('OPENMODEL_RESPONSE_REFUSED');
    const text = content.filter(part => part.type === 'output_text' && typeof part.text === 'string')
      .map(part => part.text).join('\n').trim();
    if (!text) throw new Error('EMPTY_AI_RESPONSE');
    return { text, usage: raw.usage ?? null };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
