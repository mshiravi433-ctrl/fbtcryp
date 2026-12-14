const EN = {
  storageHint: 'This list is stored in this browser, not a complete wallet history. Removing it does not revoke signed orders or token approvals.',
  title: 'Order overview', network: 'Network', records: 'Local records', analysis: 'Record insights', scope: 'Based on the current filters and the order’s creation date. A Swap handoff is not a verified fill; no profit or success rate is inferred.',
  venueFilled: 'Venue-reported fills', handoffs: 'Swap handoffs', expired: 'Expired records', cancelled: 'Cancelled records', window: 'Creation window', win30: '30 days', win90: '90 days', winAll: 'All time',
  listScope: 'Counts follow search, strategy, execution and network; the creation window applies only to insights.', info: 'Storage & scope',
  search: 'Search pair, contract or order ID', type: 'Strategy', mode: 'Execution', status: 'Local status',
  all: 'All', watch: 'Watch plans', keeper: 'Signed venue orders', active: 'Active', paused: 'Paused', history: 'History',
  reset: 'Clear filters', noMatches: 'No orders match these filters. Your other orders are unchanged.',
  refresh: 'Check venue status', refreshing: 'Checking venues…', count: (shown, total) => `${shown} of ${total} orders`,
  details: 'Order identity & verification', localId: 'Local order ID', created: 'Created', expires: 'Valid until', unknown: 'Not available',
  venueId: 'Venue order ID', lastCheck: 'Last successful venue check', notChecked: 'Not checked in this session',
  checkFailed: 'The latest venue check failed. The stored status is not a fresh confirmation; retry before acting.',
  notOpen: 'Absent from the open list. This does not prove a fill or cancellation. Verify at the venue.',
  keeperHint: 'Local pause cannot stop a signed venue order. Cancellation needs the matching wallet and venue confirmation.',
  watchHint: 'A watch plan is not a trade receipt. Opening Swap still requires review and wallet confirmation.',
  cancelTitle: 'Review cancellation', removeTitle: 'Remove local history?',
  localCancel: 'Stop this local watch plan? Its record will remain in history. This does not cancel a trade already sent.',
  venueCancel: 'Request cancellation at the venue? A wallet signature may be required. The record stays until the venue status can be checked; a racing fill is still possible.',
  removeHint: 'Only this browser’s record will be removed. No on-chain transaction or permission is reversed.',
  confirmCancel: 'Confirm cancellation request', confirmRemove: 'Remove local record', back: 'Keep order',
  cancelAction: 'Review cancellation', pending: 'Cancellation sent · awaiting venue check', busy: 'Requesting cancellation…',
  errors: {
    WALLET_REQUIRED: 'Connect the wallet that owns this order.', WRONG_OWNER: 'The connected wallet does not own this order.',
    WRONG_NETWORK: 'Switch your wallet to the order’s network, then review again.',
    UNSUPPORTED_PROVIDER: 'This venue cannot be cancelled from this screen.',
    CANCEL_FAILED: 'Cancellation could not be confirmed. The record has been kept; check venue status before retrying.',
    ORDER_CHANGED: 'The order changed while this review was open. Close it and review the latest state.'
  }
};
const FA = {
  storageHint: 'این فهرست در همین مرورگر ذخیره می‌شود و تاریخچهٔ کامل کیف پول نیست؛ حذف آن سفارش امضاشده یا مجوز توکن را باطل نمی‌کند.',
  title: 'مدیریت و آمار سفارش‌ها', network: 'شبکه', records: 'سوابق محلی', analysis: 'تحلیل سوابق', scope: 'بر اساس فیلترهای جاری و زمان ساخت سفارش. رفتن به سواپ، پرشدن تأییدشده نیست؛ سود یا نرخ موفقیت از این اعداد نتیجه‌گیری نمی‌شود.',
  venueFilled: 'پرشدن گزارش‌شدهٔ ونوو', handoffs: 'ارجاع به سواپ', expired: 'سوابق منقضی', cancelled: 'سوابق لغوشده', window: 'بازهٔ زمان ساخت', win30: '۳۰ روز', win90: '۹۰ روز', winAll: 'همهٔ زمان‌ها',
  listScope: 'شمارنده‌ها تابع جست‌وجو، راهبرد، روش اجرا و شبکه‌اند؛ بازهٔ زمان ساخت فقط به تحلیل سوابق اعمال می‌شود.', info: 'ذخیره‌سازی و دامنهٔ آمار',
  search: 'جست‌وجوی جفت‌ارز، قرارداد یا شناسهٔ سفارش', type: 'راهبرد', mode: 'روش اجرا', status: 'وضعیت محلی',
  all: 'همه', watch: 'برنامه‌های پایش', keeper: 'سفارش‌های امضاشدهٔ ونوو', active: 'فعال', paused: 'متوقف', history: 'تاریخچه',
  reset: 'پاک‌کردن فیلترها', noMatches: 'سفارشی با این فیلترها پیدا نشد؛ سایر سفارش‌های شما تغییری نکرده‌اند.',
  refresh: 'بررسی وضعیت ونوو', refreshing: 'در حال بررسی ونوو…', count: (shown, total) => `${shown} از ${total} سفارش`,
  details: 'شناسه و بررسی وضعیت سفارش', localId: 'شناسهٔ محلی', created: 'زمان ساخت', expires: 'معتبر تا', unknown: 'نامشخص',
  venueId: 'شناسهٔ سفارش ونوو', lastCheck: 'آخرین بررسی موفق ونوو', notChecked: 'در این نشست بررسی نشده',
  checkFailed: 'آخرین بررسی ونوو ناموفق بود. وضعیت ذخیره‌شده تأیید تازه نیست؛ پیش از اقدام دوباره بررسی کنید.',
  notOpen: 'سفارش در فهرست باز نیست؛ این نتیجه، پرشدن یا لغو را اثبات نمی‌کند. در ونوو بررسی کنید.',
  keeperHint: 'توقف محلی، سفارش امضاشدهٔ ونوو را متوقف نمی‌کند. لغو به کیف پول مالک و تأیید ونوو نیاز دارد.',
  watchHint: 'برنامهٔ پایش رسید معامله نیست؛ بازکردن سواپ همچنان به بازبینی و تأیید کیف پول نیاز دارد.',
  cancelTitle: 'بازبینی لغو سفارش', removeTitle: 'حذف سابقهٔ محلی؟',
  localCancel: 'این برنامهٔ پایش محلی متوقف شود؟ سابقه در تاریخچه می‌ماند. این کار معاملهٔ قبلاً ارسال‌شده را لغو نمی‌کند.',
  venueCancel: 'درخواست لغو به ونوو ارسال شود؟ ممکن است امضای کیف پول لازم باشد. سابقه تا بررسی وضعیت ونوو حفظ می‌شود؛ اجرای هم‌زمان سفارش همچنان ممکن است.',
  removeHint: 'فقط سابقهٔ همین مرورگر حذف می‌شود؛ هیچ تراکنش یا مجوزی روی زنجیره برنمی‌گردد.',
  confirmCancel: 'تأیید درخواست لغو', confirmRemove: 'حذف سابقهٔ محلی', back: 'نگه‌داشتن سفارش',
  cancelAction: 'بازبینی لغو', pending: 'لغو ارسال شد · منتظر بررسی ونوو', busy: 'در حال درخواست لغو…',
  errors: {
    WALLET_REQUIRED: 'کیف پول مالک این سفارش را متصل کنید.', WRONG_OWNER: 'کیف پول متصل، مالک این سفارش نیست.',
    WRONG_NETWORK: 'شبکهٔ کیف پول را با سفارش یکسان کنید و دوباره بازبینی کنید.',
    UNSUPPORTED_PROVIDER: 'لغو این ونوو از این صفحه پشتیبانی نمی‌شود.',
    CANCEL_FAILED: 'لغو قابل تأیید نیست. سابقه حفظ شد؛ پیش از تلاش دوباره وضعیت ونوو را بررسی کنید.',
    ORDER_CHANGED: 'سفارش هنگام بازبودن بازبینی تغییر کرده است؛ ببندید و وضعیت جدید را بازبینی کنید.'
  }
};
export function orderManagementCopy(locale = 'en') { return String(locale).startsWith('fa') ? FA : EN; }
export function orderDate(value, locale = 'en') {
  if (!Number.isFinite(Number(value)) || Number(value) <= 0) return '—';
  const date = new Date(Number(value));
  if (!Number.isFinite(date.getTime())) return '—';
  try { return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date); }
  catch { return date.toISOString(); }
}
