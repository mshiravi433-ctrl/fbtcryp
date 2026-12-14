import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { relaySolanaRpc, resetRelayMemory, relayStatus } from '../server/solanaRpcRelay.js';

const realFetch = globalThis.fetch;
const env = { ...process.env };
let calls;
const rpc = (method = 'getBalance', params = ['wallet'], id = 1, extra = {}) =>
  relaySolanaRpc({ body: { jsonrpc: '2.0', method, params, id }, ...extra });
const ok = (result = 'ok') => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
beforeEach(() => {
  resetRelayMemory();
  calls = [];
  process.env.SOLANA_RPC_URL = '';
  process.env.SOLANA_RELAY_UPSTREAMS = 'https://one.example,https://two.example,https://three.example,https://four.example';
  globalThis.fetch = async (url) => { calls.push(url); return ok(); };
});
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
  Object.assign(process.env, env);
  resetRelayMemory();
});

test('default fan-out is three; cooled hosts are skipped and untried hosts remain reachable', async () => {
  globalThis.fetch = async (url) => { calls.push(url); return new Response('', { status: 403 }); };
  const now = Date.now();
  const first = await rpc(undefined, undefined, 1, { now });
  assert.equal(first.status, 403);
  assert.equal(calls.length, 3);
  await rpc('getBalance', ['other'], 2, { now: now + 100 });
  assert.equal(calls.length, 4);
  const cooled = await rpc('getBalance', ['third'], 3, { now: now + 200 });
  assert.equal(calls.length, 4);
  assert.equal(cooled.meta.stage, 'cooldown');
  assert.ok(cooled.meta.retryAfterMs > 0);
  globalThis.fetch = async (url) => { calls.push(url); return ok('recovered'); };
  assert.equal((await rpc('getBalance', [], 4, { now: now + 601_000 })).body.result, 'recovered');
});

test('simultaneous identical reads share work, preserve caller IDs, and clean up', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  globalThis.fetch = async (url) => { calls.push(url); await gate; return ok({ value: 123 }); };
  const a = rpc('getAccountInfo', ['wallet', { encoding: 'base64', commitment: 'confirmed' }], 10);
  const b = rpc('getAccountInfo', ['wallet', { commitment: 'confirmed', encoding: 'base64' }], 11);
  release();
  const [one, two] = await Promise.all([a, b]);
  assert.equal(calls.length, 1);
  assert.equal(one.body.id, 10);
  assert.equal(two.body.id, 11);
  assert.equal(two.meta.coalesced, true);
  assert.deepEqual(one.body.result, two.body.result);
  assert.equal(relayStatus().inFlight, 0);
  assert.equal(relayStatus().coalesced, 1);
  assert.equal((await rpc('getAccountInfo', ['wallet', { encoding: 'base64', commitment: 'confirmed' }], 12)).meta.cache, 'hit');
});

test('sharing never crosses cluster or params', async () => {
  await Promise.all([
    rpc('getBalance', ['a']), rpc('getBalance', ['b']),
    rpc('getBalance', ['a'], 3, { cluster: 'devnet' })
  ]);
  assert.equal(calls.length, 3);
});

test('signing, simulation and confirmation reads are neither cached nor coalesced', async () => {
  for (const method of ['getLatestBlockhash', 'isBlockhashValid', 'getFeeForMessage', 'simulateTransaction', 'getSignatureStatuses']) {
    calls = [];
    await Promise.all([rpc(method), rpc(method)]);
    await rpc(method);
    assert.equal(calls.length, 3, method);
  }
});

