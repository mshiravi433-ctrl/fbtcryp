import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readAiProviderResponse, safeAiHttpError } from '../server/aiProviderTransport.js';
import { extractProviderFinalText, validateFinalOutput } from '../server/aiFinalOutput.js';
import { executeProviderChat, routedChat, normalizeUsage, resetProviderHealth } from '../server/aiGateway.js';
import { centralAiRuntime } from '../server/aiCentralRuntime.js';
const originalEnv = { ...process.env }, originalFetch = globalThis.fetch;
afterEach(() => {
  for (const name of Object.keys(process.env)) if (!(name in originalEnv)) delete process.env[name];
  Object.assign(process.env, originalEnv); globalThis.fetch = originalFetch; resetProviderHealth();
});
const json = value => new Response(JSON.stringify(value));
const args = { user: 'test question', intelligence: 'balanced', model: 'unit-model' };
function enable() { Object.assign(process.env, {
  FBT_AI_PROVIDERS: 'all', GROQ_API_KEY: 'fixture-groq-only', GEMINI_API_KEY: 'fixture-gemini-only',
  ANTHROPIC_API_KEY: 'fixture-anthropic-only', CLOUDFLARE_API_TOKEN: 'fixture-cf-only',
  CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), AI_MAX_PROVIDER_CALLS: '1',
}); }
const finals = [
  ['openai', { choices: [{ message: { content: [{ type: 'text', text: 'پاسخ نهایی' }, { type: 'reasoning', text: 'non-final fixture' }] } }] }, 'پاسخ نهایی'],
  ['gemini', { candidates: [{ content: { parts: [{ thought: true, text: 'non-final fixture' }, { text: 'Final answer' }] } }] }, 'Final answer'],
  ['anthropic', { content: [{ type: 'thinking', thinking: 'non-final fixture' }, { type: 'text', text: 'Respuesta final' }] }, 'Respuesta final'],
  ['workersai', { result: { choices: [{ message: { content: [{ type: 'text', text: 'الإجابة النهائية' }] } }] } }, 'الإجابة النهائية'],
  ['responses', { status: 'completed', output: [{ type: 'reasoning', summary: [{ text: 'non-final fixture' }] }, { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Final answer' }] }] }, 'Final answer'],
];
for (const [kind, raw, expected] of finals) test(`${kind} extracts only final text, preserving its language`, () => {
  assert.equal(extractProviderFinalText(kind, raw), expected);
});
for (const raw of [
  { choices: [{ message: { content: {} } }] },
  { choices: [{ message: { content: ' \n ' } }] },
  { choices: [{ message: { reasoning: '{"answer":"non-final fixture"}' } }] },
  { choices: [{ message: { content: [{ type: 'image_url', image_url: 'private' }] } }] },
]) test('objects, whitespace, non-final fields and images are not an answer', () => {
  assert.throws(() => extractProviderFinalText('openai', raw), /EMPTY_AI_RESPONSE/);
});
for (const [kind, raw] of [
  ['openai', { choices: [{ finish_reason: 'length', message: { content: 'partial answer' } }] }],
  ['gemini', { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'partial answer' }] } }] }],
  ['anthropic', { stop_reason: 'max_tokens', content: [{ type: 'text', text: 'partial answer' }] }],
  ['workersai', { result: { choices: [{ finish_reason: 'length', message: { content: 'partial answer' } }] } }],
  ['responses', { status: 'incomplete', output: [] }],
]) test(`${kind} cannot present a token-truncated completion as complete`, () => {
  assert.throws(() => extractProviderFinalText(kind, raw), /AI_OUTPUT_TRUNCATED/);
});
for (const text of ['not JSON', '{"answer":', 'null', 'true', '1', '"an answer"']) test(`structured output rejects ${text}`, () => {
  assert.throws(() => validateFinalOutput(text, { json: true }), /AI_OUTPUT_INVALID_JSON/);
});
test('valid fenced structured output is normalized without requiring a repair inference', () => {
  assert.equal(validateFinalOutput('```json\n{"answer":"پاسخ"}\n```', { json: true }), '{"answer":"پاسخ"}');
  assert.equal(validateFinalOutput('[1,2]', { json: true }), '[1,2]');
});
test('unrequested remote tool calls are not promoted to executable output or final prose', () => {
  assert.throws(() => extractProviderFinalText('openai', { choices: [{ finish_reason: 'tool_calls', message: { content: 'execute', tool_calls: [{}] } }] }), /AI_OUTPUT_UNSUPPORTED/);
});
for (const [provider, index] of [['groq', 0], ['gemini', 1], ['anthropic', 2], ['workersai', 3]]) {
  test(`actual ${provider} gateway adapter uses final-output extraction`, async () => {
    enable(); globalThis.fetch = async () => json(finals[index][1]);
    const out = await executeProviderChat(provider, args);
    assert.equal(out.text, finals[index][2]);
    assert.equal(out.outputValidation.finalTextOnly, true);
    assert.equal(out.outputValidation.factualAccuracyVerified, false);
  });
}
test('malformed structured output never becomes a successful model result or cached answer', async () => {
  enable(); process.env.FBT_AI_PROVIDERS = 'groq'; let calls = 0;
  globalThis.fetch = async () => { calls++; return json({ choices: [{ message: { content: 'not JSON' } }] }); };
  const input = { ...args, json: true, cacheScope: 'fixture:contract-owner', cacheTtlMs: 10000 };
  const a = await routedChat(input), b = await routedChat(input);
  assert.equal(a.degraded, true); assert.equal(b.degraded, true);
  assert.notEqual(a.engine, 'external-model');
  assert.equal(calls, 2);
});
test('strict output validation accepts valid JSON at the real gateway boundary', async () => {
  enable(); globalThis.fetch = async () => json({ choices: [{ message: { content: '```json\n{"answer":"Final"}\n```' } }] });
  const out = await executeProviderChat('groq', { ...args, json: true });
  assert.equal(out.text, '{"answer":"Final"}');
  assert.equal(out.outputValidation.structuredJson, true);
});
for (const fetchImpl of [() => new Promise(() => {}), async () => new Response(new ReadableStream({ start() {} }))]) {
  test('deadline covers hung headers and hung bodies even if abort is ignored', async () => {
    const start = Date.now();
    await assert.rejects(readAiProviderResponse('https://example.invalid', {}, { fetchImpl, timeoutMs: 15 }), /AI_PROVIDER_TIMEOUT/);
    assert.ok(Date.now() - start < 2000);
  });
}
test('caller cancellation rejects promptly, without waiting for a noncooperating transport', async () => {
  const ctrl = new AbortController();
  const pending = readAiProviderResponse('https://example.invalid', {}, { signal: ctrl.signal, fetchImpl: () => new Promise(() => {}) });
  ctrl.abort(); await assert.rejects(pending, /ABORTED/);
});
test('pre-aborted requests start zero external work', async () => {
  const ctrl = new AbortController(); ctrl.abort();
  await assert.rejects(readAiProviderResponse('https://example.invalid', {}, { signal: ctrl.signal, fetchImpl: () => assert.fail('must not fetch') }), /ABORTED/);
});
for (const declared of [true, false]) test(`oversized response is bounded and stream canceled (declared=${declared})`, async () => {
  let canceled = false;
  const fetchImpl = async () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('x'.repeat(30))); }, cancel() { canceled = true; } }),
    { headers: declared ? { 'content-length': '30' } : {} });
  await assert.rejects(readAiProviderResponse('https://example.invalid', {}, { fetchImpl, maxBytes: 16 }), /AI_RESPONSE_TOO_LARGE/);
  assert.equal(canceled, true);
});
test('credential-bearing calls forbid redirects and HTTP errors redact their exact credential', async () => {
  let seen;
  await readAiProviderResponse('https://example.invalid', {}, { fetchImpl: async (_url, options) => { seen = options; return json({ ok: true }); } });
  assert.equal(seen.redirect, 'error');
  const err = safeAiHttpError(401, 'Auth rejected: fixture-secret-no-prefix', { Authorization: 'Bearer fixture-secret-no-prefix' });
  assert.equal(err.status, 401); assert.ok(!err.message.includes('fixture-secret-no-prefix'));
});
test('provider JSON/network failures do not echo arbitrary body or transport error text', async () => {
  for (const fetchImpl of [async () => new Response('fixture-private-body'), async () => { throw Error('fixture-private-error'); }]) {
    await assert.rejects(readAiProviderResponse('https://example.invalid', {}, { fetchImpl }), err => !err.message.includes('fixture-private'));
  }
});
test('a never-settling provider body cannot permanently occupy a central inference slot', async () => {
  enable();
  globalThis.fetch = async () => new Response(new ReadableStream({ start() {} }));
  await assert.rejects(executeProviderChat('groq', { ...args, timeout: 20 }));
  assert.equal(centralAiRuntime.status().active, 0);
});
test('missing, null, boolean, fractional and unsafe usage counts remain unknown, not free/zero', () => {
  for (const value of [null, '', false, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) assert.equal(normalizeUsage({ input_tokens: value, output_tokens: value }), null);
  assert.deepEqual(normalizeUsage({ input_tokens: 0, output_tokens: 0 }), { inputTokens: 0, outputTokens: 0, totalTokens: 0 });
});
