/** Real Redis Lua, not an EVAL reimplementation. Local subprocess or CI service. */
import { beforeAll, afterAll, it, expect, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { redisCommand } from '../helpers/redis-resp.mjs';
const m = vi.hoisted(() => ({ endpoint: null, beforeConditionalEval: null }));
vi.mock('../../server/blobCache.js', () => ({ blobStorageKey: (key)=>'ai-cache/'+encodeURIComponent(key).replace(/%/g,'_')+'.json', upstashConfigured: () => true,
  upstashCommand: async(args) => { if(args[0]==='EVAL' && args[2]==='2' && m.beforeConditionalEval)await m.beforeConditionalEval();return redisCommand(args, m.endpoint); } }));
vi.mock('../../server/insurance/env.js', () => ({ isProduction: true }));
import { reserveOperation, withOperationLock } from '../../server/insurance/operation-idempotency.js';
import { insertDerivedRecord } from '../../server/insurance/conditional-record.js';
import { blobStorageKey } from '../../server/blobCache.js';
import { reservePurchase } from '../../server/insurance/purchase-idempotency.js';
import { appendAtomicList, readAtomicList } from '../../server/insurance/atomic-list.js';
let server;
beforeAll(async () => {
  if (process.env.REDIS_TEST_PORT) m.endpoint={host:'127.0.0.1',port:Number(process.env.REDIS_TEST_PORT)};
  else {
    const socket=`/tmp/fbt-redis-${randomUUID()}.sock`; m.endpoint={path:socket};
    server=spawn(process.env.REDIS_SERVER_BIN || 'redis-server',['--port','0','--unixsocket',socket,'--save','','--appendonly','no'],{stdio:['ignore','pipe','pipe']});
    await Promise.race([new Promise((resolve,reject)=>{
      server.on('error',reject); server.stdout.on('data',(data)=>{if(String(data).includes('ready to accept connections')||String(data).includes('Ready to accept connections'))resolve();});
      server.on('exit',()=>reject(new Error('Redis exited before readiness')));
    }),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Redis startup timeout')),5000).unref())]);
  }
  expect(await redisCommand(['PING'],m.endpoint)).toMatchObject({ok:true,result:'PONG'});
},10000);
afterAll(async()=>{if(server && server.exitCode==null){const exited=once(server,'exit');server.kill('SIGTERM');await exited;}});
const input=()=>({operation:'payout',owner:randomUUID(),resourceId:randomUUID(),fingerprint:'exact-request'});
it('only one of 40 concurrent Redis callers can commit a resource, then replays its result',async()=>{
  let release;const wait=new Promise((r)=>{release=r;});let entered;const started=new Promise((r)=>{entered=r;});
  const args=input(),commit=vi.fn(async()=>{entered();await wait;return{paid:'one'};});
  const first=reserveOperation({...args,commit});await started;
  const duplicates=await Promise.all(Array.from({length:40},()=>reserveOperation({...args,commit})));
  expect(duplicates.every((r)=>!r.ok&&r.code==='OPERATION_IN_PROGRESS')).toBe(true);
  release();await first;
  expect(await reserveOperation({...args,commit})).toMatchObject({ok:true,replay:true,result:{paid:'one'}});
  expect(commit).toHaveBeenCalledOnce();
});
it('atomically seeds legacy owner indexes, keeps all concurrent appends and deduplicates retries',async()=>{
  const opts={key:randomUUID(),limit:200,readLegacy:async()=>['legacy'],writeLegacy:async()=>{throw new Error('remote must not use Blob');}};
  await Promise.all(Array.from({length:50},(_,n)=>appendAtomicList({...opts,item:`id-${n}`})));
  await Promise.all(Array.from({length:10},()=>appendAtomicList({...opts,item:'id-1'})));
  const rows=await readAtomicList(opts);expect(rows).toHaveLength(51);expect(new Set(rows).size).toBe(51);expect(rows).toContain('legacy');
});
it('bounds atomic event history without cjson empty-array or duplicate-id corruption',async()=>{
  const opts={key:randomUUID(),limit:5,idField:'id',readLegacy:async()=>[],writeLegacy:async()=>{}};
  for(let n=0;n<8;n++)await appendAtomicList({...opts,item:{id:`ev-${n}`,value:n}});
  await appendAtomicList({...opts,item:{id:'ev-7',value:99}});
  expect((await readAtomicList(opts)).map((r)=>r.value)).toEqual([3,4,5,6,7]);
});
it('retains uncertain writes, releases declared safe failures, and serializes coverage locks in actual Redis',async()=>{
  const args=input();await expect(reserveOperation({...args,commit:async()=>{throw new Error('unknown partial');}})).rejects.toThrow();
  expect(await reserveOperation({...args,commit:vi.fn()})).toMatchObject({ok:false,code:'OPERATION_IN_PROGRESS'});
  const safe=input();await expect(reserveOperation({...safe,safeFailures:['NOT_MINED'],commit:async()=>{throw Object.assign(new Error('pending'),{code:'NOT_MINED'});}})).rejects.toThrow();
  expect(await reserveOperation({...safe,commit:async()=>({done:true})})).toMatchObject({ok:true});
  const lock=input();let release;let entered;const begun=new Promise((r)=>{entered=r;});const wait=new Promise((r)=>{release=r;});
  const first=withOperationLock({...lock,commit:async()=>{entered();await wait;}});await begun;
  await expect(withOperationLock({...lock,commit:vi.fn()})).rejects.toMatchObject({code:'OPERATION_IN_PROGRESS'});
  release();await first;expect(await withOperationLock({...lock,commit:async()=>'next'})).toBe('next');
});

it('CAS-finalizes only proved complete operations, never re-executes the commit',async()=>{
  const args=input(),commit=vi.fn(async()=>{throw new Error('ack lost');});
  await expect(reserveOperation({...args,commit})).rejects.toThrow();
  const results=await Promise.all(Array.from({length:12},()=>reserveOperation({...args,commit,recover:async()=>({paid:'proved'})})));
  expect(results.every((r)=>r.ok&&r.result.paid==='proved')).toBe(true);expect(commit).toHaveBeenCalledOnce();
});

it('fails closed on a real connection failure without running a financial callback', async()=>{
  const endpoint=m.endpoint;m.endpoint={path:`/tmp/missing-redis-${randomUUID()}.sock`};const commit=vi.fn();
  try {await expect(reserveOperation({...input(),commit})).rejects.toMatchObject({code:'RECEIPT_STORE_UNAVAILABLE'});expect(commit).not.toHaveBeenCalled();}
  finally {m.endpoint=endpoint;}
});

it('recovers a completed purchase with real Redis CAS under concurrent retries without another preparation',async()=>{
  const args={owner:randomUUID(),quoteId:randomUUID(),fingerprint:'original'};
  const commit=vi.fn(async()=>{throw new Error('final acknowledgement lost');});
  await expect(reservePurchase({...args,commit})).rejects.toThrow();
  expect(await reservePurchase({...args,commit,recover:async()=>null})).toMatchObject({ok:false,code:'PURCHASE_IN_PROGRESS'});
  const results=await Promise.all(Array.from({length:20},()=>reservePurchase({...args,commit,recover:async()=>({coverageId:'proved',prepared:{unsigned:true}})})));
  expect(results.every((r)=>r.ok&&r.replay&&r.result.coverageId==='proved')).toBe(true);
  expect(commit).toHaveBeenCalledOnce();
  expect(await reservePurchase({...args,fingerprint:'changed',commit})).toMatchObject({ok:false,code:'IDEMPOTENCY_CONFLICT'});
});

it('inserts missing activation bookkeeping once with real Redis CAS; refuses a changed guard or existing ledger',async()=>{
  const id=randomUUID(),guard={owner:'owner',status:'ACTIVE',startedAt:1,expiresAt:Date.now()+100000};
  const guardKey=blobStorageKey(`kv:insurance:coverage:${id}`),targetKey=blobStorageKey(`kv:insurance:provider-ledger:coverage-${id}`);
  const seed=async(value)=>redisCommand(['SET',guardKey,JSON.stringify({value,expires:Date.now()+100000})],m.endpoint);
  await seed(guard);
  const args={kind:'provider-ledger',id:`coverage-${id}`,value:guard,guardKind:'coverage',guardId:id,guardValue:guard};
  const results=await Promise.all(Array.from({length:20},()=>insertDerivedRecord(args)));
  expect(results.filter(Boolean)).toHaveLength(1);
  const stored=await redisCommand(['GET',targetKey],m.endpoint);expect(JSON.parse(stored.result).value).toEqual(guard);
  expect(await insertDerivedRecord({...args,value:{...guard,status:'other'}})).toBe(false);
  await redisCommand(['DEL',targetKey],m.endpoint);await seed({...guard,status:'CANCELLED'});
  expect(await insertDerivedRecord(args)).toBe(false);
  expect((await redisCommand(['GET',targetKey],m.endpoint)).result).toBeNull();
});

it('refuses a coverage cancelled between GET and EVAL without recreating its activation ledger',async()=>{
  const id=randomUUID(),guard={coverageId:id,status:'ACTIVE'},guardKey=blobStorageKey(`kv:insurance:coverage:${id}`);
  const seed=async(value)=>redisCommand(['SET',guardKey,JSON.stringify({value,expires:Date.now()+100000})],m.endpoint);
  await seed(guard);
  m.beforeConditionalEval=()=>seed({...guard,status:'CANCELLED'});
  try {
    expect(await insertDerivedRecord({kind:'provider-ledger',id:`coverage-${id}`,value:guard,guardKind:'coverage',guardId:id,guardValue:guard})).toBe(false);
    expect((await redisCommand(['GET',blobStorageKey(`kv:insurance:provider-ledger:coverage-${id}`)],m.endpoint)).result).toBeNull();
  } finally {m.beforeConditionalEval=null;}
});
it('does not treat an unavailable derived-record store as an empty record',async()=>{
  const endpoint=m.endpoint;m.endpoint={path:`/tmp/missing-redis-${randomUUID()}.sock`};
  try {await expect(insertDerivedRecord({kind:'provider-ledger',id:'missing',value:{},guardKind:'coverage',guardId:'missing',guardValue:{}})).rejects.toMatchObject({code:'RECEIPT_STORE_UNAVAILABLE'});}
  finally{m.endpoint=endpoint;}
});

it('never silently evicts tracked active coverage when its bounded index reaches capacity',async()=>{
  const opts={key:randomUUID(),limit:2,rejectOverflow:true,readLegacy:async()=>['active-1'],writeLegacy:async()=>{}};
  await appendAtomicList({...opts,item:'active-2'});
  await expect(appendAtomicList({...opts,item:'active-3'})).rejects.toMatchObject({code:'RECEIPT_STORE_UNAVAILABLE'});
  expect(await readAtomicList(opts)).toEqual(['active-1','active-2']);
  await appendAtomicList({...opts,item:'active-2'});expect(await readAtomicList(opts)).toHaveLength(2);
});
