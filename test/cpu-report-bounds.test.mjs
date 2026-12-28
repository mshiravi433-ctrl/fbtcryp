import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { cpuMeter, cpuSnapshot, routeKey, resetCpuMeter } from '../server/cpuMeter.js';
afterEach(resetCpuMeter);
test('diagnostics never present a local approximate reading as verified account quota', () => {
  const report = cpuSnapshot();
  assert.match(report.coldStartScope, /excludes earlier static linking/);
  assert.equal(report.scope, 'this-instance-only');
  assert.equal(report.providerUsageVerified, false); assert.equal(report.routeTotalsMayOverlap, true);
  assert.equal(report.budget.providerLimitVerified, false);
});
test('random route cardinality is bounded and overflow preserves call totals', () => {
  for (let i = 0; i < 400; i++) {
    const res = new EventEmitter(); res.statusCode = 200;
    cpuMeter({ path: `/api/missing-slug-${i}`, method: 'GET' }, res, () => {});
    res.emit('finish'); res.emit('close');
  }
  const report = cpuSnapshot(); assert.equal(report.totals.calls, 400);
  assert.ok(report.routes.some(row => row.route === 'OTHER /:overflow'));
  assert.equal(report.maxTrackedRoutes, 256);
});
test('query parameters cannot become a meter key, even for a request with url only', () => {
  const key = routeKey({ method: 'GET', url: '/api/status?key=fixture-private#fragment' });
  assert.equal(key, 'GET /api/status'); assert.equal(key.includes('fixture-private'), false);
});
