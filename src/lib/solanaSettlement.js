import { confirmSolanaSignature } from './solanaWallet.js';
import { updateSwapHistory, failSwap, loadSwapHistory } from './swapHistory.js';
/** A broadcast signature is public recovery evidence, not settlement. */
export async function settleSolanaBroadcast({ signature, recordId, confirm = confirmSolanaSignature }) {
  if (!signature) return { status: 'failed', code: 'NO_SIGNATURE' };
  if (recordId) updateSwapHistory(recordId, { txHash: signature, status: 'pending' });
  let result;
  try { result = await confirm(signature); } catch { return { status: 'pending', signature }; }
  if (result?.ok === true) return { status: 'confirmed', signature };
  if (result?.code === 'TRANSACTION_ERROR') {
    if (recordId) failSwap(recordId, 'TRANSACTION_REVERTED');
    return { status: 'failed', signature, code: 'TRANSACTION_REVERTED' };
  }
  return { status: 'pending', signature };
}

export function pendingSolanaSwap(owner) {
  try { return loadSwapHistory().find((r) => r.network === 'solana' && r.owner === owner && r.status === 'pending' && r.txHash) || null; }
  catch { return null; }
}
