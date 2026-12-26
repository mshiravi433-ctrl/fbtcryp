import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const assignment = pkg.scripts.build.match(/NODE_OPTIONS=("[^"]+") vite build/);
assert.ok(assignment, 'Vite heap override must remain scoped to its command');
function options(heap) {
  const env = { ...process.env };
  delete env.FBT_BUILD_HEAP_MB;
  if (heap) env.FBT_BUILD_HEAP_MB = heap;
  return execFileSync('sh', ['-c', `NODE_OPTIONS=${assignment[1]} node --print 'process.env.NODE_OPTIONS'`], { env, encoding: 'utf8' }).trim();
}
test('local Vite heap keeps the existing 2700 MB default', () => {
  assert.equal(options(), '--max-old-space-size=2700 --max-semi-space-size=16');
});
test('dedicated CI can override build heap without rewriting the command', () => {
  assert.equal(options('4096'), '--max-old-space-size=4096 --max-semi-space-size=16');
});
test('the larger allowance is only opted into by the build job', () => {
  const yaml = readFileSync(new URL('../.github/workflows/build-apk.yml', import.meta.url), 'utf8');
  assert.match(yaml, /- run: bash ci\/build-both.sh\s+env:[\s\S]*?FBT_BUILD_HEAP_MB: 4096/);
  assert.ok(pkg.scripts.build.includes('node scripts/check-first-paint.mjs'), 'size gate is not bypassed');
});
