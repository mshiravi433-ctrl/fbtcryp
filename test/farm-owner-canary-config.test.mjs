import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { inspectFarmRollout } from '../scripts/farm-rollout-policy.mjs';
const owner = '0xaf5CE154cEfd22Da5BD1D0a54479E81963A224d6';
const oldIds = 'aave-base,aave-arbitrum,compound-base,lido,morpho-base';
function buildEnv(overrides = {}) {
  const pick = `console.log(JSON.stringify(Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(FARM_|VITE_(ENABLE_|AAVE_|COMPOUND_|LIDO_|MORPHO_|FBT_SPLIT_ROUTER))/.test(k)))))`;
  return JSON.parse(execFileSync('sh', ['-c', `. ./ci/farm-rollout.env.sh && "$TEST_NODE" -e '${pick}'`], {
    cwd: new URL('..', import.meta.url), encoding:'utf8',
    env: { PATH:process.env.PATH, TEST_NODE:process.execPath, ...overrides }
  }));
}
test('release profile enables only the established wallet for the new markets', () => {
  const env=buildEnv(),result=inspectFarmRollout(env);
  assert.equal(result.ok,true,result.errors.join('\n'));
  for(const chain of ['ETHEREUM','OPTIMISM']) {
    assert.equal(env[`VITE_ENABLE_AAVE_${chain}_SUPPLY`],'true');
    assert.equal(env[`VITE_AAVE_${chain}_SUPPLY_ALLOWLIST`],owner);
    assert.equal(env[`VITE_AAVE_${chain}_SUPPLY_PUBLIC`],'false');
    assert.equal(env[`FARM_AAVE_${chain}_CANARY_CONFIRMED`],'false');
    const row=result.protocols[`aave-${chain.toLowerCase()}`];
    assert.deepEqual(row.allowlist,[owner.toLowerCase()]);
    assert.equal(row.public,false);
  }
  // Previously released markets retain their original rollout state.
  assert.equal(result.protocols['aave-base'].public,true);
});
test('an explicit old-five selection does not enable the expansion', () => {
  const env=buildEnv({FARM_ROLLOUT_PROTOCOLS:oldIds});
  const result=inspectFarmRollout(env);
  assert.equal(result.ok,true,result.errors.join('\n'));
  assert.equal(env.VITE_ENABLE_AAVE_ETHEREUM_SUPPLY,'false');
  assert.equal(env.VITE_ENABLE_AAVE_OPTIMISM_SUPPLY,'false');
  assert.equal(result.enabled.length,5);
});
test('default capital-off entry point stays capital-off',()=>{
  assert.equal(inspectFarmRollout(buildEnv({FARM_CAPITAL:'off'})).mode,'capital-off');
});
test('does not mark an unperformed mainnet canary successful to open public deposits',()=>{
  for(const chain of ['ETHEREUM','OPTIMISM']) {
    const env=buildEnv({[`VITE_AAVE_${chain}_SUPPLY_PUBLIC`]:'true'});
    const result=inspectFarmRollout(env);
    assert.equal(result.ok,false);
    assert.ok(result.errors.some(e=>e.includes(`FARM_AAVE_${chain}_CANARY_CONFIRMED`)));
  }
});
test('preserves explicit fee routing instead of bypassing it for the canary',()=>{
  const router='0x'+'1'.repeat(40);
  assert.equal(buildEnv({VITE_FBT_SPLIT_ROUTER_ETHEREUM:router}).VITE_FBT_SPLIT_ROUTER_ETHEREUM,router);
});
test('an invalid canary-wallet override is rejected by the rollout gate',()=>{
  assert.equal(inspectFarmRollout(buildEnv({VITE_AAVE_ETHEREUM_SUPPLY_ALLOWLIST:'invalid'})).ok,false);
});

test('ordinary production build loads the release profile before compiling wallet gates', () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
  assert.ok(scripts.build.indexOf('. ./ci/farm-rollout.env.sh') >= 0);
  assert.ok(scripts.build.indexOf('. ./ci/farm-rollout.env.sh') < scripts.build.indexOf('vite build'));
  assert.ok(scripts.build.indexOf('node scripts/verify-farm-rollout.mjs') < scripts.build.indexOf('vite build'));
});
test('all original five markets remain enabled and public, not restricted to the owner', () => {
  const result = inspectFarmRollout(buildEnv());
  for (const id of oldIds.split(',')) {
    assert.ok(result.enabled.includes(id), id);
    assert.equal(result.protocols[id].public, true, id);
  }
});