test('transient network, 5xx and malformed JSON-RPC responses cool down without repeated walks', async () => {
  for (const type of ['network', 'server', 'bad-body']) {
    resetRelayMemory(); calls = [];
    process.env.SOLANA_RELAY_UPSTREAMS = 'https://one.example';
    globalThis.fetch = async (url) => {
      calls.push(url);
      if (type === 'network') throw new Error('connection refused');
      if (type === 'server') return new Response('', { status: 503 });
      return new Response(JSON.stringify({ not: 'jsonrpc' }));
    };
    const now = Date.now();
    assert.equal((await rpc('getBalance', [], 1, { now })).status, 502);
    const next = await rpc('getBalance', [], 2, { now: now + 100 });
    assert.equal(next.meta.stage, 'cooldown', type);
    assert.equal(calls.length, 1, type);
    globalThis.fetch = async () => ok();
    assert.equal((await rpc('getBalance', [], 3, { now: now + 16_000 })).status, 200);
  }
});

test('method-specific refusal does not disable other methods', async () => {
  process.env.SOLANA_RELAY_UPSTREAMS = 'https://one.example';
  globalThis.fetch = async (url, init) => {
    calls.push(url);
    return JSON.parse(init.body).method === 'getBalance'
      ? new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'Method not found' } })) : ok();
  };
  await rpc();
  assert.equal((await rpc()).meta.stage, 'cooldown');
  assert.equal((await rpc('getHealth', [])).status, 200);
  assert.equal(calls.length, 2);
});

test('one overall deadline aborts the upstream and does not begin another hop', async () => {
  process.env.SOLANA_RELAY_TOTAL_TIMEOUT_MS = '30';
  globalThis.fetch = (url, { signal }) => {
    calls.push(url);
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    });
  };
  const out = await rpc();
  assert.equal(out.status, 502);
  assert.equal(calls.length, 1);
  assert.equal(out.meta.attempts[0].reason, 'TIMEOUT');
});

test('protocol errors are not cached, retried or retained as pending work', async () => {
  globalThis.fetch = async (url) => {
    calls.push(url);
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'Invalid param' } }));
  };
  await rpc(); await rpc();
  assert.equal(calls.length, 2);
  assert.equal(relayStatus().inFlight, 0);
});

test('write methods remain blocked before any upstream call', async () => {
  const out = await rpc('sendTransaction', ['signed-bytes']);
  assert.equal(out.body.error.code, -32601);
  assert.equal(calls.length, 0);
});

test('joining shared work still respects each caller budget', async () => {
  process.env.SOLANA_RELAY_BUDGET = '1';
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  globalThis.fetch = async (url) => { calls.push(url); await gate; return ok(); };
  const first = rpc('getBalance', ['wallet'], 1, { ip: 'same' });
  const over = await rpc('getBalance', ['wallet'], 2, { ip: 'same' });
  release();
  assert.equal(over.status, 429);
  assert.equal((await first).status, 200);
  assert.equal(calls.length, 1);
});

test('concurrent failed reads release pending work and preserve IDs', async () => {
  process.env.SOLANA_RELAY_UPSTREAMS = 'https://one.example';
  globalThis.fetch = async (url) => { calls.push(url); return new Response('', { status: 429 }); };
  const [a, b] = await Promise.all([rpc('getBalance', [], 31), rpc('getBalance', [], 32)]);
  assert.equal(calls.length, 1);
  assert.equal(a.status, 429);
  assert.equal(b.status, 429);
  assert.equal(a.body.id, 31);
  assert.equal(b.body.id, 32);
  assert.equal(relayStatus().inFlight, 0);
  assert.equal((await rpc()).meta.stage, 'cooldown');
});

test('operator can expand the attempt limit and invalid values use safe defaults', async () => {
  process.env.SOLANA_RELAY_MAX_ATTEMPTS = '4';
  globalThis.fetch = async (url) => {
    calls.push(url);
    return url.includes('four.example') ? ok('fourth-node') : new Response('', { status: 503 });
  };
  assert.equal((await rpc()).body.result, 'fourth-node');
  assert.equal(calls.length, 4);
  process.env.SOLANA_RELAY_MAX_ATTEMPTS = 'NaN';
  assert.equal(relayStatus().limits.maxAttempts, 3);
  process.env.SOLANA_RELAY_MAX_ATTEMPTS = '100';
  assert.equal(relayStatus().limits.maxAttempts, 9);
});
