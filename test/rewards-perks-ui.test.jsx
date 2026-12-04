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
import RewardsEarnPanel from '../src/components/rewards/RewardsEarnPanel';
import DailyWheel from '../src/components/rewards/DailyWheel';
import { PERK_OFFERS } from '../src/components/rewards/perkOffers';
import { DAILY_SEGMENTS, applySpin, resetHub } from '../src/lib/rewards/wheel';

describe('RebateLadder — Shop-style glass perks & popup scratch box', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    localStorage.clear();
    resetHub();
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

  it('renders only the 19 real partner offers (no fake FBT scratch vouchers) and filters by category', () => {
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

    // Fake FBT scratch cards and category tab are completely gone
    expect(screen.queryByRole('tab', { name: /کارت FBT/ })).toBeNull();
    expect(screen.queryByText('Spark Fee Booster')).toBeNull();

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

    const scratchContainer = document.querySelector('.rwd-perk-scratch');
    expect(scratchContainer).toBeTruthy();
    expect(scratchContainer.classList.contains('is-revealed')).toBe(false);

    fireEvent.click(screen.getByText('اسکرچ و نمایش'));
    expect(scratchContainer.classList.contains('is-revealed')).toBe(true);
    expect(screen.getByText('Fbtswap2027')).toBeTruthy();

    expect(screen.getByText('کتگوری')).toBeTruthy();
    expect(screen.getByText('کشور پشتیبانی‌کننده')).toBeTruthy();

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

  it('removes the animal bridge box from RewardsEarnPanel so earn.realTitle is first', () => {
    const { container } = render(
      <MemoryRouter>
        <RewardsEarnPanel />
      </MemoryRouter>
    );

    expect(container.querySelector('.rwd-earn-bridge')).toBeNull();
    const firstSection = container.querySelector('section');
    expect(firstSection?.classList.contains('rwd-earn-real')).toBe(true);
  });

  it('includes real partner link prizes on DailyWheel and opens preview links', () => {
    render(
      <MemoryRouter>
        <DailyWheel />
      </MemoryRouter>
    );

    expect(screen.getByText('جوایز واقعی داخل این گردونه')).toBeTruthy();
    fireEvent.click(screen.getByText('Simbye eSIM'));
    expect(screen.getByText('دریافت جایزه و ورود به لینک')).toBeTruthy();
    fireEvent.click(screen.getByText('دریافت جایزه و ورود به لینک'));
    expect(openUrlMock).toHaveBeenCalledWith('https://simbye.com/?ref=yqqxsede');

    // applySpin on a perk sector returns the real perkOffer
    const simbyeSeg = DAILY_SEGMENTS.find((s) => s.perkId === 'simbye-esim');
    const applied = applySpin({ index: 1, segment: simbyeSeg, bonus: false }, { tierId: 'bronze' });
    expect(applied?.perkOffer?.coupon).toBe('Fbtswap2027');
    expect(applied?.entryAdded).toBe(1);
  });
});
