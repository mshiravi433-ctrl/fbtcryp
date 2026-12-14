#!/usr/bin/env node
// Manual credential check. Never print credentials, upstream bodies or generated text.
import { callOpenModelResponses } from '../server/openmodelResponses.js';
import { openModelAutoEnabled, prepareOpenModelModels, openModelCandidates, coolDownOpenModel } from '../server/openmodelModels.js';

function report(level, message) {
  console[level === 'error' ? 'error' : 'log'](message);
  if (process.env.GITHUB_ACTIONS === 'true') console.log(`::${level} title=OpenModel::${message}`);
}

const apiKey = process.env.OPENMODEL_API_KEY?.trim();
const model = process.env.OPENMODEL_MODEL?.trim();
if (!apiKey) {
  report('error', 'Missing OPENMODEL_API_KEY in the job/server environment.');
  process.exit(1);
}
try {
  const res = await fetch('https://api.openmodel.ai/v1/models', {
    headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) {
    report('error', `OpenModel authorization check failed (HTTP ${res.status}).`);
    process.exitCode = 1;
  } else {
    report('notice', 'AUTHORIZED: model-list read succeeded. This does NOT prove inference or available credit.');
    if (process.argv.includes('--inference')) {
      if (!model) throw new Error('MODEL_REQUIRED');
      if (openModelAutoEnabled()) await prepareOpenModelModels();
      const candidates = openModelCandidates(null, { advance: true });
      if (!candidates.length) throw new Error('OPENMODEL_NO_VERIFIED_FREE_MODEL');
      for (let i = 0; i < candidates.length; i++) {
        try {
          await callOpenModelResponses({
            apiKey, model: candidates[i], system: 'Reply briefly in Persian.', user: 'فقط بنویس: اتصال برقرار است', maxTokens: 32
          });
          break;
        } catch (error) {
          if (!openModelAutoEnabled() || (!error.modelQuota && error.status !== 404) || i === candidates.length - 1) throw error;
          coolDownOpenModel(candidates[i], error.retryAfterSeconds || 60);
        }
      }
      report('notice', 'INFERENCE_OK: one short response completed. This request may be billed.');
    }
  }
} catch (error) {
  if (error.message === 'OPENMODEL_NO_VERIFIED_FREE_MODEL') report('error', 'NO_VERIFIED_FREE_MODEL: no current zero-price Responses model is eligible; no inference was sent.');
  if (error.message === 'OPENMODEL_CATALOG_UNAVAILABLE') report('error', 'CATALOG_UNAVAILABLE: current free-price evidence could not be retrieved.');
  report('error', 'OpenModel check failed. Check model, Responses support, balance, timeout and network. No upstream content is logged.');
  process.exitCode = 1;
}
