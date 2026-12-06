import FinancialEvidenceTools from "./FinancialEvidenceTools.jsx";
import { useState } from "react";
import "./FinancialOperationsPanel.css";
import { useWallet } from "../context/WalletContext.jsx";
import {
  readV3Position,
  scanWalletApprovals,
} from "../lib/intent-ai/financialOnchain.js";
import {
  prepareFinancialAction,
  executeFinancialAction,
  readActionAudit,
  haltFinancialActions,
  enableFinancialActions,
} from "../lib/intent-ai/financialBoundedExecution.js";
import { walletPermissionEvidence } from "../lib/intent-ai/financialWalletPermissions.js";
import { saveOperationsScope } from "../lib/intent-ai/financialOperationsScope.js";
export default function FinancialOperationsPanel({ locale = "fa" }) {
  const wallet = useWallet(),
    fa = locale.startsWith("fa"),
    t = (a, b) => (fa ? a : b);
  const [permissions, setPermissions] = useState(null);
  const [tokenId, setTokenId] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [lp, setLp] = useState(null),
    [audit, setAudit] = useState(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [review, setReview] = useState(null),
    [consent, setConsent] = useState(false),
    [result, setResult] = useState(null),
    [events, setEvents] = useState([]);
  const [gasLimit, setGasLimit] = useState(""),
    [gasBudget, setGasBudget] = useState(""),
    [minutes, setMinutes] = useState("");
  const access = async (sign = false) => {
    if (!wallet.isConnected || wallet.locked || !wallet.address)
      throw Error("ATTACHED_UNLOCKED_EVM_WALLET_REQUIRED");
    const provider = await wallet.getReadProvider(wallet.chainId);
    if (!provider) throw Error("RPC_UNAVAILABLE");
    const signer = sign
      ? await (wallet.ensureSigner?.() ?? wallet.getSigner?.())
      : null;
    if (sign && !signer) throw Error("WALLET_SIGNER_REQUIRED");
    return {
      provider,
      owner: wallet.address,
      chainId: Number(wallet.chainId),
      signer,
    };
  };
  const run = async (fn) => {
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(String(e.message).slice(0, 160));
    } finally {
      setBusy(false);
    }
  };
  const prepare = (kind, evidence, row) =>
    run(async () => {
      setReview(null);
      setConsent(false);
      setResult(null);
      const { parseEther } = await import("ethers");
      if (!minutes.trim() || !gasBudget.trim() || !gasLimit.trim())
        throw Error("EXPLICIT_GAS_AND_EXPIRY_REQUIRED");
      const op = await prepareFinancialAction({
        ...(await access()),
        kind,
        evidence,
        row,
        gasLimit,
        maxGasFeeWei: parseEther(gasBudget).toString(),
        expiresAt: Date.now() + Number(minutes) * 60000,
      });
      setReview(op);
    });
  const execute = () =>
    run(async () => {
      if (!consent || !review)
        throw Error("EXPLICIT_REVIEW_CONFIRMATION_REQUIRED");
      const current = await access(true);
      if (
        current.owner.toLowerCase() !== review.owner.toLowerCase() ||
        current.chainId !== review.chainId
      )
        throw Error("WALLET_CHANGED");
      const r = await executeFinancialAction({ ...current, operation: review });
      setResult(r);
      setReview(null);
      setConsent(false);
      setEvents(await readActionAudit());
    });
  const exportAudit = () =>
    run(async () => {
      const rows = await readActionAudit();
      setEvents(rows);
      const url = URL.createObjectURL(
        new Blob(
          [
            JSON.stringify(
              {
                schema: "fbt.financial-action-audit.v1",
                scope: "this-browser-origin-not-server-attested",
                head: rows.at(-1)?.hash || "GENESIS",
                events: rows,
              },
              null,
              2,
            ),
          ],
          { type: "application/json" },
        ),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "fbt-financial-action-audit.json";
      a.click();
      URL.revokeObjectURL(url);
    });
  const sameScope = (e) =>
    wallet.isConnected &&
    e?.owner?.toLowerCase() === wallet.address?.toLowerCase() &&
    e?.chainId === Number(wallet.chainId);
  return (
    <div
      className="financial-live-operations"
      data-testid="financial-live-operations"
    >
      <h4>
        {t(
          "حساب واقعی LP، ممیزی مجوز و اجرای محدود",
          "Actual LP account, allowance audit and bounded execution",
        )}
      </h4>
      <p>
        {t(
          "این اتصال فقط کیف پول EVM متصل را پوشش می‌دهد؛ اجرای واقعی فعلاً فقط Ethereum است و سایر شبکه‌های EVM پشتیبانی‌شده فقط خواندنی‌اند. هیچ داده فرضی ساخته نمی‌شود. خواندن حساب و ممیزی امضا نمی‌خواهند. اجرای واقعی فقط پس از بررسی، امضای مجوز یک‌بارمصرف و تأیید نهایی تراکنش در کیف پول انجام می‌شود.",
          "Only the attached EVM wallet is covered. Live actions currently support Ethereum only; other supported EVM chains are read-only. No synthetic data. Reads and audits require no signature. Live execution requires review, a one-use mandate signature and final wallet transaction confirmation.",
        )}
      </p>
      <FinancialEvidenceTools
        locale={locale}
        position={lp}
        onSelectPosition={(id) => {
          setTokenId(id);
          setReview(null);
        }}
      />
      <label>
        {t(
          "شناسه NFT پوزیشن Uniswap v3؛ فقط Ethereum",
          "Uniswap v3 position NFT ID; Ethereum only",
        )}
        <input
          value={tokenId}
          onChange={(e) => setTokenId(e.target.value)}
          inputMode="numeric"
        />
      </label>
      <button
        disabled={busy}
        onClick={() =>
          run(async () => {
            setLp(null);
            setReview(null);
            const data = await readV3Position({ ...(await access()), tokenId });
            setLp(data);
            saveOperationsScope({
              owner: data.owner,
              chainId: data.chainId,
              tokenId: data.tokenId,
            });
          })
        }
      >
        {t("خواندن LP واقعی بدون امضا", "Read actual LP without signing")}
      </button>
      {lp && sameScope(lp) && (
        <div data-testid="financial-real-lp">
          <p>
            {t("پوزیشن / استخر / بلاک", "Position / pool / block")}:{" "}
            {lp.tokenId} / {lp.pool} / {lp.block.number}
          </p>
          <p>
            {t("داخل بازه", "In range")}: {String(lp.inRange)} ·{" "}
            {t("نقدینگی خام", "Raw liquidity")}: {lp.liquidity}
          </p>
          {lp.tokens.map((x) => (
            <div key={x.address}>
              <p>
                {x.address} · decimals {x.decimals}
              </p>
              <p>
                {t("اصل دارایی؛ مقدار خام", "Principal; raw units")}:{" "}
                {x.principalRaw}
              </p>
              <p>
                {t(
                  "کارمزد جدید از آخرین checkpoint؛ مقدار خام",
                  "New fees since last checkpoint; raw units",
                )}
                : {x.accruedFeesSinceCheckpointRaw}
              </p>
              <p>
                {t(
                  "قابل جمع‌آوری با احتساب بدهی ترکیبی قبلی؛ مقدار خام",
                  "Collectable including previous mixed owed; raw units",
                )}
                : {x.collectableRaw}
              </p>
            </div>
          ))}
          <p>
            {t(
              "tokensOwed می‌تواند شامل اصل سرمایه خارج‌شده باشد. کل مبلغ قابل جمع‌آوری، سود یا کارمزد طول عمر محسوب نمی‌شود. ارزش دلاری و هزینه خروج نامعلوم‌اند؛ برای کارمزد خام طول عمر از تطبیق تاریخچه بالا استفاده کنید. شبیه‌سازی در بلاک مشخص تضمین اجرای آینده نیست.",
              "tokensOwed may include previously decreased principal. The collectable total is not lifetime fees or profit. Dollar valuation and exit costs are unknown; use the history reconciliation above for raw lifetime fees. A pinned-block simulation does not guarantee a later execution.",
            )}
          </p>
          <button disabled={busy} onClick={() => prepare("collect-v3", lp)}>
            {t(
              "آماده‌سازی جمع‌آوری به همین مالک",
              "Prepare collect to this owner",
            )}
          </button>
        </div>
      )}
      <h4>
        {t(
          "دسترسی‌های اتصال و نشست همین دستگاه",
          "Connection and session permissions on this device",
        )}
      </h4>
      <button
        disabled={busy}
        onClick={() => setPermissions(walletPermissionEvidence(wallet))}
      >
        {t(
          "خواندن مجوزهای نشست بدون امضا",
          "Read session permissions without signing",
        )}
      </button>
      {permissions && sameScope(permissions) && (
        <>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {JSON.stringify(permissions, null, 2)}
          </pre>
          <p>
            {t(
              "مجوزهای امضاشده خارج از زنجیره، دسترسی‌های Permit2، نقش‌های قرارداد هوشمند و نشست سایر برنامه‌ها در این گزارش پوشش کامل ندارند. قطع اتصال این برنامه مجوز ERC20/NFT یا امضای قبلی را لغو نمی‌کند.",
              "Off-chain signed permits, Permit2 suballowances, smart-account roles and other applications' sessions are not fully covered. Disconnecting this app does not revoke ERC20/NFT allowances or previously signed permits.",
            )}
          </p>
          {typeof wallet.disconnect === "function" && (
            <button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  haltFinancialActions();
                  await wallet.disconnect();
                  setPermissions(null);
                  setReview(null);
                  setConsent(false);
                  setError(
                    t(
                      "درخواست قطع اتصال اجرا شد؛ مجوزهای زنجیره‌ای و امضاهای قبلی خودکار لغو نشده‌اند.",
                      "Disconnect requested; on-chain allowances and previously signed permits were not automatically revoked.",
                    ),
                  );
                })
              }
            >
              {t(
                "قطع اتصال همین برنامه و توقف عملیات محدود",
                "Disconnect this app and halt bounded actions",
              )}
            </button>
          )}
        </>
      )}
      <h4>
        {t(
          "ممیزی رویدادها و بازخوانی مجوزهای فعلی",
          "Event audit and current allowance revalidation",
        )}
      </h4>
      <p>
        {t(
          "تمام قراردادهای دارای رویداد استاندارد در بازه انتخابی بررسی می‌شوند؛ نه فقط روترهای شناخته‌شده. هر خوانش حداکثر ۱۰۰۰۰ بلاک است. شناسه حداکثر دو پوزیشن انتخابی و آخرین بازه برای بازخوانی تازه در گزارش یکپارچه بعدی، محلی ذخیره می‌شوند. بازه ناقص، RPC ناقص یا نبود رویداد استاندارد هرگز گواهی پاک بودن کل کیف پول نیست. برای ادامه، بازه بعدی را صریح وارد کنید.",
          "All contracts with standard events in the selected range are checked, not only known routers. Each read covers at most 10,000 blocks. Up to two selected position IDs and the last audit range are saved locally for fresh re-reads in your next unified review. A limited range, incomplete RPC or absent standard events never certifies the whole wallet clean. Enter the next range explicitly to continue.",
        )}
      </p>
      <label>
        {t("از بلاک؛ صریح", "From block; explicit")}
        <input
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          inputMode="numeric"
        />
      </label>
      <label>
        {t("تا بلاک؛ خالی یعنی آخرین بلاک", "To block; blank means latest")}
        <input
          value={to}
          onChange={(e) => setTo(e.target.value)}
          inputMode="numeric"
        />
      </label>
      <button
        disabled={busy}
        onClick={() =>
          run(async () => {
            if (!from.trim()) throw Error("EXPLICIT_START_BLOCK_REQUIRED");
            setAudit(null);
            setReview(null);
            const data = await scanWalletApprovals({
              ...(await access()),
              fromBlock: from,
              toBlock: to,
            });
            setAudit(data);
            saveOperationsScope({
              owner: data.owner,
              chainId: data.chainId,
              range: data.range,
            });
          })
        }
      >
        {t(
          "ممیزی خواندنی ERC20 / NFT / اپراتور",
          "Read-only ERC20 / NFT / operator audit",
        )}
      </button>
      {audit && sameScope(audit) && (
        <div data-testid="financial-approval-audit">
          <p>
            {audit.status} · {audit.coverage} · {audit.range.from}—
            {audit.range.to} · {t("بلاک بعدی", "Next block")}:{" "}
            {audit.range.nextBlock}
          </p>
          {!!audit.gaps.length && (
            <p role="alert">
              {t(
                "نقص داده؛ نتیجه کامل نیست",
                "Data gaps; result is incomplete",
              )}
              : {JSON.stringify(audit.gaps)}
            </p>
          )}
          {!audit.rows.length && (
            <p>
              {t(
                "مجوز فعالی در بخش بررسی‌شده مشاهده نشد؛ فقدان مجوزهای دیگر اثبات نشده است.",
                "No active allowance observed in the checked subset; no proof that other allowances are absent.",
              )}
            </p>
          )}
          {audit.rows.map((row) => (
            <div key={row.id}>
              <p>
                {row.kind} · {row.token} → {row.spender} ·{" "}
                {row.unlimited
                  ? t("نامحدود / اپراتور", "UNLIMITED / operator")
                  : row.allowanceRaw || row.tokenId}
              </p>
              {row.kind === "permit2" && (
                <p>
                  {t("انقضا به ثانیه / nonce", "Expiry seconds / nonce")}:{" "}
                  {row.expiration} / {row.nonce} ·{" "}
                  {row.expired
                    ? t(
                        "منقضی؛ امضای استفاده‌نشده جداست",
                        "Expired; unused signatures are separate",
                      )
                    : t("مجوز ثبت‌شده فعلی", "Current recorded allowance")}
                </p>
              )}
              <button
                disabled={busy}
                onClick={() => prepare(`revoke-${row.kind}`, audit, row)}
              >
                {t(
                  "آماده‌سازی لغو همین مجوز",
                  "Prepare revoke for this allowance",
                )}
              </button>
            </div>
          ))}
        </div>
      )}
      <h4>
        {t("محدودیت صریح هر اجرای واقعی", "Explicit limits per live execution")}
      </h4>
      <div className="frc-controls">
        <label>
          {t("حداکثر gasLimit", "Maximum gasLimit")}
          <input
            value={gasLimit}
            onChange={(e) => {
              setGasLimit(e.target.value);
              setReview(null);
            }}
            inputMode="numeric"
          />
        </label>
        <label>
          {t(
            "سقف کل هزینه گس؛ واحد کوین بومی",
            "Total gas-fee cap; native coin units",
          )}
          <input
            value={gasBudget}
            onChange={(e) => {
              setGasBudget(e.target.value);
              setReview(null);
            }}
            inputMode="decimal"
          />
        </label>
        <label>
          {t(
            "اعتبار مجوز؛ دقیقه، حداکثر ۱۵",
            "Permit expiry; minutes, maximum 15",
          )}
          <input
            value={minutes}
            onChange={(e) => {
              setMinutes(e.target.value);
              setReview(null);
            }}
            inputMode="numeric"
          />
        </label>
      </div>
      <p>
        {t(
          "اختیار فقط یک تراکنش مشخص، انتقال بومی صفر، گیرنده LP برابر مالک و لغو مجوز بدون افزایش allowance است. هیچ خرید/فروش/وام/پل یا کلید جلسه عمومی با این مجوز مجاز نمی‌شود. سقف دلاری زیان یا سود از این عملیات استنباط نمی‌شود.",
          "Authority covers one exact transaction, zero native value, LP recipient equal to owner, and allowance revocation without increase. It authorizes no swap, borrowing, bridge or general session key. No dollar loss or profit limit is inferred.",
        )}
      </p>
      {review && (
        <div data-testid="financial-bounded-review">
          <h4>{t("بررسی قبل از امضا", "Review before signing")}</h4>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {JSON.stringify(review, null, 2)}
          </pre>
          <label>
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            {t(
              "همین قرارداد، داده، شبکه، مالک و سقف گس را برای یک‌بار تأیید می‌کنم. جمع‌آوری ممکن است شامل اصل سرمایه قبلی باشد.",
              "I confirm this exact contract, calldata, chain, owner and gas cap once. Collection may include previously withdrawn principal.",
            )}
          </label>
          <button disabled={busy || !consent} onClick={execute}>
            {t(
              "امضای مجوز یک‌بارمصرف و تأیید نهایی در کیف پول",
              "Sign one-use mandate and confirm transaction in wallet",
            )}
          </button>
        </div>
      )}
      <div className="frc-actions">
        <button
          onClick={() => {
            try {
              haltFinancialActions();
              setReview(null);
              setError(
                t(
                  "اجرای جدید متوقف شد؛ تراکنش ارسال‌شده یا درخواست باز کیف پول خودکار لغو نمی‌شود.",
                  "New execution halted; an already submitted transaction or open wallet request is not automatically cancelled.",
                ),
              );
            } catch (e) {
              setError(e.message);
            }
          }}
        >
          {t("توقف اضطراری عملیات محدود", "Emergency stop bounded actions")}
        </button>
        <button
          disabled={busy}
          onClick={() => {
            if (enableFinancialActions())
              setError(
                t(
                  "توقف محلی برداشته شد؛ هنوز هیچ مجوز یا اجرایی ایجاد نشده است.",
                  "Local halt cleared; no mandate or execution created.",
                ),
              );
          }}
        >
          {t("برداشتن توقف؛ بدون اجرا", "Clear halt; no execution")}
        </button>
        <button disabled={busy} onClick={exportAudit}>
          {t(
            "خروجی ممیزی JSON و کنترل زنجیره هش",
            "Export audit JSON and verify hash chain",
          )}
        </button>
      </div>
      <p>
        {t(
          "دفتر ممیزی در همین origin مرورگر ذخیره می‌شود، نه سرور؛ ضد حذف یا تغییر توسط مالک دستگاه نیست. Web Locks برای جلوگیری از دوباره‌خرجی هم‌زمان لازم است. مجوز تا دریافت رسید معتبر مصرف‌شده باقی می‌ماند؛ نتیجه نامعلوم دوباره اجرا نمی‌شود.",
          "The audit ledger is stored in this browser origin, not on a server; it is not deletion- or tamper-proof against the device owner. Web Locks prevent concurrent replay. A reserved mandate remains consumed even if the outcome is unknown; uncertain actions are never automatically retried.",
        )}
      </p>
      {busy && (
        <p role="status">
          {t(
            "در حال بررسی؛ پنجره کیف پول را فقط برای اقدام تأییدشده بررسی کنید.",
            "Working; inspect wallet prompts only for the reviewed action.",
          )}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {result && (
        <pre
          role="status"
          style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
        >
          {JSON.stringify(result, null, 2)}
        </pre>
      )}
      {!!events.length && (
        <p>
          {t("رویداد ممیزی تأییدشده محلی", "Verified local audit events")}:{" "}
          {events.length} · {events.at(-1).status}
        </p>
      )}
    </div>
  );
}
