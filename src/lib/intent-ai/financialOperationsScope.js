/* Only read selections persist here, never authorizations or trusted balances. */
export const OPERATIONS_SCOPE_KEY = "fbt.financial-read-scope.v1";
const address = (v) => /^0x[0-9a-f]{40}$/i.test(String(v || ""));
export function readOperationsScope(
  owner,
  chainId,
  storage = globalThis.localStorage,
) {
  try {
    const r = JSON.parse(storage.getItem(OPERATIONS_SCOPE_KEY) || "null");
    if (
      !address(owner) ||
      r?.owner?.toLowerCase() !== owner.toLowerCase() ||
      r?.chainId !== Number(chainId)
    )
      return null;
    return r;
  } catch {
    return null;
  }
}
export function saveOperationsScope(
  { owner, chainId, tokenId, range },
  storage = globalThis.localStorage,
) {
  if (!address(owner) || !Number.isSafeInteger(Number(chainId)))
    throw Error("SCOPE_ACCOUNT_REQUIRED");
  const old = readOperationsScope(owner, chainId, storage) || {
    owner,
    chainId: Number(chainId),
    tokenIds: [],
    range: null,
  };
  if (tokenId != null) {
    if (!/^\d+$/.test(String(tokenId))) throw Error("INVALID_POSITION_ID");
    old.tokenIds = [
      String(tokenId),
      ...old.tokenIds.filter((id) => id !== String(tokenId)),
    ].slice(0, 2);
  }
  if (range) old.range = { from: range.from, to: range.to };
  storage.setItem(OPERATIONS_SCOPE_KEY, JSON.stringify(old));
  return old;
}
