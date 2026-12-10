/**
 * FBT UNIVERSAL LEDGER
 * ---------------------------------------------------------------------------
 * A rolling application-event list, NOT immutable or wallet-reconciled accounting.
 * (SWAP, BRIDGE, LOAN, REPAY, DEPOSIT, WITHDRAW, FEE, PAY, RWA_TRADE)
 */
import { storeGet, storeSet } from "./store.js";
import crypto from "node:crypto";

export const SCHEMA = "fbt.universal-ledger.v1";

function ledgerKey(owner) {
  return `ledger:${owner}`;
}

function observedDecimal(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  return typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value.trim())
    ? value.trim()
    : null;
}

export async function appendLedgerEvent(
  owner,
  { type, amount, asset, chain, hash, provider, fee, metadata },
) {
  const id = crypto.randomUUID();
  const entry = {
    id,
    type,
    amount: observedDecimal(amount),
    asset,
    chain,
    hash,
    provider,
    fee: observedDecimal(fee),
    metadata: metadata || {},
    timestamp: Date.now(),
    evidenceStatus: "application-reported-not-chain-verified",
    immutable: false,
    completeWalletLedger: false,
    schema: SCHEMA,
  };

  const current = [...(await storeGet(ledgerKey(owner), []))];
  current.push(entry);

  // Keep the last 1000 events to avoid hitting memory/blob limits
  if (current.length > 1000) current.shift();

  await storeSet(ledgerKey(owner), current);

  return entry;
}

export async function getLedger(owner) {
  const current = [...(await storeGet(ledgerKey(owner), []))];
  return current.sort((a, b) => b.timestamp - a.timestamp);
}
