import test from 'node:test';
import assert from 'node:assert/strict';
import { workProgress } from '../src/lib/workProgress.js';
const plan = ['market_analyst', 'technical_analyst', 'risk_manager', 'final_judge'].map(id => ({ id }));
const task = (agent, status = 'completed') => ({ id: `task-${agent}`, agent_id: agent, status });
test('unmaterialized planned steps remain in the denominator', () => {
  const p = workProgress({ mission: { plan }, tasks: [task('market_analyst')] });
  assert.equal(p.total, 4); assert.equal(p.completed, 1); assert.equal(p.determinate, true);
  assert.deepEqual(p.missing, ['technical_analyst', 'risk_manager', 'final_judge']);
});
test('unrelated, failed, queued and cancelled tasks do not count as completed plan steps', () => {
  const p = workProgress({ mission: { plan }, tasks: [task('market_analyst'), task('technical_analyst', 'failed'), task('risk_manager', 'cancelled'), task('final_judge', 'queued'), task('unrelated')] });
  assert.equal(p.completed, 1); assert.equal(p.total, 4);
});
test('exact duplicates never inflate completion; contradictory task records are not resolved by guessing', () => {
  let p = workProgress({ mission: { plan }, tasks: [task('market_analyst'), task('market_analyst')] });
  assert.equal(p.completed, 1);
  p = workProgress({ mission: { plan }, tasks: [task('market_analyst'), task('market_analyst', 'failed')] });
  assert.equal(p.completed, 0); assert.equal(p.ambiguous, true);
});
test('missing or malformed plans only describe observed tasks, never a full-plan percentage', () => {
  for (const plan of [undefined, [], [null], [{ id: null }]]) {
    const p = workProgress({ mission: { plan }, tasks: [task('market_analyst')] });
    assert.equal(p.basis, 'observed'); assert.equal(p.determinate, false); assert.equal(p.completed, 1);
  }
});
test('truncated or invalid records do not produce a full-completion meter', () => {
  const tasks = Array.from({ length: 17 }, (_, i) => task(String(i)));
  assert.equal(workProgress({ mission: { plan }, tasks }).determinate, false);
  assert.equal(workProgress({ mission: { plan }, tasks: [null] }).determinate, false);
});
test('empty snapshots are safe and calculation does not mutate inputs', () => {
  assert.equal(workProgress(null).determinate, false);
  const detail = { mission: { plan }, tasks: [task('market_analyst')] }, before = JSON.stringify(detail);
  workProgress(detail); assert.equal(JSON.stringify(detail), before);
});

test('one task ID reused across different agents cannot complete two planned steps', () => {
  const p = workProgress({ mission: { plan }, tasks: [task('market_analyst'), { ...task('technical_analyst'), id: 'task-market_analyst' }] });
  assert.equal(p.completed, 0); assert.equal(p.ambiguous, true); assert.equal(p.determinate, false);
});
