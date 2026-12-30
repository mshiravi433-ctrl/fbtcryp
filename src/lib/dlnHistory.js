/** Public, per-device recovery for DLN while the server history is unreachable.
 * Only source submission is known. A destination completion is never inferred. */
const KEY = 'fbt.dln.submissions.v1';
export function loadDlnTransfers(wallet, storage = globalThis.localStorage) {
  try {
    const rows = JSON.parse(storage.getItem(KEY) || '[]');
    return Array.isArray(rows) ? rows.filter((r) => r?.sourceTxHash && r.walletAddress?.toLowerCase() === String(wallet).toLowerCase()) : [];
  } catch { return []; }
}
export function rememberDlnTransfer(input, storage = globalThis.localStorage) {
  const rows = JSON.parse(storage.getItem(KEY) || '[]');
  if (!Array.isArray(rows)) throw new Error('HISTORY_WRITE_FAILED');
  const fields = ['id','walletAddress','fromChain','toChain','fromToken','toToken','fromTokenSymbol','toTokenSymbol',
    'fromTokenDecimals','toTokenDecimals','fromAmount','expectedAmount','destinationAddress','sourceTxHash'];
  const row = Object.fromEntries(fields.map((k) => [k, input[k] ?? null]));
  Object.assign(row, { provider: 'dln', tool: 'dln', toolName: 'deBridge', status: 'BRIDGING',
    executionStatus: input.sourceTxHash ? 'SUBMITTED' : 'AWAITING_SIGNATURE', createdAt: Date.now() });
  storage.setItem(KEY, JSON.stringify([row, ...rows.filter((r) => r.id !== row.id && r.sourceTxHash)].slice(0, 50)));
  return row;
}
