import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/lib/wc/relay.js', () => ({ measureRelay: async () => ({ verdict: 'OPEN', order: ['wss://relay.test'], openUrls: [] }), clearRelayCache: vi.fn() }));
vi.mock('../src/lib/wc/appkit.js', () => ({ applyWalletSurface: async () => true, resetPairingState: async () => true, setLivePairingUri: vi.fn() }));
vi.mock('../src/lib/wc/verify.js', () => ({ installVerifyBudgetExtension: () => false, measureVerifyEnclave: async () => ({}), warmVerifyEnclave: () => {} }));
vi.mock('../src/lib/wc/storage.js', () => ({ hasStoredSession: () => false, storedSessionStatus: async () => 'missing', purgeIndexedWcKeys: async () => true, purgeConnectionKeys: () => 0 }));
vi.mock('../src/lib/wc/handoff.js', () => ({ installWalletOpenBridge: () => () => {}, onWalletHandoff: () => () => {}, openWalletHandoff: vi.fn() }));
import { createWcSession } from '../src/lib/wc/session.js';
const URI = 'wc:' + 'a'.repeat(64) + '@2?relay-protocol=irn&symKey=' + 'b'.repeat(64);
const metadata = { url: 'https://example.com', icons: [] };
const cleanup = [];
afterEach(async () => { for (const manager of cleanup.splice(0)) await manager.disconnect(); });
function fixture({ modal = true, source = 'provider', modalError = false } = {}) {
  const instance = new EventEmitter();
  instance.signer = new EventEmitter(); instance.signer.client = new EventEmitter();
  instance.signer.client.metadata = { ...metadata };
  const modalCallbacks = new Set(); let modalOpen = false;
  if (modal) instance.modal = {
    getState: () => ({ open: modalOpen }),
    subscribeState: fn => { modalCallbacks.add(fn); return () => modalCallbacks.delete(fn); }
  };
  let approve;
  instance.connect = vi.fn(() => {
    const emitter = source === 'provider' ? instance : source === 'universal' ? instance.signer : instance.signer.client;
    emitter.emit('display_uri', URI);
    return new Promise(resolve => { approve = () => {
      instance.session = { self: { metadata }, namespaces: { eip155: { accounts: ['eip155:56:0x' + '1'.repeat(40)] } } };
      instance.accounts = ['0x' + '1'.repeat(40)]; resolve();
    }; });
  });
  instance.disconnect = vi.fn(async () => { instance.session = null; });
  const init = vi.fn(async options => {
    if (modalError && options.showQrModal) throw new Error('To use QR modal, please install @reown/appkit package');
    return instance;
  });
  const manager = createWcSession({ metadata, chains: [56], initEthereumProvider: init });
  cleanup.push(manager);
  const uris = [], surfaces = [];
  manager.on('uri', e => uris.push(e.uri)); manager.on('modal', e => surfaces.push(e.active));
  return { manager, instance, init, uris, surfaces, modalCallbacks,
    approve: () => approve(),
    setModal: open => { modalOpen = open; for (const fn of modalCallbacks) fn({ open }); }
  };
}
describe('pairing surface follows the actual SDK, not modal object existence', () => {
  it.each(['provider', 'universal', 'legacy'])('delivers the live URI from %s while an unopened AppKit cannot hide fallback', async source => {
    const f = fixture({ source }); const pending = f.manager.connect();
    await vi.waitFor(() => expect(f.instance.connect).toHaveBeenCalledTimes(1));
    expect(f.uris).toEqual([URI]); expect(f.surfaces).toEqual([false]);
    f.instance.emit('display_uri', URI); f.instance.signer.emit('display_uri', URI);
    expect(f.uris).toEqual([URI]);
    f.approve(); expect((await pending).ok).toBe(true);
    expect(f.surfaces.at(-1)).toBe(false);
  });
  it('withdraws fallback only when AppKit actually opens and returns it on close', async () => {
    const f = fixture(); const pending = f.manager.connect();
    await vi.waitFor(() => expect(f.uris).toEqual([URI]));
    f.setModal(true); expect(f.surfaces.at(-1)).toBe(true);
    f.setModal(false); expect(f.surfaces.at(-1)).toBe(false);
    f.approve(); await pending;
  });
  it('cleans up URI and modal listeners on cancellation; late SDK events cannot hide the sheet', async () => {
    const f = fixture(); const pending = f.manager.connect();
    await vi.waitFor(() => expect(f.instance.connect).toHaveBeenCalledTimes(1));
    const lateCallback = [...f.modalCallbacks][0];
    await f.manager.cancel(); expect((await pending).ok).toBe(false);
    expect(f.uris.at(-1)).toBe(null); expect(f.surfaces.at(-1)).toBe(false);
    expect(f.modalCallbacks.size).toBe(0);
    for (const emitter of [f.instance, f.instance.signer, f.instance.signer.client]) expect(emitter.listenerCount('display_uri')).toBe(0);
    const before = f.surfaces.length; lateCallback({ open: true }); f.instance.emit('display_uri', URI);
    expect(f.surfaces).toHaveLength(before); expect(f.manager.busy).toBe(false);
    f.approve(); // settle the abandoned fixture promise, never a real pairing
  });
  it('keeps the URI available when the SDK modal chunk fails to initialize', async () => {
    const f = fixture({ modal: false, modalError: true }); const pending = f.manager.connect();
    await vi.waitFor(() => expect(f.uris).toEqual([URI]));
    expect(f.init.mock.calls.map(([options]) => options.showQrModal)).toEqual([true, false]);
    expect(f.surfaces).toEqual([false]); f.approve(); expect((await pending).ok).toBe(true);
  });
  it('stops observing AppKit after success, so a later modal cannot hide the connect sheet', async () => {
    const f = fixture(); const pending = f.manager.connect();
    await vi.waitFor(() => expect(f.uris).toEqual([URI]));
    const lateCallback = [...f.modalCallbacks][0];
    f.approve(); expect((await pending).ok).toBe(true);
    expect(f.modalCallbacks.size).toBe(0);
    const before = f.surfaces.length; lateCallback({ open: true });
    expect(f.surfaces).toHaveLength(before); expect(f.surfaces.at(-1)).toBe(false);
  });
  it('does not trust malformed URI events', async () => {
    const f = fixture(); const pending = f.manager.connect();
    await vi.waitFor(() => expect(f.uris).toEqual([URI]));
    f.instance.emit('display_uri', 'javascript:alert(1)'); expect(f.uris).toEqual([URI]);
    f.approve(); await pending;
  });
});
