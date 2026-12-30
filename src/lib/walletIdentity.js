/** Identity normalization, not validation. EVM's 0x spelling is insensitive;
 * base58 wallets (Solana) must retain every character's case. */
export function walletIdentity(value) {
  const wallet = String(value || '').trim();
  return /^0x/i.test(wallet) ? wallet.toLowerCase() : wallet;
}
export function sameWallet(a, b) {
  return !!walletIdentity(a) && walletIdentity(a) === walletIdentity(b);
}
