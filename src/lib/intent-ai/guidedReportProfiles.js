/* Static explanations are labelled as method, never passed off as live findings.
 * All nineteen entry menus have a domain-specific contract even without an LLM. */
const p = (method, risks, missing, next) => ({ method, risks, missing, next });
export const guidedReportProfiles = {
  news: p(
    ['خبر را با منبع و زمان انتشار بخوان؛ زمان دریافت جای زمان انتشار نیست و خلاصهٔ تولیدشده نیز گزارش خبرنگار محسوب نمی‌شود.', 'Read news with source and publication time; retrieval time is not publication time.'],
    ['تیتر، شایعه یا همزمانی خبر با قیمت اثبات علت نیست؛ اصل گزارش و مستقل‌بودن تأییدها را پیش از نتیجه‌گیری بررسی کن.', 'Headlines, rumours and co-movement are not causal evidence; inspect the original report and independently attributable confirmations.'],
    ['برای نتیجه، اصل گزارش و تأیید مستقل رویداد لازم است؛ خبر قدیمی یا بدون تاریخ شاهد وضعیت امروز بازار نیست.', 'Conclusions require the original report and independent event verification; old or undated headlines cannot attest current market conditions.'],
    ['خبر تولیدشدهٔ بازار را با روزنامه‌نگاری اشتباه نگیر؛ برای همین بخش، منبع اصلی و زمان انتشار هر گزارش را جدا بخوان.', 'Do not confuse generated market digests with journalism; check the original publisher and publication time for each item in this desk.']),
  shop: p(
    ['قیمت و موجودی محصول به کشور مصرف و ارائه‌دهنده وابسته است؛ مبلغ اسمی اعتبار، ارز پرداخت و کارمزد فروشنده را جدا مقایسه کن.', 'Product pricing and availability depend on redemption country and provider.'],
    ['محدودیت منطقه، استرداد، انقضا و ارز اعتبار را بررسی کن؛ موجودی کاتالوگ تضمین نهایی تحویل یا قابل‌مصرف‌بودن در هر کشور نیست.', 'Check region restrictions, refunds, expiry and denomination currency.'],
    ['قیمت نهایی و امکان پرداخت باید در مرحله پرداخت تازه شوند؛ هیچ مبلغی برای یک کشور یا محصول دیگر جایگزین نمی‌شود.', 'Final price and payment availability must be refreshed at checkout.'],
    ['این گزارش خرید ثبت نمی‌کند و موجودی محصول فرصت سرمایه‌گذاری نیست؛ پیش از پرداخت، شرایط مصرف و قیمت نهایی همان محصول را دوباره بررسی کن.', 'This report submits no purchase; stock availability is not investment opportunity.']),
  stocks: p(
    [
      "نوع ابزار را پیش از مقایسه مشخص کن: توکن سهام، سهم صندوق، دارایی پشتوانه‌دار و قرارداد مشتقه حقوق یکسان ندارند. قیمت پایین‌تر یک واحد به معنی ارزان‌تر بودن ارزش بنیادی نیست.",
      "Identify the instrument first: an equity token, fund share, backed asset and derivative do not confer the same rights. A lower unit price does not mean cheaper fundamental value.",
    ],
    [
      "ریسک صادرکننده، متولی، مسدودسازی یا محدودیت انتقال، فاصله قیمت توکن از دارایی مرجع و ساعات بازار را جدا از نوسان قیمت بسنج.",
      "Assess issuer, custody, freeze/transfer restrictions, tracking differences and market hours separately from price volatility.",
    ],
    [
      "برای تصمیم سرمایه‌گذاری: حقوق بازخرید، گزارش پشتوانه، قیمت مرجع هم‌زمان، تاریخچه و پیش‌فاکتور واقعی خرید و خروج لازم است.",
      "An investment decision needs redemption rights, backing reports, a simultaneous reference price, history and actual entry/exit quotes.",
    ],
    [
      "ابزارهای هم‌نوع را با واحد یکسان مقایسه کن؛ نام یا نماد به‌تنهایی مالکیت، پشتوانه یا قابلیت معامله را ثابت نمی‌کند.",
      "Compare like instruments in matching units; a name or ticker alone proves neither ownership, backing nor tradability.",
    ],
  ),
  global: p(
    [
      "وضعیت جهان از کنار هم گذاشتن نرخ بهره، دلار، طلا، سهام، جریان سرمایه و خبرِ زمان‌دار بررسی می‌شود؛ وضعیت OK یک سرویس، نتیجه اقتصادی یا سیگنال خرید نیست.",
      "Global context combines dated rates, the dollar, gold, equities, flows and news. A service reporting OK is not an economic conclusion or a buy signal.",
    ],
    [
      "هم‌زمانی حرکت دو بازار، علت یا همبستگی پایدار را ثابت نمی‌کند. شوک خبر و تفاوت ساعت بازار می‌تواند رابطه معمول را تغییر دهد.",
      "Co-movement does not prove causation or stable correlation. News shocks and different market hours can change the usual relationship.",
    ],
    [
      "جهت روند، همبستگی یا سناریوی عددی فقط با تاریخچه هم‌تراز، زمان انتشار شاخص‌ها و قیمت‌های قابل مقایسه قابل محاسبه است.",
      "Trend, correlation and numerical scenarios require aligned history, indicator release times and comparable quotes.",
    ],
    [
      "حوزه‌های فاقد داده را از جمع‌بندی حذف کن، نه اینکه خنثی فرض کنی. رشد نرخ واقعی و دلار می‌تواند به طلا فشار بیاورد؛ این سازوکار شرطی است، نه خبر یا پیش‌بینی امروز.",
      "Exclude missing domains rather than treating them as neutral. Rising real yields and a stronger dollar can pressure gold; this is a conditional mechanism, not today’s news or forecast.",
    ],
  ),
  signals: p(
    [
      "سیگنال فقط با زمان تولید، افق، ورودی، نقطه ابطال و نتیجه آزمون خارج از نمونه قابل ارزیابی است. امتیاز مدل احتمال موفقیت معامله نیست.",
      "Evaluate a signal using its creation time, horizon, inputs, invalidation and out-of-sample results. A model score is not the probability of a winning trade.",
    ],
    [
      "سیگنال دیررس، تغییر رژیم، بیش‌برازش، کارمزد و لغزش می‌توانند مزیت ظاهری را از بین ببرند.",
      "Latency, regime changes, overfitting, fees and slippage can erase an apparent edge.",
    ],
    [
      "بدون قیمت ورود قابل اجرا، حد ابطال، هزینه، حجم و نمونه کالیبراسیون هم‌افق، برد احتمالی یا سود خالص قابل اعلام نیست.",
      "Without an executable entry, invalidation, costs, size and same-horizon calibration, win probability and net return are unknown.",
    ],
    [
      "اعتبار داده و افق را پیش از مقایسه سیگنال‌ها بررسی کن؛ نبود سیگنال معتبر به معنی توصیه فروش یا خرید نیست.",
      "Check evidence and horizon before comparing signals; no valid signal does not mean buy or sell.",
    ],
  ),
  futures: p(
    [
      "قیمت مرجع، قیمت مارک و قیمت اجرای سفارش متفاوت‌اند. فاندینگ را تنها با واحد و دوره پرداخت همان بازار مقایسه کن.",
      "Reference, mark and execution prices differ. Compare funding only with that market’s stated units and payment interval.",
    ],
    [
      "اهرم زیان و ریسک لیکوییدشدن را تقویت می‌کند؛ توقف زیان، تأخیر شبکه و نقدشوندگی تضمین اجرای قیمت نیستند.",
      "Leverage amplifies loss and liquidation risk; stops, network latency and liquidity do not guarantee an execution price.",
    ],
    [
      "محاسبه ریسک حساب به اندازه و جهت پوزیشن، وثیقه، مارجین نگهداری، فاندینگ، کارمزد و قیمت لیکویید معتبر نیاز دارد.",
      "Account risk requires position size/direction, collateral, maintenance margin, funding, fees and a verified liquidation price.",
    ],
    [
      "فهرست بازارها را با وضعیت پوزیشن‌های شخصی اشتباه نگیر؛ بدون حساب متصل، وجود یا نبود معامله باز قابل نتیجه‌گیری نیست.",
      "Do not confuse a market list with your positions; without an attached account, open exposure cannot be inferred.",
    ],
  ),
  security: p(
    [
      "این خروجی بررسی دامنه مشخصِ منبع است، نه گواهی امن‌بودن کل توکن یا کیف پول. نتیجه قرارداد، مجوز و رفتار تراکنش باید جداگانه خوانده شود.",
      "This is a source-scoped check, not a certificate that the whole token or wallet is safe. Read contract, permission and transaction-behaviour findings separately.",
    ],
    [
      "هانی‌پات، اختیار ارتقا، freeze، نقش مدیر، مجوز خرج‌کرد و امضاهای استفاده‌نشده ریسک‌های متفاوتی‌اند؛ یک امتیاز همه آن‌ها را نمی‌پوشاند.",
      "Honeypots, upgrades, freezes, admin roles, spending approvals and unused signatures are different risks; one score does not cover them all.",
    ],
    [
      "شبکه و قرارداد دقیق، بلاک بررسی، پوشش اسکن، نقش‌های قابل تغییر و جزئیات spender برای نتیجه حساب‌محور لازم‌اند.",
      "Account-specific conclusions need the exact chain/contract, checked block, scan coverage, mutable roles and spender details.",
    ],
    [
      "یافته پرخطر را با قرارداد و منبع تطبیق بده؛ لغو مجوز یک تراکنش جدا و نیازمند تأیید نهایی کیف پول است.",
      "Match risky findings to the exact contract and source; revocation is a separate transaction requiring final wallet approval.",
    ],
  ),
  protection: p(
    [
      "محافظت غیرامانی محدود به کنترل‌های واقعاً اجراشده است؛ نمایش سیاست یا هشدار به معنی مسدودشدن تراکنش در همه مسیرها نیست.",
      "Non-custodial protection is limited to enforced controls; displaying a policy or warning does not block transactions on every route.",
    ],
    [
      "مجوز قبلی، امضای خارج از برنامه، MEV و خطای کاربر ممکن است بیرون از پوشش محافظت این رابط باشند.",
      "Existing approvals, off-app signatures, MEV and user errors may lie outside this interface’s protection scope.",
    ],
    [
      "حدود مجاز، دارایی و شبکه، spender، انقضا و نتیجه اجرای کنترل‌ها باید مشخص باشند.",
      "Allowed limits, asset/chain, spender, expiry and actual control outcomes must be explicit.",
    ],
    [
      "مجوزهای فعال و پیش‌نمایش تراکنش را مرور کن؛ کلید خصوصی یا عبارت بازیابی را هیچ‌جا برای محافظت وارد نکن.",
      "Review active permissions and the transaction preview; never enter private keys or a recovery phrase for protection.",
    ],
  ),
  insurance: p(
    [
      "فهرست محصول یا نام بیمه‌گر، بیمه فعال نیست. پوشش فقط طبق قرارداد معتبر، سقف، دوره، فرانشیز و استثناها معنا دارد.",
      "A product or provider listing is not active insurance. Coverage depends on valid terms, limit, period, deductible and exclusions.",
    ],
    [
      "استثناها، دوره انتظار، توان پرداخت و روش رأی‌دهی یا ارزیابی خسارت ممکن است باعث رد یا تأخیر پرداخت شوند.",
      "Exclusions, waiting periods, capacity and claims assessment/voting may cause rejection or payment delays.",
    ],
    [
      "برای مقایسه پوشش باید قیمت نهایی، رویداد تحت پوشش، کشور واجد شرایط، سقف و قرارداد یا رسید بیمه‌نامه معلوم باشد.",
      "Comparison needs a final premium, covered event, eligible jurisdiction, limit and policy contract/receipt.",
    ],
    [
      "شرایط ارائه‌دهنده را قبل از خرید بخوان؛ این گزارش نه خرید پوشش است و نه ثبت یا پذیرش خسارت.",
      "Read provider terms before buying; this report neither purchases cover nor files or accepts a claim.",
    ],
  ),
  swap: p(
    [
      "مسیر تبدیل با شبکه و قرارداد دو دارایی، مبلغ و زمان پیش‌فاکتور سنجیده می‌شود؛ نرخ بازار با حداقل دریافتی معامله یکی نیست.",
      "Evaluate a swap by both contracts, chain, amount and quote time; a market rate is not the trade’s minimum received.",
    ],
    [
      "اثر قیمت، لغزش، گس، مالیات توکن، مجوز spender و MEV می‌توانند نتیجه نهایی را تغییر دهند.",
      "Price impact, slippage, gas, token taxes, spender approval and MEV can change the outcome.",
    ],
    [
      "بدون quote تازه، حداقل دریافتی، مسیر، spender و هزینه شبکه نمی‌توان اجرای ارزان‌تر یا سود را تأیید کرد.",
      "Without a fresh quote, minimum received, route, spender and network fee, cheaper execution or profit cannot be verified.",
    ],
    [
      "خروجی خالص چند مسیر را برای همان مبلغ مقایسه کن و پیش از امضا، شبکه، مقصد و سقف مجوز را تطبیق بده.",
      "Compare net proceeds for the same amount and check chain, destination and approval limit before signing.",
    ],
  ),
  bridge: p(
    [
      "پل دو شبکه و احتمالاً دو قرارداد دارایی را به هم وصل می‌کند؛ برابری نماد، یکسان‌بودن پشتوانه یا قابلیت بازخرید را ثابت نمی‌کند.",
      "A bridge connects two chains and potentially different asset contracts; matching tickers do not prove equal backing or redemption rights.",
    ],
    [
      "ریسک قرارداد/اعتبارسنج پل، تأخیر نهایی‌شدن، گس مقصد و توقف خروج علاوه بر نوسان قیمت وجود دارند.",
      "Bridge contract/validator risk, finality delays, destination gas and paused withdrawals add to market risk.",
    ],
    [
      "حداقل دریافتی مقصد، هزینه هر دو سمت، زمان تخمینی، مسیر بازیابی و قرارداد مقصد لازم‌اند.",
      "Destination minimum received, fees on both sides, estimated duration, recovery path and destination contract are required.",
    ],
    [
      "مقداری گس مقصد نگه دار و وضعیت رسید هر دو زنجیره را جدا بررسی کن؛ ارسال مبدأ، تکمیل انتقال نیست.",
      "Keep destination gas and check receipts on both chains; a source-chain send is not completion.",
    ],
  ),
  loan: p(
    [
      "بهره وام و عرضه متغیر است؛ نسبت وثیقه و سلامت حساب با قیمت اوراکل و پارامترهای همان بازار محاسبه می‌شوند.",
      "Borrow/supply rates vary; collateral ratios and account health depend on that market’s oracle and parameters.",
    ],
    [
      "افت وثیقه، افزایش بدهی، depeg، محدودیت برداشت و لیکوییدشدن می‌تواند از سود بهره مهم‌تر باشد.",
      "Collateral drawdowns, debt growth, depegs, withdrawal constraints and liquidation can outweigh interest income.",
    ],
    [
      "بدهی و وثیقه واقعی، LTV، آستانه لیکویید، قیمت اوراکل، نرخ و هزینه بازپرداخت برای ارزیابی کامل لازم‌اند.",
      "A full assessment needs actual debt/collateral, LTV, liquidation threshold, oracle price, rates and repayment costs.",
    ],
    [
      "سناریوی افت وثیقه و افزایش نرخ را بررسی کن؛ عدد سلامت بدون زمان و جزئیات حساب معتبر نیست.",
      "Stress collateral and rates; a health figure without timestamp and account details is insufficient.",
    ],
  ),
  farm: p(
    [
      "APY نرخ سالانه‌شده با فرض‌های ترکیب سود است، نه سود محقق‌شده. نرخ پایه، پاداش توکنی و هزینه‌ها باید جدا باشند.",
      "APY annualizes a compounding assumption, not realized profit. Separate base yield, token incentives and costs.",
    ],
    [
      "زیان ناپایدار، افت توکن پاداش، exploit قرارداد، depeg و محدودیت برداشت می‌توانند بازده را منفی کنند.",
      "Impermanent loss, reward-token drawdowns, exploits, depegs and withdrawal limits can make returns negative.",
    ],
    [
      "ارزیابی خالص به ترکیب دارایی، نرخ پایه/پاداش، تاریخچه، نقدینگی خروج، گس و هزینه پروتکل نیاز دارد.",
      "Net evaluation needs asset composition, base/reward rates, history, exit liquidity, gas and protocol fees.",
    ],
    [
      "استخرهای هم‌دارایی و هم‌شبکه را مقایسه کن؛ APY بالاتر به‌تنهایی دلیل انتخاب یا تضمین سود نیست.",
      "Compare pools with matching assets and chains; higher APY alone is neither a selection rule nor a profit guarantee.",
    ],
  ),
  wallet: p(
    [
      "گزارش کیف پول فقط حساب‌ها و شبکه‌های واقعاً خوانده‌شده را پوشش می‌دهد؛ ارزش دارایی با سود خالص تفاوت دارد.",
      "A wallet report covers only accounts/chains actually read; asset value differs from net profit.",
    ],
    [
      "تمرکز دارایی، همبستگی، نقدشوندگی، مجوز خرج‌کرد و اهرم پنهان در پروتکل‌ها باید جدا بررسی شوند.",
      "Assess concentration, correlation, liquidity, spending permissions and leverage inside protocols separately.",
    ],
    [
      "سود واقعی به بهای تمام‌شده، ورود/خروج سرمایه، کارمزد و تاریخچه کامل نیاز دارد؛ موجودی صفر از خطای خواندن نتیجه نمی‌شود.",
      "Real profit needs cost basis, cash flows, fees and full history; a failed read does not imply a zero balance.",
    ],
    [
      "گزارش را با حساب‌های دیگر تطبیق بده و مواجهه دارایی‌های نماینده یک دارایی پایه را با هم جمع کن.",
      "Reconcile other accounts and aggregate wrappers representing the same underlying exposure.",
    ],
  ),
  whales: p(
    [
      "انتقال بزرگ با خرید یا فروش یکی نیست؛ جهت، طرف مقابل، شبکه، زمان و برچسب معتبر آدرس برای تفسیر لازم‌اند.",
      "A large transfer is not necessarily a buy or sell; interpretation needs direction, counterparties, chain, time and reliable address labels.",
    ],
    [
      "جابجایی داخلی صرافی، وثیقه‌گذاری، پل و ربات می‌توانند شبیه جریان سرمایه سرمایه‌گذار دیده شوند.",
      "Exchange reshuffles, collateral movements, bridges and bots can resemble investor flows.",
    ],
    [
      "برای سود یا رفتار نهنگ باید تراکنش‌ها، هزینه، بهای خرید و شناسایی طرفین کافی باشد؛ رتبه فهرست، بازده تأییدشده نیست.",
      "Whale P&L/behaviour needs transactions, fees, acquisition basis and counterparties; a list rank is not verified return.",
    ],
    [
      "رویداد را روی مرورگر زنجیره تطبیق بده؛ دنبال‌کردن کورکورانه کیف پول دیگر ریسک زمان ورود و نقدشوندگی دارد.",
      "Verify events on the chain explorer; copying a wallet blindly adds timing and liquidity risk.",
    ],
  ),
  learn: p(
    [
      "این بخش راهنمای ثابت محصول و آموزش است؛ مثال، داده زنده بازار یا توصیه شخصی سرمایه‌گذاری نیست.",
      "This is static product guidance and education; examples are not live market evidence or personalized investment advice.",
    ],
    [
      "پشتیبانی شبکه، کارمزد و رابط ممکن است تغییر کند؛ راهنمای قدیمی جای پیش‌نمایش فعلی تراکنش را نمی‌گیرد.",
      "Networks, fees and interfaces can change; old guidance does not replace the current transaction preview.",
    ],
    [
      "برای اجرای واقعی، شبکه، دارایی، نسخه قابلیت و هزینه فعلی را در مسیر مربوط بررسی کن.",
      "For actual use, check the chain, asset, capability version and current costs on the relevant route.",
    ],
    [
      "از مبانی حضانت و امضا شروع کن؛ هیچ راهنمای معتبر به عبارت بازیابی یا کلید خصوصی نیاز ندارد.",
      "Start with custody and signing basics; legitimate guidance never needs your seed or private key.",
    ],
  ),
  lab: p(
    [
      "داده این بخش تمرین و شبیه‌سازی محلی است؛ پول آزمایشی و امتیاز، دارایی قابل برداشت نیست.",
      "This section is local practice/simulation; virtual money and points are not withdrawable assets.",
    ],
    [
      "شبیه‌سازی ممکن است نقدشوندگی، لغزش، گس یا محدودیت واقعی اجرا را کامل مدل نکند.",
      "Simulation may not fully model liquidity, slippage, gas or real execution constraints.",
    ],
    [
      "برای ارزیابی استراتژی، داده تاریخی قابل اعتماد، هزینه‌ها و آزمون خارج از نمونه لازم است.",
      "Strategy evaluation needs reliable historical data, costs and out-of-sample testing.",
    ],
    [
      "فرض‌ها و نتیجه آزمون را ثبت کن؛ موفقیت تمرین را به تضمین عملکرد واقعی تبدیل نکن.",
      "Record assumptions and test results; practice success does not guarantee real performance.",
    ],
  ),
  rewards: p(
    [
      "امتیاز، مأموریت و دعوت از سامانه پاداش خوانده می‌شوند؛ امتیاز با توکن، وجه نقد یا بازده سرمایه‌گذاری یکسان نیست.",
      "Points, missions and referrals are reward-system records; points are not tokens, cash or investment returns.",
    ],
    [
      "شرایط احراز، محدودیت ضدتقلب، انقضا و قواعد برنامه می‌توانند قابلیت دریافت پاداش را تغییر دهند.",
      "Eligibility, anti-fraud limits, expiry and program rules can affect reward claims.",
    ],
    [
      "ارزش پولی یا امکان برداشت فقط با شرایط تبدیل و رسید واقعی قابل تأیید است.",
      "Cash value or withdrawal requires explicit conversion terms and an actual receipt.",
    ],
    [
      "وضعیت مأموریت و شرایط آن را تطبیق بده؛ نبود داده به معنی صفر بودن امتیاز نیست.",
      "Match mission status to its terms; missing data does not mean zero points.",
    ],
  ),
  developers: p(
    [
      "فهرست API، ابزار یا کلید تنظیم‌شده اثبات اجرای موفق نیست؛ سلامت endpoint، پاسخ واقعی و دامنه مجوز سه موضوع جدا هستند.",
      "An API/tool list or configured key does not prove success; endpoint health, actual responses and permission scope are separate facts.",
    ],
    [
      "نشت اسرار، rate limit، خطای شبکه، نسخه ناسازگار و retry روی عملیات نوشتنی ریسک اصلی یکپارچه‌سازی‌اند.",
      "Secret leakage, rate limits, network errors, version mismatches and retries of writes are major integration risks.",
    ],
    [
      "اثبات عملیاتی‌بودن به پاسخ زمان‌دار همان محیط، مسیر خطا و شواهد عدم افشای داده خصوصی نیاز دارد.",
      "Operational evidence needs a dated response from that environment, failure-path handling and privacy checks.",
    ],
    [
      "ابتدا خواندن بدون اثر جانبی را تست کن؛ کلیدها فقط سمت سرور باشند و وضعیت پیکربندی را با inference موفق اشتباه نگیر.",
      "Test side-effect-free reads first; keep secrets server-side and do not confuse configuration with successful inference.",
    ],
  ),
};
export const goldProfile = p(
  [
    "این فهرست ابزارهای توکنی مرتبط با طلاست، نه نرخ قطعی طلای فیزیکی. قیمت نمایش‌داده‌شده به ازای یک واحد توکن است. توکن با واحد ounce و توکن سهم ETF، واحد و حقوق یکسانی ندارند.",
    "This lists gold-related token instruments, not a definitive physical-gold quote. Prices are per token. An ounce-denominated token and a tokenized ETF share have different units and rights.",
  ],
  [
    "علاوه بر نوسان طلا، ریسک ناشر، متولی، امکان freeze، هزینه بازخرید و فاصله قیمت توکن از پشتوانه وجود دارد. نقدینگی استخر، تضمین فروش کل مبلغ با همین قیمت نیست.",
    "Beyond gold volatility, consider issuer, custody, freeze, redemption costs and tracking differences. Pool liquidity does not guarantee selling the whole order at this price.",
  ],
  [
    "بدون نرخ مرجع هم‌زمانِ هم‌واحد، نسبت پشتوانه و شرایط بازخرید نمی‌توان حباب یا تخفیف محاسبه کرد. بدون دلار/تومان، عیار و واحد وزن نیز قیمت گرم طلای ایران قابل استخراج نیست.",
    "Premium/discount needs a simultaneous matching-unit reference, backing ratio and redemption terms. Iranian gram prices additionally need FX, purity and weight units.",
  ],
  [
    "برای حفظ مواجهه با طلا، ابتدا نوع حق و واحد ابزار را انتخاب کن؛ سپس spread، quote خروج، هزینه و حقوق بازخرید همان ابزار را مقایسه کن. تغییر ۲۴ساعته به‌تنهایی روند یا نقطه ورود را تعیین نمی‌کند.",
    "Choose the instrument’s rights and unit first, then compare its spread, exit quote, costs and redemption terms. A 24-hour change alone does not establish a trend or entry point.",
  ],
);

