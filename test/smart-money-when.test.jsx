// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import SmWhen from '../src/components/smart-money/SmWhen';

/**
 * SMWHEN — the element, not a text node.
 *
 * The smart-money screens printed the age as a bare string. A string cannot
 * carry the instant, so nothing downstream could tell «۳ ساعت پیش» from a
 * label — and a missing timestamp printed `NaNd`, because `Number(null)` is 0
 * and `Number(undefined)` is NaN.
 */
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { language: 'fa' }, t: (k) => k })
}));

const at = Date.now() - 3 * 3600_000;

describe('SmWhen', () => {
  it('renders a <time> with the machine-readable instant and a Persian age', () => {
    const { container } = render(<SmWhen at={at} className="smx-alert-ago" />);
    const el = container.querySelector('time');
    expect(el).toBeTruthy();
    expect(el.getAttribute('datetime')).toBe(new Date(at).toISOString());
    expect(el.textContent).toContain('ساعت');
    expect(el.textContent).toMatch(/[۰-۹]/);
    expect(el.getAttribute('title')).toBeTruthy();
  });

  it('renders a dash for an instant it does not have', () => {
    const { container } = render(<SmWhen at={undefined} />);
    expect(container.querySelector('time')).toBeNull();
    expect(container.textContent).toBe('—');
  });

  it('supports an inline prefix so a template can keep its separator', () => {
    const { container } = render(<SmWhen at={at} prefix=" · " />);
    expect(container.querySelector('time').textContent.startsWith(' · ')).toBe(true);
  });
});
