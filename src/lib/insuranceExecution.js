/** Non-custodial insurance checkout. Persist public progress before a wallet
 * request; an ambiguous response is never permission to send the buy again.
 * No signed bytes, secrets, or keys are stored here.
 */
const pending = new Set();
const HASH = /^0x[0-9a-f]{64}$/i;
const codeError = (code) => Object.assign(new Error(code), { code });
const keyFor = ({ owner, chainId, coverageId }) => `fbt.insurance.purchase.v1:${String(owner).toLowerCase()}:${Number(chainId)}:${coverageId}`;
const rejected = (err) => Number(err?.code) === 4001 || err?.code === 'ACTION_REJECTED';

export async function assertInsuranceWallet(provider, owner, chainId) {
  const [chain, accounts] = await Promise.all([
    provider.request({ method: 'eth_chainId' }), provider.request({ method: 'eth_accounts' })
  ]);
  if (Number(chain) !== Number(chainId)) throw codeError('CHAIN_MISMATCH');
  if (!Array.isArray(accounts) || String(accounts[0] || '').toLowerCase() !== String(owner).toLowerCase()) throw codeError('WALLET_ADDRESS_MISMATCH');
}

export async function waitForInsuranceReceipt(provider, hash, { timeoutMs = 120000,
  now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    const receipt = await provider.request({ method: 'eth_getTransactionReceipt', params: [hash] });
    if (receipt) {
      if (String(receipt.transactionHash).toLowerCase() !== String(hash).toLowerCase()) throw codeError('RECEIPT_HASH_MISMATCH');
      if (Number(receipt.status) !== 1) throw codeError('TRANSACTION_REVERTED');
      return receipt;
    }
    await sleep(1500);
  }
  throw codeError('TIMEOUT');
}

async function submitPurchase({ prepared, owner, chainId, coverageId, provider,
  storage = globalThis.localStorage, onHash, waitOptions } = {}) {
  const tx = prepared?.tx;
  if (!provider?.request || !tx || !coverageId || Number(tx.chainId) !== Number(chainId)
    || String(tx.from || '').toLowerCase() !== String(owner).toLowerCase()) throw codeError('PURCHASE_INPUTS_UNAVAILABLE');
  const key = keyFor({ owner, chainId, coverageId });
  if (pending.has(key)) throw codeError('PURCHASE_IN_PROGRESS');
  pending.add(key);
  try {
    let progress;
    try { progress = JSON.parse(storage.getItem(key) || '{}'); }
    catch { throw codeError('PURCHASE_JOURNAL_UNAVAILABLE'); }
    const save = (patch) => {
      progress = { ...progress, ...patch };
      try { storage.setItem(key, JSON.stringify(progress)); }
      catch { throw codeError('PURCHASE_JOURNAL_UNAVAILABLE'); }
    };
    if (HASH.test(progress.buyHash)) { onHash?.(progress.buyHash); return progress.buyHash; }
    // A wallet may have broadcast despite a rejected/lost transport response.
    if (progress.buyRequested || (progress.approvalRequested && !progress.approvalHash)) throw codeError('PURCHASE_SUBMISSION_UNKNOWN');
    const send = async (request, kind) => {
      await assertInsuranceWallet(provider, owner, chainId);
      save({ [`${kind}Requested`]: true }); // fail closed BEFORE asking to send
      let hash;
      try {
        hash = await provider.request({ method: 'eth_sendTransaction', params: [{ ...request, from: owner, chainId: `0x${Number(chainId).toString(16)}` }] });
      } catch (err) {
        if (rejected(err)) { save({ [`${kind}Requested`]: false }); throw err; }
        throw codeError('PURCHASE_SUBMISSION_UNKNOWN');
      }
      if (!HASH.test(String(hash || ''))) throw codeError('PURCHASE_SUBMISSION_UNKNOWN');
      // Tell the mounted UI even if persistence subsequently fails: it must
      // still be able to verify the known buy without opening another prompt.
      if (kind === 'buy') { try { onHash?.(hash); } catch { /* reporting must not erase progress */ } }
      save({ [`${kind}Hash`]: hash });
      return hash;
    };
    const approval = prepared.approvalTx;
    if (approval) {
      let approvalHash = progress.approvalHash;
      if (!approvalHash) {
        const { Interface } = await import('ethers');
        const iface = new Interface(['function approve(address,uint256)']);
        approvalHash = await send({ to: approval.tokenAddress,
          data: iface.encodeFunctionData('approve', [approval.spender, BigInt(approval.amount)]), value: '0x0' }, 'approval');
      }
      await waitForInsuranceReceipt(provider, approvalHash, waitOptions);
    }
    await assertInsuranceWallet(provider, owner, chainId);
    return await send({ to: tx.to, data: tx.data, value: `0x${BigInt(tx.value || '0').toString(16)}` }, 'buy');
  } finally { pending.delete(key); }
}

/** Browser tabs sharing an origin also share the wallet-request lock when the
 * platform supports Web Locks. The local guard still covers older WebViews.
 * Neither mechanism is claimed to be an account-wide or multi-device lock.
 */
export async function submitInsurancePurchase(options = {}) {
  const locks = globalThis.navigator?.locks;
  if (typeof locks?.request === 'function') {
    return locks.request(keyFor(options), { ifAvailable: true }, (lock) => {
      if (!lock) throw codeError('PURCHASE_IN_PROGRESS');
      return submitPurchase(options);
    });
  }
  return submitPurchase(options);
}