export const automaticOrdersProfile = p(
  [
    "پایش محلی، intent امضاشدهٔ keeper و سفارش ونوو مسیرهای متفاوت‌اند. شمارش رکورد دستگاه، وضعیت فعال روی زنجیره یا اجرای سفارش را ثابت نمی‌کند.",
    "Local watchers, signed keeper intents and venue orders are distinct. Device record counts prove neither an open on-chain order nor execution.",
  ],
  [
    "قطع اعلان یا مانیتور، انقضا، لغزش، race لغو/اجرا و تغییر وضعیت ونوو ممکن است رخ دهد. سیگنال خرید، مجوز خودکار خرج‌کرد نیست.",
    "Notifications or monitors may fail; expiry, slippage, cancel/fill races and venue changes remain possible. A buy signal is not autonomous spending permission.",
  ],
  [
    "وضعیت تازه ونوو، مانده و allowance، قیمت قابل اجرا و کارمزد، امضای معتبر، افق و نقطه ابطال سیگنال هنوز باید جداگانه بررسی شوند.",
    "Fresh venue state, balances/allowance, executable price and fees, valid signatures, signal horizon and invalidation require separate checks.",
  ],
  [
    "در صفحه سفارش‌ها وضعیت هر سفارش را تازه کن؛ پیش از هر امضا شبکه و مبلغ را بررسی کن. نبود رکورد در این دستگاه، نبود سفارش در دستگاه یا ونووی دیگر نیست.",
    "Refresh each order on Orders; verify network and amount before signing. No record on this device does not prove no orders on other devices or venues.",
  ],
);
