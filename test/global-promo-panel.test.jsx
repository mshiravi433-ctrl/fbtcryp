// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import GlobalPromoPanel from '../src/components/ai/worldState/GlobalPromoPanel.jsx';

const L = (fa, en) => fa || en;

afterEach(cleanup);

describe('Global-only closing promo', () => {
  it('uses first-party, global-specific copy and returns readers to the market', () => {
    render(<MemoryRouter><GlobalPromoPanel L={L} isPersian /></MemoryRouter>);
    expect(screen.getByTestId('global-promo-panel')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'از تصویر کلان، به نبض بازار برس' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'بازگشت به بازار' }).getAttribute('href')).toBe('/');
    expect(screen.getByTestId('global-promo-panel').textContent).toContain('بدون تبلیغ شخص ثالث');
  });
});
