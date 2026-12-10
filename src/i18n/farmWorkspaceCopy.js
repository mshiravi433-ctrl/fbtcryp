const EN = {
  safety: 'Yield risk & asset custody',
  execute: 'Execute & manage position',
  executionNote: 'Review the selected venue here. Your wallet confirms every transaction; opening this window does not deposit funds.',
  executionError: 'This venue panel could not be displayed. Check your wallet and transaction history before retrying.',
};
const FA = {
  safety: 'ریسک بازده و نگه‌داری دارایی',
  execute: 'اجرا و مدیریت موقعیت',
  executionNote: 'عملیات همین بستر را اینجا بازبینی کنید. هر تراکنش به تأیید کیف پول نیاز دارد؛ بازکردن پنجره واریزی انجام نمی‌دهد.',
  executionError: 'نمایش پنل این بستر ممکن نشد. پیش از تلاش دوباره، کیف پول و سابقهٔ تراکنش را بررسی کنید.',
};
export function farmWorkspaceCopy(locale = 'en') { return String(locale).startsWith('fa') ? FA : EN; }
