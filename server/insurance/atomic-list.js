/** Bounded atomic append/dedupe. Legacy lists seed a new Redis key once.
 * Requires draining legacy writers at rollout; Blob is not a CAS fallback.
 */
import { createHash } from 'node:crypto';
import { upstashConfigured, upstashCommand } from '../blobCache.js';
import { isProduction } from './env.js';
const queues = new Map();
const keyFor = (key) => `insurance:list:v2:${createHash('sha256').update(key).digest('hex')}`;
const unavailable = () => Object.assign(new Error('RECEIPT_STORE_UNAVAILABLE'), { code: 'RECEIPT_STORE_UNAVAILABLE' });
const parse = (raw) => { const rows = JSON.parse(raw); if (!Array.isArray(rows)) throw unavailable(); return rows; };
async function command(args) {
  const result = await upstashCommand(args);
  if (!result.ok) throw unavailable();
  return result.result;
}
export async function readAtomicList({ key, readLegacy }) {
  if (upstashConfigured()) {
    const raw = await command(['GET', keyFor(key)]);
    if (raw != null) return parse(raw);
  }
  return await readLegacy() || [];
}
export async function appendAtomicList({ key, item, idField = '', limit, rejectOverflow = false, readLegacy, writeLegacy }) {
  if (upstashConfigured()) {
    const seed = await readLegacy() || [];
    const script = `local raw=redis.call('GET',KEYS[1]); local rows=cjson.decode(raw or ARGV[1]);
local item=cjson.decode(ARGV[2]); local field=ARGV[3]; local exists=false;
for _,r in ipairs(rows) do if (field=='' and r==item) or (field~='' and r[field]==item[field]) then exists=true; break end end;
if not exists then table.insert(rows,item) end;
if #rows>tonumber(ARGV[4]) and ARGV[5]=='1' then return redis.error_reply('LIST_CAPACITY_REQUIRES_RECONCILIATION') end;
while #rows>tonumber(ARGV[4]) do table.remove(rows,1) end;
local next=cjson.encode(rows); redis.call('SET',KEYS[1],next); return next`;
    return parse(await command(['EVAL', script, '1', keyFor(key), JSON.stringify(seed), JSON.stringify(item), idField, String(limit), rejectOverflow?'1':'0']));
  }
  if (isProduction) throw unavailable();
  // Development-only serialization; data stays in the existing test/local KV.
  const prior = queues.get(key) || Promise.resolve();
  const run = prior.catch(() => {}).then(async () => {
    const rows = [...(await readLegacy() || [])];
    if (!rows.some((r) => idField ? r[idField] === item[idField] : r === item)) rows.push(item);
    if (rejectOverflow && rows.length > limit) throw unavailable();
    const next = rows.slice(-limit); await writeLegacy(next); return next;
  });
  queues.set(key, run);
  try { return await run; } finally { if (queues.get(key) === run) queues.delete(key); }
}
