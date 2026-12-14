# فاز ۴ — تمرین مالی محدود، بدون تراکنش

## وضعیت واقعی

این تحویل، **زیرساخت تمرین کاغذیِ کنترل‌های مالی** است، نه فعال‌سازی عملیات مالی خودمختار زنده. مسیر جدید هیچ signer، کلید خصوصی، calldata اجرایی، RPC ارسال تراکنش یا broadcaster ندارد. رضایت این مسیر صرفاً برای یک تمرین مصنوعی است؛ امضای کیف پول یا مجوز خرج‌کردن نیست.

پذیرش زندهٔ فاز ۳ همچنان باز است. عبور تست‌های فاز ۴ آن را دور نمی‌زند و امتیاز پیش‌بینی/حافظه/یادگیری به اختیار مالی تبدیل نمی‌شود. Brain مستقل می‌ماند و مسیر امضا و اجرای واقعی Intent OS با این تغییر ارتقا یا دور زده نمی‌شود.

## دامنهٔ پشتیبانی‌شده

`server/missionControl/financialSandbox.js` فقط یک swap مصنوعی EVM با گیرندهٔ همان کیف پول را مدل می‌کند:

- chain IDهای ۱، ۱۰، ۸۴۵۳، ۴۲۱۶۱ و ۱۳۷؛ این allowlist دامنهٔ تمرین است، نه گواهی executor زندهٔ آن شبکه‌ها.
- آدرس صریح wallet، recipient، router، tokenIn و tokenOut؛ نمادهایی مانند USDC به‌جای آدرس پذیرفته نمی‌شوند. انتقال به گیرندهٔ دیگر، swap یک توکن با خودش، شبکهٔ دیگر و عملیات farm/lending/bridge در این slice پشتیبانی نمی‌شوند.
- `amountIn` رشتهٔ صحیح مثبت در واحد پایهٔ توکن و کمتر از uint256 است؛ number اعشاری، نماد علمی و واحد مبهم رد می‌شوند. decimals از کاربر حدس زده نمی‌شود؛ caller باید base units دقیق را تعیین کند.
- سقف notional و gas به **سنت USD صحیح** و سقف slippage به bps صحیح بیان می‌شوند. سقف سخت تمرین: ۱۰۰ میلیون سنت notional، ۱۰۰ هزار سنت gas و ۵۰۰ bps؛ این‌ها اختیار یا سقف مالی واقعی نیستند. دو سقف USD مستقل‌اند، نه یک بودجهٔ مجموع.
- مهلت محدود کاربر حداکثر پنج دقیقه است؛ عمر quote حداکثر ۶۰ ثانیه و سن قابل‌قبول مشاهده حداکثر ۳۰ ثانیه است. انقضا در مرز زمانی نیز رد می‌شود.

## مراحل و نقاط کنترل

۱. **Prepare:** هویت owner و mission از مسیر موجود بررسی می‌شود؛ mission باید `trade_request` و در وضعیت `Waiting Approval` باشد. پارامترهای دقیق و سقف‌ها normalize می‌شوند. quote فقط از adapter تزریق‌شده در کد سرور خوانده می‌شود، نه از body مرورگر.

۲. **Quote و simulation مصنوعی:** خروجی باید `synthetic=true` و منبع quote برابر `synthetic-fixture` داشته باشد. wallet/recipient/router/token/chain/amount باید دقیقاً با intent منطبق باشند. minOut با حساب BigInt، سقف gas/notional، timestamp، block number/hash و انقضا بررسی می‌شوند. نتیجهٔ simulation باید به digest همان quote و همان blockHash متصل، تازه، موفق و دارای balance/allowance کافیِ مصنوعی باشد. پاسخ adapter حداکثر پنج ثانیه انتظار می‌کشد و سپس بدون ثبت موفقیت timeout می‌شود.

۳. **Review و رضایت کاغذی:** digest تمام proposal، intent، سقف‌ها، quote و simulation در اختیار caller است. فقط تأیید دقیق `PAPER_ONLY_NO_TRANSACTION` برای همان digest و همان owner یک grant یک‌بارمصرف کاغذی می‌سازد. `confirm=true`، متن چت و approval کلی mission جای آن نیستند. این grant مالکیت wallet را اثبات نمی‌کند.

