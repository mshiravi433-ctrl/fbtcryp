/** One balance belongs to one (chain, account), never merely an address.
 * Tokens also order overlapping refreshes; disconnect/select invalidate all
 * in-flight reads. A failed refresh deliberately preserves the last good value.
 */
export function createBalanceTracker(onValue) {
  let key = null;
  let sequence = 0;
  return {
    select(next) {
      if (next === key) return;
      key = next;
      sequence += 1;
      onValue(null);
    },
    begin(next) {
      this.select(next);
      return { key, sequence: ++sequence };
    },
    commit(token, value) {
      if (token.key !== key || token.sequence !== sequence) return false;
      onValue(value);
      return true;
    },
    reset() {
      key = null;
      sequence += 1;
      onValue(null);
    }
  };
}

export function balanceIdentity(address, chainId) {
  return address && chainId ? `${Number(chainId)}:${String(address).toLowerCase()}` : null;
}
