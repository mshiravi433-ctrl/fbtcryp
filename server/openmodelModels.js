/** Public price discovery + process-local round robin. Unknown prices are never free. */
export const OPENMODEL_CATALOG_URL = 'https://api.openmodel.ai/web/v1/models';
const TTL_MS = 60_000;
let models = [], expiresAt = 0, retryAt = 0, pending = null, cursor = 0;
const cooldowns = new Map();

export const openModelAutoEnabled = (env = process.env) => String(env.OPENMODEL_MODEL || '').trim().toLowerCase() === 'auto';

export function isVerifiedFreeResponsesModel(model) {
  if (typeof model?.key !== 'string' || !model.key.trim() || model.public_api_available !== true
    || !Array.isArray(model.supported_protocols) || !model.supported_protocols.includes('responses')) return false;
  const prices = model.prices;
  if (!prices || prices.input_cost_per_token !== 0 || prices.output_cost_per_token !== 0) return false;
  if (prices.tiered_pricing !== undefined && (!Array.isArray(prices.tiered_pricing)
    || prices.tiered_pricing.some(tier => !tier || tier.input_cost_per_token !== 0 || tier.output_cost_per_token !== 0))) return false;
  // Conservative: reject paid/unknown cache, reasoning, tiers and tool prices too.
  const zeroCosts = value => Object.entries(value).every(([key, item]) => {
    if (/cost/i.test(key) && key !== 'server_tool_costs') return typeof item === 'number' && item === 0;
    if (key === 'server_tool_costs' && (!item || typeof item !== 'object' || Array.isArray(item))) return false;
    return item && typeof item === 'object' ? zeroCosts(item) : true;
  });
  return zeroCosts(prices);
}

export async function prepareOpenModelModels({ fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  if (now() < expiresAt) return;
  if (pending) return pending;
  if (now() < retryAt) throw new Error('OPENMODEL_CATALOG_UNAVAILABLE');
  pending = (async () => {
    const signal = AbortSignal.timeout(5000); // Whole paginated read, not 5s per page.
    const found = [];
    let pages = 1;
    for (let page = 1; page <= pages; page++) {
      const res = await fetchImpl(`${OPENMODEL_CATALOG_URL}?page=${page}`, { signal });
      if (!res.ok) throw new Error('OPENMODEL_CATALOG_UNAVAILABLE');
      const raw = await res.json();
      if (raw?.success !== true || !Array.isArray(raw.data)) throw new Error('OPENMODEL_CATALOG_INVALID');
      const pagination = raw.meta?.pagination;
      if (!Number.isInteger(pagination?.totalPages) || pagination.totalPages < 1 || pagination.totalPages > 10
        || pagination.page !== page || (page > 1 && pagination.totalPages !== pages)) throw new Error('OPENMODEL_CATALOG_INVALID');
      pages = pagination.totalPages;
      found.push(...raw.data.filter(isVerifiedFreeResponsesModel).map(item => item.key.trim()));
    }
    models = [...new Set(found)].sort();
    expiresAt = now() + TTL_MS;
    retryAt = 0;
    for (const id of cooldowns.keys()) if (!models.includes(id)) cooldowns.delete(id);
  })().catch(() => {
    models = []; expiresAt = 0; retryAt = now() + 30_000;
    throw new Error('OPENMODEL_CATALOG_UNAVAILABLE'); // Never echo an upstream body.
  }).finally(() => { pending = null; });
  return pending;
}

export function openModelCandidates(requested = null, { env = process.env, advance = false, now = Date.now() } = {}) {
  if (!openModelAutoEnabled(env)) {
    const model = String(requested || env.OPENMODEL_MODEL || '').trim();
    return model ? [model] : [];
  }
  if (now >= expiresAt) return [];
  const allowlist = String(env.OPENMODEL_MODELS || '').split(/[\s,;]+/).filter(Boolean);
  const eligible = models.filter(id => (!allowlist.length || allowlist.includes(id)) && (cooldowns.get(id) || 0) <= now);
  if (requested && requested !== 'auto') return eligible.includes(requested) ? [requested] : [];
  if (!eligible.length) return [];
  const start = cursor % eligible.length;
  if (advance) cursor = (start + 1) % eligible.length;
  const n = Number(env.OPENMODEL_MODEL_ATTEMPTS || 3);
  const cap = Number.isInteger(n) && n > 0 ? Math.min(n, 3) : 3;
  return [...eligible.slice(start), ...eligible.slice(0, start)].slice(0, cap);
}

export function coolDownOpenModel(model, seconds = 60, now = Date.now()) {
  cooldowns.set(model, now + Math.min(600, Math.max(1, seconds || 60)) * 1000);
}

/** Test-only process state reset. Never stores credentials. */
export function resetOpenModelModelsForTests() {
  models = []; expiresAt = 0; retryAt = 0; cursor = 0; pending = null; cooldowns.clear();
}