۴. **Dry-run:** پیش از تمرین، grant، owner، وضعیت mission، توقف عمومی/مالک/Execution Guard و زمان دوباره بررسی می‌شوند. simulation جدید لازم است؛ موفقیت prepare کافی نیست. پس از await نیز توقف، لغو و تازگی مجدداً بررسی می‌شوند. blockHash/digest متفاوت پذیرفته نمی‌شود و تغییر route خودکار وجود ندارد.

۵. **ثبت اتمیک:** مصرف grant و رسید `PAPER_REHEARSED_NOT_EXECUTED` در یک تراکنش SQLite ثبت می‌شوند. این رسید نه tx hash است، نه receipt زنجیره. شکست/timeout پیش از commit grant را مصرف نمی‌کند و رسید موفق نمی‌سازد.

۶. **Idempotency و لغو:** کلید تکراری با payload متفاوت رد می‌شود. هر proposal حداکثر یک رسید دارد؛ retry همان عملیات فقط رسید تاریخی را برمی‌گرداند، بدون simulation/مصرف دوباره. حتی بعد از توقف/انقضا ممکن است همان رسید تاریخی با `replayed=true` خوانده شود؛ این اجرای تازه نیست. grant لغوشده/مصرف‌شده با consent مجدد احیا نمی‌شود؛ proposal و review جدید لازم است.

پرچم توقف اضطراری و لغو grantهای مربوط در یک تراکنش ذخیره می‌شوند. توقف اضطراری owner مجوزهای کاغذی همان owner و توقف اپراتور همهٔ grantها را لغو می‌کند؛ release آن‌ها را احیا نمی‌کند. لغو اختصاصی grant به فعال‌بودن scheduler وابسته نیست. توقف Execution Guard تمرین را مسدود می‌کند، ولی به‌تنهایی grantها را دائماً revoke نمی‌کند؛ برای لغو پایدار از revoke یا emergency stop استفاده شود.

## ذخیره‌سازی و مرز اعتماد

جدول‌های `paper_schema` نسخهٔ ۱، `paper_proposals`، `paper_grants` و `paper_runs` روی همان SQLite محلی ساخته می‌شوند؛ نسخهٔ ledger پیش‌بینی تغییر نمی‌کند. proposal و receipt از مسیر SQL عادی update/delete نمی‌شوند. termهای grant ثابت‌اند و consumed/revoked نمی‌توانند به null برگردند. SHA-256 term و receipt هنگام خواندن کنترل می‌شود.

دو handle روی یک فایل SQLite و فراخوانی‌های async هم‌زمان در تست فقط یک receipt می‌سازند؛ reopen نیز همان receipt را بازمی‌گرداند. این **اثبات exactly-once broadcast، تست دو میزبان یا durability پس از redeploy واقعی نیست**. هیچ broadcast در این مسیر وجود ندارد. backup/restore و volume میزبان همچنان باید جداگانه آزمایش شوند.

کد adapter و مدیر دارای دسترسی کامل به دیتابیس در مرز اعتمادند. برچسب synthetic، quote، هزینهٔ USD، balance/allowance و نتیجهٔ fixture حقیقت مستقل زنجیره نیستند. این تمرین eth_call، fork واقعی، بررسی اقتصادی قیمت، reorg واقعی یا اعتبارسنجی امضای wallet انجام نمی‌دهد. توکن هویت device/Telegram موجود، اثبات کنترل آدرس wallet نیست. به همین دلیل خروجی همیشه `canSign=false`، `canMoveFunds=false` و `financialAuthority=false` دارد.

## API و رابط

پیشوند مسیرها: `/api/v1/missions`، با احراز هویت owner، header مخصوص و سیاست no-store موجود.

| مسیر | کاربرد |
|---|---|
| `GET /financial-sandbox/status` | وضعیت paper-only و اتصال adapter مصنوعی |
| `POST /financial-sandbox/proposals` | prepare با `missionId`, `idempotencyKey`, `intent`, `limits` |
| `GET /financial-sandbox/proposals/:id` | مشاهدهٔ proposal و digest همان owner |
| `POST /financial-sandbox/proposals/:id/consent` | `termsDigest` و تأیید دقیق کاغذی |
| `POST /financial-sandbox/proposals/:id/dry-run` | `grantId` و `idempotencyKey` برای تمرین یک‌باره |
| `POST /financial-sandbox/grants/:id/revoke` | لغو پایدار رضایت کاغذی |

