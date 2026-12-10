/** Hash-chained administrative audit on the configured durable store.
 * A hash chain is NOT immutable storage: generic Blob/KV is mutable and
 * last-writer-wins across instances. Never attest WORM or a financial ledger. */
import { createHash } from "node:crypto";
import { blobConfigured } from "./blobCache.js";
import { storeGetFresh, storeSet } from "./store.js";
export const AUDIT_SCHEMA = "fbt.intent-audit.v1";
export const AUDIT_LOG_KEY = "intent-audit/v1/log.jsonl";
export const AUDIT_STATE_KEY = "intent-audit/v1/state.json";
const GENESIS = "0x" + "0".repeat(64);
const fail = (code) => ({
  ok: false,
  tampered: true,
  chainValid: false,
  code,
  immutable: false,
});
export function verifyAuditSnapshot(raw, state) {
  if (typeof raw !== "string" || raw.length > 10000000)
    return fail("AUDIT_LOG_MALFORMED_OR_TOO_LARGE");
  const lines = raw.trim() ? raw.trim().split("\n") : [];
  if (lines.length > 10000) return fail("AUDIT_ENTRY_LIMIT");
  if (!lines.length) {
    if (state != null && (state.entryCount !== 0 || state.rootHash != null))
      return fail("AUDIT_STATE_LOG_MISMATCH");
    return {
      ok: true,
      entryCount: 0,
      rootHash: null,
      tampered: false,
      chainValid: true,
      immutable: false,
    };
  }
  let previous = GENESIS,
    last = null;
  for (let i = 0; i < lines.length; i++) {
    let entry;
    try {
      entry = JSON.parse(lines[i]);
    } catch {
      return fail("AUDIT_LINE_CORRUPT");
    }
    if (
      !entry ||
      entry.schema !== AUDIT_SCHEMA ||
      entry.seq !== i + 1 ||
      entry.prevHash !== previous ||
      !Number.isFinite(entry.timestamp)
    )
      return fail("AUDIT_CHAIN_LINK_INVALID");
    previous = createHash("sha256")
      .update(previous + JSON.stringify(entry))
      .digest("hex");
    last = entry;
  }
  if (
    !state ||
    state.entryCount !== lines.length ||
    state.rootHash !== previous ||
    JSON.stringify(state.lastEntry) !== JSON.stringify(last)
  )
    return fail("AUDIT_ROOT_OR_COUNT_MISMATCH");
  return {
    ok: true,
    entryCount: lines.length,
    rootHash: previous,
    tampered: false,
    chainValid: true,
    immutable: false,
  };
}
async function snapshot() {
  const [raw, rawState] = await Promise.all([
    storeGetFresh(AUDIT_LOG_KEY, ""),
    storeGetFresh(AUDIT_STATE_KEY, null),
  ]);
  let state = null;
  if (rawState != null) {
    try {
      state = JSON.parse(rawState);
    } catch {
      throw Error("AUDIT_STATE_CORRUPT");
    }
  }
  return { raw, state };
}
let appendQueue = Promise.resolve();
export function auditAppend(entry) {
  const next = appendQueue.then(() => appendInner(entry));
  appendQueue = next.catch(() => {});
  return next;
}
async function appendInner(entry) {
  if (!blobConfigured())
    return {
      ok: false,
      code: "BLOB_NOT_CONFIGURED",
      detail:
        "A configured durable store is required; memory is not audit durability.",
    };
  if (!entry || typeof entry !== "object" || Array.isArray(entry))
    return { ok: false, code: "ENTRY_MALFORMED" };
  let serialized;
  try {
    serialized = JSON.stringify(entry);
  } catch {
    return { ok: false, code: "ENTRY_MALFORMED" };
  }
  if (/private.?key|seed.?phrase|mnemonic|raw.?secret/i.test(serialized))
    return { ok: false, code: "SECRET_IN_AUDIT_ENTRY" };
  try {
    const { raw, state } = await snapshot(),
      before = verifyAuditSnapshot(raw, state);
    if (!before.ok) return before;
    if (before.entryCount >= 10000 || raw.length + serialized.length > 9999000)
      return { ok: false, code: "AUDIT_ENTRY_LIMIT" };
    const prevHash = before.rootHash || GENESIS;
    const event = {
      ...entry,
      schema: AUDIT_SCHEMA,
      seq: before.entryCount + 1,
      prevHash,
      timestamp: Date.now(),
    };
    const rootHash = createHash("sha256")
      .update(prevHash + JSON.stringify(event))
      .digest("hex");
    const nextState = { rootHash, entryCount: event.seq, lastEntry: event };
    await storeSet(AUDIT_LOG_KEY, raw + JSON.stringify(event) + "\n");
    await storeSet(AUDIT_STATE_KEY, JSON.stringify(nextState));
    const check = await auditVerify();
    if (!check.ok || check.rootHash !== rootHash)
      return {
        ok: false,
        code: "AUDIT_WRITE_CONFLICT_OR_UNVERIFIED",
        immutable: false,
      };
    return {
      ok: true,
      schema: AUDIT_SCHEMA,
      seq: event.seq,
      rootHash,
      entryCount: event.seq,
      immutable: false,
      concurrency: "serialized-in-this-process-only",
    };
  } catch (error) {
    return {
      ok: false,
      code: String(error.message).slice(0, 100),
      immutable: false,
    };
  }
}
export async function auditVerify() {
  try {
    const { raw, state } = await snapshot();
    return verifyAuditSnapshot(raw, state);
  } catch (error) {
    return {
      ...fail("AUDIT_READ_UNVERIFIED"),
      detail: String(error.message).slice(0, 100),
    };
  }
}
export async function auditStatus() {
  const verified = await auditVerify();
  return {
    schema: AUDIT_SCHEMA,
    configured: blobConfigured(),
    rootHash: verified.ok ? verified.rootHash : null,
    entryCount: verified.ok ? verified.entryCount : null,
    durable: blobConfigured() && verified.ok && verified.entryCount > 0,
    chainValid: verified.chainValid === true,
    immutable: false,
    crossInstanceAtomic: false,
    code: verified.code || null,
  };
}
