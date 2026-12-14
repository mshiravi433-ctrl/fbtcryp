/** Strict opt-in zero-price model boundary. Not a pricing guarantee outside this profile. */
export const FREE_LLM_PROFILE = 'free-llm-v1';
export const FREE_LLM_PROVIDERS = Object.freeze({
  openrouterfree: { key: 'OPENROUTER_API_KEY', modelKey: 'OPENROUTER_FREE_MODEL', model: 'openrouter/free' },
  openmodel: { key: 'OPENMODEL_API_KEY', modelKey: 'OPENMODEL_MODEL', model: 'auto' }
});
export function freeLlmSettings(provider) {
  const p = FREE_LLM_PROVIDERS[provider];
  if (!p) throw new Error('FREE_PROVIDER_NOT_SUPPORTED');
  return { FBT_AI_RUNTIME_PROFILE: FREE_LLM_PROFILE, FBT_AI_FREE_PROVIDER: provider,
    FBT_AI_PROVIDERS: `${provider},internal`, AI_PRIMARY_PROVIDER: provider, [p.modelKey]: p.model };
}
export function assertFreeModelPolicy(provider, model, env = process.env) {
  if (env.FBT_AI_RUNTIME_PROFILE !== FREE_LLM_PROFILE || provider === 'internal') return;
  const allowed = env.FBT_AI_FREE_PROVIDER;
  const valid = provider === allowed && (provider === 'openrouterfree'
    ? model === 'openrouter/free' || typeof model === 'string' && model.endsWith(':free')
    : provider === 'openmodel' && env.OPENMODEL_MODEL === 'auto');
  if (!valid) throw Object.assign(new Error('FREE_MODEL_POLICY_REQUIRED'), { code: 'FREE_MODEL_POLICY_REQUIRED', reasonCode: 'FREE_MODEL_POLICY_REQUIRED' });
  // OpenModel candidate membership/zero pricing is independently checked against its live catalog by the gateway.
}
