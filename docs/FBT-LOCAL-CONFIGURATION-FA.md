# پیکربندی و راه‌اندازی محلی FBT Brain

## به‌روزرسانی وضعیت جاری

این سند گزارش مرحلهٔ قبلیِ راه‌اندازی entry مستقل است. پس از آن، [پیکربندی یکپارچهٔ AI و Intent OS](AI-INTENT-CONFIGURATION-FA.md) اعمال شد: اکنون `server/index.js` روی همان پورت ۸۷۸۷ frontend و API را همراه Brain/worker سرویس می‌دهد؛ entry مستقل متوقف است. برای وضعیت فعلی از `/api/ai/readiness` استفاده کنید، نه `/healthz`. شواهد restart این سند مربوط به entry مستقل قبلی باقی می‌ماند.

## نتیجهٔ مرحلهٔ قبلی

پیکربندی **همین محیط Arena** انجام شد. موانع قبلیِ worker غیرفعال، secret هویت و مسیر دیتابیس محلی در این محیط برطرف شدند. این گزارش به معنی پیکربندی یا deploy میزبان Freestyle نیست.

| بررسی | نتیجه |
|---|---|
| تنظیمات Brain و worker | ثبت و check موفق |
| secret هویت | ساخته‌شده در `.env` با دسترسی `0600`؛ مقدار نمایش داده نشده |
| SQLite حافظه | مقداردهی و quick_check موفق |
| SQLite مأموریت و ledger | مقداردهی و quick_check موفق |
| بازکردن فایل آزمایشی در process تازه | قبول |
| worker و scheduler واقعی | فعال |
| سلامت API | HTTP 200 روی `/healthz` |
| آزمایش آفلاین از API واقعی | Completed، تعداد ۵۵/۵۵، هزینهٔ مدل صفر |
| restart واقعی سرویس | انجام و بازیابی حافظه و نتیجه تأیید شد |
| پاک‌سازی حافظهٔ هویت آزمایشی | حذف شد و رضایت لغو شد؛ تنظیمات کاربران دیگر تغییر نکرد |
| اختیار امضا یا ارسال تراکنش | غیرفعال |

## تنظیمات اعمال‌شده

- `MISSION_CONTROL_ENABLED=1`
- `MISSION_CONTROL_SECRET`: secret محلیِ تصادفی، بدون چاپ یا ثبت در فایل گزارش
- `MISSION_CONTROL_DB`: `data/mission-control/missions.db`
- `FBT_BRAIN_DB`: `data/fbt-brain/state.sqlite`

`.env` و دیتابیس‌ها توسط Git نادیده گرفته می‌شوند و tracked نیستند. فایل secret با مجوز `0600` ایجاد شد. هیچ کلید provider، کیف پول یا عبارت بازیابی ساخته یا درخواست نشد. هیچ inference پولی، تماس زندهٔ provider، امضا یا معامله‌ای در این بررسی انجام نشد.

## سرویس مرحلهٔ قبلی (اکنون متوقف)

entry مستقل worker به bootstrap حافظه و API مستقل Brain متصل شد؛ این entry برخلاف سرور کامل، bot و pollerهای عمومی بازار را راه نمی‌اندازد. مسیرهای موجود:

- `/` و `/healthz`: سلامت عمومیِ خلاصه‌شده؛ بدون owner، شناسهٔ مأموریت یا محتوای صف؛
- `/api/v1/missions/*`: همان API احرازشدهٔ Mission Control؛
- `/api/fbt-brain/*`: همان API احرازشدهٔ Brain، حافظه و آزمایش‌ها.

در این محیط روی `0.0.0.0:8787` اجرا می‌شود؛ پورت تنظیم‌شدهٔ سایت تغییر داده نشد. **در زمان این آزمایش، پیش‌نمایش API-only بود؛ اکنون سرور کامل جای آن را گرفته است.** کنترل حافظهٔ کاربران همچنان opt-in است؛ راه‌اندازی worker، رضایت ذخیرهٔ حافظه برای کاربران ایجاد نمی‌کند.

فرمان اجرای استفاده‌شده:

```sh
HOST=0.0.0.0 MISSION_WORKER_PORT="${PORT:-8787}" AI_PLUGIN_ATTACH=false AI_ORCH_VECTOR=local node server/missionControl/worker.js
```

برای سرور کاملِ خودمیزبان، entry معمول پروژه `node server/index.js` است. **دو entry را هم‌زمان روی یک پورت یا با دو writer مستقل snapshot اجرا نکنید.** این سرویس از ابزار process همین محیط اجرا شده است؛ systemd، auto-start پس از reboot میزبان یا تضمین بقای sandbox پیکربندی نشده است.

## شواهد و آزمون‌ها

- `node scripts/configure-fbt-brain.mjs --apply` و `--check`: موفق؛
- `node scripts/check-fbt-brain.mjs --probe-storage`: موفق، شش بررسی قبول؛
- بررسی API واقعی: worker و scheduler فعال، حافظه و task store محلی پایدار، `localReady=true`؛
- ثبت experiment شناختی از API، تکمیل ۵۵/۵۵ بدون مدل پولی؛
- توقف process و راه‌اندازی process جدید؛ بازیابی ترجیح آزمایشی و نتیجهٔ experiment؛ سپس حذف ترجیح و لغو رضایت همان هویت آزمایشی؛
- **۳۷۶/۳۷۶ تست منتخب Node قبول**، شامل پنج تست جدید سلامت entry مستقل؛
- `git diff --check`: قبول. تست‌های این مرحله با env خالیِ جدا اجرا شدند تا به تنظیمات و DB سرویس فعال دست نزنند.

خروجی‌های بدون secret در `.scratch/configuration/deployment-check.json` و `runtime-check.json` و لاگ‌ها هستند. فایل موقت هویت آزمایشی بعد از بررسی حذف شد. نتیجهٔ experiment مصنوعی برای ممیزی در دیتابیس مأموریت مانده است؛ prediction، سفارش یا grant مالی ایجاد نشده است.

## آنچه هنوز تأیید نشده است

- تغییرات این مرحله commit/push یا به Freestyle منتقل نشده‌اند؛
- دوام volume پس از redeploy/reboot یا بازیابی از backup واقعی میزبان؛
- provider زنده و کیفیت پاسخ آن؛
- اتصال wallet، مجوز امضاشده یا اجرای مالی واقعی؛
- تکمیل مستقل فازهای باقی‌مانده یا AGI.

این موارد در خروجی‌ها همچنان `productionVerified=false` و `liveProvidersVerified=false` باقی‌اند. اتصال app دیگر، تنظیمات Freestyle را خودکار تغییر نمی‌دهد.

پس از انتقال و بازبینی تغییرات روی میزبان کاربر، بررسی همان میزبان با فرمان زیر انجام می‌شود؛ اجرای این فرمان روی Freestyle در این نوبت انجام نشده است:

```sh
cd /home/kali/fbt-preview && node scripts/check-fbt-brain.mjs --probe-storage
```
