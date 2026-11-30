import { describe, expect, it } from 'vitest';
import { timeAgo } from '../src/lib/format';

/**
 * SMART MONEY — THE AGE STRING, IN THE READER'S LANGUAGE.
 * ---------------------------------------------------------------------------
 * `timeAgo(ts)` returns the app-wide compact form (`3h`, `2d`, `now`). It is
 * used in forty-odd places, so it must not change: the first case here is the
 * guard for every other screen in the app.
 *
 * The second case is the defect this change removes. Every smart-money screen
 * called `timeAgo(ts)` with no language, so a Persian reader was shown `3h`
 * next to «آخرین اندازه‌گیری» — compact English, not short Persian. Passing a
 * language now returns the fact the way that language says it, with that
 * script's digits, through a cached `Intl.RelativeTimeFormat`.
 */
describe('timeAgo — compact English is unchanged, every other language is localized', () => {
  const threeHoursAgo = Date.now() - 3 * 3600_000;

  it('keeps the app-wide compact form for English and for no language at all', () => {
    expect(timeAgo(threeHoursAgo)).toBe('3h');
    expect(timeAgo(threeHoursAgo, 'en')).toBe('3h');
    expect(timeAgo(Date.now() - 2 * 86400_000)).toBe('2d');
    expect(timeAgo(Date.now() - 5000)).toBe('now');
    expect(timeAgo(Date.now() - 5 * 60_000, 'en')).toBe('5m');
  });

  it('says it in Persian, with Persian digits and the Persian word for ago', () => {
    const fa = timeAgo(threeHoursAgo, 'fa');
    expect(fa).toContain('پیش');
    expect(fa).toContain('ساعت');
    expect(fa).toMatch(/[۰-۹]/);
    expect(fa).not.toMatch(/[0-9]/);
  });

  it('never leaks the compact suffix into another language', () => {
    for (const lang of ['fa', 'ar', 'ur', 'tr', 'ru', 'zh', 'hi', 'id', 'pt', 'es', 'fr']) {
      const out = timeAgo(threeHoursAgo, lang);
      expect(out, `${lang} → ${out}`).not.toMatch(/^\d+[smhd]$/);
      expect(out.length).toBeGreaterThan(2);
    }
  });

  it('falls back to the compact form when the runtime rejects the tag', () => {
    expect(timeAgo(threeHoursAgo, 'not a language')).toBe('3h');
  });

  it('renders an unknown instant as a dash, never as a number', () => {
    for (const bad of [null, undefined, NaN, '', 0, -1, 'not-a-date']) {
      expect(timeAgo(bad), String(bad)).toBe('—');
    }
  });

  it('accepts an ISO string, which is how some feeds date a story', () => {
    expect(timeAgo(new Date(Date.now() - 2 * 86400_000).toISOString())).toBe('2d');
  });
});
