/** Real native adapter → agent → readers → broker → stored task.
 * Only public-data I/O is injected. No paid inference, signing or transactions.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createAgentHub } from '../../server/agentHub/index.js';

function setup({ unavailable = false } = {}) {
  const calls = [];
  const data = {
    async coinDetail(id) {
      calls.push(['detail', id]);
      if (unavailable) throw new Error('fixture source unavailable');
      return { id, symbol: 'ETH', name: 'Ethereum', price: 2500, marketCap: 300e9, volume24h: 12e9, change24h: 2, rank: 2 };
    },
    async candles(id, days) {
      calls.push(['candles', id, days]);
      if (unavailable) throw new Error('fixture source unavailable');
      return Array.from({ length: 120 }, (_, i) => ({ c: 2000 + i * 5 + Math.sin(i) * 20 }));
    }
  };
  const hub = createAgentHub({ env: { NODE_ENV: 'test', AGENT_HUB_ENABLED: 'true' }, nativeData: data, now: () => Date.parse('2026-12-04T12:00:00Z') });
  const owner = `device:native-${randomUUID()}`;
  const request = async (slug = 'ai-trading-analyst', text = 'اتریوم را تحلیل کن') => {
    const agentId = `fbt-native:${slug}`;
    const listed = await hub.broker.getAgent({ owner, agentId });
    assert.equal(listed.ok, true);
    return { owner, agentId, idempotencyKey: `native-${randomUUID()}`, body: {
      taskText: text,
      consent: { approved: true, categories: ['task_text'], nativeDataApproved: true, nativeDataSources: listed.agent.dataSources }
    } };
  };
  return { hub, owner, request, calls };
}

describe('native execution and stored evidence', () => {
  it('executes the reader-backed Persian analysis, stores its output and replays without another read', async () => {
    const { hub, owner, request, calls } = setup();
    const input = await request();
    const out = await hub.broker.createTask(input);
    assert.equal(out.ok, true);
    assert.equal(out.task.state, 'completed');
    assert.equal(out.task.result.data.dataStatus, 'live');
    assert.match(out.task.result.text, /ETH/);
    assert.match(out.task.result.text, /SMA|RSI/);
    assert.deepEqual(calls, [['detail', 'ethereum'], ['candles', 'ethereum', 180]]);
    assert.equal(out.task.consent.nativeDataApproved, true);
    const replay = await hub.broker.createTask(input);
    assert.equal(replay.replay, true);
    assert.equal(replay.task.id, out.task.id);
    assert.equal(calls.length, 2);
    const saved = await hub.broker.getTask({ owner, taskId: out.task.id });
    assert.deepEqual(saved.task.result, out.task.result);
    const other = await hub.broker.getTask({ owner: 'device:another-owner', taskId: out.task.id });
    assert.equal(other.ok, false);
    assert.equal(other.code, 'TASK_NOT_FOUND');
    const history = await hub.broker.listTasks({ owner });
    assert.equal(history.tasks[0].id, out.task.id);
  });

  it('makes zero reads before exact named-source consent', async () => {
    const { hub, request, calls } = setup();
    const input = await request();
    input.body.consent.nativeDataSources = [];
    const out = await hub.broker.createTask(input);
    assert.equal(out.code, 'NATIVE_DATA_CONSENT_REQUIRED');
    assert.deepEqual(calls, []);
  });

  it('stores source failure as failed, not completed, preserving the honest report', async () => {
    const { hub, owner, request, calls } = setup({ unavailable: true });
    const out = await hub.broker.createTask(await request());
    assert.equal(out.ok, true); // task exists; this does not mean its work succeeded
    assert.equal(out.task.state, 'failed');
    assert.equal(out.task.terminal, true);
    assert.equal(out.task.active, false);
    assert.equal(out.task.errorCode, 'NATIVE_DATA_UNAVAILABLE');
    assert.ok(out.task.completedAt);
    assert.equal(out.task.result.data.dataStatus, 'unavailable');
    assert.match(out.task.result.text, /خوانده نشد/);
    assert.equal(calls.length, 2);
    const saved = await hub.broker.getTask({ owner, taskId: out.task.id });
    assert.equal(saved.task.state, 'failed');
    assert.deepEqual(saved.task.result, out.task.result);
  });

  it('executes a local swap draft without contacting data readers or executing a transaction', async () => {
    const { hub, request, calls } = setup();
    const out = await hub.broker.createTask(await request('cross-chain-swap-assistant', '۱۰۰ USDC را از آربیتروم به بیس سواپ کن'));
    assert.equal(out.ok, true);
    assert.equal(out.task.state, 'completed');
    assert.equal(out.task.result.data.dataStatus, 'intent');
    assert.equal(out.task.result.data.chatAction.fromChain, 42161);
    assert.equal(out.task.result.data.chatAction.toChain, 8453);
    assert.deepEqual(calls, []);
  });
});
