import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const script = new URL('../scripts/check-openmodel.mjs', import.meta.url).href;
function run({ key = 'om-test-do-not-print', model = '', inference = false, status = 200, freeCatalog = true } = {}) {
  const code = `
    globalThis.fetch = async (url) => {
      if (url.includes('/web/v1/models?')) return new Response(JSON.stringify({success:true,meta:{pagination:{page:1,totalPages:1}},data:[{key:'free-fixture',public_api_available:true,supported_protocols:['responses'],prices:{input_cost_per_token:${freeCatalog ? 0 : 1},output_cost_per_token:${freeCatalog ? 0 : 1}}}]}));
      if (url.endsWith('/v1/models')) return new Response('{}', {status:${status}});
      if (url.endsWith('/v1/responses')) return new Response(JSON.stringify({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'do-not-print-response'}]}]}));
      throw new Error('unexpected url');
    };
    ${inference ? "process.argv.push('--inference');" : ''}
    await import(${JSON.stringify(script)});
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    encoding: 'utf8', timeout: 5000,
    env: { ...process.env, OPENMODEL_API_KEY: key, OPENMODEL_MODEL: model }
  });
  const output = result.stdout + result.stderr;
  assert.ok(!output.includes('om-test-do-not-print'));
  assert.ok(!output.includes('do-not-print-response'));
  return { status: result.status, output };
}
test('manual check requires a secret and fails closed', () => {
  const result = run({ key: '' });
  assert.equal(result.status, 1);
  assert.match(result.output, /Missing OPENMODEL_API_KEY/);
});
test('auth-only check does not require a model or claim inference', () => {
  const result = run();
  assert.equal(result.status, 0);
  assert.match(result.output, /AUTHORIZED/);
  assert.doesNotMatch(result.output, /INFERENCE_OK/);
});
test('paid smoke test requires a selected model', () => {
  assert.equal(run({ inference: true }).status, 1);
});
test('explicit inference smoke test succeeds without logging response or key', () => {
  const result = run({ inference: true, model: 'operator-model' });
  assert.equal(result.status, 0);
  assert.match(result.output, /INFERENCE_OK/);
});
test('auth errors do not proceed to inference', () => {
  const result = run({ inference: true, model: 'operator-model', status: 401 });
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.output, /INFERENCE_OK/);
});

test('auto smoke test discovers a free Responses model instead of sending literal auto', () => {
  const result = run({ inference: true, model: 'auto' });
  assert.equal(result.status, 0);
  assert.match(result.output, /INFERENCE_OK/);
});
test('auto smoke test fails closed when catalog contains no free model', () => {
  const result = run({ inference: true, model: 'auto', freeCatalog: false });
  assert.equal(result.status, 1);
  assert.match(result.output, /NO_VERIFIED_FREE_MODEL/);
  assert.doesNotMatch(result.output, /INFERENCE_OK/);
});
