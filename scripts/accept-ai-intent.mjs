#!/usr/bin/env node
/** Operator acceptance. No paid inference, transactions, environment-secret echo or fake green flags.
 * --live-provider permits a tiny fixed non-private inference on an explicitly configured FREE profile.
 * --probe-backup permits disposable private backup copies, never a source overwrite.
 */
import 'dotenv/config';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkAiIntent } from './check-ai-intent.mjs';
import { FREE_LLM_PROFILE, FREE_LLM_PROVIDERS } from '../server/aiFreeModelPolicy.js';
import { probeAiBackups } from './lib/aiBackupProbe.mjs';

export async function acceptAiIntent({ env = process.env, cwd = process.cwd(), baseUrl, liveProvider = false, probeBackup = false,
  fetchImpl = globalThis.fetch, executeProvider = null, backupProbe = probeAiBackups } = {}) {
  const report = { schema:'fbt.ai-intent.acceptance.v1',scope:'read-only-ai-service',ok:false,checks:[],
    liveInferenceVerified:false,neuralQualityIndependentlyVerified:false,productionVerified:false,
    financialActionsPerformed:false,volumeSurvivesRedeployVerified:false,offHostRecoveryVerified:false };
  const add = (id, ok, code) => report.checks.push({id,ok:Boolean(ok),code:ok?'OK':code});
  const doctor = await checkAiIntent({env,cwd});
  add('offlineConfigurationAndStorage',doctor.ok,'DEPLOYMENT_DOCTOR_FAILED');
  try {
    const url = new URL(baseUrl);
    if(url.username||url.password||url.search||url.hash||url.pathname!=='/'
      || !(url.protocol==='https:'||url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname))) throw new Error('BAD_URL');
    const res = await fetchImpl(new URL('/api/ai/readiness',url),{redirect:'error',signal:AbortSignal.timeout(10000)});
    const body = await res.json();
    add('runningReadiness',res.ok && body.schema==='fbt.ai-intent.runtime-readiness.v1' && body.configurationOk === true
      && body.localReady===true && body.runtime?.legacyMemoryDurable===true && body.runtime?.schedulerActive===true,'RUNTIME_NOT_READY');
    const html = await fetchImpl(new URL('/',url),{redirect:'error',signal:AbortSignal.timeout(10000)});
    add('frontend',html.ok && /text\/html/i.test(html.headers.get('content-type')||'') && (await html.text()).includes('<html'),'FRONTEND_NOT_AVAILABLE');
  } catch { add('runningReadiness',false,'RUNTIME_UNREACHABLE_OR_INVALID_ORIGIN'); }
  const provider = env.FBT_AI_FREE_PROVIDER, cfg = FREE_LLM_PROVIDERS[provider];
  if (liveProvider && doctor.ok && env.FBT_AI_RUNTIME_PROFILE===FREE_LLM_PROFILE && cfg && env[cfg.key]) {
    try {
      const chat = executeProvider || (await import('../server/aiGateway.js')).executeProviderChat;
      const out = await chat(provider,{system:'Reply exactly with FBT_NEURAL_OK_7. No other text.',user:'Return the requested verification marker.',
        model:cfg.model,maxTokens:48,temperature:0,intelligence:'swift',timeout:10000});
      const verified = out.ok===true && out.provider===provider && out.engine==='external-model'
        && String(out.text||'').trim()==='FBT_NEURAL_OK_7';
      report.liveInferenceVerified = verified;
      // Never record raw provider response/error bodies or arbitrary model names.
      add('liveFreeProvider',verified,'LIVE_PROVIDER_MARKER_OR_ENGINE_MISMATCH');
    } catch { add('liveFreeProvider',false,'LIVE_FREE_PROVIDER_FAILED'); }
  } else add('liveFreeProvider',false,liveProvider?'FREE_PROFILE_AND_SERVER_KEY_REQUIRED':'LIVE_PROVIDER_PROBE_NOT_AUTHORIZED');
  if(probeBackup) {
    const result = await backupProbe({env,cwd});
    add('localBackupRestore',result.ok,'LOCAL_BACKUP_RESTORE_FAILED');
  } else add('localBackupRestore',false,'BACKUP_PROBE_NOT_AUTHORIZED');
  report.ok=report.checks.every(c=>c.ok);
  report.remainingProductionGates=['actual-host-volume-survives-redeploy','off-host-backup-recovery','independent-live-model-and-market-quality','intent-operator-evidence','separately-authorized-wallet-acceptance'];
  return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const args=process.argv.slice(2);
  if(args.some(a=>!['--live-provider','--probe-backup'].includes(a)&&!a.startsWith('--base-url='))) {
    console.error('Usage: node scripts/accept-ai-intent.mjs --base-url=https://your-host [--live-provider] [--probe-backup]'); process.exitCode=2;
  } else {
    try {
      const report=await acceptAiIntent({baseUrl:args.find(a=>a.startsWith('--base-url='))?.slice(11),liveProvider:args.includes('--live-provider'),probeBackup:args.includes('--probe-backup')});
      console.log(JSON.stringify(report,null,2));if(!report.ok)process.exitCode=1;
    } catch { console.error('AI_INTENT_ACCEPTANCE_FAILED');process.exitCode=1; }
  }
}
