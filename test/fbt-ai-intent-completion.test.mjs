import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import express from 'express';
import { createIntentAiPersistence } from '../server/intentAiPersistence.js';
import { configureIntentAiPersistence } from '../server/intentAiPersistenceRuntime.js';
import { storeGet, storeGetFresh, storeSet, storeDurable, storeDurableFor, enterProbeScope } from '../server/store.js';
import { configureAiIntent } from '../scripts/configure-ai-intent.mjs';
import { FREE_LLM_PROFILE, assertFreeModelPolicy } from '../server/aiFreeModelPolicy.js';
import { probeAiBackups } from '../scripts/lib/aiBackupProbe.mjs';
import { acceptAiIntent } from '../scripts/accept-ai-intent.mjs';
const a = `dev:${'a'.repeat(32)}`, b = `dev:${'b'.repeat(32)}`, key = owner => `ai:memory:v1:${owner}`;
const consent = (revision=0,enabled=true) => ({enabled,revision,retentionDays:1,confirm:'UPDATE_INTENT_MEMORY_CONSENT'});
async function fixture(fn) {
  const dir=mkdtempSync(join(tmpdir(),'fbt-intent-persistence-')), path=join(dir,'intent.sqlite');
  let db;
  try { db=createIntentAiPersistence({path}); await fn({dir,path,db}); }
  finally { configureIntentAiPersistence(null); db?.close(); rmSync(dir,{recursive:true,force:true}); }
}

test('legacy summary consent is OFF by default, owner separated and has no financial authority',()=>fixture(({db,path})=>{
  assert.equal(db.getPolicy(a).enabled,false);assert.equal(db.get(key(a)),null);
  assert.throws(()=>db.set(key(a),{summary:'private'},1000,{expectedRevision:0}),/CONSENT_REQUIRED/);
  db.setPolicy(a,consent());db.set(key(a),{summary:'private'},1000,{expectedRevision:1});
  assert.equal(db.get(key(a)).summary,'private');assert.equal(db.get(key(b)),null);
  assert.equal(statSync(path).mode&0o777,0o600);
  for(const bad of ['payment:order','ai:approval:v1:'+a,'ai:memory:v1:ip:shared','brain:memory'])assert.throws(()=>db.set(bad,{}),/KEY_NOT_ALLOWED/);
}));

test('revoke, delete and re-opt-in cannot resurrect old summaries; stale writes fail',()=>fixture(({db})=>{
  db.setPolicy(a,consent());db.set(key(a),{summary:'old'},1000,{expectedRevision:1});
  assert.throws(()=>db.setPolicy(a,consent(0)),/POLICY_CONFLICT/);
  db.forget(a,{revision:1,confirm:'DELETE_INTENT_MEMORY'});
  db.setPolicy(a,consent(2));assert.equal(db.get(key(a)),null);
  assert.throws(()=>db.set(key(a),{summary:'stale'},1000,{expectedRevision:1}),/POLICY_CONFLICT/);
  assert.throws(()=>db.forget(a,{revision:3,confirm:'wrong'}),/DELETE_CONFIRM_REQUIRED/);
}));

test('expiry applies on every durable read, including warm-process reads',()=>fixture(({path,db})=>{
  db.close();let now=1000;const p=createIntentAiPersistence({path,now:()=>now});
  try{p.setPolicy(a,consent());p.set(key(a),{summary:'short'},50,{expectedRevision:1});assert.ok(p.get(key(a)));now=1050;assert.equal(p.get(key(a)),null);}
  finally{p.close();}
}));

test('real child process reopens summary, consent, pending draft and automation without an in-memory cache',()=>fixture(({db,path})=>{
  db.setPolicy(a,consent());db.set(key(a),{summary:'restart-marker'},100000,{expectedRevision:1});
  db.set(`ai:pending:v1:${a}`,{draft:true},100000);db.set(`ai:automations:v1:${a}`,[{status:'PAUSED'}],100000);db.close();
  const code=`import{createIntentAiPersistence}from ${JSON.stringify(new URL('../server/intentAiPersistence.js',import.meta.url).href)};
    const p=createIntentAiPersistence({path:process.argv[1]});const a=${JSON.stringify(a)};
    if(p.get('ai:memory:v1:'+a)?.summary!=='restart-marker'||p.getPolicy(a).revision!==1||!p.get('ai:pending:v1:'+a)?.draft||p.get('ai:automations:v1:'+a)[0].status!=='PAUSED')process.exitCode=1;p.close();`;
  const child=spawnSync(process.execPath,['--input-type=module','-e',code,path],{encoding:'utf8',timeout:10000,env:{PATH:process.env.PATH}});
  assert.equal(child.status,0,child.stderr);
}));

