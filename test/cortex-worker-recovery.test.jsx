// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); localStorage.clear(); });
it('recovers a crashed worker on the next observation instead of retaining a broken transport', async () => {
  vi.resetModules();
  const instances = [];
  class Worker {
    constructor() { instances.push(this); }
    terminate = vi.fn();
    postMessage(msg) {
      queueMicrotask(() => {
        if (msg.type === 'tick' && instances.length === 1) this.onerror(Error('private-provider-message'));
        else this.onmessage({ data: { id: msg.id, ok: true, backend: 'cpu-float32' } });
      });
    }
  }
  vi.stubGlobal('Worker', Worker);
  const runtime = await import('../src/lib/neuromorphic/useNeuromorphicCortex.js');
  const candles = [1, 2, 3].map(close => ({ open: close, high: close + 1, low: close - .5, close }));
  expect((await runtime.tickNeuromorphicWithCandles(candles, { symbol: 'BTC' })).ok).toBe(false);
  expect(instances[0].terminate).toHaveBeenCalledTimes(1);
  expect((await runtime.tickNeuromorphicWithCandles(candles, { symbol: 'BTC' })).ok).toBe(true);
  expect(instances).toHaveLength(2);
});
it('never silently substitutes bitcoin for an unsupported evolution symbol', async () => {
  vi.resetModules();
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
  const runtime = await import('../src/lib/neuromorphic/useNeuromorphicCortex.js');
  const out = await runtime.evolveNeuromorphicOnLiveCandles({ symbol: 'UNSUPPORTED' });
  expect(out).toEqual({ ok: false, reason: 'UNSUPPORTED_SYMBOL' });
  expect(fetch).not.toHaveBeenCalled();
});

it('times out a hung worker and retries through a fresh instance', async () => {
  vi.resetModules(); vi.useFakeTimers();
  const instances = [];
  class Worker {
    constructor() { instances.push(this); }
    terminate = vi.fn();
    postMessage(msg) {
      if (msg.type === 'tick' && instances.length === 1) return;
      Promise.resolve().then(() => this.onmessage({ data: { id: msg.id, ok: true } }));
    }
  }
  vi.stubGlobal('Worker', Worker);
  try {
    const runtime = await import('../src/lib/neuromorphic/useNeuromorphicCortex.js');
    const candles = [1, 2, 3].map(close => ({ close, high: close + 1, low: close - .5 }));
    const first = runtime.tickNeuromorphicWithCandles(candles, { symbol: 'BTC' });
    await vi.advanceTimersByTimeAsync(25001);
    expect((await first).ok).toBe(false);
    expect(instances[0].terminate).toHaveBeenCalled();
    expect((await runtime.tickNeuromorphicWithCandles(candles, { symbol: 'BTC' })).ok).toBe(true);
    expect(instances).toHaveLength(2);
  } finally { vi.useRealTimers(); }
});

it('contains Worker construction failures without an unhandled rejection', async () => {
  vi.resetModules();
  vi.stubGlobal('Worker', class { constructor() { throw Error('private-runtime-details'); } });
  const runtime = await import('../src/lib/neuromorphic/useNeuromorphicCortex.js');
  expect(await runtime.initNeuromorphicRuntime()).toEqual({ ok: false, error: 'WORKER_INIT_FAILED' });
});
