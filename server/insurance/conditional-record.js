/** Insert only a missing derived record, provided its authoritative aggregate
 * has not changed. No Blob fallback, no lock deletion, no financial replay. */
import { upstashConfigured, upstashCommand, blobStorageKey } from '../blobCache.js';
import { isProduction } from './env.js';
const fail = () => Object.assign(new Error('RECEIPT_STORE_UNAVAILABLE'), { code:'RECEIPT_STORE_UNAVAILABLE' });
const key = (kind,id) => blobStorageKey(`kv:insurance:${kind}:${String(id).toLowerCase()}`);
export async function insertDerivedRecord({kind,id,value,guardKind,guardId,guardValue,read,write}) {
  if (!upstashConfigured()) {
    if (isProduction) throw fail();
    // Development/test only. Production always uses the Redis CAS below.
    if (JSON.stringify(await read(guardKind,guardId)) !== JSON.stringify(guardValue) || await read(kind,id) != null) return false;
    await write(kind,id,value);return true;
  }
  const guardKey=key(guardKind,guardId), targetKey=key(kind,id);
  const answer=await upstashCommand(['GET',guardKey]);
  if(!answer.ok)throw fail();
  let current;try{current=JSON.parse(answer.result);}catch{return false;}
  if(!current || current.expires <= Date.now() || JSON.stringify(current.value)!==JSON.stringify(guardValue))return false;
  const ttl=365*86400000,now=Date.now();
  const script="if redis.call('GET',KEYS[1])~=ARGV[1] or redis.call('EXISTS',KEYS[2])==1 then return 0 end; redis.call('SET',KEYS[2],ARGV[2],'PX',ARGV[3]); return 1";
  const result=await upstashCommand(['EVAL',script,'2',guardKey,targetKey,answer.result,JSON.stringify({value,expires:now+ttl,at:now}),String(ttl)]);
  if(!result.ok)throw fail();
  return Number(result.result)===1;
}