فیلد اضافه مانند quote، simulation موفق یا canSign از مرورگر رد می‌شود. **به‌صورت پیش‌فرض هیچ adapter تمرین متصل نیست**؛ prepare با `PAPER_ADAPTER_UNAVAILABLE` پاسخ می‌دهد، نه موفقیت ساختگی. adapter فقط برای harness/test از کد سرور تزریق می‌شود؛ env یا درخواست HTTP آن را به اجرای زنده تبدیل نمی‌کند.

Mission Control وضعیت اتصال adapter و «تمرین مصنوعی، نه شبیه‌سازی زنده یا اختیار تراکنش» را نشان می‌دهد. فرم عملیاتی یا دکمهٔ امضای تازه‌ای اضافه نشده است. هیچ کدام از خروجی‌های paper مستقیماً به wallet flow تحویل داده نمی‌شوند.

## بازتولید آفلاین

```sh
node --test test/fbt-financial-phase4.test.mjs test/fbt-financial-api.test.mjs
node scripts/run-fbt-financial-rehearsal.mjs
# مسیر دلخواه گزارش:
node scripts/run-fbt-financial-rehearsal.mjs --output .scratch/financial-phase4/rehearsal-report.json
npx vitest run test/mission-control-ui.test.jsx --maxWorkers=2 --no-file-parallelism
```

CLI از DB حافظه‌ای تازه، ساعت کنترل‌شده و fixture دستی نسخهٔ `1.0.0` استفاده می‌کند. شش gate شامل رسید غیر اجرایی، retry بدون مصرف دوباره، جلوگیری از reuse با کلید تازه، لغو، انقضا و شمارش رسید است. این گزارش benchmark کیفیت اجرا در بازار نیست. تست‌ها علاوه بر happy path، مبلغ نامعتبر، chain/router اشتباه، سقف هزینه/لغزش، quote آینده/قدیمی، simulation ناموفق/نامنطبق، timeout، owner isolation، توقف/لغو حین await، SQL immutability، rollback اتمیک توقف/لغو در شکست SQL، دو handle SQLite، reopen و مسیر HTTP را پوشش می‌دهند.

## نتیجهٔ اعتبارسنجی این تحویل

- **۳۵۱/۳۵۱ تست منتخب Node قبول**، شامل **۴۸ تست جدید فاز ۴** و رگرسیون فازهای پیشین.
- **۶۱/۶۱ تست Vitest قبول** در چهار فایل؛ شامل پنج تست Mission Control.
- build با `npm run build --ignore-scripts` قبول؛ check first paint و تولید ۳۱۴ landing page موفق؛ prebuildهای شبکه‌ای اجرا نشدند.
- CLI کاغذی: شش gate قبول، سه proposal و یک paper receipt؛ هیچ تراکنشی ارسال نشده است.
- workflow فازها تست و گزارش کاغذی را اضافه کرده است؛ اجرای واقعی GitHub Actions انجام نشده است.

لاگ‌ها در `.scratch/financial-phase4/` هستند و وارد Git نمی‌شوند. این اعداد مربوط به تست‌های منتخب و کنترل‌شده‌اند، نه کل مخزن و نه پذیرش production.

## دروازهٔ باقی‌مانده برای فاز مالی واقعی

- پذیرش آینده‌نگر/مستقل پیش‌بینی و کیفیت داده از فاز ۳، بدون تبدیل خودکار score به اختیار مالی.
- quote معتبر provider و بررسی شبکه/دارایی/route/calldata واقعی، قیمت و fee قابل‌اعتماد و simulation واقعی روی fork/RPC فقط‌خواندنی، همراه failure/reorg.
- اثبات مالکیت wallet و مجوز cryptographic محدود، قابل‌لغو و وابسته به exact transaction/chain/recipient/amount/fee/expiry؛ grant کاغذی مطلقاً قابل‌استفاده نیست.
- بررسی دوبارهٔ quote و plan در wallet، امضای لازم، جداسازی signer، توقف، کنترل nonce و broadcast/confirmation/replacement و بازیابی crash بدون ادعای دروغین exactly-once.
- reconciliation رسید واقعی، کارمزد و slippage، سقف تجمعی و دوره‌ای، ممیزی و تست volume/restart/backup روی میزبان کاربر.

در این مرحله هیچ RPC/provider زنده، inference پولی، معامله، امضا، commit/push یا deploy انجام نشده؛ تغییرات نامرتبط workspace حفظ شده‌اند. **فاز ۴ زنده تکمیل‌شده اعلام نمی‌شود.**
