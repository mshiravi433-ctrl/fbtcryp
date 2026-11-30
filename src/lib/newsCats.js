/**
 * NEWS CATEGORIES AND SEARCH — ONE COPY, SHARED BY THE SERVER AND THE CLIENT
 * ---------------------------------------------------------------------------
 * These rules used to live only in `src/lib/news.js`, which meant they only ran
 * on the third-party RSS bridge — the path production never takes. The backend
 * merged sixteen desks into a payload with no `cats` at all, so on screen the
 * "Policy" tab was whatever headline happened to contain the word "policy",
 * and the "Other languages" tab was whatever happened to contain "fa". The
 * server now tags every item with this function once per 30-minute sweep, so
 * the tabs mean what their labels say.
 *
 * It lives in its own module — no browser APIs, no `import.meta.env`, no React —
 * because `server/news.js` imports it. Anything added here is bundled into the
 * serverless function AND into the client entry chunk, so it stays small and
 * pure on purpose.
 */

/**
 * Desk-style categories, in the order the chips render.
 *
 * `world` is new and it is the reason this file exists twice over: seven of the
 * sixteen desks are world/business wires (BBC, CNBC, MarketWatch, WSJ, Al
 * Jazeera, DW), the server reserved 12 of its 90 slots for them, and the client
 * had no tab that could show them — so the whole "global outlook" layer was
 * invisible inside «همه».
 */
export const DESK_CATEGORIES = ['all', 'world', 'regional', 'policy', 'events', 'future', 'lang'];

/*
 * A story from Iran or the neighbourhood. Kept as a term list rather than a
 * country lookup because most desks put the geography in the headline and a
 * false positive here costs nothing: the tab is a filter, not a claim.
 */
const REGION_TERMS = [
  'iran', 'iranian', 'tehran', 'rial', 'toman',
  'middle east', 'mena', 'gulf', 'persian gulf',
  'uae', 'dubai', 'abu dhabi', 'emirates', 'saudi', 'riyadh',
  'qatar', 'bahrain', 'kuwait', 'oman', 'turkey', 'turkish', 'lira',
  'israel', 'egypt', 'iraq', 'jordan', 'lebanon', 'pakistan'
];

const POLICY_TERMS = [
  'regulat', 'sanction', 'ban ', 'banned', 'legal', 'law', 'court', 'sec ',
  'cbdc', 'central bank', 'tax', 'licence', 'license', 'compliance', 'aml',
  'government', 'parliament', 'policy', 'ruling', 'lawsuit'
];

const FUTURE_TERMS = [
  'roadmap', 'upgrade', 'testnet', 'mainnet', 'research', 'proposal', 'eip',
  'scaling', 'zk', 'rollup', 'layer 2', 'l2', 'quantum', 'ai ', 'future',
  'forecast', 'outlook', 'prediction', '2027', '2028', '2030'
];

const EVENT_TERMS = [
  'conference', 'summit', 'hackathon', 'expo', 'meetup', 'event',
  'halving', 'launch', 'listing', 'airdrop', 'fork'
];

const hasAny = (text, terms) => terms.some((w) => text.includes(w));

/*
 * The English lists below are matched against the raw lowercased text and some
 * of their entries are deliberately space-suffixed (`'ban '`, `'sec '`, `'ai '`)
 * to avoid "urban"/"second"/"said" — folding those would undo the guard. So the
 * Persian and Urdu desks get their own lists, folded at load time: the text is
 * folded before matching, which means the terms have to be folded too, or a
 * ZWNJ in «پیش‌بینی» would stop it matching «پیشبینی».
 *
 * Without these, three of the sixteen desks (ارزدیجیتال، رمزارز، and any Urdu
 * wire added later) could only ever earn `all` and `lang`: every regional,
 * policy, future and events tag was an English keyword, so a Persian story
 * about the central bank sat in no tab at all.
 */
const foldTerms = (list) => list.map((t) => normalizeSearch(t)).filter(Boolean);

const REGION_TERMS_FOLDED = foldTerms([
  'ایران', 'ایرانی', 'تهران', 'ریال', 'تومان', 'خاورمیانه', 'خلیج فارس',
  'عربستان', 'امارات', 'دبی', 'ابوظبی', 'ترکیه', 'لیر', 'اسرائیل', 'مصر',
  'عراق', 'اردن', 'لبنان', 'پاکستان', 'قطر', 'کویت', 'عمان', 'بحرین',
  'پاکستان', 'ایران'
]);

const POLICY_TERMS_FOLDED = foldTerms([
  'قانون', 'قانونی', 'مقررات', 'تحریم', 'مالیات', 'مجوز', 'لایسنس', 'دادگاه',
  'دولت', 'پارلمان', 'مجلس', 'بانک مرکزی', 'سیاست', 'رگولاتوری', 'شکایت',
  'قضایی', 'کمیسیون', 'اظهارنامه'
]);

const FUTURE_TERMS_FOLDED = foldTerms([
  'آینده', 'ارتقا', 'تست‌نت', 'مین‌نت', 'نقشه راه', 'پیش‌بینی', 'پروژه',
  'تحقیق', 'پژوهش', 'افزایش مقیاس', 'لایه دو', 'کوانتومی'
]);

