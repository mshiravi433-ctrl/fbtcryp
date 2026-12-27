import { analyzeProviderTrade } from '../intent-ai/agentHub/client.js';
import { AI_CLIENT_CODES, parseProposals } from './aiClient.js';

/** Reuse a sealed Hub key, but NEVER reuse an external chat answer as an order.
 * The desk builds fresh market context; the returned JSON goes through the
 * exact same proposal validator/caps as direct BYOK, then human approval.
 */
export async function requestHubProposals({ providerId, messages, limits, transport = analyzeProviderTrade }) {
  if (typeof providerId !== 'string' || !/^[a-z0-9-]{1,40}$/.test(providerId)) return { ok: false, code: AI_CLIENT_CODES.NO_KEY };
  let analysis;
  try { analysis = JSON.parse(messages.find(m => m.role === 'user').content); }
  catch { return { ok: false, code: AI_CLIENT_CODES.BAD_OUTPUT }; }
  try {
    const out = await transport(providerId, analysis);
    if (!out?.ok) return { ok: false, code: out?.code || AI_CLIENT_CODES.NETWORK };
    return { ...parseProposals(out.answer, limits), attribution: out.attribution, model: out.model };
  } catch { return { ok: false, code: AI_CLIENT_CODES.NETWORK }; }
}
