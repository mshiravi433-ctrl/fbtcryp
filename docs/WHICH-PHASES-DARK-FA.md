# کدام فازها غیرفعال‌اند؟ — فهرست کامل

**تاریخ:** ۲۰۲۶-۱۲-۰۴
**commit:** `e87247b1` (PR #869)
**منبع:** خروجی واقعی `phaseStatusReport()` با تنظیمات production، بدون شواهد اپراتور

---

## خلاصه در یک نگاه

```
کل فازها         : ۲۰۶
فعال (live)      : ۰
غیرفعال          : ۲۰۶
```

**هیچ فازی الان `live` نیست.** این عدد درست است، نه خرابی. `live` در این سیستم یعنی «هم شاهدِ اجرا داریم، هم provider بیرونی تأیید شده». هیچ‌کدام از این دو الان برای هیچ فازی برقرار نیست.

---

## دو دستهٔ کاملاً متفاوت

فازهای ۱۰ تا ۵۰ و فازهای ۵۱ تا ۲۱۶ دو چیز کاملاً متفاوت‌اند و باید جدا خوانده شوند.

---

### دستهٔ الف — فازهای ۱۰ تا ۵۰: «کد هست، ولی شرط بیرونی نیست»

این ۴۱ فاز **کدشان نوشته شده** و probe هایشان وجود دارد. چیزی که نیست، **شرط بیرونی** است: امضاکننده، broker، منطقهٔ دوم، تأییدیهٔ مستقل، یا سند حقوقی.

| فاز | نام | مانع اصلی |
|---|---|---|
| **۱۰** | `agent-marketplace-trust` | `APPROVED_EXTERNAL_REGISTRY_REQUIRED`, `CERTIFICATE_AUTHORITY_NOT_CONFIGURED` |
| **۱۱** | `strategy-competition-and-simulation` | `ROUTE_SIMULATION_PROVIDER_REQUIRED`, `OBSERVED_EVIDENCE_REQUIRED` |
| **۱۲** | `smart-wallet-policy-guardian` | `SMART_WALLET_PROVIDER_REQUIRED`, `INDEPENDENT_GUARDIAN_REQUIRED`, `SIGNER_RUNTIME_REQUIRED` |
| **۱۳** | `live-recurring-intents` | `LIVE_MONITOR_REQUIRED`, `RECEIPT_PROVIDER_REQUIRED`, `SCHEDULER_OPERATOR_REQUIRED` |
| **۱۴** | `intent-genome-and-memory` | `ENCRYPTED_DEVICE_STORE_REQUIRED`, `LEARNING_CONSENT_STORE_REQUIRED` |
| **۱۵** | `external-agent-runtime` | `RUNTIME_ADAPTER_REQUIRED`, `SESSION_KEY_PROVIDER_REQUIRED` |
| **۱۶** | `execution-adapter-activation` | `WALLET_PROVIDER_REQUIRED`, `BROKER_PROVIDER_REQUIRED`, `BRIDGE_PROVIDER_REQUIRED` |
| **۱۷** | `onchain-policy-enforcement` | `DEPLOYED_SMART_ACCOUNT_REQUIRED`, `POLICY_CONTRACT_REQUIRED`, `RPC_PROOF_REQUIRED` |
| **۱۸** | `observability-and-proof` | `DURABLE_IMMUTABLE_AUDIT_REQUIRED`, `RECEIPT_VERIFIER_REQUIRED` |
| **۱۹** | `security-privacy-compliance` | `INDEPENDENT_SECURITY_REVIEW_REQUIRED`, `PRIVACY_REVIEW_REQUIRED` |
| **۲۰** | `launch-governance` | `REPRODUCIBLE_DEPLOYMENT_REQUIRED`, `ROLLBACK_DRILL_REQUIRED` |
| **۲۱** | `operational-activation` | `REGISTRY_UNAVAILABLE`, `CA_INVALID`, `SANDBOX_OPERATOR_UNAVAILABLE` |
| **۲۲** | `registry-ca-ops` | `REGISTRY_UNAVAILABLE`, `CA_INVALID` |
| **۲۳** | `sandbox-mesh` | `SANDBOX_OPERATOR_UNAVAILABLE` |
| **۲۴** | `sim-monitor-ops` | `SIMULATOR_TIMEOUT`, `MONITOR_STALE`, `SCHEDULER_UNAUTHORIZED` |
| **۲۵** | `signer-guardian-ops` | `SMART_WALLET_UNAVAILABLE`, `SIGNER_WITHOUT_POLICY` |
| **۲۶** | `venue-federation` | `PROVIDER_HEALTH_FAILURE` |
| **۲۷** | `rpc-policy-ops` | `RPC_OUTAGE`, `POLICY_DIGEST_REQUIRED` |
| **۲۸** | `audit-dr-ops` | `AUDIT_ROOT_REQUIRED`, `BACKUP_RESTORE_FAILURE` |
| **۲۹** | `assurance-network` | `SECURITY_REVIEW_NOT_INDEPENDENT` |
| **۳۰** | `launch-control-plane` | `REGISTRY_UNAVAILABLE`, `CA_INVALID`, `SANDBOX_OPERATOR_UNAVAILABLE` |
| **۳۱** | `incident-command` | `INCIDENT_UNDECLARED` |
| **۳۲** | `secret-rotation` | **`SECRET_MANAGER_NOT_VERIFIED`** |
| **۳۳** | `failover-capacity` | `PRIMARY_REGION_UNAVAILABLE` |
| **۳۴** | `abuse-rate-limits` | `RATE_LIMIT_UNDEFINED` |
| **۳۵** | `public-disclosure` | `DISCLOSURE_CHANNEL_UNATTESTED` |
| **۳۶** | `residency-legal-hold` | `RESIDENCY_NOT_ENFORCED` |
| **۳۷** | `dependency-attestation` | `SBOM_ATTESTATION_MISSING` |
| **۳۸** | `continuous-verification` | `CONTINUOUS_PROBE_MISSING` |
| **۳۹** | `gameday-rehearsal` | `GAMEDAY_NOT_EXECUTED` |
| **۴۰** | `sustainment-governance` | `SUSTAINMENT_OWNER_REQUIRED`, `REGISTRY_UNAVAILABLE` |
| **۴۱** | `release-train` | `RELEASE_TRAIN_UNATTESTED` |
| **۴۲** | `break-glass-support` | `SUPPORT_TICKET_REQUIRED` |
| **۴۳** | `cost-kill-spend` | `SPEND_CAP_UNDEFINED` |
| **۴۴** | `workforce-access` | `WORKFORCE_SSO_UNATTESTED` |
| **۴۵** | `telemetry-integrity` | `TELEMETRY_STREAM_UNATTESTED` |
| **۴۶** | `model-supply-chain` | `MODEL_ATTESTATION_MISSING` |
| **۴۷** | `agent-fleet-gov` | `FLEET_UNATTESTED` |
| **۴۸** | `capital-bond-ops` | `BOND_NOT_DECLARED` |
| **۴۹** | `regulatory-reporting` | **`REGULATORY_FILING_MISSING`** |
| **۵۰** | `program-control` | `REGISTRY_UNAVAILABLE`, `CA_INVALID`, `SANDBOX_OPERATOR_UNAVAILABLE` |

---

### دستهٔ ب — فازهای ۵۱ تا ۲۱۶: «اندازه‌گیری نشده»

این ۱۶۵ فاز دستهٔ دیگری هستند. کدشان هست، ولی **هیچ probe ای برایشان اجرا نشده**.

| وضعیت | `configuration` | `live` | مانع |
|---|---|---|---|
| probe اجرا نشده | `unmeasured` | `false` | `EXECUTION_PROBE_NOT_RUN` |

این‌ها **خراب نیستند**. فقط کسی نگفته «امتحانشان کردم و جواب داد».

### چطور می‌شود اندازه‌گیری کرد

```bash
curl -s "https://fbtswap.ir/api/intents/v1/phase-probe?key=$CRON_SECRET"
```

یا برای یک فاز:

```bash
curl -s "https://fbtswap.ir/api/intents/v1/phase-probe?phase=51&key=$CRON_SECRET"
```

بعد از اجرا، فازهایی که probe شان قبول شود `exercised` می‌شوند — ولی **هنوز `live` نمی‌شوند**، چون اجرای منطق داخلی و تأیید provider بیرونی دو چیز مختلف‌اند.

---

## اگر فقط این ۴ فاز را می‌خواهید

| فاز | چرا مسدود است | چه چیزی باز می‌کند |
|---|---|---|
| **۳۲** `secret-rotation` | `SECRET_MANAGER_NOT_VERIFIED` | یک چرخش واقعی کلید باید ثبت شود — نه فقط خواندن |
| **۴۹** `regulatory-reporting` | `REGULATORY_FILING_MISSING` | یک فایل/ثبت حقوقی در مرجع نظارتی |
| **۳۳** `failover-capacity` | `PRIMARY_REGION_UNAVAILABLE` | یک منطقهٔ واقعی دوم |
| **۴۳** `cost-kill-spend` | `SPEND_CAP_UNDEFINED` | تعریف سقف هزینه |

**۳۲ و ۴۹ با هیچ کدی «سبز» نمی‌شوند.** اولی یک رویداد عملیاتی واقعی می‌خواهد، دومی یک سند حقوقی.

---

## تذکر مهم دربارهٔ این گزارش

این فهرست از **کدِ main** تولید شده، نه از `/activation` روی production.

چرا این تفکیک مهم است: تا چند ساعت پیش، `/activation` روی production عدد `operationalPhaseCount: 165` را نشان می‌داد که از هیچ اندازه‌گیری‌ای نمی‌آمد — فقط از وجود فایل روی دیسک. آن باگ در `e87247b1` رفع شد، ولی **دیپلوی production آن commit هنوز در حال ساخت است**. تا وقتی آن دیپلوی PROMOTED نشود، `/activation` روی `fbtswap.ir` هنوز عدد قدیمی را نشان می‌دهد.

---

## جمع‌بندی

- **۲۰۶ فاز، ۰ فعال.**
- ۴۱ فاز (۱۰–۵۰) منتظر شرط بیرونی‌اند: امضاکننده، broker، منطقهٔ دوم، تأییدیهٔ مستقل، یا سند.
- ۱۶۵ فاز (۵۱–۲۱۶) فقط منتظرند کسی probe شان را اجرا کند.
- دو فاز (**۳۲** و **۴۹**) با کد باز نمی‌شوند — یکی رویداد عملیاتی می‌خواهد، دیگری سند حقوقی.
