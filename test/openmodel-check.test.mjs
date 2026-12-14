import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const script = new URL('../scripts/check-openmodel.mjs', import.meta.url).href;
function run({ key = 'om-test-do-not-print', model = '', inference = false, status = 200 } = {}) {
  const code = `
    globalThis.fetch = async (url) => {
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