test('scoped SQLite NEVER makes global financial KV durable; disk failures never return RAM/remote success',()=>fixture(async({db})=>{
  configureIntentAiPersistence(db);db.setPolicy(a,consent());
  await storeSet(key(a),{summary:'durable'},10000,{expectedRevision:1});
  assert.equal((await storeGet(key(a))).summary,'durable');assert.equal((await storeGetFresh(key(a))).summary,'durable');
  assert.equal(storeDurable(),false);assert.equal(storeDurableFor('payments:order'),false);assert.equal(storeDurableFor(key(a)),true);
  db.close();await assert.rejects(storeGet(key(a)),/STORAGE_UNAVAILABLE/);await assert.rejects(storeSet(key(a),{},10000),/STORAGE_UNAVAILABLE/);
}));

test('probe scopes never pollute durable summaries or consent',()=>fixture(async({db})=>{
  configureIntentAiPersistence(db);db.setPolicy(a,consent());await storeSet(key(a),{summary:'real'},10000,{expectedRevision:1});
  const exit=enterProbeScope('legacy-memory');
  try{await storeSet(key(a),{summary:'probe'},10000);assert.equal((await storeGet(key(a))).summary,'probe');}
  finally{exit();}
  assert.equal((await storeGet(key(a))).summary,'real');
}));

