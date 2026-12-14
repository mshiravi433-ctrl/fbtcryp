import { recordSend } from './sendHistory.js';
import { applyTransferReceipt, markTransferReplaced } from './transferJournal.js';

/** Broadcast is not settlement. Only a successful receipt may make a new
 * recipient a trusted counterparty. Timeouts/reverts/replacements are unknown
 * here, never a reason to resubmit an already broadcast transaction.
 */
export async function rememberConfirmedSend(tx, details, { timeoutMs = 120_000 } = {}) {
  if (typeof tx?.wait !== 'function') return false;
  let timer;
  try {
    const receipt = await Promise.race([
      Promise.resolve().then(() => tx.wait()),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); timer.unref?.(); })
    ]);
    const identity = { owner: details.owner, chainId: details.chainId, hash: tx.hash };
    applyTransferReceipt(identity, receipt);
    if (receipt?.status == null || Number(receipt.status) !== 1) return false;
    return recordSend({ ...details, hash: tx.hash });
  } catch (error) {
    if (error?.code === 'TRANSACTION_REPLACED') {
      markTransferReplaced({ owner: details.owner, chainId: details.chainId, hash: tx.hash }, error.cancelled === true);
    }
    return false;
  } finally {
    clearTimeout(timer);
  }
}
