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

در این تغییر هیچ enable/public flag تولید، تأییدیهٔ canary یا مدرک fork ساخته نشده است. دو بازار در فهرست افزوده شده‌اند، اما پول‌ورودی در ساخت پیش‌فرض بسته است؛ در hub پیام آماده‌نبودن انتشار عمومی دیده می‌شود. تست‌های عمومی با تنظیمات آزمایشی و پنل‌های mock، مسیر کلیک را بررسی می‌کنند و اثبات انتشار واقعی نیستند.

این محیط RPC صریح مورد نیاز آزمون Ethereum را ندارد؛ probe با خطای `ETH_RPC_URL required` بسته شد، بنابراین **fork اجرا و تأیید نشده است**. هیچ امضا، انتقال پول یا canary واقعی انجام نشده است. دسترسی مدیریتی تأییدشده به میزبان `fbt.style.dev` نیز وجود ندارد.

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
- bundle SSR آداپتور واقعی برای rehearsal با موفقیت ساخته شده است؛ این فقط build probe است، نه موفقیت fork.
- تست‌های آفلاین به workflow موجود CI افزوده شده‌اند.
