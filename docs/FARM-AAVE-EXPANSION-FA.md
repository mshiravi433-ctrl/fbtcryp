# گسترش Farm به دو بازار مهم دیگر

## انتخاب

این مرحله دو مسیر وام‌دهی تک‌دارایی را اضافه می‌کند، نه اجرای عمومی برای هر ردیف خوراک استخرها:

| شناسه | شبکه | دارایی واریزی | توکن رسید |
|---|---|---|---|
| `aave-ethereum` | Ethereum، 1 | USDC بومی | aToken پین‌شدهٔ USDC |
| `aave-optimism` | Optimism، 10 | USDC بومی؛ USDCn در address book | aToken پین‌شدهٔ USDCn |

منطق انتخاب: گسترش خانوادهٔ Aave موجود با همان شکل واریز/برداشت، بدون اضافه‌کردن جفت‌ارز LP، وام‌گیری، اهرم یا دارایی وثیقهٔ دوم. این انتخاب ادعای بالاترین سود یا بی‌خطر بودن نیست؛ APY، موجودی و ظرفیت باید زنده خوانده شوند. هزینهٔ تراکنش Ethereum می‌تواند برای مبالغ کم نامناسب باشد.

## منبع هویت قراردادها

نسخهٔ ثابت مخزن رسمی BGD/Aave address book:

`3e0eddc4d1c304f1c2d8f08a5b475c02cebbb399`

- https://github.com/bgd-labs/aave-address-book/blob/3e0eddc4d1c304f1c2d8f08a5b475c02cebbb399/src/AaveV3Ethereum.sol
- https://github.com/bgd-labs/aave-address-book/blob/3e0eddc4d1c304f1c2d8f08a5b475c02cebbb399/src/AaveV3Optimism.sol

Ethereum: provider `0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e`، aToken `0x98C23E9d8f34FEFb1B7BD6a91B7FF122F4e16F5c`.

Optimism: provider `0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb`، aToken بومی `0x38d693cE1dF5AaDF7bC62595A37D667aD57922e5`.

Pool و USDC از جدول‌های موجود برنامه گرفته می‌شوند. بررسی runtime علاوه بر آدرسهای ثبت‌شده، شبکهٔ RPC و رابطهٔ provider/Pool/aToken/underlying را تأیید می‌کند. source match جایگزین بررسی زنده یا fork نیست.

## پیاده‌سازی

- یک engine پارامتری برای دو بازار جدید، مشتق از آداپتور Base و با decoder مشترک موجود؛ پنج آداپتور قبلی تغییر نکرده‌اند.
- واریز با approval دقیق مقدار، مقصد ثابت و onBehalfOf مالک متصل؛ منع مقدار با بیش از شش رقم اعشار.
- کنترل pause/freeze/active، سقف پروتکل، موجودی و gas؛ simulation قبل از امضا و بررسی رسید و تغییر موقعیت پس از تراکنش.
- موجودی با RPC شبکهٔ درست مستقل از شبکهٔ فعال کیف پول خوانده می‌شود؛ امضا نیازمند تغییر به شبکهٔ هدف است.
- برداشت max و revoke با مبلغ صفر مستقل از enable/public واریز باقی می‌مانند.
- ledger محلی هر بازار مستقل است؛ موجودی از ledger ساخته نمی‌شود.
- نمایش در rail، خوراک pinned سرور، hub، ورود از کارت و جزئیات متصل است. دو پنل جدید lazy-loaded هستند.
- هیچ مبلغ USD تحلیل خودکار به فرم USDC منتقل نمی‌شود.
- روتر کارمزد جدیدی فعال نشده است. مسیر مستقیم کارمزد واریز FBT صفر دارد. روتر Ethereum اگر تنظیم شده باشد همچنان مشمول بررسی ممیزی/تأیید و منع fallback بی‌صداست؛ فرض پشتیبانی روتر از این دو بازار نمی‌شود.

## وضعیت دقیق: پشتیبانی در کد، نه واریز عمومی زنده

