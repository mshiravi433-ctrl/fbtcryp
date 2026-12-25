/** Deterministic Persian editorial desk. External headlines are quoted as data,
 * never instructions; no LLM, paid inference, fabricated news or execution. */
import { esc, fmtUsd, pct } from './channel-format.mjs';
export const EDITION_VERSION = 2;
export const SLOTS = [
  {
    id: 'morning',
    cron: '37 4 * * *',
    minute: 487,
    kind: 'market',
    title: 'نبض صبح بازار'
  },
  {
    id: 'watchlist',
    cron: '47 6 * * *',
    minute: 617,
    kind: 'watchlist',
    title: 'واچ‌لیست بررسی خرید امروز'
  },
  {
    id: 'news',
    cron: '57 8 * * *',
    minute: 747,
    kind: 'news',
    title: 'میز خبر کریپتو و اقتصاد'
  },
  {
    id: 'futures',
    cron: '7 11 * * *',
    minute: 877,
    kind: 'futures',
    title: 'میز فیوچرز؛ داده و سناریو'
  },
  {
    id: 'learn',
    cron: '17 13 * * *',
    minute: 1007,
    kind: 'education',
    title: 'آکادمی کوتاه FBT'
  },
  {
    id: 'movers',
    cron: '27 15 * * *',
    minute: 1137,
    kind: 'movers',
    title: 'رصد حرکت‌های بزرگ'
  },
  {
    id: 'product',
    cron: '37 17 * * *',
    minute: 1267,
    kind: 'promo',
    title: 'معرفی امکانات FBT'
  },
  {
    id: 'close',
    cron: '47 19 * * *',
    minute: 1397,
    kind: 'recap',
    title: 'جمع‌بندی شب بازار'
  }
];
export const KINDS = [...new Set(SLOTS.map((s) => s.kind))];
const HOUR = 3600000;
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const positive = (x) => finite(x) && x > 0;
export function safeUrl(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    return u.href;
  } catch {
    return null;
  }
}
export function tehranClock(now) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    minute: Number(parts.hour) * 60 + Number(parts.minute)
  };
}
export function selectSlot({ now, schedule = '', kind = 'auto' }) {
  if (kind !== 'auto') {
    if (!KINDS.includes(kind)) throw new Error('INVALID_POST_KIND');
    return SLOTS.find((s) => s.kind === kind);
  }
  const { minute } = tehranClock(now);
  const slot = schedule
    ? SLOTS.find((s) => s.cron === schedule)
    : [...SLOTS].reverse().find((s) => s.minute <= minute);
  // Do not publish yesterday's news or a delayed morning brief in the evening.
  if (!slot || minute < slot.minute || minute - slot.minute > 90) return null;
  return slot;
}
function stamp(now) {
  return new Intl.DateTimeFormat('fa-IR', {
    timeZone: 'Asia/Tehran',
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(now);
}
function dated(value) {
  const n = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(n) ? n : null;
}
export function freshCoins(rows, now) {
  const seen = new Set();
  return (Array.isArray(rows) ? rows : []).filter((c) => {
    const at =
      dated(c.lastUpdated) ??
      (c.marketProvider === 'coinlore' && c.timestampBasis === 'receipt'
        ? dated(c.observedAt)
        : null);
    if (
      !c.id ||
      seen.has(c.id) ||
      !/^[A-Z0-9.$_-]{1,16}$/i.test(c.symbol || '') ||
      !['coingecko', 'coinlore'].includes(c.marketProvider) ||
      !positive(c.price) ||
      !finite(c.change24h) ||
      at === null ||
      now - at > 30 * 60000 ||
      at > now + 60000
    )
      return false;
    seen.add(c.id);
    return true;
  });
}
const quote = (c) =>
  `<b>${esc(c.symbol)}</b> | ${fmtUsd(c.price)} | روزانه ${pct(c.change24h)}`;
const sources = (coins) =>
  `منبع قیمت: ${[...new Set(coins.map((c) => c.marketProvider))].join(' / ')}؛ دلار آمریکا. تغییر روزانه، نه بازده از پست قبلی.${coins.some((c) => c.timestampBasis === 'receipt') ? ' CoinLore زمان به‌روزرسانی هر قیمت را نمی‌دهد؛ زمان درج‌شده، زمان دریافت است و تازگی خود قیمت مستقلاً تأیید نشده است.' : ' زمان به‌روزرسانی قیمت‌های پذیرفته‌شده حداکثر نیم‌ساعت پیش است.'}`;
const NOT_ADVICE =
  'تحلیل عمومی و آموزشی؛ توصیهٔ شخصی یا تضمین سود نیست. Not financial advice.';
const LEARN = [
  [
    'قبل از خرید، برنامهٔ خروج بنویس',
    'ابتدا افق زمانی و بیشترین زیان قابل‌تحمل را تعیین کن. اگر نمی‌توانی دلیل ورود، شرط ابطال و هزینهٔ خروج را توضیح بدهی، فعلاً معامله نکردن هم انتخاب است.'
  ],
  [
    'فیوچرز: اهرم سود رایگان نیست',
    'اهرم هم سود و هم زیان را نسبت به مارجین بزرگ می‌کند. لیکوییدیشن ممکن است پیش از اجرای حد ضرر رخ دهد؛ قیمت مارک، مارجین نگهداری، کارمزد و فاندینگ را بررسی کن.'
  ],
  [
    'امنیت کیف پول',
    'هیچ ادمین یا پشتیبانی به عبارت بازیابی نیاز ندارد. دامنه و شبکه را بررسی کن، مجوز خرج‌کردن را محدود کن و پیام امضاشونده را بخوان.'
  ],
  [
    'خبر را با سیگنال اشتباه نگیر',
    'زمان انتشار، منبع اصلی و تأیید مستقل را بررسی کن. تیتر مثبت الزاماً به معنای رشد قیمت نیست؛ خبر ممکن است قبلاً در قیمت منعکس شده باشد.'
  ],
  [
    'نقدشوندگی مهم‌تر از رنگ سبز است',
    'رشد زیاد با حجم کم می‌تواند هزینهٔ خروج بالایی داشته باشد. اسپرد، عمق بازار و اثر قیمت سفارش را پیش از خرید بررسی کن.'
  ],
  [
    'تمرین بدون پول واقعی',
    'قواعدت را در آزمایشگاه با اعتبار مجازی امتحان کن. بک‌تست ساختگی یا نتیجهٔ خوب کوتاه‌مدت، اثبات عملکرد در بازار واقعی نیست.'
  ],
  [
    'بریج: دارایی و شبکهٔ مقصد',
    'نام یکسان توکن کافی نیست؛ قرارداد، شبکهٔ مقصد، زمان انتقال و دارایی لازم برای کارمزد مقصد را پیش از امضا بررسی کن.'
  ]
];
const PRODUCTS = [
  [
    'سواپ',
    '/#/swap',
    'توکن، شبکه، حداقل دریافتی، اثر قیمت و کارمزد را پیش از امضای کیف پول بررسی کن. تراکنش واقعی برگشت‌پذیر نیست.'
  ],
  [
    'بریج',
    '/#/bridge',
    'انتقال بین شبکه‌ها با بررسی مسیر و دارایی مقصد؛ زمان تحویل و ریسک سرویس مسیر را بخوان.'
  ],
  [
    'آزمایشگاه',
    '/#/lab',
    'یادگیری و معاملهٔ تمرینی با اعتبار مجازی؛ بدون نیاز به سرمایهٔ واقعی برای تمرین.'
  ],
  [
    'اخبار',
    '/#/news',
    'تیترهای منابع مختلف را با لینک و زمان انتشار مقایسه کن؛ خبر به‌تنهایی سیگنال خرید نیست.'
  ],
  [
    'فیوچرز',
    '/#/perp',
    'قبل از بازکردن موقعیت، وثیقه، فاندینگ و قیمت لیکوییدیشن را در سرویس مقصد بازبینی کن؛ ریسک از دست‌رفتن مارجین وجود دارد.'
  ]
];
function dayIndex(day) {
  return Math.floor(Date.parse(`${day}T00:00:00Z`) / 86400000);
}
function storyKeys(n) {
  const url = new URL(n.url);
  url.hash = '';
  url.search = '';
  return [
    `url:${url.href}`,
    `title:${n.title
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '')
      .slice(0, 200)}`
  ];
}
export function selectNews(items, seen, now) {
  const used = new Set(seen),
    selected = [];
  const eligible = (Array.isArray(items) ? items : [])
    .filter(
      (n) =>
        typeof n.title === 'string' &&
        n.title.trim().length >= 8 &&
        n.title.length <= 500 &&
        safeUrl(n.url) &&
        dated(n.at) !== null &&
        now - dated(n.at) <= 24 * HOUR &&
        dated(n.at) <= now + 60000
    )
    .sort(
      (a, b) =>
        (a.lang === 'fa' ? -1 : 0) - (b.lang === 'fa' ? -1 : 0) ||
        dated(b.at) - dated(a.at)
    );
  for (const item of eligible) {
    const keys = storyKeys(item);
    if (keys.some((k) => used.has(k))) continue;
    selected.push(item);
    keys.forEach((k) => used.add(k));
    if (selected.length === 3) break;
  }
  return selected;
}
export function buildEdition({
  slot,
  now,
  coins: rawCoins = [],
  global: g = null,
  news = [],
  futures = [],
  seenNews = [],
  appUrl = 'https://fbtswap.ir'
}) {
  if (!slot || !KINDS.includes(slot.kind)) throw new Error('INVALID_SLOT');
  const app = safeUrl(appUrl);
  if (!app) throw new Error('INVALID_APP_URL');
  const day = tehranClock(now).day,
    rotation = dayIndex(day);
  const coins = freshCoins(rawCoins, now);
  const lines = [`<b>${esc(slot.title)}</b>`, `🕒 ${stamp(now)} — تهران`, ''];
  let newsKeys = [];
  const needsMarkets = ['market', 'watchlist', 'movers', 'recap'].includes(
    slot.kind
  );
  if (needsMarkets && coins.length < 3)
    return { skip: 'INSUFFICIENT_FRESH_MARKET_DATA' };
  if (slot.kind === 'market' || slot.kind === 'recap') {
    const up = coins.filter((c) => c.change24h > 0).length;
    lines.push(
      `از ${coins.length} دارایی معتبر این نمونه: ${up} مثبت، ${coins.filter((c) => c.change24h < 0).length} منفی و ${coins.filter((c) => c.change24h === 0).length} بدون تغییر در شبانه‌روز.`
    );
    if (
      g &&
      ['coingecko', 'coinlore'].includes(g.source) &&
      positive(g.mcap) &&
      finite(g.mcapChange) &&
      positive(g.btcDominance) &&
      g.btcDominance <= 100
    )
      lines.push(
        `ارزش کل بازار: ${fmtUsd(g.mcap)} | روزانه ${pct(g.mcapChange)} | سلطهٔ BTC: ${g.btcDominance.toFixed(2)}٪ (${esc(g.source)}؛ دریافت همین نوبت)`
      );
    lines.push(
      '',
      ...[...coins]
        .sort((a, b) => (a.rank || 9999) - (b.rank || 9999))
        .slice(0, 5)
        .map(quote),
      '',
      up > coins.length / 2
        ? 'برداشت: در این نمونه تعداد مثبت‌ها بیشتر است؛ این به‌تنهایی نشانهٔ ادامهٔ رشد نیست.'
        : 'برداشت: بازار این نمونه یکدست صعودی نیست؛ برای ورود عجله نکن.'
    );
    if (slot.kind === 'recap')
      lines.push(
        'چک‌لیست فردا: خبرهای زمان‌دار، اندازهٔ ریسک و شرایط ابطال برنامه را دوباره بررسی کن.'
      );
    lines.push(sources(coins));
  } else if (slot.kind === 'watchlist') {
    // Screening, not a promise or a rank of all tokens. Stable/wrapped exclusions
    // are conservative; the method and limits are published in the post.
    const candidates = coins
      .filter(
        (c) =>
          Number.isInteger(c.rank) &&
          c.rank > 0 &&
          c.rank <= 100 &&
          positive(c.mcap) &&
          c.mcap >= 1e9 &&
          positive(c.volume) &&
          c.volume >= 1e8 &&
          c.change24h > 0 &&
          c.change24h <= 8 &&
          !/usd|tether|dai|wrapped|staked|pax|eur|gold|bitcoin cash/i.test(
            `${c.id} ${c.name || ''}`
          )
      )
      .sort((a, b) => b.volume / b.mcap - a.volume / a.mcap)
      .slice(0, 3);
    lines.push(
      '🔎 امروز کدام توکن ارزش بررسی بیشتر دارد؟',
      'فیلتر: رتبه تا ۱۰۰، ارزش بازار حداقل یک میلیارد دلار، حجم روزانه حداقل صد میلیون دلار و رشد روزانه مثبت تا ۸٪. مرتب‌سازی: نسبت حجم به ارزش بازار؛ استیبل‌ها و دارایی‌های پوششی تا حد تشخیص نام حذف می‌شوند.'
    );
    if (!candidates.length)
      lines.push(
        '',
        'امروز در دادهٔ معتبر این نمونه گزینه‌ای از فیلتر عبور نکرد؛ خرید نکردن بهتر از انتخاب اجباری است.'
      );
    for (const c of candidates)
      lines.push(
        '',
        quote(c),
        `حجم روزانه ${fmtUsd(c.volume)}؛ نسبت حجم/ارزش بازار ${((100 * c.volume) / c.mcap).toFixed(2)}٪.`
      );
    lines.push(
      '',
      'شرط بررسی پیش از خرید: روند نمودار، خبر اختصاصی، آزادسازی توکن، قرارداد و عمق سفارش را مستقل بررسی کن. اگر نقدشوندگی یا داده معتبر نیست، یا زیان احتمالی از بودجهٔ ریسک بالاتر است، ورود رد می‌شود. این فیلتر بنیادی/تکنیکال کامل یا پیش‌بینی قیمت نیست.',
      sources(coins)
    );
  } else if (slot.kind === 'news') {
    const selected = selectNews(news, seenNews, now);
    if (!selected.length) return { skip: 'NO_FRESH_UNSEEN_NEWS' };
    for (const n of selected) {
      lines.push(
        `📰 <b>${esc(n.title)}</b>`,
        `${esc(String(n.source || 'منبع خبر').slice(0, 60))} | ${stamp(dated(n.at))}`,
        `<a href="${esc(safeUrl(n.url))}">متن اصلی و بررسی منبع</a>`,
        ''
      );
      newsKeys.push(...storyKeys(n));
    }
    lines.push(
      'این‌ها تیترهای نقل‌شده از رسانه‌ها هستند، نه تأیید مستقل FBT. برای تصمیم معاملاتی متن اصلی، زمان رویداد و منابع مستقل را بخوان.'
    );
  } else if (slot.kind === 'futures') {
    const valid = futures.filter(
      (f) =>
        ['BTCUSDT', 'ETHUSDT'].includes(f.symbol) &&
        positive(f.mark) &&
        finite(f.funding) &&
        positive(f.openInterest) &&
        positive(f.high) &&
        positive(f.low) &&
        f.high > f.low &&
        positive(f.close) &&
        now - f.at <= 5 * 60000 &&
        f.at <= now + 60000 &&
        now - f.lastCloseAt <= 2 * HOUR &&
        f.lastCloseAt <= now &&
        f.high >= f.close &&
        f.close >= f.low &&
        f.nextFundingAt > now &&
        f.nextFundingAt <= now + 12 * HOUR
    );
    if (!valid.length) return { skip: 'NO_FRESH_DERIVATIVES_DATA' };
    for (const f of valid.slice(0, 2))
      lines.push(
        `<b>${f.symbol}</b> — قرارداد دائمی USDT`,
        `مارک ${fmtUsd(f.mark)} | آخرین کندل بستهٔ یک‌ساعته ${fmtUsd(f.close)}`,
        `نرخ فاندینگ گزارش‌شده ${(f.funding * 100).toFixed(4)}٪ | موعد بعدی ${stamp(f.nextFundingAt)}`,
        `موقعیت باز ${f.openInterest.toLocaleString('en-US')} ${f.symbol.replace('USDT', '')} (سطح فعلی، نه تغییر آن)`,
        `بازهٔ ۲۴ کندل بستهٔ یک‌ساعته: ${fmtUsd(f.low)} تا ${fmtUsd(f.high)}`,
        `سناریوی شرطی: بسته‌شدن یک کندل یک‌ساعته بالاتر از ${fmtUsd(f.high)} فقط محرک بررسی شکست صعودی است؛ پایین‌تر از ${fmtUsd(f.low)} فقط بررسی شکست نزولی. داخل بازه: انتظار. برگشت به داخل بازه، سناریوی شکست را باطل می‌کند.`,
        ''
      );
    lines.push(
      'این سطوح سفارش ورود، حد ضرر یا هدف تضمینی نیستند. قبل از موقعیت واقعی، اسپرد، هزینه، فاندینگ و لیکوییدیشن را بازبینی کن. فاندینگ مثبت معمولاً پرداخت لانگ به شورت است؛ علامت آن پیش‌بینی قیمت نیست. هیچ اهرم یا حجم شخصی پیشنهاد نمی‌شود.',
      'منبع: Binance USDⓈ-M Futures — premiumIndex، openInterest و ۲۴ کندل بستهٔ یک‌ساعته؛ دادهٔ همین نوبت.'
    );
  } else if (slot.kind === 'education') {
    const [title, body] = LEARN[rotation % LEARN.length];
    lines.push(
      `<b>${title}</b>`,
      body,
      '',
      `تمرین: ${esc(new URL('/#/lab', app).href)}`
    );
  } else if (slot.kind === 'movers') {
    const movers = [...coins]
      .filter((c) => positive(c.volume) && c.volume >= 1e8)
      .sort((a, b) => Math.abs(b.change24h) - Math.abs(a.change24h))
      .slice(0, 4);
    if (!movers.length) return { skip: 'NO_LIQUID_MOVERS' };
    lines.push(
      ...movers.map(quote),
      '',
      'بزرگ‌ترین تغییر مطلق روزانه در نمونهٔ بررسی‌شده، با حجم حداقل صد میلیون دلار. رشد بالا دلیل خرید و افت بالا دلیل ارزندگی نیست؛ علت حرکت را در خبر اصلی و نقدشوندگی جست‌وجو کن.',
      sources(coins)
    );
  } else if (slot.kind === 'promo') {
    const [name, path, body] = PRODUCTS[rotation % PRODUCTS.length];
    lines.push(
      '📣 <b>تبلیغ داخلی | معرفی محصول FBT</b>',
      `<b>${name}</b>`,
      body,
      '',
      `<a href="${esc(new URL(path, app).href)}">بازکردن ${name} در FBT</a>`,
      'هیچ پاداش یا بازده تضمینی وعده داده نمی‌شود. تبلیغ پولی شخص ثالث بدون تأیید مدیر منتشر نمی‌شود.'
    );
  }
  lines.push(
    '',
    `🔗 <a href="${esc(app)}">FBT Swap</a>`,
    `<i>${NOT_ADVICE}</i>`
  );
  const text = lines.join('\n');
  if (text.length > 4096) throw new Error('POST_TOO_LONG');
  return { text, newsKeys, kind: slot.kind, day };
}

/** Send-once local ledger: reserve BEFORE the HTTP call. An ambiguous timeout is
 * not retried automatically. Operator must reconcile with the channel. */
export async function publishEdition({
  edition,
  slot,
  channel,
  state,
  save,
  send,
  now,
  dryRun = false
}) {
  if (edition.skip) return { status: 'skipped', reason: edition.skip };
  const key = `${channel}|${edition.day}|${slot.id}`;
  if (state.posts?.[key])
    return { status: 'skipped', reason: 'SLOT_ALREADY_ATTEMPTED' };
  if (dryRun) return { status: 'preview', text: edition.text };
  state.posts ||= {};
  state.news ||= [];
  // Bound the ledger; retain a month and at most 500 stories' keys.
  state.posts = Object.fromEntries(
    Object.entries(state.posts).filter(([, p]) => now - p.at < 31 * 24 * HOUR)
  );
  state.posts[key] = { at: now, status: 'sending', kind: edition.kind };
  state.news = [...new Set([...state.news, ...edition.newsKeys])].slice(-1000);
  await save(state);
  try {
    const sent = await send(edition.text);
    state.posts[key] = {
      ...state.posts[key],
      status: 'sent',
      messageId: sent.message_id
    };
    state.news = [...new Set([...state.news, ...edition.newsKeys])].slice(
      -1000
    );
    await save(state);
    return { status: 'sent', messageId: sent.message_id };
  } catch {
    state.posts[key].status = 'unknown';
    await save(state);
    throw new Error(
      'TELEGRAM_SEND_UNCONFIRMED: inspect channel before manual retry'
    );
  }
}
