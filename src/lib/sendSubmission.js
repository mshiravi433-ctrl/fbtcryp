/** Public transaction identity and conservative submission outcome helpers. */
export function transactionHash(value) {
  return typeof value === 'string' && /^0x[0-9a-f]{64}$/i.test(value.trim()) ? value.trim().toLowerCase() : null;
}

export function receiptStatus(value) {
  if (value === 1 || value === 1n || value === '1' || value === '0x1') return 1;
  if (value === 0 || value === 0n || value === '0' || value === '0x0') return 0;
  return null;
}

/** Unknown errors AFTER calling the wallet are not evidence of no broadcast.
 * Only explicit user rejection or deterministic validation/funds failures
 * permit returning to confirmation. Never infer rejection from "denied" alone.
 */
export function classifySendFailure(error, submissionStarted = false) {
  const codes = [error?.code, error?.error?.code, error?.info?.error?.code];
  const hash = [error?.transactionHash, error?.receipt?.hash, error?.receipt?.transactionHash].map(transactionHash).find(Boolean) ?? null;
  const message = String(error?.message ?? '');
  let reason = 'FAILED';
  if (codes.includes(4001) || codes.includes('ACTION_REJECTED')) reason = 'REJECTED';
  else if (codes.includes('INSUFFICIENT_FUNDS')) reason = 'INSUFFICIENT';
  else if (message === 'BAD_AMOUNT' || message === 'INVALID_ADDRESS') reason = message;
  else if (message === 'NO_SIGNER' || message === 'CONTEXT_CHANGED') reason = message;
  return {
    reason,
    uncertain: submissionStarted && (reason === 'FAILED' || hash !== null),
    hash
  };
}
