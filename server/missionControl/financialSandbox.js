/** Phase 4 PAPER-ONLY rehearsal. No wallet, signer, calldata or broadcaster.
 * Adapter fixtures are server-injected, must explicitly declare synthetic data,
 * and cannot promote a rehearsal into the existing Intent OS wallet flow.
 */
import { randomUUID, createHash } from 'node:crypto';
import { MissionError } from './store.js';
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail = (code, status = 400) => { throw new MissionError(code, status); };
const exact = (o, keys) => {
  if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).some(k => !keys.includes(k))) fail('PAPER_INVALID_FIELDS');
};
const integer = (n, low, high) => Number.isSafeInteger(n) && n >= low && n <= high;
const units = v => typeof v === 'string' && /^[1-9][0-9]{0,77}$/.test(v) && BigInt(v) < 2n ** 256n;
const address = v => typeof v === 'string' && /^0x[a-fA-F0-9]{40}$/.test(v) && !/^0x0{40}$/i.test(v);
const keyOK = v => typeof v === 'string' && /^[A-Za-z0-9_-]{8,100}$/.test(v);
const flags = Object.freeze({ mode: 'paper-only', synthetic: true, canSign: false, canMoveFunds: false, financialAuthority: false, transactionSubmitted: false });
function normalize(intent, limits) {
  exact(intent, ['chainId', 'wallet', 'recipient', 'router', 'tokenIn', 'tokenOut', 'amountIn']);
  exact(limits, ['maxNotionalUsdCents', 'maxGasUsdCents', 'maxSlippageBps', 'expiresAt']);
  if (![1, 10, 8453, 42161, 137].includes(intent.chainId) || !units(intent.amountIn)
    || !['wallet', 'recipient', 'router', 'tokenIn', 'tokenOut'].every(k => address(intent[k]))) fail('PAPER_INVALID_INTENT');
  const normalized = Object.fromEntries(Object.entries(intent).map(([k, v]) => [k, k === 'chainId' || k === 'amountIn' ? v : v.toLowerCase()]));
  // This first slice supports only same-wallet EVM swaps, no arbitrary transfers.
  if (normalized.wallet !== normalized.recipient || normalized.tokenIn === normalized.tokenOut) fail('PAPER_UNSUPPORTED_SCOPE');
  if (!integer(limits.maxNotionalUsdCents, 1, 100000000) || !integer(limits.maxGasUsdCents, 0, 100000)
    || !integer(limits.maxSlippageBps, 0, 500) || !Number.isSafeInteger(limits.expiresAt)) fail('PAPER_INVALID_LIMITS');
  return { intent: { chainId: normalized.chainId, wallet: normalized.wallet, recipient: normalized.recipient, router: normalized.router,
    tokenIn: normalized.tokenIn, tokenOut: normalized.tokenOut, amountIn: normalized.amountIn },
  limits: { maxNotionalUsdCents: limits.maxNotionalUsdCents, maxGasUsdCents: limits.maxGasUsdCents,
    maxSlippageBps: limits.maxSlippageBps, expiresAt: limits.expiresAt } };
}
function fresh(observedAt, expiresAt, at) {
  return Number.isSafeInteger(observedAt) && Number.isSafeInteger(expiresAt) && observedAt <= at
    && at - observedAt <= 30000 && expiresAt > at && expiresAt <= observedAt + 60000;
}
function quoteFor(raw, intent, limits, at) {
  if (!raw || raw.synthetic !== true || raw.source !== 'synthetic-fixture') fail('PAPER_NON_SYNTHETIC_SOURCE_FORBIDDEN');
  if (!fresh(raw.observedAt, raw.expiresAt, at)) fail('PAPER_QUOTE_EXPIRED');
  if (['chainId', 'wallet', 'recipient', 'router', 'tokenIn', 'tokenOut', 'amountIn'].some(k => raw[k] !== intent[k])) fail('PAPER_QUOTE_SCOPE_MISMATCH');
  if (!units(raw.amountOut) || !units(raw.minOut) || BigInt(raw.minOut) > BigInt(raw.amountOut)
    || BigInt(raw.minOut) * 10000n < BigInt(raw.amountOut) * BigInt(10000 - limits.maxSlippageBps)) fail('PAPER_SLIPPAGE_EXCEEDED');
  if (!integer(raw.notionalUsdCents, 1, limits.maxNotionalUsdCents) || !integer(raw.gasUsdCents, 0, limits.maxGasUsdCents)) fail('PAPER_BUDGET_EXCEEDED');
  if (!integer(raw.blockNumber, 1, Number.MAX_SAFE_INTEGER) || !/^0x[a-f0-9]{64}$/.test(raw.blockHash)) fail('PAPER_BLOCK_REQUIRED');
  return { ...intent, source: raw.source, synthetic: true, amountOut: raw.amountOut, minOut: raw.minOut,
    notionalUsdCents: raw.notionalUsdCents, gasUsdCents: raw.gasUsdCents,
    observedAt: raw.observedAt, expiresAt: raw.expiresAt, blockNumber: raw.blockNumber, blockHash: raw.blockHash };
}
function checkSimulation(raw, quote, at) {
  if (!raw || raw.synthetic !== true || raw.quoteDigest !== digest(quote) || raw.blockHash !== quote.blockHash
    || !fresh(raw.observedAt, raw.expiresAt, at) || raw.ok !== true || raw.balanceSufficient !== true || raw.allowanceSufficient !== true) fail('PAPER_SIMULATION_REJECTED');
  return { synthetic: true, quoteDigest: raw.quoteDigest, blockHash: raw.blockHash, observedAt: raw.observedAt,
    expiresAt: raw.expiresAt, ok: true, balanceSufficient: true, allowanceSufficient: true };
}
export const paperQuoteDigest = digest;