test('actual legacy HTTP routes enforce consent, strong identity, revision, deletion and owner isolation',()=>fixture(async({db})=>{
  configureIntentAiPersistence(db);
  const router=(await import('../server/aiIntentOS.js')).default;
  const app=express();app.use(express.json());app.use('/api/v1/ai',router);
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base=`http://127.0.0.1:${server.address().port}/api/v1/ai`,device='secure-device-'.repeat(4);
  const request=async(path,{method='GET',body,identity=device}={})=>{
    const r=await fetch(base+path,{method,headers:{'x-fbt-device':identity,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()};
  };
  try{
    assert.equal((await request('/memory/privacy',{identity:'weak'})).status,401);
    assert.equal((await request('/memory/privacy')).body.policy.enabled,false);
    assert.equal((await request('/memory',{method:'POST',body:{summary:'blocked'}})).status,403);
    assert.equal((await request('/memory/privacy',{method:'POST',body:consent()})).status,200);
    assert.equal((await request('/memory',{method:'POST',body:{summary:'retained summary',owner:'victim'}})).body.durable,true);
    assert.equal((await request('/memory')).body.memory.summary,'retained summary');
    assert.equal((await request('/memory',{identity:'another-secure-device-'.repeat(2)})).body.memory.summary,'');
    assert.equal((await request('/memory/privacy',{method:'POST',body:consent()})).status,409);
    assert.equal((await request('/memory',{method:'DELETE',body:{revision:1,confirm:'DELETE_INTENT_MEMORY'}})).status,200);
    assert.equal((await request('/memory')).body.memory.summary,'');
    assert.equal((await request('/memory/privacy')).body.policy.enabled,false);
  }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
}));

test('free profile requires a server key before writing, preserves secrets and cannot request paid models',()=>fixture(({dir})=>{
  assert.throws(()=>configureAiIntent({cwd:dir,env:{},apply:true,profile:FREE_LLM_PROFILE,provider:'openrouterfree'}),/SERVER_KEY_REQUIRED/);
  const r=configureAiIntent({cwd:dir,env:{OPENROUTER_API_KEY:'private-key-never-print'},apply:true,profile:FREE_LLM_PROFILE,provider:'openrouterfree'});
  assert.equal(r.ok,true);assert.equal(r.profile,FREE_LLM_PROFILE);assert.doesNotMatch(JSON.stringify(r),/private-key-never-print/);
  assert.doesNotMatch(readFileSync(join(dir,'.env'),'utf8'),/private-key-never-print/);
  const env={FBT_AI_RUNTIME_PROFILE:FREE_LLM_PROFILE,FBT_AI_FREE_PROVIDER:'openrouterfree'};
  assert.doesNotThrow(()=>assertFreeModelPolicy('openrouterfree','openrouter/free',env));
  assert.doesNotThrow(()=>assertFreeModelPolicy('openrouterfree','some/model:free',env));
  assert.throws(()=>assertFreeModelPolicy('openrouterfree','openai/paid',env),/FREE_MODEL_POLICY/);
  assert.throws(()=>assertFreeModelPolicy('openai','gpt-paid',env),/FREE_MODEL_POLICY/);
  assert.throws(()=>assertFreeModelPolicy('openmodel','paid',{...env,FBT_AI_FREE_PROVIDER:'openmodel',OPENMODEL_MODEL:'paid'}),/FREE_MODEL_POLICY/);
}));

test('gateway rejects a paid override under the free profile before any network request',async()=>{
  const saved={profile:process.env.FBT_AI_RUNTIME_PROFILE,provider:process.env.FBT_AI_FREE_PROVIDER,fleet:process.env.FBT_AI_PROVIDERS};
  const fetch=globalThis.fetch;
  try{
    process.env.FBT_AI_RUNTIME_PROFILE=FREE_LLM_PROFILE;process.env.FBT_AI_FREE_PROVIDER='openrouterfree';process.env.FBT_AI_PROVIDERS='openrouterfree,internal';
    globalThis.fetch=async()=>{throw new Error('NETWORK_MUST_NOT_RUN');};
    const {executeProviderChat}=await import('../server/aiGateway.js');
    await assert.rejects(executeProviderChat('openrouterfree',{model:'openai/paid',user:'test'}),/FREE_MODEL_POLICY/);
  }finally{
    globalThis.fetch=fetch;
    for(const [k,v]of Object.entries({FBT_AI_RUNTIME_PROFILE:saved.profile,FBT_AI_FREE_PROVIDER:saved.provider,FBT_AI_PROVIDERS:saved.fleet}))if(v===undefined)delete process.env[k];else process.env[k]=v;
  }
});

test('backup rehearsal restores consistent SQLite copies in a fresh process and leaves source unchanged',()=>fixture(async({path,db,dir})=>{
  db.setPolicy(a,consent());db.set(key(a),{summary:'backup-marker'},100000,{expectedRevision:1});
  const report=await probeAiBackups({cwd:dir,env:{FBT_BRAIN_DB:path,MISSION_CONTROL_DB:path,INTENT_AI_DB:path}});
  assert.equal(report.ok,true);assert.equal(report.offHostRecoveryVerified,false);
  assert.equal(db.get(key(a)).summary,'backup-marker');assert.ok(!JSON.stringify(report).includes(dir));
}));

test('acceptance without authorized live inference never reports production/live success',()=>fixture(async({dir})=>{
  const r=await acceptAiIntent({cwd:dir,env:{},baseUrl:'http://127.0.0.1:8787',fetchImpl:async()=>{throw new Error('unreachable');}});
  assert.equal(r.ok,false);assert.equal(r.productionVerified,false);assert.equal(r.liveInferenceVerified,false);
  assert.ok(r.checks.some(c=>c.code==='LIVE_PROVIDER_PROBE_NOT_AUTHORIZED'));
  assert.ok(!JSON.stringify(r).includes(dir));
}));

test('acceptance rejects internal fallback even with a correct marker; a controlled neural response is not production proof',()=>fixture(async({dir,path})=>{
  const {createBrainPersistence}=await import('../server/brainPersistence.js');
  const {createMissionStore}=await import('../server/missionControl/store.js');
  const {parse}=await import('dotenv');
  const credential={OPENROUTER_API_KEY:'controlled-test-key-not-live'};
  configureAiIntent({cwd:dir,env:credential,apply:true,profile:FREE_LLM_PROFILE,provider:'openrouterfree'});
  const env={...parse(readFileSync(join(dir,'.env'))),...credential};
  createBrainPersistence({path:env.FBT_BRAIN_DB}).close();createMissionStore({path:env.MISSION_CONTROL_DB}).close();createIntentAiPersistence({path:env.INTENT_AI_DB}).close();
  const fetchImpl=async url=>String(url).endsWith('/api/ai/readiness')?new Response(JSON.stringify({schema:'fbt.ai-intent.runtime-readiness.v1',configurationOk:true,localReady:true,runtime:{legacyMemoryDurable:true,schedulerActive:true}}),{headers:{'content-type':'application/json'}}):new Response('<html>test</html>',{headers:{'content-type':'text/html'}});
  for(const engine of ['internal-engine','external-model']){
    const result=await acceptAiIntent({env,cwd:dir,baseUrl:'http://127.0.0.1:8787',liveProvider:true,probeBackup:true,fetchImpl,
      executeProvider:async()=>({ok:true,provider:'openrouterfree',engine,text:'FBT_NEURAL_OK_7'}),backupProbe:async()=>({ok:true})});
    assert.equal(result.liveInferenceVerified,engine==='external-model');assert.equal(result.ok,engine==='external-model');assert.equal(result.productionVerified,false);
    assert.equal(result.neuralQualityIndependentlyVerified,false);assert.doesNotMatch(JSON.stringify(result),/controlled-test-key-not-live/);
  }
}));
