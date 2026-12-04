// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const openUrlMock = vi.fn();
vi.mock('../src/lib/browser', () => ({
  openUrl: (...args) => openUrlMock(...args),
  isSafeUrl: () => true,
  preloadBrowserPlugin: vi.fn()
}));

vi.mock('../src/lib/share', () => ({
  copyText: vi.fn(async () => true)
}));

vi.mock('../src/context/TelegramContext', () => ({
  useTelegram: () => ({ haptic: vi.fn(), isTg: false })
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, opts) => opts?.defaultValue || key,
    i18n: { language: 'fa' }
  })
}));

import RebateLadder from '../src/components/rewards/RebateLadder';
import { PERK_OFFERS } from '../src/components/rewards/perkOffers';

describe('RebateLadder — Shop-style glass perks & popup scratch box', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    localStorage.clear();
    openUrlMock.mockReset();
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      globalCompositeOperation: 'source-over',
      clearRect: vi.fn(),
      createLinearGradient: () => ({ addColorStop: vi.fn() }),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fillText: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: '',
      textBaseline: ''
    }));
  });

  it('renders all 19 curated partner offers and filters by category', () => {
    render(
      <MemoryRouter>
        <RebateLadder points={1500} />
      </MemoryRouter>
    );

    expect(PERK_OFFERS).toHaveLength(19);
    const titles = Array.from(document.querySelectorAll('.rwd-perk-title')).map((n) => n.textContent);
    for (const offer of PERK_OFFERS) {
      expect(titles).toContain(offer.name);
    }

    fireEvent.click(screen.getByRole('tab', { name: /هوش مصنوعی/ }));
    expect(screen.getByText('1xAI ایران')).toBeTruthy();
    expect(screen.getByText('AI Agents')).toBeTruthy();
    expect(screen.getByText('Sider AI')).toBeTruthy();
    expect(screen.queryByText('Lush Beauty')).toBeNull();
  });

  it('opens popup with top scratch coupon box, region, description and direct link', () => {
    render(
      <MemoryRouter>
        <RebateLadder points={1500} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByText('Simbye eSIM').closest('button'));

    // Top scratch box is visible before reveal
    const scratchContainer = document.querySelector('.rwd-perk-scratch');
    expect(scratchContainer).toBeTruthy();
    expect(scratchContainer.classList.contains('is-revealed')).toBe(false);

    // Reveal the scratch foil -> coupon code Fbtswap2027 appears
    fireEvent.click(screen.getByText('اسکرچ و نمایش'));
    expect(scratchContainer.classList.contains('is-revealed')).toBe(true);
    expect(screen.getByText('Fbtswap2027')).toBeTruthy();

    // Category & supported country metadata visible
    expect(screen.getByText('کتگوری')).toBeTruthy();
    expect(screen.getByText('کشور پشتیبانی‌کننده')).toBeTruthy();

    // Direct partner link opens via openUrl
    fireEvent.click(screen.getByText('باز کردن لینک تخفیف و خرید'));
    expect(openUrlMock).toHaveBeenCalledWith('https://simbye.com/?ref=yqqxsede');
  });

  it('opens Tango Gift Cards popup with auto-applied partner link and US region', () => {
    render(
      <MemoryRouter>
        <RebateLadder points={500} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByText('Tango Gift Cards').closest('button'));
    fireEvent.click(screen.getByText('اسکرچ و نمایش'));
    expect(screen.getByText('تخفیف خودکار روی لینک فعال شد')).toBeTruthy();

    fireEvent.click(screen.getByText('باز کردن لینک تخفیف و خرید'));
    expect(openUrlMock).toHaveBeenCalledWith(
      'https://tango.blackhawknetwork.com/catalog?country=US&giftType=gift-cards&utm_source=chatgpt.com'
    );
  });
});
