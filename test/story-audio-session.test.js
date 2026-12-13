// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStoryAmbientController } from '../src/lib/storyAudio';

let contexts;
const param = () => Object.fromEntries(['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'cancelScheduledValues'].map(key => [key, vi.fn()]));
class MockContext {
  constructor() { this.state = 'running'; this.currentTime = 1; this.sampleRate = 2; this.destination = {}; this.nodes = []; contexts.push(this); }
  node() { const n = { gain: { value: .2, ...param() }, frequency: param(), Q: param(), detune: param(), connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() }; this.nodes.push(n); return n; }
  createGain() { return this.node(); }
  createBiquadFilter() { return this.node(); }
  createOscillator() { return this.node(); }
  createBufferSource() { return this.node(); }
  createBuffer() { return { getChannelData: () => new Float32Array(4) }; }
  resume = vi.fn(async () => { this.state = 'running'; });
  close = vi.fn(async () => { this.state = 'closed'; });
}
// Bell oscillators are already scheduled to stop; only persistent nodes belong
// to the session teardown. Their destination gains are transient as well.
const persistentNodes = ac => ac.nodes.filter(node => !node.stop.mock.calls.length &&
  !ac.nodes.some(source => source.stop.mock.calls.length && source.connect.mock.calls.some(([dest]) => dest === node)));
let ctrl;
beforeEach(() => { contexts = []; vi.useFakeTimers(); vi.stubGlobal('AudioContext', MockContext); ctrl = createStoryAmbientController(); });
afterEach(() => { ctrl.destroy(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('continuous story soundtrack engine', () => {
  it('keeps the same nodes and clock when start is repeated for the same mood', () => {
    expect(ctrl.start('cinema')).toBe(true);
    const ac = contexts[0];
    const nodes = [...ac.nodes];
    const timers = vi.getTimerCount();
    ac.currentTime = 25;
    expect(ctrl.start('cinema')).toBe(true);
    ctrl.setMood('cinema');
    expect(contexts).toHaveLength(1);
    expect(ac.nodes).toEqual(nodes);
    expect(nodes.every(node => !node.disconnect.mock.calls.length)).toBe(true);
    expect(vi.getTimerCount()).toBe(timers);
  });

  it('does not let a previous session fade tear down an immediately reopened session', () => {
    ctrl.start();
    const ac = contexts[0];
    const old = persistentNodes(ac);
    const firstCount = ac.nodes.length;
    ctrl.stop();
    expect(ctrl.isPlaying()).toBe(false);
    ctrl.start();
    const next = ac.nodes.slice(firstCount);
    vi.advanceTimersByTime(400);
    expect(old.every(node => node.disconnect.mock.calls.length === 1)).toBe(true);
    expect(next.every(node => !node.disconnect.mock.calls.length)).toBe(true);
    expect(ctrl.isPlaying()).toBe(true);
  });

  it('clears every active and retiring resource when destroyed during a fade', () => {
    ctrl.start();
    const ac = contexts[0];
    ctrl.stop();
    ctrl.start();
    const active = persistentNodes(ac);
    ctrl.destroy();
    expect(vi.getTimerCount()).toBe(0);
    expect(active.every(node => node.disconnect.mock.calls.length === 1)).toBe(true);
    expect(ac.close).toHaveBeenCalledTimes(1);
    expect(ctrl.isPlaying()).toBe(false);
  });

  it('rebuilds only when a genuinely different mood is requested', () => {
    ctrl.start();
    const count = contexts[0].nodes.length;
    ctrl.setMood('focus');
    expect(ctrl.getMood()).toBe('focus');
    expect(contexts[0].nodes.length).toBeGreaterThan(count);
  });

  it('is a safe silent no-op when Web Audio is unavailable', () => {
    vi.stubGlobal('AudioContext', undefined);
    expect(ctrl.start()).toBe(false);
    ctrl.stop();
    expect(ctrl.isPlaying()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
