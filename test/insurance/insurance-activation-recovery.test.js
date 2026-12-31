import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({rows:new Map(),verify:vi.fn(),events:vi.fn(),track:vi.fn(),writes:[],checkpoint:null}));
vi.mock('../../server/insurance/store.js',()=>({getFresh:async(k,id)=>structuredClone(m.rows.get(`${k}:${id}`)??null),
  set:async(k,id,v)=>{m.writes.push(`${k}:${id}`);m.rows.set(`${k}:${id}`,structuredClone(v));},
  claimIdempotent:async({commit,recover})=>{
    if(m.checkpoint==='pending'){const result=await recover();return result?{ok:true,replay:true,result}:{ok:false,code:'OPERATION_IN_PROGRESS'};}
    return {ok:true,result:await commit()};
  }}));
vi.mock('../../server/insurance/indexer.js',()=>({verifyReceipt:(...a)=>m.verify(...a),coverageVerificationReady:()=>true}));
vi.mock('../../server/insurance/conditional-record.js',()=>({insertDerivedRecord:async({kind,id,value,guardKind,guardId,guardValue})=>{
  if(JSON.stringify(m.rows.get(`${guardKind}:${guardId}`))!==JSON.stringify(guardValue)||m.rows.has(`${kind}:${id}`))return false;
  m.writes.push(`${kind}:${id}`);m.rows.set(`${kind}:${id}`,structuredClone(value));return true;
}}));
vi.mock('../../server/insurance/monitoring.js',()=>({trackCoverageForIncidents:(...a)=>m.track(...a)}));
vi.mock('../../server/insurance/events.js',()=>({emit:(...a)=>m.events(...a)}));
vi.mock('../../server/insurance/env.js',async(importOriginal)=>({...await importOriginal(),isProduction:true}));
import {recoverActivation} from '../../server/insurance/activation-recovery.js';
import {activateCoverage} from '../../server/insurance/coverage.js';
const owner=`0x${'a'.repeat(40)}`,txHash=`0x${'1'.repeat(64)}`;
let cov;
beforeEach(()=>{
  m.rows.clear();m.writes=[];m.checkpoint=null;vi.resetAllMocks();
  cov={coverageId:'cov-repair',owner,providerId:'nexus-mutual',chainId:1,status:'ACTIVE',verificationVersion:2,txHash,coverId:'42',startedAt:1000,expiresAt:Date.now()+86400000,premiumMicro:'1000'};
  m.rows.set('coverage:cov-repair',structuredClone(cov));m.verify.mockResolvedValue({verified:true,method:'on-chain-confirmation',coverId:'42',startedAt:cov.startedAt,expiresAt:cov.expiresAt});
});
it('repairs the missing ledger/event with fresh proof without rewriting or extending coverage',async()=>{
  const before=structuredClone(cov);
  expect(await recoverActivation({coverageId:cov.coverageId,owner,txHash})).toMatchObject({recovered:true,coverage:before});
  expect(m.writes).toEqual(['provider-ledger:coverage-cov-repair']);
  expect(m.rows.get('coverage:cov-repair')).toEqual(before);
  expect(m.events).toHaveBeenCalledWith(expect.objectContaining({id:'coverage-activated:cov-repair',type:'CoverageActivated'}));
});
it('wires a pending reservation recovery to repaired bookkeeping, not a second activation commit',async()=>{
  m.checkpoint='pending';expect(await activateCoverage({coverageId:cov.coverageId,owner,txHash,chainId:1})).toMatchObject({recovered:true,already:true});
  expect(m.writes.some(k=>k==='coverage:cov-repair')).toBe(false);expect(m.verify).toHaveBeenCalledOnce();
});
it.each(['owner','hash','period','cover','unverified','cancelled','ledger','concurrentMutation','sandbox'])('refuses unknown/mismatching %s rather than overwriting financial state',async(field)=>{
  let who=owner,hash=txHash;
  if(field==='owner')who=`0x${'b'.repeat(40)}`;
  if(field==='hash')hash=`0x${'2'.repeat(64)}`;
  if(field==='period')m.verify.mockResolvedValue({...await m.verify(),expiresAt:cov.expiresAt+1});
  if(field==='cover')m.verify.mockResolvedValue({...await m.verify(),coverId:'43'});
  if(field==='unverified')m.verify.mockResolvedValue({verified:false});
  if(field==='cancelled')m.rows.get('coverage:cov-repair').status='CANCELLED';
  if(field==='ledger')m.rows.set('provider-ledger:coverage-cov-repair',{...cov,txHash:'other'});
  if(field==='concurrentMutation')m.verify.mockImplementation(async()=>{m.rows.get('coverage:cov-repair').status='CANCELLED';return{verified:true,method:'on-chain-confirmation',coverId:'42',startedAt:cov.startedAt,expiresAt:cov.expiresAt};});
  if(field==='sandbox')m.verify.mockResolvedValue({verified:true,method:'sandbox-simulated'});
  expect(await recoverActivation({coverageId:cov.coverageId,owner:who,txHash:hash})).toBeNull();
  expect(m.writes).toEqual([]);expect(m.events).not.toHaveBeenCalled();
});

it('retries a failed event append without overwriting the matching ledger or repeating activation',async()=>{
  m.events.mockRejectedValueOnce(new Error('event store unavailable'));
  await expect(recoverActivation({coverageId:cov.coverageId,owner,txHash})).rejects.toThrow('event store unavailable');
  expect(await recoverActivation({coverageId:cov.coverageId,owner,txHash})).toMatchObject({recovered:true});
  expect(m.writes).toEqual(['provider-ledger:coverage-cov-repair']);expect(m.events).toHaveBeenCalledTimes(2);
  expect(m.events.mock.calls[0][0].id).toBe(m.events.mock.calls[1][0].id);
});
it('does not finalize before the incident index write succeeds',async()=>{
  m.track.mockRejectedValueOnce(new Error('index unavailable'));
  await expect(recoverActivation({coverageId:cov.coverageId,owner,txHash})).rejects.toThrow('index unavailable');
  expect(m.events).not.toHaveBeenCalled();
  expect(await recoverActivation({coverageId:cov.coverageId,owner,txHash})).toMatchObject({recovered:true});
  expect(m.writes).toHaveLength(1);
});
it.each(['CANCELLED','amount','identity'])('never blesses a conflicting existing ledger (%s)',field=>{
  const ledger={...cov};if(field==='CANCELLED')ledger.status='CANCELLED';
  if(field==='amount')ledger.premiumMicro='1001';if(field==='identity')ledger.coverageId='other';
  m.rows.set('provider-ledger:coverage-cov-repair',ledger);
  return expect(recoverActivation({coverageId:cov.coverageId,owner,txHash})).resolves.toBeNull();
});