export function createFinancialSandbox({ store, adapters = {}, now = Date.now, adapterTimeoutMs = 5000 }) {
  const { db } = store;
  if (!integer(adapterTimeoutMs, 1, 10000)) fail('PAPER_INVALID_ADAPTER_TIMEOUT');
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='paper_schema'").get()) {
    const versions = db.prepare('SELECT version FROM paper_schema').all();
    if (versions.length !== 1 || versions[0].version !== 1) fail('PAPER_SCHEMA_UNSUPPORTED', 503);
  }
  const invoke = async (fn, arg) => {
    const controller = new AbortController(); let timer;
    try {
      return await Promise.race([
        Promise.resolve().then(() => fn(structuredClone(arg), { signal: controller.signal })),
        new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new MissionError('PAPER_ADAPTER_TIMEOUT', 503)); }, adapterTimeoutMs); })
      ]);
    } catch (error) {
      if (error?.code === 'PAPER_ADAPTER_TIMEOUT') throw error;
      fail('PAPER_ADAPTER_FAILED', 503);
    } finally { clearTimeout(timer); }
  };
  // Separate, explicitly versioned schema; do not change the forecast DB version.
  try { db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS paper_schema (version INTEGER PRIMARY KEY CHECK(version=1));
    INSERT OR IGNORE INTO paper_schema VALUES(1);
    CREATE TABLE IF NOT EXISTS paper_proposals (id TEXT PRIMARY KEY,owner TEXT NOT NULL,mission_id TEXT NOT NULL REFERENCES missions(id),
      request_key TEXT NOT NULL,fingerprint TEXT NOT NULL,terms TEXT NOT NULL,sha256 TEXT NOT NULL,UNIQUE(owner,request_key));
    CREATE TABLE IF NOT EXISTS paper_grants (id TEXT PRIMARY KEY,owner TEXT NOT NULL,proposal_id TEXT NOT NULL UNIQUE REFERENCES paper_proposals(id),
      terms_digest TEXT NOT NULL,expires_at INTEGER NOT NULL,revoked_at INTEGER,consumed_at INTEGER);
    CREATE TABLE IF NOT EXISTS paper_runs (id TEXT PRIMARY KEY,owner TEXT NOT NULL,request_key TEXT NOT NULL,fingerprint TEXT NOT NULL,
      proposal_id TEXT NOT NULL UNIQUE REFERENCES paper_proposals(id),receipt TEXT NOT NULL,sha256 TEXT NOT NULL,UNIQUE(owner,request_key));
    CREATE TRIGGER IF NOT EXISTS paper_grant_terms_immutable BEFORE UPDATE OF id,owner,proposal_id,terms_digest,expires_at ON paper_grants BEGIN SELECT RAISE(ABORT,'PAPER_GRANT_IMMUTABLE'); END;
    CREATE TRIGGER IF NOT EXISTS paper_grant_monotonic BEFORE UPDATE ON paper_grants
      WHEN (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NOT OLD.revoked_at) OR (OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS NOT OLD.consumed_at)
      BEGIN SELECT RAISE(ABORT,'PAPER_GRANT_IMMUTABLE'); END;
    CREATE TRIGGER IF NOT EXISTS paper_grant_no_delete BEFORE DELETE ON paper_grants BEGIN SELECT RAISE(ABORT,'PAPER_GRANT_IMMUTABLE'); END;
    CREATE TRIGGER IF NOT EXISTS paper_terms_immutable BEFORE UPDATE ON paper_proposals BEGIN SELECT RAISE(ABORT,'PAPER_TERMS_IMMUTABLE'); END;
    CREATE TRIGGER IF NOT EXISTS paper_terms_no_delete BEFORE DELETE ON paper_proposals BEGIN SELECT RAISE(ABORT,'PAPER_TERMS_IMMUTABLE'); END;
    CREATE TRIGGER IF NOT EXISTS paper_receipt_immutable BEFORE UPDATE ON paper_runs BEGIN SELECT RAISE(ABORT,'PAPER_RECEIPT_IMMUTABLE'); END;
    CREATE TRIGGER IF NOT EXISTS paper_receipt_no_delete BEFORE DELETE ON paper_runs BEGIN SELECT RAISE(ABORT,'PAPER_RECEIPT_IMMUTABLE'); END;
    COMMIT;`); } catch (error) { try { db.exec('ROLLBACK'); } catch {} throw error; }
  const configured = typeof adapters.quote === 'function' && typeof adapters.simulate === 'function';
  const read = row => {
    if (!row) fail('PAPER_NOT_FOUND', 404);
    const text = row.terms ?? row.receipt, value = JSON.parse(text);
    if (digest(value) !== row.sha256) fail('PAPER_DIGEST_MISMATCH', 409);
    return value;
  };
  function active(owner, missionId) {
    if (store.getState('emergency-stop', false) || store.getState(`emergency-stop:${owner}`, false)
      || store.getState('agent-stop:execution_guard', false) || store.getState(`agent-stop:${owner}:execution_guard`, false)) fail('EMERGENCY_STOP', 403);
    const m = store.mission(missionId, owner);
    if (m.kind !== 'trade_request' || m.status !== 'Waiting Approval') fail('PAPER_MISSION_NOT_REVIEWABLE', 409);
  }
  function get(owner, id) { return read(db.prepare('SELECT * FROM paper_proposals WHERE owner=? AND id=?').get(owner, id)); }
  const validTime = (terms, at) => {
    if (terms.limits.expiresAt <= at || !fresh(terms.quote.observedAt, terms.quote.expiresAt, at)) fail('PAPER_QUOTE_EXPIRED', 409);
  };
  async function prepare(owner, body) {
    exact(body, ['missionId', 'idempotencyKey', 'intent', 'limits']);
    if (!keyOK(body.idempotencyKey) || typeof body.missionId !== 'string') fail('PAPER_INVALID_REQUEST');
    const { intent, limits } = normalize(body.intent, body.limits);
    const fp = digest({ missionId: body.missionId, intent, limits });
    const prior = db.prepare('SELECT * FROM paper_proposals WHERE owner=? AND request_key=?').get(owner, body.idempotencyKey);
    if (prior) { if (prior.fingerprint !== fp) fail('PAPER_IDEMPOTENCY_CONFLICT', 409); return { proposal: read(prior), termsDigest: prior.sha256, replayed: true, ...flags }; }
    active(owner, body.missionId);
    if (limits.expiresAt <= now() || limits.expiresAt > now() + 300000) fail('PAPER_INVALID_EXPIRY');
    if (!configured) fail('PAPER_ADAPTER_UNAVAILABLE', 503);
    const quote = quoteFor(await invoke(adapters.quote, intent), intent, limits, now());
    const simulation = checkSimulation(await invoke(adapters.simulate, quote), quote, now());
    return store.tx(() => {
      active(owner, body.missionId);
      const existing = db.prepare('SELECT * FROM paper_proposals WHERE owner=? AND request_key=?').get(owner, body.idempotencyKey);
      if (existing) { if (existing.fingerprint !== fp) fail('PAPER_IDEMPOTENCY_CONFLICT', 409); return { proposal: read(existing), termsDigest: existing.sha256, replayed: true, ...flags }; }
      const terms = { schema: 'fbt.paper-proposal.v1', id: `paper_${randomUUID()}`, owner, missionId: body.missionId,
        intent, limits, quote, simulation, createdAt: now(), ...flags };
      validTime(terms, now()); checkSimulation(simulation, quote, now());
      const sha = digest(terms);
      db.prepare('INSERT INTO paper_proposals VALUES(?,?,?,?,?,?,?)').run(terms.id, owner, body.missionId, body.idempotencyKey, fp, JSON.stringify(terms), sha);
      store.event(owner, 'financial.paper.prepared', { proposalId: terms.id, digest: sha, ...flags }, body.missionId);
      return { proposal: terms, termsDigest: sha, replayed: false, ...flags };
    });
  }
  function consent(owner, id, body) {
    exact(body, ['termsDigest', 'confirm']);
    if (body.confirm !== 'PAPER_ONLY_NO_TRANSACTION') fail('PAPER_EXPLICIT_CONSENT_REQUIRED', 403);
    return store.tx(() => {
      const terms = get(owner, id); active(owner, terms.missionId); validTime(terms, now());
      checkSimulation(terms.simulation, terms.quote, now());
      if (body.termsDigest !== digest(terms)) fail('PAPER_REVIEW_DIGEST_MISMATCH', 409);
      const old = db.prepare('SELECT * FROM paper_grants WHERE proposal_id=?').get(id);
      if (old) {
        if (old.revoked_at != null || old.consumed_at != null) fail('PAPER_GRANT_INACTIVE', 409);
        return { grantId: old.id, expiresAt: old.expires_at, ...flags };
      }
      const grantId = `paper_grant_${randomUUID()}`, expiresAt = Math.min(terms.limits.expiresAt, terms.quote.expiresAt);
      db.prepare('INSERT INTO paper_grants VALUES(?,?,?,?,?,NULL,NULL)').run(grantId, owner, id, body.termsDigest, expiresAt);
      store.event(owner, 'financial.paper.consent', { proposalId: id, grantId, ...flags }, terms.missionId);
      return { grantId, expiresAt, ...flags };
    });
  }
  function revoke(owner, grantId) {
    return store.tx(() => {
      const row = db.prepare('SELECT * FROM paper_grants WHERE owner=? AND id=?').get(owner, grantId);
      if (!row) fail('PAPER_NOT_FOUND', 404);
      db.prepare('UPDATE paper_grants SET revoked_at=COALESCE(revoked_at,?) WHERE id=?').run(now(), grantId);
      store.event(owner, 'financial.paper.revoked', { grantId, ...flags });
      return { revoked: true, ...flags };
    });
  }
  function revokeAll(owner = null, { stop = false } = {}) {
    return store.tx(() => {
      // Persist the kill flag and revocation together: restart/release cannot
      // expose a crash window with stopped-but-still-active paper grants.
      if (stop) store.setState(owner == null ? 'emergency-stop' : `emergency-stop:${owner}`, true);
      const changed = owner == null ? db.prepare('UPDATE paper_grants SET revoked_at=? WHERE revoked_at IS NULL').run(now()).changes
        : db.prepare('UPDATE paper_grants SET revoked_at=? WHERE owner=? AND revoked_at IS NULL').run(now(), owner).changes;
      store.event(owner || 'system', 'financial.paper.revoked_on_stop', { changed, ...flags }); return changed;
    });
  }
  const grantFor = (owner, id, terms) => {
    const g = db.prepare('SELECT * FROM paper_grants WHERE owner=? AND id=? AND proposal_id=?').get(owner, id, terms.id);
    if (!g || g.revoked_at != null || g.consumed_at != null || g.expires_at <= now() || g.terms_digest !== digest(terms)) fail('PAPER_GRANT_INACTIVE', 403);
    return g;
  };
  async function dryRun(owner, id, body) {
    exact(body, ['grantId', 'idempotencyKey']);
    if (!keyOK(body.idempotencyKey) || typeof body.grantId !== 'string') fail('PAPER_INVALID_REQUEST');
    const fp = digest({ id, grantId: body.grantId });
    const priorRun = () => {
      const r = db.prepare('SELECT * FROM paper_runs WHERE owner=? AND request_key=?').get(owner, body.idempotencyKey);
      if (!r) return null;
      if (r.fingerprint !== fp) fail('PAPER_IDEMPOTENCY_CONFLICT', 409);
      return { receipt: read(r), replayed: true, ...flags };
    };
    const old = priorRun(); if (old) return old; // Historical receipt, never a new action.
    const terms = get(owner, id); active(owner, terms.missionId); validTime(terms, now()); grantFor(owner, body.grantId, terms);
    if (!configured) fail('PAPER_ADAPTER_UNAVAILABLE', 503);
    const simulation = checkSimulation(await invoke(adapters.simulate, terms.quote), terms.quote, now());
    return store.tx(() => {
      const old = priorRun(); if (old) return old;
      active(owner, terms.missionId); validTime(terms, now()); grantFor(owner, body.grantId, terms);
      checkSimulation(simulation, terms.quote, now());
      if (db.prepare('SELECT 1 FROM paper_runs WHERE proposal_id=?').get(id)) fail('PAPER_ALREADY_REHEARSED', 409);
      const receipt = { schema: 'fbt.paper-receipt.v1', id: `paper_run_${randomUUID()}`, proposalId: id, grantId: body.grantId,
        termsDigest: digest(terms), simulation, status: 'PAPER_REHEARSED_NOT_EXECUTED', rehearsedAt: now(),
        walletSignatureRequiredForAnyRealAction: true, liveExecutionAvailable: false, ...flags };
      db.prepare('UPDATE paper_grants SET consumed_at=? WHERE id=? AND consumed_at IS NULL AND revoked_at IS NULL').run(now(), body.grantId);
      db.prepare('INSERT INTO paper_runs VALUES(?,?,?,?,?,?,?)').run(receipt.id, owner, body.idempotencyKey, fp, id, JSON.stringify(receipt), digest(receipt));
      store.event(owner, 'financial.paper.rehearsed', { receiptId: receipt.id, proposalId: id, ...flags }, terms.missionId);
      return { receipt, replayed: false, ...flags };
    });
  }
  return { prepare, get: (owner, id) => { const proposal = get(owner, id); return { proposal, termsDigest: digest(proposal), ...flags }; }, consent, revoke, revokeAll, dryRun,
    status: () => ({ configured, ...flags, supportedScope: 'synthetic-same-wallet-evm-swap', supportedChainIds: [1, 10, 8453, 42161, 137], liveExecutionAvailable: false }) };
}
