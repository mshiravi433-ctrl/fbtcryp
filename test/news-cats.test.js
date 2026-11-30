/**
 * NEWS TAGS, SEARCH FOLDING, DESK NAMES
 * ---------------------------------------------------------------------------
 * Four things a reader notices and a test can hold:
 *
 *   1. `categorize` runs on the SERVER now (once per 30-minute sweep) — the
 *      same function the client uses. Before this, the backend payload carried
 *      no tags at all and the "Policy" tab was a text match for the word
 *      "policy", so a story about a court ruling was invisible there.
 *   2. `world` exists. Seven of sixteen desks are world/business wires and the
 *      chip row had no tab that could show them.
 *   3. Persian search folds. «بیتکوین», «بیت‌کوین», «۴۰٪» and «40%» are the
 *      same query; a raw `includes` says they are four.
 *   4. Desk ids are slugs. `bbc-world` was printed on the card as if it were
 *      the outlet's name.
 */
import { describe, expect, it } from 'vitest';
import {
  DESK_CATEGORIES,
  categorize,
  localizeDigits,
  matchesQuery,
  normalizeSearch,
  sourceName
} from '../src/lib/newsCats.js';

describe('the category list the chips render', () => {
  it('includes the world tab, once, right after all', () => {
    expect(DESK_CATEGORIES[0]).toBe('all');
    expect(DESK_CATEGORIES[1]).toBe('world');
    expect(DESK_CATEGORIES.filter((c) => c === 'world')).toHaveLength(1);
  });
});

describe('categorize', () => {
  it('tags a macro desk as world even when the headline is not macro at all', () => {
    const cats = categorize({ title: 'Macy\u2019s parade returns', summary: '', desk: 'macro', lang: 'en' });
    expect(cats).toEqual(expect.arrayContaining(['all', 'world']));
    expect(cats).not.toContain('lang');
  });

  it('does not tag a crypto desk as world', () => {
    const cats = categorize({ title: 'Bitcoin holds above $60k', summary: '', desk: 'crypto', lang: 'en' });
    expect(cats).not.toContain('world');
  });

  it('tags anything not in English as lang, server-side or not', () => {
    expect(categorize({ title: 'قیمت بیت‌کوین', summary: '', desk: 'crypto', lang: 'fa' })).toContain('lang');
    expect(categorize({ title: 'Bitcoin ETF', summary: '', lang: 'de' })).toContain('lang');
  });

  it('copies a source’s own desk tag rather than re-deriving it', () => {
    const cats = categorize({ title: 'Something', summary: '', sourceCat: 'events', lang: 'en' });
    expect(cats).toContain('events');
  });

  it('still classifies by content when the desk says nothing', () => {
    expect(categorize({ title: 'SEC sues an exchange over lending', summary: '', lang: 'en' })).toContain('policy');
    expect(categorize({ title: 'Iran\u2019s rial hits a record low', summary: '', lang: 'en' })).toContain('regional');
    expect(categorize({ title: 'Testnet upgrade ships next month', summary: '', lang: 'en' })).toContain('future');
  });

  it('tags the Persian desks with Persian terms, not English ones', () => {
    /* «بانك مركزي ايران» with Arabic kaf/ya must classify like «بانک مرکزی». */
    const cats = categorize({ title: 'بانك مركزي ايران', summary: '', lang: 'fa' });
    expect(cats).toContain('regional');
    expect(cats).toContain('policy');
    expect(categorize({ title: 'پیش‌بینی بازار در سال آینده', summary: '', lang: 'fa' })).toContain('future');
    expect(categorize({ title: 'همایش بلاکچین تهران', summary: '', lang: 'fa' })).toContain('events');
  });

  it('never drops `all` and never repeats a tag', () => {
    const cats = categorize({ title: 'Bitcoin halving conference', summary: 'bitcoin', desk: 'macro', lang: 'fa' });
    expect(cats[0]).toBe('all');
    expect(new Set(cats).size).toBe(cats.length);
  });
});

describe('normalizeSearch', () => {
  it('folds the ways Persian text is spelled', () => {
    const want = normalizeSearch('بیتکوین');
    expect(normalizeSearch('بیت‌کوین')).toBe(want); /* ZWNJ */
    expect(normalizeSearch('بيتكوين')).toBe(want); /* Arabic yeh + kaf */
  });

  it('lets a space stand in for a ZWNJ in a query, without mangling Latin searches', () => {
    expect(matchesQuery('بیت‌کوین به ۶۰ هزار دلار رسید', 'بیت کوین')).toBe(true);
    expect(matchesQuery('قیمت بیت کوین', 'بیت‌کوین')).toBe(true);
    expect(matchesQuery('Bitcoin is a layer 2 story', 'layer 2')).toBe(true);
    expect(matchesQuery('Bitcoin is a layer 2 story', 'ethereum')).toBe(false);
    expect(matchesQuery('anything at all', '   ')).toBe(true);
  });

  it('folds digits and percent so a query in one form finds the other', () => {
    expect(normalizeSearch('۴۰٪')).toBe(normalizeSearch('40%'));
    expect(normalizeSearch('۱٬۲۰۰')).toBe('1 200');
  });

  it('drops harakat and bidi marks', () => {
    expect(normalizeSearch('بَیت')).toBe('بیت');
    expect(normalizeSearch('بیت\u200fکوین')).toBe('بیتکوین');
  });

  it('is empty for empty input, never the string "null"', () => {
    expect(normalizeSearch(null)).toBe('');
    expect(normalizeSearch(undefined)).toBe('');
    expect(normalizeSearch('   ')).toBe('');
  });
});

describe('sourceName', () => {
  it('turns a desk slug into the outlet name', () => {
    expect(sourceName('bbc-world')).toBe('BBC News');
    expect(sourceName('marketwatch-top')).toBe('MarketWatch');
    expect(sourceName('dw-world')).toBe('DW');
    expect(sourceName('arzdigital')).toBe('ارزدیجیتال');
  });

  it('falls back to the id for an unknown desk and to empty for nothing', () => {
    expect(sourceName('some-new-desk')).toBe('some-new-desk');
    expect(sourceName('')).toBe('');
    expect(sourceName(null)).toBe('');
  });
});

describe('localizeDigits', () => {
  it('uses the reader’s numerals where they are the norm', () => {
    expect(localizeDigits(12, 'fa')).toBe('۱۲');
    expect(localizeDigits(12, 'ar')).toBe('١٢');
    expect(localizeDigits(12, 'ur')).toBe('۱۲');
  });

  it('leaves Latin-digit locales alone', () => {
    expect(localizeDigits(12, 'en')).toBe('12');
    expect(localizeDigits(12, 'de')).toBe('12');
    expect(localizeDigits(12, undefined)).toBe('12');
  });
});
