const COPY = {
  en: {
    walletGate: 'Wallet approval · no fill guarantee',
    workspace: 'ORDER WORKSPACE', title: 'Your order control room',
    intro: 'Choose a condition or a schedule. Watch plans ask you to confirm each swap; signed venue orders follow that venue’s rules. A fill is never guaranteed.',
    create: 'Set up an order', catalog: 'Choose your strategy', catalogHint: 'Each card opens its own setup. No transaction is sent by opening a card.',
    journey: 'Order setup progress', pair: 'Network & pair', rules: 'Amount & rules', review: 'Review & confirm',
    pairHint: 'Choose two different assets on the selected network.', rulesHint: 'Complete the amount and the conditions for this order type.',
    reviewWatch: 'A saved watch plan is not a filled trade. Swaps still need your approval.',
    reviewKeeper: 'Server configuration must be verified before a wallet request. Your wallet still confirms; execution is not promised.',
    reviewReady: 'Inputs complete — review before continuing', reviewPending: 'Complete the highlighted step',
    details: 'Execution details',
    types: {
      limit: 'A target price, with a choice of watch or supported venue execution.',
      trailing: 'A moving stop that follows the measured price peak.',
      bracket: 'Take-profit and stop-loss conditions in one plan.',
      ladder: 'Spread an amount across a range of price levels.',
      dca: 'A fixed amount on a repeat schedule; review the draft before activation.',
      twap: 'Split an amount into timed slices.',
      rebalance: 'Watch for a deviation from your selected target.'
    }
  },
  fa: {
    walletGate: 'تأیید کیف پول · بدون تضمین اجرا',
    workspace: 'فضای مدیریت سفارش', title: 'مرکز سفارش‌های خودکار',
    intro: 'شرط قیمت یا زمان‌بندی را انتخاب کنید. برنامهٔ پایش برای هر سواپ تأیید شما را می‌خواهد؛ سفارش امضاشدهٔ ونوو طبق قواعد همان سرویس پیش می‌رود. پرشدن سفارش تضمین نیست.',
    create: 'تنظیم سفارش جدید', catalog: 'انتخاب راهبرد سفارش', catalogHint: 'هر کارت، تنظیمات همان نوع سفارش را باز می‌کند؛ بازکردن کارت تراکنشی ارسال نمی‌کند.',
    journey: 'مراحل تنظیم سفارش', pair: 'شبکه و جفت‌ارز', rules: 'مقدار و شرط‌ها', review: 'بازبینی و تأیید',
    pairHint: 'دو دارایی متفاوت در شبکهٔ انتخاب‌شده مشخص کنید.', rulesHint: 'مقدار و شرط‌های مخصوص این نوع سفارش را کامل کنید.',
    reviewWatch: 'ذخیرهٔ برنامهٔ پایش، معاملهٔ انجام‌شده نیست؛ سواپ همچنان تأیید شما را لازم دارد.',
    reviewKeeper: 'پیکربندی سرور باید پیش از درخواست امضا تأیید شود. تأیید نهایی با کیف پول شماست و اجرای سفارش وعده داده نمی‌شود.',
    reviewReady: 'ورودی‌ها کامل‌اند؛ پیش از ادامه بازبینی کنید', reviewPending: 'مرحلهٔ مشخص‌شده را کامل کنید',
    details: 'جزئیات اجرا',
    types: {
      limit: 'قیمت هدف، با انتخاب پایش یا اجرای ونووی پشتیبانی‌شده.',
      trailing: 'حد توقف متحرک، متناسب با سقف قیمت اندازه‌گیری‌شده.',
      bracket: 'شرط حد سود و حد ضرر در یک برنامه.',
      ladder: 'تقسیم مقدار بین چند سطح از یک بازهٔ قیمت.',
      dca: 'مقدار ثابت در زمان‌های تکرارشونده؛ پیش‌نویس پیش از فعال‌سازی بازبینی می‌شود.',
      twap: 'تقسیم مقدار به بخش‌های زمان‌بندی‌شده.',
      rebalance: 'پایش انحراف نسبت به هدف انتخابی شما.'
    }
  }
};
export function orderExperienceCopy(locale = 'en') {
  return COPY[String(locale).startsWith('fa') ? 'fa' : 'en'];
}
