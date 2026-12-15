import { recordSend } from './sendHistory.js';
import { transactionHash, receiptStatus } from './sendSubmission.js';
import { applyTransferReceipt, markTransferReplaced } from './transferJournal.js';

/** Broadcast is not settlement. Only a successful receipt may make a new
 * recipient a trusted counterparty. Timeouts/reverts/replacements are unknown
 * here, never a reason to resubmit an already broadcast transaction.
 */
export async function rememberConfirmedSend(tx, details, { timeoutMs = 120_000 } = {}) {
  const hash = transactionHash(tx?.hash);
  if (!hash || typeof tx?.wait !== 'function') return false;
  let timer;
  try {
    const receipt = await Promise.race([
      Promise.resolve().then(() => tx.wait()),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); timer.unref?.(); })
    ]);
    const identity = { owner: details.owner, chainId: details.chainId, hash };
    if (transactionHash(receipt?.hash ?? receipt?.transactionHash) !== hash) return false;
    const row = applyTransferReceipt(identity, receipt);
    if (receiptStatus(receipt?.status) !== 1 || (row && row.status !== 'confirmed')) return false;
    return recordSend({ ...details, hash });
  } catch (error) {
    // ethers rejects wait() for a mined revert; the attached receipt still
    // proves failure, but never recipient trust. Replacement receipts belong
    // to another hash and must not settle the original transaction.
    if (receiptStatus(error?.receipt?.status) === 0 && transactionHash(error.receipt.hash ?? error.receipt.transactionHash) === hash) {
      applyTransferReceipt({ owner: details.owner, chainId: details.chainId, hash }, error.receipt);
    }
    if (error?.code === 'TRANSACTION_REPLACED') {
      markTransferReplaced({ owner: details.owner, chainId: details.chainId, hash }, error.cancelled === true);
    }
    return false;
  } finally {
    clearTimeout(timer);
  }
}
