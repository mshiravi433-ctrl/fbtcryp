/** Deployment contract: a green production build must contain the model and
 * prove the emitted browser bundle can start its WASM sessions. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const fetchScript = readFileSync(new URL('../scripts/fetch-kronos-model.mjs', import.meta.url), 'utf8');

test('production deployment fails closed when model files cannot be fetched or verified', () => {
  assert.match(vercel.buildCommand, /fetch-kronos-model\.mjs --required/);
  assert.match(fetchScript, /const required = process\.argv\.includes\('--required'\)/);
  assert.match(fetchScript, /process\.exit\(required \? 1 : 0\)/);
});

test('production build exercises the emitted ORT bundle against shipped model assets', () => {
  assert.match(pkg.scripts['build:full'], /vite build && npm run test:kronos-dist &&/);
  assert.match(pkg.scripts['test:kronos-dist'], /KRONOS_DIST_REQUIRED=1/);
});

/*
 * ─── A RATE LIMIT IS NOT A BROKEN BUILD ─────────────────────────────────────
 * dpl_4ancDRUcLHmAxhbiRmMYVRxoXA7n froze production on a deployment with no
 * code problem in it: the contents API (`api.github.com`) answered 403 three
 * times because its 60/hour anonymous budget is shared by Vercel's egress IPs.
 * The model now comes from codeload as one tarball, which spends no API budget,
 * with the contents API kept as the fallback. Both paths must stay: losing the
 * tarball brings the 403 back, and losing the API removes the fallback.
 */
test('the model is fetched without spending the anonymous API budget', () => {
  assert.match(fetchScript, /codeload\.github\.com\/\$\{REPO\}\/tar\.gz/);
  assert.match(fetchScript, /falling back to the contents API/, 'the API path stays as a fallback');
  assert.match(fetchScript, /api\.github\.com\/repos\/\$\{REPO\}\/contents/, 'and it still exists');
});

test('whichever source the bytes come from, they are still verified', () => {
  /* The check is outside both fetchers, so a tarball cannot smuggle in a file
     the manifest does not describe. */
  assert.match(fetchScript, /if \(buf\.byteLength !== file\.bytes\)/);
  assert.match(fetchScript, /if \(digest !== file\.sha256\)/);
  assert.match(fetchScript, /for \(const w of written\) rmSync\('?join\(OUT, w\)/, 'a bad byte leaves nothing half-written');
});