const EVENT_TERMS_FOLDED = foldTerms([
  'همایش', 'کنفرانس', 'رویداد', 'هکاتون', 'نمایشگاه', 'نشست', 'لیستینگ',
  'ایردراپ', 'هالوینگ', 'فورک', 'عرضه', 'رونمایی'
]);

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/**
 * Fold a string into the shape people actually type.
 *
 * Persian text arrives in several spellings that look identical and compare
 * unequal: Arabic `ي`/`ك` vs Persian `ی`/`ک`, the ZWNJ in «بیت‌کوین», the
 * combining marks in «بی‌تأخیر», and digits that may be ۴ or 4. A plain
 * `String.includes` sees all of those as different words, which is why search
 * for «بیتکوین» found nothing while a headline spelled it «بیت‌کوین».
 *
 * It is also what the category term lists run on, so a headline that says
 * «بانک مرکزی» and one that says «بانک مركزی» classify the same way.
 */
export function normalizeSearch(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '') /* harakat + tatweel */
    .replace(/[\u064A\u0649]/g, '\u06CC') /* ي ى -> ی */
    .replace(/\u0643/g, '\u06A9') /* ك -> ک */
    .replace(/[أإآ]/g, '\u0627')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '') /* ZWNJ, ZWJ, bidi marks */
    .replace(/[\u06F0-\u06F9]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/[\u0660-\u0669]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Does this item match what the reader typed?
 *
 * Two passes, because Persian writes the same word three ways: the plain
 * substring («بانک مرکزی» in a headline), and the space-free form, so
 * «بیت کوین» finds «بیت‌کوین» and vice versa. Latin queries are unaffected —
 * "layer 2" and "layer2" both still mean what they say.
 */
export function matchesQuery(text, query) {
  const q = normalizeSearch(query);
  if (!q) return true;
  const hay = normalizeSearch(text);
  if (hay.includes(q)) return true;
  const compact = (s) => s.replace(/\s+/g, '');
  return compact(hay).includes(compact(q));
}

/**
 * Every category an item genuinely belongs to. `all` always applies.
 *
 * `desk` is the server's `class` ('crypto' | 'macro'); `sourceCat` is the RSS
 * source's own tag on the client side ('policy', 'events', 'lang', …). Both are
 * accepted so the two paths produce identical tags for identical stories.
 */
export function categorize(item = {}) {
  const text = normalizeSearch(`${item.title ?? ''} ${item.summary ?? ''}`);
  const cats = ['all'];

  const desk = item.desk === 'macro' || item.sourceCat === 'world' ? 'world' : null;
  if (desk && !cats.includes(desk)) cats.push(desk);

  /* A source's own tag is a real assertion (that feed IS the regulation desk),
     so it is copied rather than re-derived from words. */
  if (item.sourceCat && item.sourceCat !== 'all' && !cats.includes(item.sourceCat)) {
    cats.push(item.sourceCat);
  }

  const inList = (raw, folded) => hasAny(text, raw) || hasAny(text, folded);
  if (inList(REGION_TERMS, REGION_TERMS_FOLDED) && !cats.includes('regional')) cats.push('regional');
  if (inList(POLICY_TERMS, POLICY_TERMS_FOLDED) && !cats.includes('policy')) cats.push('policy');
  if (inList(FUTURE_TERMS, FUTURE_TERMS_FOLDED) && !cats.includes('future')) cats.push('future');
  if (inList(EVENT_TERMS, EVENT_TERMS_FOLDED) && !cats.includes('events')) cats.push('events');
  if (item.lang && item.lang !== 'en' && !cats.includes('lang')) cats.push('lang');

  return cats;
}

/**
 * Desk ids are slugs (`bbc-world`, `marketwatch-top`, `cnbc-top`) and they were
 * being printed on the card verbatim, next to the headline, in every language.
 * Brand names are not translated — a reader in Tehran knows "MarketWatch" — so
 * this is a plain table, not twelve locale files.
 */
export const SOURCE_LABELS = {
  cointelegraph: 'Cointelegraph',
  'cointelegraph-policy': 'Cointelegraph',
  'cointelegraph-regulation': 'Cointelegraph',
  'cointelegraph-events': 'Cointelegraph',
  coindesk: 'CoinDesk',
  'coindesk-policy': 'CoinDesk',
  decrypt: 'Decrypt',
  bitcoinmagazine: 'Bitcoin Magazine',
  theblock: 'The Block',
  cryptoslate: 'CryptoSlate',
  'bbc-business': 'BBC Business',
  'bbc-world': 'BBC News',
  'cnbc-top': 'CNBC',
  'marketwatch-top': 'MarketWatch',
  'wsj-markets': 'WSJ Markets',
  'aljazeera-world': 'Al Jazeera',
  'dw-world': 'DW',
  arzdigital: 'ارزدیجیتال',
  ramzarz: 'رمزارز',
  'btc-echo': 'BTC-ECHO'
};

/** Human name for a desk id, falling back to the id itself. */
export function sourceName(id) {
  const key = String(id ?? '').trim();
  if (!key) return '';
  return SOURCE_LABELS[key] || key;
}

/**
 * Latin digits for most languages, Persian/Arabic-Indic for the ones that read
 * them. «3h» on a Persian card is the kind of detail that makes an app feel
 * translated rather than written; «۳ ساعت پیش» is the same fact in the reader's
 * own numerals.
 */
const RTL_DIGIT_LOCALES = new Set(['fa', 'ar', 'ur', 'ps']);

export function localizeDigits(value, lang = 'en') {
  const str = String(value);
  const code = String(lang || 'en').slice(0, 2).toLowerCase();
  if (!RTL_DIGIT_LOCALES.has(code)) return str;
  /* Urdu prints ۰۱۲۳۴۵۶۷۸۹ (Persian-shaped), Arabic prints ٠١٢٣٤٥٦٧٨٩. */
  const digits = code === 'ar' ? ARABIC_DIGITS : PERSIAN_DIGITS;
  return str.replace(/[0-9]/g, (d) => digits[Number(d)]);
}
