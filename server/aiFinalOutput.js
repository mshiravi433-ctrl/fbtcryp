/** Public answer extraction, not model self-grading. Never promote a thinking,
 * tool-call or arbitrary object block into final user-visible answer text.
 */
const fail = code => { throw Object.assign(new Error(code), { code }); };
const blocks = (value, types) => {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  return value.filter(part => part && part.thought !== true && types.includes(part.type)
    && typeof part.text === 'string').map(part => part.text).join('');
};
export function extractProviderFinalText(kind, raw) {
  let text = '', finish;
  if (kind === 'openai') {
    const choice = raw?.choices?.[0];
    finish = choice?.finish_reason;
    text = blocks(choice?.message?.content, ['text', 'output_text']);
  } else if (kind === 'gemini') {
    const candidate = raw?.candidates?.[0];
    finish = candidate?.finishReason;
    if (raw?.promptFeedback?.blockReason) fail('EMPTY_GEMINI_RESPONSE');
    text = (Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [])
      .filter(part => part?.thought !== true && typeof part?.text === 'string')
      .map(part => part.text).join('');
  } else if (kind === 'anthropic') {
    finish = raw?.stop_reason;
    text = blocks(raw?.content, ['text']);
  } else if (kind === 'workersai') {
    const result = raw?.result || raw;
    const choice = result?.choices?.[0];
    finish = choice?.finish_reason;
    text = typeof result?.response === 'string' && result.response.trim() ? result.response
      : blocks(choice?.message?.content, ['text', 'output_text'])
        || (typeof result?.output_text === 'string' ? result.output_text : '');
  } else if (kind === 'responses') {
    if (raw?.status === 'incomplete') fail('AI_OUTPUT_TRUNCATED');
    if (!raw || raw.error || (raw.status && raw.status !== 'completed')) fail('OPENMODEL_RESPONSE_NOT_COMPLETED');
    const content = (Array.isArray(raw.output) ? raw.output : [])
      .filter(item => item?.type === 'message' && item.role === 'assistant')
      .flatMap(item => Array.isArray(item.content) ? item.content : []);
    if (content.some(part => part?.type === 'refusal')) fail('OPENMODEL_RESPONSE_REFUSED');
    text = blocks(content, ['output_text']);
  } else fail('AI_OUTPUT_UNSUPPORTED');
  if (['length', 'max_tokens', 'MAX_TOKENS', 'model_length'].includes(finish)) fail('AI_OUTPUT_TRUNCATED');
  if (['tool_calls', 'function_call', 'tool_use'].includes(finish)) fail('AI_OUTPUT_UNSUPPORTED');
  if (!text.trim()) fail(`EMPTY_${kind === 'openai' || kind === 'responses' ? 'AI' : kind.toUpperCase()}_RESPONSE`);
  return text.trim();
}
export function validateFinalOutput(text, { json = false } = {}) {
  if (typeof text !== 'string' || !text.trim()) fail('EMPTY_AI_RESPONSE');
  if (!json) return text.trim();
  const clean = text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1');
  let value;
  try { value = JSON.parse(clean); } catch { fail('AI_OUTPUT_INVALID_JSON'); }
  if (value === null || typeof value !== 'object') fail('AI_OUTPUT_INVALID_JSON');
  return clean;
}
