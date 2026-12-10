import { useState } from "react";
import { useWallet } from "../context/WalletContext.jsx";
import {
  discoverV3Positions,
  readV3Lifecycle,
  readAccountDelegation,
} from "../lib/intent-ai/financialLpLifecycle.js";
import { readV3Position } from "../lib/intent-ai/financialOnchain.js";
import { verifyFinancialAudit } from "../lib/intent-ai/financialAuditVerifier.js";
import { saveOperationsScope } from "../lib/intent-ai/financialOperationsScope.js";
export default function FinancialEvidenceTools({
  locale = "fa",
  position = null,
  onSelectPosition,
}) {
  const wallet = useWallet(),
    fa = locale.startsWith("fa"),
    t = (a, b) => (fa ? a : b);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [discovery, setDiscovery] = useState(null),
    [start, setStart] = useState("0"),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [history, setHistory] = useState(null),
    [delegation, setDelegation] = useState(null),
    [verification, setVerification] = useState(null),
    [anchor, setAnchor] = useState("");
  const access = async () => {
    if (!wallet.isConnected || !wallet.address)
      throw Error("ATTACHED_EVM_WALLET_REQUIRED");
    return {
      provider: await wallet.getReadProvider(wallet.chainId),
      owner: wallet.address,
      chainId: Number(wallet.chainId),
    };
  };
  const run = async (f) => {
    setBusy(true);
    setError("");
    try {
      await f();
    } catch (e) {
      setError(String(e.message).slice(0, 180));
    } finally {
      setBusy(false);
    }
  };
  const same = (e) =>
    wallet.isConnected &&
    e?.owner?.toLowerCase() === wallet.address?.toLowerCase() &&
    e?.chainId === Number(wallet.chainId);
  return (
    <section data-testid="financial-evidence-tools">
      <h4>
        {t(
          "کشف پوزیشن و تاریخچه واقعی کارمزد",
          "Position discovery and actual fee history",
        )}
      </h4>
      <label>
        {t(
          "از شماره پوزیشن در فهرست مالک؛ حداکثر ۲۰ در هر صفحه",
          "Owner position index; up to 20 per page",
        )}
        <input
          value={start}
          onChange={(e) => setStart(e.target.value)}
          inputMode="numeric"
        />
      </label>
      <button
        disabled={busy}
        onClick={() =>
          run(async () => {
            setDiscovery(null);
            if (!/^\d+$/.test(start))
              throw Error("EXPLICIT_DISCOVERY_INDEX_REQUIRED");
            setDiscovery(
              await discoverV3Positions({
                ...(await access()),
                startIndex: Number(start),
              }),
            );
          })
        }
      >
        {t(
          "کشف NFTهای LP متعلق به کیف پول؛ بدون امضا",
          "Discover directly owned LP NFTs; no signature",
        )}
      </button>
      {discovery && same(discovery) && (
        <div>
          <p>
            {t(
              "پوزیشن‌های همین manager؛ نه همه پروتکل‌ها",
              "Positions on this manager; not all protocols",
            )}
            : {discovery.total} · {t("شماره بعدی", "Next index")}:{" "}
            {discovery.nextIndex}
          </p>
          {discovery.tokenIds.map((id) => (
            <button
              disabled={busy}
              key={id}
              onClick={() => onSelectPosition?.(id)}
            >
              {t("انتخاب پوزیشن", "Select position")} {id}
            </button>
          ))}
          {!discovery.tokenIds.length && (
            <p>
              {t(
                "در این صفحه پوزیشن مستقیمی مشاهده نشد؛ پوزیشن‌های استیک‌شده و سایر پروتکل‌ها پوشش ندارند.",
                "No directly owned positions on this page; staked positions and other protocols are not covered.",
              )}
            </p>
          )}
        </div>
      )}
      <p>
        {t(
          "برای پوزیشن خوانده‌شده، بازه تاریخچه را صریح وارد کنید؛ حداکثر ۱۰۰۰۰ بلاک. کارمزد طول عمر تنها با پوشش mint تا بلاک حساب و تطبیق نقدینگی و مالکیت محاسبه می‌شود. مجموع collect منهای اصل سرمایه کاهش‌یافته، با طلب فعلی تطبیق می‌شود؛ تاریخچه ناقص سود تولید نمی‌کند.",
          "For the loaded position, explicitly select a history range of at most 10,000 blocks. Lifetime fees require mint-to-snapshot coverage and liquidity/ownership reconciliation. Gross collection is reconciled against all decreased principal and current collectable; incomplete history never produces profit.",
        )}
      </p>
      <label>
        {t("تاریخچه از بلاک", "History from block")}
        <input
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          inputMode="numeric"
        />
      </label>
      <label>
        {t(
          "تاریخچه تا بلاک؛ خالی یعنی بلاک پوزیشن تازه",
          "History to block; blank means fresh position block",
        )}
        <input
          value={to}
          onChange={(e) => setTo(e.target.value)}
          inputMode="numeric"
        />
      </label>
      <button
        disabled={busy || !position || !same(position)}
        onClick={() =>
          run(async () => {
            const a = await access();
            if (!/^\d+$/.test(from))
              throw Error("EXPLICIT_HISTORY_START_REQUIRED");
            const fresh = await readV3Position({
              ...a,
              tokenId: position.tokenId,
            });
            const h = await readV3Lifecycle({
              provider: a.provider,
              position: fresh,
              fromBlock: from,
              toBlock: to,
            });
            setHistory(h);
            saveOperationsScope({
              owner: a.owner,
              chainId: a.chainId,
              tokenId: fresh.tokenId,
              history: {
                tokenId: fresh.tokenId,
                from: h.range.from,
                to: to.trim() ? h.range.to : null,
              },
            });
          })
        }
      >
        {t(
          "بازخوانی حساب و تطبیق تاریخچه کارمزد",
          "Refresh position and reconcile fee history",
        )}
      </button>
      {history && same(history) && (
        <div data-testid="financial-lp-lifetime">
          <p>
            NFT {history.tokenId} · {history.status} · {history.range.from}—
            {history.range.to}
          </p>
          {history.tokens.map((x) => (
            <p key={x.address}>
              {x.address} ·{" "}
              {t("کارمزد طول عمر پوزیشن؛ خام", "Lifetime position fees; raw")}:{" "}
              {x.lifetimePositionFeesRaw ??
                t("داده در دسترس نیست", "Unavailable")}{" "}
              ·{" "}
              {t(
                "منتسب به همین مالک از mint؛ خام",
                "Attributable to this owner since mint; raw",
              )}
              :{" "}
              {x.lifetimeOwnerFeesRaw ?? t("داده در دسترس نیست", "Unavailable")}
            </p>
          ))}
          {!!history.reasons.length && (
            <p role="alert">{history.reasons.join(" · ")}</p>
          )}
          <p>
            {t(
              "مبالغ خام‌اند؛ ارزش دلاری، مالیات، هزینه تاریخی گس و سود خالص محاسبه نشده‌اند. کامل بودن logهای RPC مستقلاً اثبات نشده است.",
              "Raw amounts only: dollar value, tax, historical gas and net profit are not inferred. RPC log completeness has not been independently proven.",
            )}
          </p>
        </div>
      )}
      <h4>
        {t(
          "کد حساب و واگذاری EIP-7702",
          "Account code and EIP-7702 delegation",
        )}
      </h4>
      <button
        disabled={busy}
        onClick={() =>
          run(async () =>
            setDelegation(await readAccountDelegation(await access())),
          )
        }
      >
        {t(
          "خواندن واگذاری حساب؛ بدون امضا",
          "Read account delegation; no signature",
        )}
      </button>
      {delegation && same(delegation) && (
        <p>
          {delegation.kind} · {delegation.delegate || "—"} ·{" "}
          {t(
            "این خواندن ممیزی نقش‌های قرارداد یا امضاهای خارج از زنجیره نیست؛ لغو واگذاری باید با قابلیت معتبر کیف پول انجام شود.",
            "This is not a contract-role or off-chain authorization audit; delegation revocation requires a verified wallet capability.",
          )}
        </p>
      )}
      <h4>
        {t(
          "اعتبارسنجی مستقل فایل ممیزی؛ فقط خواندن",
          "Portable audit-file verification; read only",
        )}
      </h4>
      <label>
        {t(
          "هش انتهایی نگهداری‌شده جداگانه؛ اختیاری",
          "Separately retained audit head; optional",
        )}
        <input
          value={anchor}
          onChange={(e) => setAnchor(e.target.value.trim())}
        />
      </label>
      <label>
        {t(
          "فایل JSON ممیزی؛ محلی، بدون آپلود به سرور",
          "Audit JSON file; local, no server upload",
        )}
        <input
          type="file"
          accept="application/json,.json"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f)
              run(async () => {
                if (f.size > 10000000) throw Error("AUDIT_FILE_MAX_10MB");
                setVerification(null);
                const document = JSON.parse(await f.text());
                const providerForChain = wallet.isConnected
                  ? async (chainId) => {
                      if (chainId !== 1) throw Error("UNSUPPORTED_AUDIT_CHAIN");
                      return wallet.getReadProvider(chainId);
                    }
                  : null;
                setVerification(
                  await verifyFinancialAudit({
                    document,
                    providerForChain,
                    expectedHead: anchor || null,
                  }),
                );
              });
          }}
        />
      </label>
      <p>
        {t(
          "امضا و زنجیره هش آفلاین بررسی می‌شوند؛ با RPC متصل، رسید و حسابداری نیز بازخوانی می‌شوند. برای بررسی مستقل، RPC مستقل و هش انتهاییِ قبلاً نگهداری‌شده لازم است. دفتر محلی، صورت مالی جامع یا گواهی حسابرس نیست. هیچ تراکنشی از فایل اجرا نمی‌شود.",
          "Signatures and hash chain are checked offline; an attached RPC also re-reads receipts and accounting. Independent verification requires an independent RPC and a previously retained head. A local ledger is not a complete financial statement or auditor attestation. Nothing from the file is executed.",
        )}
      </p>
      {verification && (
        <pre
          data-testid="financial-audit-verification"
          style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
        >
          {JSON.stringify(verification, null, 2)}
        </pre>
      )}
      {busy && (
        <p role="status">
          {t(
            "در حال خواندن شواهد؛ بدون درخواست امضا",
            "Reading evidence; no signature request",
          )}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