پس از درخواست مالک برای استفاده از «کیف پول همیشگی»، پروفایل مشترک `ci/farm-rollout.env.sh` برای دو بازار جدید روی **canary محدود به کیف پول موجود** تنظیم شد:

`0xaf5CE154cEfd22Da5BD1D0a54479E81963A224d6`

این آدرس از allowlist ثابت پنج بازار قبلی در همان فایل گرفته شده است، نه از کلید خصوصی یا حدس آدرس دریافت کارمزد. buildهایی که این پروفایل را source می‌کنند (مانند `build:full` و Docker)، دو بازار جدید را فقط برای همین allowlist باز می‌کنند؛ `PUBLIC=false` و marker مستقل canary هر دو بازار `false` باقی مانده است. این تنظیم **به معنی canary mainnet موفق یا انتشار روی سایت نیست**. ساخت ساده بدون پروفایل همچنان capital-off است و انتخاب صریح فقط پنج بازار قبلی، دو بازار جدید را فعال نمی‌کند.

هیچ امضای واقعی، برداشت از کیف پول، پیش‌پرکردن مبلغ یا تغییر روتر کارمزد انجام نشده است. مالک پس از انتشار باید کیف پول مربوط را متصل و هر تراکنش را خودش امضا کند. تست‌های عمومی با تنظیمات آزمایشی و پنل‌های mock، مسیر کلیک را بررسی می‌کنند و اثبات انتشار واقعی نیستند.

محدودیت اجرای fork در این sandbox با اجرای همان probe در GitHub Actions برطرف شد. هر دو بازار روی commit `4b92cb381fae5247228d3b36ffade9b6f37b315d` با Anvil و RPC عمومی بررسی شدند؛ برای **هر بازار ۱۴ از ۱۴ بررسی موفق** ثبت شده است:

- Ethereum: https://github.com/mshiravi433-ctrl/fbtcryp/actions/runs/48402506590
- Optimism: https://github.com/mshiravi433-ctrl/fbtcryp/actions/runs/48402511903

رابطهٔ provider/Pool/USDC، approval دقیق، شبیه‌سازی پیش از امضا، واریز، افزایش موقعیت، برداشت کامل و تأیید رسیدها روی fork محلی آزموده شد. نتیجهٔ تولیدشدهٔ runner، شناسهٔ commit/run و fingerprint لاگ در `docs/defi/aave-expansion-fork-evidence.json` ثبت شده است. annotationها از Checks API خوانده و تطبیق داده شدند؛ ذخیره‌ساز خارجی فایل‌های raw log از این sandbox قابل دانلود نبود و raw log همچنان در artifact همان اجراهاست.

این نتیجه **فقط fork** است، نه canary با پول واقعی و نه ممیزی. هیچ تراکنش mainnet یا کارمزد جدیدی فعال نشده و هیچ marker موفقیت canary یا دسترسی public برای دو بازار جدید فعال نشده است. برای canary واقعی، آدرس عمومی کیف پول مجاز، سقف مبلغ مشخص و امضای مالک در کیف پول لازم است؛ کلید خصوصی یا عبارت بازیابی لازم نیست و نباید ارسال شود.

بررسی تازهٔ دامنه با connector Vercel همچنان CNAME برابر `beta-web.freestyle.sh.` و serviceType برابر external نشان می‌دهد؛ انتشار در Vercel این دامنه را به‌روز نمی‌کند. دسترسی مدیریتی تأییدشده به میزبان Freestyle در این محیط موجود نیست. DNS و پروژهٔ Vercel تغییر نکرده‌اند.

## ادامهٔ انتشار توسط اپراتور مجاز

۱. روی محیط دارای Anvil و RPC خواندنی، برای هر بازار rehearsal محلی را اجرا کنید. این probe فقط به fork محلی امضا/ارسال می‌کند، نه mainnet. هر بازار باید جداگانه موفق شود:

