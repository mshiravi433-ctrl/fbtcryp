const COPY = {
  en: {
    fromAsset: 'Input asset identity', toAsset: 'Output asset identity', native: 'Native asset',
    title: 'Review this order', network: 'Network', pair: 'Pair', amount: 'Input amount', mode: 'Execution method',
    watch: 'Watch plan · swap approval required', keeper: 'Wallet-signed venue order', dca: 'Paused DCA draft · activation required',
    rules: 'Conditions & schedule', direction: 'Price direction', minimum: 'Minimum total output', rate: 'Minimum output per 1 input',
    pending: 'This is a preview, not a placed or filled order.',
    floorHint: 'The minimum uses the builder’s token precision, not a live quote. Fees and venue rules still apply.',
    fix: 'Before continuing',
    errors: {
      BAD_TYPE: 'Choose a supported order type.', BAD_CHAIN: 'Choose a supported network.',
      BAD_TOKENS: 'Choose two assets with known token precision.', SAME_TOKEN: 'Choose two different assets.',
      BAD_AMOUNT: 'Enter a valid positive amount within the input token’s precision.',
      BAD_TARGET: 'Enter a valid positive target or minimum rate.', BAD_STOP: 'Enter a positive stop-loss level.',
      BRACKET_INVERTED: 'The take-profit level must be above the stop-loss level.',
      BAD_STEPS: 'Use a valid whole number of ladder steps.', LADDER_FLAT: 'The ladder start and end must differ.',
      BAD_DIRECTION: 'Choose above or below for the price condition.', BAD_PRICE_OF: 'Choose which asset the rate prices.',
      BAD_TRAIL: 'Keep the trailing distance inside the allowed range.', BAD_INTERVAL: 'Choose a supported repeat interval.',
      BAD_RUNS: 'Use a whole number of runs from 1 to 365.', BAD_SLICES: 'Use a valid whole number of TWAP slices.',
      BAD_WINDOW: 'Keep the TWAP duration inside the allowed range.', BAD_DRIFT: 'Keep rebalance drift inside the allowed range.',
      PRICE_UNAVAILABLE: 'A verified price feed is required for this watch plan.',
      READINESS_NOT_VERIFIED: 'Server configuration must be verified before a signature can be requested.',
      UNSUPPORTED_CHAIN: 'This execution method is not available for the selected network or pair.'
    }
  },
  fa: {
    fromAsset: 'شناسهٔ دارایی ورودی', toAsset: 'شناسهٔ دارایی خروجی', native: 'دارایی بومی شبکه',
    title: 'بازبینی همین سفارش', network: 'شبکه', pair: 'جفت‌ارز', amount: 'مقدار ورودی', mode: 'روش اجرا',
    watch: 'برنامهٔ پایش · سواپ با تأیید شما', keeper: 'سفارش ونوو با امضای کیف پول', dca: 'پیش‌نویس متوقف DCA · نیازمند فعال‌سازی',
    rules: 'شرط‌ها و زمان‌بندی', direction: 'جهت شرط قیمت', minimum: 'حداقل کل خروجی', rate: 'حداقل نرخ خروجی به‌ازای ۱ ورودی',
    pending: 'این بخش پیش‌نمایش است؛ سفارش ثبت یا پر نشده است.',
    floorHint: 'حداقل با دقت توکن و محاسبات سازندهٔ سفارش محاسبه می‌شود، نه قیمت زنده. کارمزدها و قواعد ونوو همچنان اعمال می‌شوند.',
    fix: 'پیش از ادامه',
    errors: {
      BAD_TYPE: 'نوع سفارش پشتیبانی‌شده انتخاب کنید.', BAD_CHAIN: 'شبکهٔ پشتیبانی‌شده انتخاب کنید.',
      BAD_TOKENS: 'دو دارایی با دقت اعشار مشخص انتخاب کنید.', SAME_TOKEN: 'دو دارایی متفاوت انتخاب کنید.',
      BAD_AMOUNT: 'مقدار مثبت و معتبر در محدودهٔ دقت توکن وارد کنید.',
      BAD_TARGET: 'قیمت هدف یا حداقل نرخ مثبت و معتبر وارد کنید.', BAD_STOP: 'سطح حد ضرر مثبت وارد کنید.',
      BRACKET_INVERTED: 'سطح حد سود باید بالاتر از سطح حد ضرر باشد.',
      BAD_STEPS: 'تعداد صحیح و مجاز برای پله‌ها وارد کنید.', LADDER_FLAT: 'ابتدا و انتهای بازهٔ پله‌ای باید متفاوت باشند.',
      BAD_DIRECTION: 'جهت بالاتر یا پایین‌تر برای شرط قیمت مشخص کنید.', BAD_PRICE_OF: 'دارایی مبنای نرخ را مشخص کنید.',
      BAD_TRAIL: 'فاصلهٔ حد توقف متحرک را در محدودهٔ مجاز وارد کنید.', BAD_INTERVAL: 'بازهٔ تکرار پشتیبانی‌شده انتخاب کنید.',
      BAD_RUNS: 'تعداد اجرا باید عدد صحیح بین ۱ تا ۳۶۵ باشد.', BAD_SLICES: 'تعداد صحیح و مجاز برای بخش‌های TWAP وارد کنید.',
      BAD_WINDOW: 'مدت TWAP را در محدودهٔ مجاز وارد کنید.', BAD_DRIFT: 'انحراف بازتنظیم را در محدودهٔ مجاز وارد کنید.',
      PRICE_UNAVAILABLE: 'این برنامهٔ پایش به منبع قیمت تأییدشده نیاز دارد.',
      READINESS_NOT_VERIFIED: 'پیکربندی سرور باید پیش از درخواست امضا تأیید شود.',
      UNSUPPORTED_CHAIN: 'این روش اجرا برای شبکه یا جفت‌ارز انتخاب‌شده در دسترس نیست.'
    }
  }
};
export function orderReviewCopy(locale = 'en') { return COPY[String(locale).startsWith('fa') ? 'fa' : 'en']; }
