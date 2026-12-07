# وضعیت استقرار — ۲۰۲۶-۱۲-۰۷

این سند فقط واقعیت‌های اندازه‌گیری‌شده است؛ هیچ وعدهٔ زمانی در آن نیست.

## خلاصه

| مورد | وضعیت |
| --- | --- |
| کد شاخهٔ `arena/f75a334e-fbtcryp` | روی `main` ادغام شد (PR #880، PR #881) |
| استقرار تولید Vercel | **انجام نشد** — تیم بلاک است (کد `402`) |
| `fbt.style.dev` | هنوز نسخهٔ قبلی (`main@23a4b89`) را سرو می‌کند |
| پیش‌نمایش زندهٔ همین شاخه | روی سرور محلی همین مخزن (وب + API) بالا است |

## چرا تولید به‌روز نشد

فراخوانی `POST /v13/deployments` برای پروژهٔ `fbtcryp-kkxi` (تیم `team_JOxkUjvZFH0lRzniTW5VR5do`) با این خطا رد شد:

```
402 Payment Required — Your Team exceeded our fair use limits and has been blocked.
```

- `softBlock.reason = FAIR_USE_LIMITS_EXCEEDED`
- `blockedDueToOverageType = fluidCpuDuration`
- `blockedAt = 2026-12-04T20:59Z`، `unpauseAt = 2027-01-03T20:59Z`

آخرین استقرار تولید موفق: `dpl_ESF6t9JnVQYvNMJumbtpgR4nTjcY` روی `main@23a4b89` (۲۰۲۶-۱۲-۰۴).

هیچ مسیر دیگری هم باز نیست: `fbt.style.dev` دامنهٔ Vercel نیست — رکورد CNAME آن به
`beta-web.freestyle.sh.` اشاره می‌کند و nameserverهایش Cloudflare هستند
(`get_domain_config('fbt.style.dev')` → `serviceType: external`, `misconfigured: true`).
پس انتشار در آن میزبان از این مخزن کنترل نمی‌شود.

## چه کاری لازم است تا تغییرات به تولید برسد

۱. رفع بلاک fair-use در داشبورد Vercel (یا ارتقای پلن).
۲. یکی از دو راه:
   - اتصال GitHub به `main` دوباره استقرار را خودکار می‌سازد (ادغام‌ها از قبل انجام شده)، یا
   - دستی: `vercel --prod` در ریشهٔ مخزن.
۳. تأیید با `readyState: READY` و سپس بررسی `fbtcryp-kkxi.vercel.app` / `fbtswap.ir`.

نکته: `vercel.json` استقرار شاخه‌های `arena/*` را خاموش کرده است
(`git.deploymentEnabled["arena/*"] = false`)، پس پیش‌نمایش خودکار شاخه ساخته نمی‌شود.

## باگ واقعی که در پیش‌نمایش پیدا شد (اصلاح شد)

`/api/admin/miner/*` — از جمله مسیر تازهٔ `/frontier` — با `500` پاسخ می‌داد:

```
Error: lazy-mount:admin-miner:NOT_A_MIDDLEWARE (arity 0)
```

علت: `default` ماژول `server/adminMinerRoutes.js` کارخانهٔ `createAdminMinerRouter`
است (arity 0) و مستقیم به `lazyMount` داده شده بود. اصلاح در `server/app.js`:

```js
app.use('/api/admin/miner', lazyMount('admin-miner',
  () => import('./adminMinerRoutes.js').then((m) => m.createAdminMinerRouter())));
```

و یک تست رگرسیون در `test/mining-frontier.test.js` که خودِ خط mount را می‌خواند.

پس از اصلاح، همان مسیر روی سرور در حال اجرا `503 ADMIN_DISABLED` می‌دهد —
یعنی بستهٔ امن (چون `CRON_SECRET` تنظیم نیست)، نه `500`.