```sh
# ETH_RPC_URL و OPTIMISM_RPC_URL را در محیط امن اپراتور تنظیم کنید؛ نه در چت.
set -o pipefail
node test/aave-expansion-fork-probe.mjs --market=aave-ethereum | tee /tmp/farm-aave-ethereum.log
node scripts/record-farm-fork-evidence.mjs aave-ethereum < /tmp/farm-aave-ethereum.log
node test/aave-expansion-fork-probe.mjs --market=aave-optimism | tee /tmp/farm-aave-optimism.log
node scripts/record-farm-fork-evidence.mjs aave-optimism < /tmp/farm-aave-optimism.log
```

۲. پس از بررسی evidence، ساخت محدود برای کیف پول عمومیِ canary با `FARM_ROLLOUT_PROTOCOLS` و flag/allowlist مستقل بازار انجام شود. مقادیر زیر **نام تنظیمات‌اند، نه اعلان موفقیت**:

- `VITE_ENABLE_AAVE_ETHEREUM_SUPPLY`، `VITE_AAVE_ETHEREUM_SUPPLY_ALLOWLIST`، `VITE_AAVE_ETHEREUM_SUPPLY_PUBLIC`
- `VITE_ENABLE_AAVE_OPTIMISM_SUPPLY`، `VITE_AAVE_OPTIMISM_SUPPLY_ALLOWLIST`، `VITE_AAVE_OPTIMISM_SUPPLY_PUBLIC`
- دروازهٔ موجود `FARM_STRICT_FORK_EVIDENCE` همچنان لازم است.

۳. با اجازه و امضای مالک کیف پول، چرخهٔ canary واقعی شامل واریز و برداشت، بررسی receipt، ظرفیت، هزینه و بازیابی approve انجام شود. بدون این مرحله هیچ canary marker را true نکنید.

۴. تنها پس از موفقیت هر بازار، public همان بازار باز شود؛ علاوه بر `FARM_CANARY_CONFIRMED`، تأیید مستقل `FARM_AAVE_ETHEREUM_CANARY_CONFIRMED` یا `FARM_AAVE_OPTIMISM_CANARY_CONFIRMED` الزامی است. canary پنج اتصال قبلی برای بازار جدید مدرک نیست. دروازهٔ build به اظهار اپراتور اعتماد می‌کند؛ marker خودِ تراکنش اثبات‌شده نیست.

۵. انتشار روی میزبان واقعی و بررسی commit زنده و فرم‌ها. Push/CI به‌تنهایی انتشار در `fbt.style.dev` نیست.

## آزمون‌ها

- `npm run test:farm`: 384 آزمون موفق در 19 فایل.
- پنج فایل تکمیلی expansion/deposit: 88 آزمون موفق؛ شامل 34 آزمون engine و 12 آزمون پنل برای دو بازار جدید.
- `npm run test:farm:public`: 19 آزمون موفق، از جمله ورود هر هفت مسیر از کارت بسته؛ پنل‌های این تست mock هستند.
- bundle SSR آداپتور واقعی ساخته شد و دو rehearsal واقعی روی fork محلی در Actions موفق شدند؛ این نتیجه شامل canary mainnet نیست.
- تست‌های آفلاین به workflow موجود CI افزوده شده‌اند.

### اعتبارسنجی پروفایل کیف پول مالک

`node --test test/farm-owner-canary-config.test.mjs`: شش آزمون مستقل برای آدرس مجاز ثابت، منع public بدون canary، حفظ حالت capital-off، سازگاری انتخاب قدیمی، رد آدرس نامعتبر و حفظ تنظیم روتر. هیچ تراکنشی در این آزمون‌ها امضا یا ارسال نمی‌شود.

اعتبارسنجی مجدد همین تغییر: ۶ تست پروفایل، ۳۸۴ تست Farm، ۸۸ تست expansion/deposit و ۱۹ تست حالت public موفق شدند (جمع ۴۹۷). ساخت با source کردن `ci/farm-rollout.env.sh` نیز موفق شد: first-paint برابر 1859.91KB از سقف 1860KB؛ سقف افزایش نیافت و فقط parser یکسان allowlist پنج مسیر قبلی مشترک شد. این نتایج محلی، اثبات انتشار سایت یا امضای canary نیستند.
