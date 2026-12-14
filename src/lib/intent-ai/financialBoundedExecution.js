/* Browser-only one-use mandates: no session key, server signer, unlimited
 * allowance, generic calldata, or unattended trading. Wallet signs every run. */
import {
  ABI,
  MAX128,
  V3_ETHEREUM,
  PERMIT2,
  contractReader,
  eq,
  isAddress,
  pinnedAccount,
  uint,
  verifyBlock,
} from "./financialOnchain.js";
export const AUDIT_KEY = "fbt.financial-action-audit.v1",
  HALT_KEY = "fbt.financial-actions.halted.v1";
const ZERO = "0x" + "0".repeat(40);
const stable = (v) =>
  JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
export async function auditDigest(text) {
  const { keccak256, toUtf8Bytes } = await import("ethers");
  return keccak256(toUtf8Bytes(text));
}
export async function readActionAudit(storage = globalThis.localStorage) {
  const raw = storage.getItem(AUDIT_KEY),
    rows = raw ? JSON.parse(raw) : [];
  if (!Array.isArray(rows) || rows.length > 10000) throw Error("AUDIT_INVALID");
  let previous = "GENESIS";
  for (let i = 0; i < rows.length; i++) {
    const { hash, ...event } = rows[i];
    if (
      event.sequence !== i ||
      event.previous !== previous ||
      (await auditDigest(stable(event))) !== hash
    )
      throw Error("AUDIT_INTEGRITY_FAILED");
    previous = hash;
  }
  return rows;
}
async function append(storage, event) {
  const rows = await readActionAudit(storage);
  if (rows.length >= 10000) throw Error("AUDIT_EVENT_CAP_REACHED");
  const row = {
    sequence: rows.length,
    previous: rows.at(-1)?.hash || "GENESIS",
    at: Date.now(),
    ...event,
  };
  const record = { ...row, hash: await auditDigest(stable(row)) };
  const serialized = stable([...rows, record]);
  storage.setItem(AUDIT_KEY, serialized);
  if (storage.getItem(AUDIT_KEY) !== serialized)
    throw Error("AUDIT_WRITE_UNVERIFIED");
  return record;
}
export function haltFinancialActions(storage = globalThis.localStorage) {
  storage.setItem(HALT_KEY, "1");
  return {
    ok: storage.getItem(HALT_KEY) === "1",
    alreadySubmittedOrdersCancelled: false,
  };
}
export function enableFinancialActions(storage = globalThis.localStorage) {
  storage.setItem(HALT_KEY, "0");
  return storage.getItem(HALT_KEY) === "0";
}
export async function prepareFinancialAction({
  provider,
  owner,
  chainId,
  kind,
  evidence,
  row,
  maxGasFeeWei,
  gasLimit,
  expiresAt,
  read = null,
}) {
  if (
    ![
      "collect-v3",
      "revoke-erc20",
      "revoke-erc721",
      "revoke-operator",
      "revoke-permit2",
    ].includes(kind)
  )
    throw Error("ACTION_NOT_ALLOWED");
  if (
    !eq(evidence?.owner, owner) ||
    Number(evidence?.chainId) !== Number(chainId) ||
    !evidence.block?.hash ||
    !Number.isFinite(evidence.observedAt) ||
    Date.now() - evidence.observedAt > 300000 ||
    evidence.observedAt > Date.now() + 60000
  )
    throw Error("FRESH_OWNER_BOUND_EVIDENCE_REQUIRED");
  // Rollup L1/blob fee accounting is not covered by gasUsed * gasPrice.
  // Keep live authority on Ethereum until those fee components are audited.
  if (Number(chainId) !== 1) throw Error("LIVE_NETWORK_ACCOUNTING_UNSUPPORTED");
  const expiry = Number(expiresAt);
  if (
    !Number.isSafeInteger(expiry) ||
    expiry <= Date.now() ||
    expiry > Date.now() + 900000
  )
    throw Error("EXPLICIT_EXPIRY_MAX_15_MINUTES");
  const gas = uint(gasLimit),
    cap = uint(maxGasFeeWei);
  if (gas < 21000n || gas > 2000000n || cap === 0n)
    throw Error("EXPLICIT_GAS_BUDGET_REQUIRED");
  const block = await pinnedAccount(provider, owner, chainId);
  await verifyBlock(provider, evidence.block);
  read ||= await contractReader(provider);
  const { Interface, randomBytes, hexlify } = await import("ethers");
  let target, args, method;
  if (kind === "collect-v3") {
    if (
      Number(chainId) !== 1 ||
      !eq(evidence.manager, V3_ETHEREUM.manager) ||
      evidence.schema !== "fbt.lp-account.v1"
    )
      throw Error("LP_POSITION_REQUIRED");
    if (
      !eq(
        await read(
          evidence.manager,
          "ownerOf",
          [evidence.tokenId],
          block.number,
        ),
        owner,
      )
    )
      throw Error("OWNER_CHANGED");
    target = evidence.manager;
    method = "collect";
    args = [[evidence.tokenId, owner, MAX128, MAX128]];
  } else {
    if (
      evidence.schema !== "fbt.wallet-approval-audit.v1" ||
      !row ||
      !evidence.rows?.some((r) => stable(r) === stable(row)) ||
      !isAddress(row.token)
    )
      throw Error("OBSERVED_APPROVAL_REQUIRED");
    const expected = {
      "revoke-erc20": "erc20",
      "revoke-erc721": "erc721",
      "revoke-operator": "operator",
      "revoke-permit2": "permit2",
    }[kind];
    if (row.kind !== expected) throw Error("APPROVAL_KIND_MISMATCH");
    target = row.token;
    if (row.kind === "permit2") {
      if (!eq(row.permit2, PERMIT2)) throw Error("PERMIT2_CONTRACT_MISMATCH");
      target = PERMIT2;
      method = "lockdown";
      args = [[[row.token, row.spender]]];
    } else if (row.kind === "operator") {
      method = "setApprovalForAll";
      args = [row.spender, false];
    } else {
      method = "approve";
      args = [
        row.kind === "erc721" ? ZERO : row.spender,
        row.kind === "erc721" ? row.tokenId : 0n,
      ];
    }
    if (
      row.kind === "erc721" &&
      !eq(await read(target, "ownerOf", [row.tokenId], block.number), owner)
    )
      throw Error("OWNER_CHANGED");
  }
  const data = new Interface([ABI[method]]).encodeFunctionData(method, args);
  const call = { from: owner, to: target, data, value: 0n };
  const [simulation, estimate, balance, fees, nonce] = await Promise.all([
    provider.call({ ...call, blockTag: block.number }),
    provider.estimateGas(call),
    provider.getBalance(owner),
    provider.getFeeData(),
    provider.getTransactionCount(owner, "pending"),
  ]);
  if (
    method === "approve" &&
    row?.kind === "erc20" &&
    /^0x0{64}$/i.test(simulation)
  )
    throw Error("SIMULATION_RETURNED_FALSE");
  const price = uint(fees.maxFeePerGas ?? fees.gasPrice),
    priority =
      fees.maxFeePerGas != null ? uint(fees.maxPriorityFeePerGas ?? 0) : null;
  if (
    price <= 0n ||
    uint(estimate) > gas ||
    gas * price > cap ||
    uint(balance) < cap
  )
    throw Error("GAS_BALANCE_OR_BUDGET_FAILED");
  if (!Number.isSafeInteger(nonce) || nonce < 0)
    throw Error("NONCE_UNVERIFIED");
  const tx = {
    chainId: Number(chainId),
    to: target,
    data,
    value: "0",
    gasLimit: gas.toString(),
    nonce,
    ...(priority == null
      ? { gasPrice: price.toString() }
      : {
          maxFeePerGas: price.toString(),
          maxPriorityFeePerGas: priority.toString(),
        }),
  };
  const operation = {
    schema: "fbt.bounded-financial-action.v1",
    kind,
    owner,
    chainId: Number(chainId),
    tx,
    expiresAt: expiry,
    maxGasFeeWei: cap.toString(),
    nonce: hexlify(randomBytes(32)),
    sourceBlock: block,
    preparedAt: Date.now(),
    position:
      kind === "collect-v3"
        ? {
            tokenId: evidence.tokenId,
            tokens: evidence.tokens.map((t) => t.address),
          }
        : null,
    approval: row
      ? {
          kind: row.kind,
          token: row.token,
          spender: row.spender,
          tokenId: row.tokenId,
        }
      : null,
  };
  operation.digest = await auditDigest(stable(operation));
  return operation;
}
export function typedPermit(op) {
  return {
    domain: {
      name: "FBT One Use Financial Action",
      version: "1",
      chainId: op.chainId,
    },
    types: {
      Permit: [
        { name: "owner", type: "address" },
        { name: "transactionDigest", type: "bytes32" },
        { name: "nonce", type: "bytes32" },
        { name: "expiresAt", type: "uint64" },
        { name: "maxGasFeeWei", type: "uint256" },
      ],
    },
    value: {
      owner: op.owner,
      transactionDigest: op.digest,
      nonce: op.nonce,
      expiresAt: op.expiresAt,
      maxGasFeeWei: op.maxGasFeeWei,
    },
  };
}
export async function verifyPrepared(op) {
  const { digest, ...body } = op;
  if (op.chainId !== 1) throw Error("LIVE_NETWORK_ACCOUNTING_UNSUPPORTED");
  if (
    !Number.isSafeInteger(op.expiresAt) ||
    !Number.isSafeInteger(op.preparedAt) ||
    op.preparedAt > Date.now() + 5000 ||
    op.tx.chainId !== op.chainId ||
    !Number.isSafeInteger(op.tx.nonce) ||
    op.tx.nonce < 0 ||
    uint(op.tx.gasLimit) < 21000n ||
    uint(op.tx.gasLimit) > 2000000n ||
    uint(op.tx.maxFeePerGas ?? op.tx.gasPrice) === 0n ||
    (op.tx.maxPriorityFeePerGas != null &&
      uint(op.tx.maxPriorityFeePerGas) > uint(op.tx.maxFeePerGas)) ||
    uint(op.tx.gasLimit) * uint(op.tx.maxFeePerGas ?? op.tx.gasPrice) >
      uint(op.maxGasFeeWei)
  )
    throw Error("MANDATE_LIMITS_INVALID");
  if (
    (await auditDigest(stable(body))) !== digest ||
    ![
      "collect-v3",
      "revoke-erc20",
      "revoke-erc721",
      "revoke-operator",
      "revoke-permit2",
    ].includes(op.kind) ||
    op.tx.value !== "0"
  )
    throw Error("PREPARED_ACTION_CHANGED");
  // Rebuild calldata from the structured scope, not a caller-supplied hash alone.
  const { Interface } = await import("ethers");
  let target, method, args;
  if (op.kind === "collect-v3") {
    if (op.chainId !== 1) throw Error("ACTION_SCOPE_INVALID");
    target = V3_ETHEREUM.manager;
    method = "collect";
    args = [[op.position.tokenId, op.owner, MAX128, MAX128]];
  } else {
    const a = op.approval;
    if (!a || !isAddress(a.token) || !isAddress(a.spender))
      throw Error("ACTION_SCOPE_INVALID");
    if (op.kind !== `revoke-${a.kind}`) throw Error("ACTION_SCOPE_INVALID");
    target = a.kind === "permit2" ? PERMIT2 : a.token;
    method =
      a.kind === "permit2"
        ? "lockdown"
        : a.kind === "operator"
          ? "setApprovalForAll"
          : "approve";
    args =
      a.kind === "permit2"
        ? [[[a.token, a.spender]]]
        : a.kind === "operator"
          ? [a.spender, false]
          : [
              a.kind === "erc721" ? ZERO : a.spender,
              a.kind === "erc721" ? a.tokenId : 0n,
            ];
  }
  if (
    !eq(target, op.tx.to) ||
    new Interface([ABI[method]]).encodeFunctionData(method, args) !== op.tx.data
  )
    throw Error("ACTION_SCOPE_INVALID");
}
export async function executeFinancialAction({
  operation: input,
  provider,
  signer,
  storage = globalThis.localStorage,
  locks = globalThis.navigator?.locks,
  read = null,
}) {
  const op = JSON.parse(JSON.stringify(input));
  if (!locks?.request || !storage)
    throw Error("CROSS_TAB_LOCK_AND_DURABLE_AUDIT_REQUIRED");
  return locks.request(
    "fbt-financial-action-execution",
    { mode: "exclusive" },
    async () => {
      await verifyPrepared(op);
      const gate = async () => {
        if (storage.getItem(HALT_KEY) === "1") throw Error("CONTROLS_HALTED");
        if (
          Date.now() > op.expiresAt ||
          Date.now() - op.preparedAt > 300000 ||
          op.expiresAt > op.preparedAt + 900000
        )
          throw Error("MANDATE_EXPIRED");
        if (
          !eq(await signer.getAddress(), op.owner) ||
          Number((await signer.provider.getNetwork()).chainId) !== op.chainId ||
          Number((await provider.getNetwork()).chainId) !== op.chainId
        )
          throw Error("SIGNER_OWNER_OR_CHAIN_CHANGED");
      };
      await gate();
      const existing = await readActionAudit(storage);
      if (existing.some((e) => e.mandate === op.nonce))
        throw Error("MANDATE_ALREADY_RESERVED");
      const { verifyTypedData } = await import("ethers");
      await append(storage, {
        mandate: op.nonce,
        status: "RESERVED",
        digest: op.digest,
        operation: op,
      });
      let txHash = null,
        submitted = false;
      try {
        const t = typedPermit(op),
          signature = await signer.signTypedData(t.domain, t.types, t.value);
        if (
          !eq(verifyTypedData(t.domain, t.types, t.value, signature), op.owner)
        )
          throw Error("MANDATE_SIGNATURE_INVALID");
        await append(storage, {
          mandate: op.nonce,
          status: "AUTHORIZED",
          digest: op.digest,
          signature,
          typedPermit: t,
        });
        await gate();
        await verifyBlock(provider, op.sourceBlock);
        if (
          (await provider.getTransactionCount(op.owner, "pending")) !==
          op.tx.nonce
        )
          throw Error("NONCE_CHANGED");
        if (uint(await provider.getBalance(op.owner)) < uint(op.maxGasFeeWei))
          throw Error("GAS_BALANCE_CHANGED");
        if (
          uint(await provider.estimateGas({ ...op.tx, from: op.owner })) >
          uint(op.tx.gasLimit)
        )
          throw Error("GAS_ESTIMATE_CHANGED");
        await provider.call({ ...op.tx, from: op.owner });
        await gate();
        // User sees a second, final wallet transaction confirmation here. A local
        // stop cannot cancel a wallet request that is already in that wallet UI.
        submitted = true;
        const sent = await signer.sendTransaction(op.tx);
        txHash = sent?.hash;
        if (!/^0x[\da-f]{64}$/i.test(txHash || ""))
          throw Error("BROADCAST_HASH_UNVERIFIED");
        await append(storage, {
          mandate: op.nonce,
          status: "SUBMITTED",
          txHash,
        });
        const receipt = await provider.waitForTransaction(txHash, 2, 120000);
        if (!receipt) throw Error("RECEIPT_UNAVAILABLE");
        const tx = await provider.getTransaction(txHash),
          block = await provider.getBlock(receipt.blockNumber);
        if (
          !tx ||
          (receipt.hash ?? receipt.transactionHash) !== txHash ||
          tx.hash !== txHash ||
          tx.blockHash !== receipt.blockHash ||
          tx.blockNumber !== receipt.blockNumber ||
          !eq(tx.from, op.owner) ||
          !eq(tx.to, op.tx.to) ||
          tx.data !== op.tx.data ||
          uint(tx.value) !== 0n ||
          Number(tx.chainId) !== op.chainId ||
          tx.nonce !== op.tx.nonce ||
          uint(tx.gasLimit) !== uint(op.tx.gasLimit) ||
          uint(tx.maxFeePerGas ?? tx.gasPrice) !==
            uint(op.tx.maxFeePerGas ?? op.tx.gasPrice) ||
          (op.tx.maxPriorityFeePerGas != null &&
            uint(tx.maxPriorityFeePerGas) !==
              uint(op.tx.maxPriorityFeePerGas)) ||
          block?.hash !== receipt.blockHash
        )
          throw Error("RECEIPT_TRANSACTION_BINDING_FAILED");
        const actualFee =
          uint(receipt.gasUsed) *
          uint(receipt.gasPrice ?? receipt.effectiveGasPrice);
        if (actualFee > uint(op.maxGasFeeWei))
          throw Error("RECEIPT_FEE_EXCEEDS_MANDATE");
        let outcomeVerified = false;
        read ||= await contractReader(provider);
        if (Number(receipt.status) === 1) {
          if (op.kind === "collect-v3")
            outcomeVerified = false; // Require matching Collect and Transfer amounts below.
          else {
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
        const { Interface } = await import("ethers"),
          iface = new Interface([
            "event Transfer(address indexed from,address indexed to,uint256 value)",
          ]);
        const tokenDeltas = {};
        for (const log of receipt.logs || [])
          try {
            if (
              op.kind !== "collect-v3" ||
              !op.position.tokens.some((a) => eq(a, log.address))
            )
              continue;
            const parsed = iface.parseLog(log);
            if (!parsed) continue;
            const k = log.address.toLowerCase(),
              delta =
                (eq(parsed.args.to, op.owner) ? 1n : 0n) -
                (eq(parsed.args.from, op.owner) ? 1n : 0n);
            tokenDeltas[k] = (
              BigInt(tokenDeltas[k] || "0") +
              delta * parsed.args.value
            ).toString();
          } catch {
            /* Not a matching standard Transfer event. */
          }
        let collection = null;
        if (op.kind === "collect-v3" && Number(receipt.status) === 1) {
          const ci = new Interface([
            "event Collect(uint256 indexed tokenId,address recipient,uint256 amount0,uint256 amount1)",
          ]);
          for (const log of receipt.logs || [])
            try {
              if (!eq(log.address, V3_ETHEREUM.manager)) continue;
              const c = ci.parseLog(log);
              if (
                c &&
                uint(c.args.tokenId) === uint(op.position.tokenId) &&
                eq(c.args.recipient, op.owner)
              )
                collection = {
                  amount0Raw: c.args.amount0.toString(),
                  amount1Raw: c.args.amount1.toString(),
                };
            } catch {
              /* Unrelated log */
            }
          outcomeVerified =
            !!collection &&
            op.position.tokens.every(
              (a, i) =>
                BigInt(tokenDeltas[a.toLowerCase()] || "0") ===
                uint(collection[i === 0 ? "amount0Raw" : "amount1Raw"]),
            );
        }
        const status =
          Number(receipt.status) !== 1
            ? "REVERTED"
            : outcomeVerified
              ? "CONFIRMED"
              : "CONFIRMED_OUTCOME_UNVERIFIED";
        const accounting = {
          gasPaidWei: actualFee.toString(),
          nativeValueWei: "0",
          tokenDeltas,
          collection,
          realizedPnlUsd: null,
          lifetimeFeesUsd: null,
          basis: "canonical-receipt-and-transfer-logs-not-profit-attribution",
        };
        await verifyBlock(provider, {
          number: receipt.blockNumber,
          hash: receipt.blockHash,
        });
        const record = await append(storage, {
          mandate: op.nonce,
          status,
          txHash,
          blockNumber: receipt.blockNumber,
          blockHash: receipt.blockHash,
          receipt: {
            status: Number(receipt.status),
            gasUsed: receipt.gasUsed.toString(),
            gasPrice: (
              receipt.gasPrice ?? receipt.effectiveGasPrice
            ).toString(),
            logs: (receipt.logs || []).map((l) => ({
              address: l.address,
              topics: [...l.topics],
              data: l.data,
            })),
          },
          accounting,
        });
        return {
          ok: status === "CONFIRMED",
          status,
          txHash,
          accounting,
          auditHash: record.hash,
        };
      } catch (error) {
        const status = submitted ? "UNCERTAIN" : "REJECTED";
        try {
          await append(storage, {
            mandate: op.nonce,
            status,
            txHash,
            reason: String(error.message).slice(0, 120),
          });
        } catch {
          return {
            ok: false,
            status: "AUDIT_WRITE_FAILED",
            txHash,
            mayHaveBroadcast: submitted,
          };
        }
        return {
          ok: false,
          status,
          txHash,
          reason: String(error.message).slice(0, 120),
          mayHaveBroadcast: submitted,
        };
      }
    },
  );
}
