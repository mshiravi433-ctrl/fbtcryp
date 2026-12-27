import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProviderStatus, recordSuccess, recordFailure } from '../server/providerStatus.js';
const row = id => buildProviderStatus({ id, configured: true, supportedChains: [1] });
test('a configured DEX/bridge provider is not reachable until a call actually succeeded', () => {
  const status = row('fixture-external-unobserved');
  assert.equal(status.reachable, false); assert.equal(status.observationStatus, 'unknown');
});
test('a later outage removes reachability even when that provider succeeded earlier', () => {
  const id = 'fixture-external-failure'; recordSuccess(id); assert.equal(row(id).reachable, true);
  recordFailure(id, 'fetch failed'); assert.equal(row(id).reachable, false); assert.equal(row(id).authenticated, false);
  recordSuccess(id); assert.equal(row(id).reachable, true); assert.equal(row(id).lastError, null);
});
test('authentication failures report a safe machine code, not arbitrary upstream credentials or URLs', () => {
  const id = 'fixture-external-auth'; recordSuccess(id);
  recordFailure(id, '401 https://example.test?api_key=fixture-private-secret');
  const status = row(id);
  assert.equal(status.lastError, 'HTTP_401'); assert.equal(status.authenticated, false);
  assert.equal(JSON.stringify(status).includes('fixture-private-secret'), false);
});
test('a logged success expires rather than staying green for the lifetime of the process', () => {
  const id = 'fixture-external-expiry'; recordSuccess(id);
  const original = Date.now;
  try {
    Date.now = () => original() + 300001;
    const status = row(id); assert.equal(status.reachable, false); assert.equal(status.observationStatus, 'expired');
  } finally { Date.now = original; }
});
test('removed configuration cannot inherit a prior successful connection', () => {
  const id = 'fixture-external-removed'; recordSuccess(id);
  const status = buildProviderStatus({ id, configured: false }); assert.equal(status.reachable, false);
});
