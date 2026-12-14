/* Portable, read-only verification of exported audit files. This verifies
 * evidence, not an auditor's independence. Never signs, sends or retries. */
import {
  AUDIT_KEY,
  readActionAudit,
  typedPermit,
  verifyPrepared,
  auditDigest,
} from "./financialBoundedExecution.js";
import {
  eq,
  uint,
  contractReader,
  PERMIT2,
  V3_ETHEREUM,
} from "./financialOnchain.js";
const stable = (v) =>
  JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
const ZERO = "0x" + "0".repeat(40);
export async function verifyFinancialAudit({
  document,
  providerForChain = null,
  expectedHead = null,
  maxReceipts = 50,
}) {
  if (
    !document ||
    document.schema !== "fbt.financial-action-audit.v1" ||
    !Array.isArray(document.events) ||
    stable(document).length > 10_000_000
  )
    throw Error("AUDIT_DOCUMENT_INVALID_OR_TOO_LARGE");
  if (
    !Number.isSafeInteger(maxReceipts) ||
    maxReceipts < 1 ||
    maxReceipts > 100
  )
    throw Error("RECEIPT_VERIFICATION_CAP_MAX_100");
  const rows = await readActionAudit({
      getItem: (k) => (k === AUDIT_KEY ? stable(document.events) : null),
    }),
    head = rows.at(-1)?.hash || "GENESIS";
  if (expectedHead != null && head !== expectedHead)
    throw Error("INDEPENDENT_ANCHOR_MISMATCH");
  const { verifyTypedData, Interface } = await import("ethers"),
    mandates = new Map(),
    findings = [];
  const transitions = {
    RESERVED: ["AUTHORIZED", "REJECTED"],
    AUTHORIZED: ["SUBMITTED", "REJECTED", "UNCERTAIN"],
    SUBMITTED: [
      "CONFIRMED",
      "REVERTED",
      "CONFIRMED_OUTCOME_UNVERIFIED",
      "UNCERTAIN",
    ],
    CONFIRMED: [],
    REVERTED: [],
    CONFIRMED_OUTCOME_UNVERIFIED: [],
    UNCERTAIN: [],
    REJECTED: [],
  };
  for (const e of rows) {
    let m = mandates.get(e.mandate);
    if (e.status === "RESERVED") {
      if (m || !e.operation || e.operation.nonce !== e.mandate)
        throw Error("AUDIT_DUPLICATE_OR_INVALID_RESERVATION");
      await verifyPrepared(e.operation);
      if (e.digest !== e.operation.digest)
        throw Error("AUDIT_OPERATION_DIGEST_MISMATCH");
      m = {
        mandate: e.mandate,
        operation: e.operation,
        status: "RESERVED",
        authorized: false,
        txHash: null,
        terminal: null,
      };
      mandates.set(e.mandate, m);
      continue;
    }
    if (!m || !transitions[m.status]?.includes(e.status))
      throw Error("AUDIT_STATE_TRANSITION_INVALID");
    if (e.status === "AUTHORIZED") {
      const t = typedPermit(m.operation);
      if (
        stable(t) !== stable(e.typedPermit) ||
        e.digest !== m.operation.digest ||
        !eq(
          verifyTypedData(t.domain, t.types, t.value, e.signature),
          m.operation.owner,
        )
      )
        throw Error("AUDIT_AUTHORIZATION_INVALID");
      if (e.at > m.operation.expiresAt || e.at < m.operation.preparedAt - 5000)
        throw Error("AUDIT_AUTHORIZATION_OUTSIDE_VALIDITY");
      m.authorized = true;
    }
    if (e.status === "SUBMITTED") {
      if (!/^0x[0-9a-f]{64}$/i.test(e.txHash))
        throw Error("AUDIT_TRANSACTION_HASH_INVALID");
      m.txHash = e.txHash;
    }
    if (e.txHash && m.txHash && e.txHash !== m.txHash)
      throw Error("AUDIT_TRANSACTION_HASH_CHANGED");
    if (e.txHash) m.txHash = e.txHash;
    m.status = e.status;
    m.terminal = e;
  }
  let verified = 0,
    failed = 0,
    unchecked = 0;
  for (const m of mandates.values()) {
    const base = {
      mandate: m.mandate,
      owner: m.operation.owner,
      chainId: m.operation.chainId,
      status: m.status,
      txHash: m.txHash,
      signatureVerified: m.authorized,
    };
    if (!m.txHash) {
      findings.push({ ...base, chainVerification: "no-broadcast-evidence" });
      continue;
    }
    if (!providerForChain || verified + failed >= maxReceipts) {
      unchecked++;
      findings.push({
        ...base,
        chainVerification: "not-checked",
        reason: providerForChain
          ? "RECEIPT_CAP_REACHED"
          : "READ_PROVIDER_REQUIRED",
      });
      continue;
    }
    try {
      const p = await providerForChain(m.operation.chainId);
      if (Number((await p.getNetwork()).chainId) !== m.operation.chainId)
        throw Error("AUDIT_CHAIN_MISMATCH");
      const receipt = await p.getTransactionReceipt(m.txHash);
      if (!receipt) throw Error("AUDIT_RECEIPT_NOT_FOUND");
      const tx = await p.getTransaction(m.txHash),
        b = await p.getBlock(receipt.blockNumber),
        op = m.operation;
      if (
        !tx ||
        receipt.hash !== m.txHash ||
        tx.hash !== m.txHash ||
        !eq(tx.from, op.owner) ||
        !eq(tx.to, op.tx.to) ||
        tx.data !== op.tx.data ||
        uint(tx.value) !== 0n ||
        Number(tx.chainId) !== op.chainId ||
        tx.nonce !== op.tx.nonce ||
        tx.blockHash !== receipt.blockHash ||
        tx.blockNumber !== receipt.blockNumber ||
        b?.hash !== receipt.blockHash ||
        uint(tx.gasLimit) !== uint(op.tx.gasLimit) ||
        uint(tx.maxFeePerGas ?? tx.gasPrice) !==
          uint(op.tx.maxFeePerGas ?? op.tx.gasPrice) ||
        (op.tx.maxPriorityFeePerGas != null &&
          uint(tx.maxPriorityFeePerGas) !== uint(op.tx.maxPriorityFeePerGas))
      )
        throw Error("AUDIT_RECEIPT_BINDING_OR_REORG");
      const fee =
        uint(receipt.gasUsed) *
        uint(receipt.gasPrice ?? receipt.effectiveGasPrice);
      if (fee > uint(op.maxGasFeeWei)) throw Error("AUDIT_FEE_CAP_EXCEEDED");
      const stored = m.terminal?.accounting;
      if (stored && stored.gasPaidWei !== fee.toString())
        throw Error("AUDIT_ACCOUNTING_GAS_MISMATCH");
      if (m.terminal?.blockHash && m.terminal.blockHash !== receipt.blockHash)
        throw Error("AUDIT_STORED_BLOCK_REORG");
      if (
        (m.status === "REVERTED" && Number(receipt.status) !== 0) ||
        (m.status === "CONFIRMED" && Number(receipt.status) !== 1)
      )
        throw Error("AUDIT_STATUS_CONTRADICTS_RECEIPT");
      let outcomeVerified = false;
      const read = await contractReader(p);
      if (Number(receipt.status) === 1) {
        if (op.kind === "collect-v3") {
          const iface = new Interface([
              "event Collect(uint256 indexed tokenId,address recipient,uint256 amount0,uint256 amount1)",
            ]),
            transfer = new Interface([
              "event Transfer(address indexed from,address indexed to,uint256 value)",
            ]);
          let collection = null;
          const deltas = {};
          for (const log of receipt.logs || [])
            try {
              if (eq(log.address, V3_ETHEREUM.manager)) {
                const parsed = iface.parseLog(log);
                if (
                  parsed &&
                  uint(parsed.args.tokenId) === uint(op.position.tokenId) &&
                  eq(parsed.args.recipient, op.owner)
                )
                  collection = [parsed.args.amount0, parsed.args.amount1];
              } else if (op.position.tokens.some((a) => eq(a, log.address))) {
                const parsed = transfer.parseLog(log);
                if (parsed) {
                  const key = log.address.toLowerCase();
                  deltas[key] =
                    (deltas[key] || 0n) +
                    ((eq(parsed.args.to, op.owner) ? 1n : 0n) -
                      (eq(parsed.args.from, op.owner) ? 1n : 0n)) *
                      parsed.args.value;
                }
              }
            } catch {
              /* Not a matching log */
            }
          outcomeVerified =
            !!collection &&
            op.position.tokens.every(
              (a, i) => (deltas[a.toLowerCase()] || 0n) === collection[i],
            );
          if (
            stored &&
            op.position.tokens.some(
              (a) =>
                BigInt(stored.tokenDeltas?.[a.toLowerCase()] || "0") !==
                (deltas[a.toLowerCase()] || 0n),
            )
          )
            throw Error("AUDIT_ACCOUNTING_TOKEN_MISMATCH");
        } else {
          const a = op.approval;
          outcomeVerified =
            a.kind === "permit2"
              ? uint(
                  (
                    await read(
                      PERMIT2,
                      "permit2Allowance",
                      [op.owner, a.token, a.spender],
                      receipt.blockNumber,
                    )
                  )[0],
                ) === 0n
              : a.kind === "erc20"
                ? uint(
                    await read(
                      a.token,
                      "allowance",
                      [op.owner, a.spender],
                      receipt.blockNumber,
                    ),
                  ) === 0n
                : a.kind === "erc721"
                  ? eq(
                      await read(
                        a.token,
                        "getApproved",
                        [a.tokenId],
                        receipt.blockNumber,
                      ),
                      ZERO,
                    )
                  : (await read(
                      a.token,
                      "isApprovedForAll",
                      [op.owner, a.spender],
                      receipt.blockNumber,
                    )) === false;
        }
      }
      if (m.status === "CONFIRMED" && !outcomeVerified)
        throw Error("AUDIT_CONFIRMED_OUTCOME_NOT_PROVEN");
      if ((await p.getBlock(receipt.blockNumber))?.hash !== receipt.blockHash)
        throw Error("AUDIT_REORG_DURING_VERIFICATION");
      verified++;
      findings.push({
        ...base,
        chainVerification: "verified",
        outcomeVerified,
        gasPaidWei: fee.toString(),
        blockHash: receipt.blockHash,
        receiptStatus: Number(receipt.status),
      });
    } catch (e) {
      failed++;
      findings.push({
        ...base,
        chainVerification: "unverified",
        reason: String(e.message).slice(0, 120),
      });
    }
  }
  return {
    schema: "fbt.financial-audit-verification.v1",
    head,
    headFingerprint: await auditDigest(head),
    hashChainVerified: true,
    signatureChecksPassed: true,
    externallyAnchored: expectedHead != null,
    verifiedReceipts: verified,
    unverifiedReceipts: failed,
    uncheckedReceipts: unchecked,
    findings,
    status: failed
      ? "unverified"
      : unchecked
        ? "partial"
        : providerForChain
          ? "verified-within-scope"
          : "local-integrity-only",
    independentAuditorAttested: false,
    limits: [
      "separately-retain-head-to-detect-truncation",
      "use-independent-rpc-for-independent-chain-check",
      "a-local-file-is-not-a-complete-wallet-ledger",
      "no-tax-or-profit-attribution",
    ],
    canExecute: false,
  };
}
