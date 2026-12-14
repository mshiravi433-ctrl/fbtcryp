/** Offline regressions: no wallet, relay, signature or transaction is sent. */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chainFromSession } from '../src/lib/wc/chain.js';
import { sessionCoverage, preflightSignRequest, preflightRequestParams, guardEip1193, SIGN_ERRORS } from '../src/lib/wc/signing.js';
import { openWalletHandoff } from '../src/lib/wc/handoff.js';
import { walletByKey, walletLinks } from '../src/lib/wc/wallets.js';
import { balanceIdentity, createBalanceTracker } from '../src/lib/walletBalance.js';

export async function run() {
  let checks = 0;
  const rows = [];
  const check = (name, fn) => { fn(); checks++; rows.push([name, true]); console.log(`  ✓ ${name}`); };
  const A = '0x' + '1'.repeat(40), B = '0x' + '2'.repeat(40);
  const session = {
    namespaces: { 'eip155:56': { methods: ['eth_sendTransaction'], accounts: [`eip155:56:${A}`] } },
    optionalNamespaces: { eip155: { methods: ['personal_sign'], chains: ['eip155:1'], accounts: [`eip155:1:${B}`] } },
    requiredNamespaces: { eip155: { methods: ['eth_signTypedData_v4'], chains: ['eip155:8453'] } }
  };
  const coverage = sessionCoverage(session);
  check('chain-specific settled namespace supplies accounts and chain', () => {
    assert(coverage.accounts.has(`eip155:56:${A}`)); assert(coverage.chains.has('eip155:56'));
  });
  check('neither required nor optional proposal grants permissions', () => {
    assert.deepEqual([...coverage.methods], ['eth_sendTransaction']); assert(!coverage.chains.has('eip155:1')); assert(!coverage.accounts.has(`eip155:1:${B}`));
  });
  check('unapproved proposed method is refused', () => assert.equal(preflightSignRequest({ session, method: 'personal_sign', address: A, chainId: 56 }).code, SIGN_ERRORS.METHOD_UNAPPROVED));
  check('CAIP-10 accounts imply their chain without explicit chains array', () => assert.equal(preflightSignRequest({ session, method: 'eth_sendTransaction', address: A, chainId: 56 }).ok, true));
  check('chain-specific account wins over SDK default chain', () => assert.equal(chainFromSession({ session, chainId: 1 }), 56));
  check('unsupported approved chain is not rewritten to default', () => assert.equal(chainFromSession({ session: { namespaces: { 'eip155:999999': { accounts: [`eip155:999999:${A}`] } } }, chainId: 56 }), 999999));
  check('method approval cannot leak across chain-specific namespaces', () => {
    const split = { namespaces: { ...session.namespaces, 'eip155:1': { methods: ['personal_sign'], accounts: [`eip155:1:${A}`] } } };
    assert.equal(preflightSignRequest({ session: split, method: 'personal_sign', address: A, chainId: 56 }).code, SIGN_ERRORS.METHOD_UNAPPROVED);
  });
  check('explicit empty approved method list grants nothing', () => assert.equal(preflightSignRequest({ session: { namespaces: { eip155: { methods: [], accounts: [`eip155:56:${A}`] } } }, method: 'personal_sign', chainId: 56, address: A }).code, SIGN_ERRORS.METHOD_UNAPPROVED));
  check('chain restrictions apply even if settled accounts are absent', () => assert.equal(preflightSignRequest({ session: { namespaces: { eip155: { methods: ['personal_sign'], chains: ['eip155:56'] } } }, method: 'personal_sign', chainId: 1, address: A }).code, SIGN_ERRORS.CHAIN_NOT_APPROVED));

  for (const method of ['eth_sendTransaction', 'eth_signTransaction', 'wallet_sendCalls']) {
    check(`${method}: wrong from is refused`, () => assert.equal(preflightRequestParams({ method, params: [{ from: B, chainId: '0x38' }] }, 56, A).ok, false));
    check(`${method}: wrong explicit chain is refused`, () => assert.equal(preflightRequestParams({ method, params: [{ from: A, chainId: '0x1' }] }, 56, A).ok, false));
    check(`${method}: correct request is accepted without mutation`, () => {
      const args = { method, params: [{ from: A, chainId: '0x38', data: '0xaabb', value: '0x1' }] }, before = structuredClone(args);
      assert.equal(preflightRequestParams(args, 56, A).ok, true); assert.deepEqual(args, before);
    });
  }
  check('personal_sign uses the second parameter as signer', () => {
    assert(preflightRequestParams({ method: 'personal_sign', params: ['0xbeef', A] }, 56, A).ok);
    assert(!preflightRequestParams({ method: 'personal_sign', params: ['0xbeef', B] }, 56, A).ok);
  });
  check('typed-data object and JSON domain chain are checked', () => {
    for (const data of [{ domain: { chainId: 1 } }, JSON.stringify({ domain: { chainId: '0x1' } })]) {
      assert(!preflightRequestParams({ method: 'eth_signTypedData_v4', params: [A, data] }, 56, A).ok);
    }
  });
  let calls = [];
  const provider = { session, accounts: [A], chainId: 56, request: async args => { calls.push(args); return 'fake-result'; } };
  const guard = guardEip1193(provider, { doc: null, win: null });
  await assert.rejects(guard.request({ method: 'eth_sendTransaction', params: [{ from: B }] }), { code: SIGN_ERRORS.NO_ACCOUNT });
  check('mismatched transaction is never forwarded to wallet', () => assert.equal(calls.length, 0));
  const args = { method: 'eth_sendTransaction', params: [{ from: A, chainId: '0x38', to: B, value: '0x1' }] };
  assert.equal(await guard.request(args), 'fake-result');
  check('valid transaction is forwarded exactly once and unchanged', () => { assert.equal(calls.length, 1); assert.deepEqual(calls[0], args); });

  const URI = `wc:${'a'.repeat(64)}@2?relay-protocol=irn&symKey=${'b'.repeat(64)}`;
  const wallet = walletByKey('trust'), links = walletLinks(wallet, URI);
  for (const response of [false, 'false', undefined, 'throw', true, 'true']) {
    const opened = [], bridgeCalls = [];
    const win = {
      Capacitor: { isNativePlatform: () => true },
      navigator: { userAgent: 'Android' },
      open: (...args) => { opened.push(args); return {}; },
      FBTWalletLink: response === undefined ? undefined : { openWallet: (...args) => { bridgeCalls.push(args); if (response === 'throw') throw new Error('no activity'); return response; } }
    };
    const result = await openWalletHandoff(links.native, { view: win, wallet, pairingUri: URI, fallbackUrl: links.universal });
    check(`native bridge ${response}: no intermediary tab or universal page`, () => {
      assert.equal(opened.length, 0); assert.equal(result.ok, response === true || response === 'true');
      if (bridgeCalls.length) assert.deepEqual(bridgeCalls[0], [URI, wallet.androidPackage]);
    });
  }
  const values = [], tracker = createBalanceTracker(value => values.push(value));
  const k1 = balanceIdentity(A, 56), k2 = balanceIdentity(A, 1);
  let token = tracker.begin(k1); tracker.commit(token, 9);
  const old = tracker.begin(k1); tracker.select(k2);
  check('same address on another chain clears old native balance immediately', () => assert.equal(values.at(-1), null));
  check('late old-chain response cannot overwrite new selection', () => assert.equal(tracker.commit(old, 999), false));
  token = tracker.begin(k2); tracker.commit(token, 2);
  const earlier = tracker.begin(k2), later = tracker.begin(k2); tracker.commit(later, 3);
  check('out-of-order refresh cannot replace newer successful read', () => { assert(!tracker.commit(earlier, 8)); assert.equal(values.at(-1), 3); });
  const pending = tracker.begin(k2); tracker.reset();
  check('disconnect invalidates outstanding balance read', () => { assert(!tracker.commit(pending, 10)); assert.equal(values.at(-1), null); });
  tracker.select(k1); token = tracker.begin(k1); tracker.commit(token, 4); tracker.begin(k1);
  check('failed same-identity refresh preserves last good value', () => assert.equal(values.at(-1), 4));
  tracker.select(balanceIdentity(B, 56));
  check('changing account clears old balance', () => assert.equal(values.at(-1), null));
  console.log(`\nAll ${checks} connection correctness checks passed.\n`);
  return rows;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run();
