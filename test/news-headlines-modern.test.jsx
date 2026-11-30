// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import en from '../src/i18n/locales/en.json';
import News from '../src/pages/News';

const mocks = vi.hoisted(() => ({ getNews: vi.fn(), playRadio: vi.fn() }));
const t = (key, values = {}) => {
  const text = key.split('.').reduce((row, part) => row?.[part], en) ?? values.defaultValue ?? key;
  return String(text).replace(/\{\{(\w+)\}\}/g, (_, name) => values[name] ?? '');
};

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t, i18n: { language: 'en' } }) }));
vi.mock('../src/hooks/useMarket', () => ({ useMarkets: () => ({ data: [], loading: false, updatedAt: Date.now() }) }));
vi.mock('../src/context/TelegramContext', () => ({ useTelegram: () => ({ haptic: vi.fn(), tg: null }) }));
vi.mock('../src/lib/news', () => ({ getNews: mocks.getNews }));
vi.mock('../src/lib/fbtRadioEngine', () => ({ play: mocks.playRadio }));
vi.mock('../src/lib/refresh', () => ({ onSoftRefresh: () => () => {} }));
vi.mock('../src/lib/notify', () => ({
  getNotifySettings: () => ({ news: false }),
  requestNotificationPermission: vi.fn(async () => 'granted'),
  registerPushAnywhere: vi.fn(async () => {}),
  setNotifySettings: vi.fn()
}));
vi.mock('../src/components/AdBanner', () => ({ default: () => null }));
vi.mock('../src/components/RadioPanel', () => ({ default: () => null }));
vi.mock('../src/components/FbtRadioBox', () => ({ default: () => null }));
vi.mock('../src/components/CommunityPanel', () => ({ default: () => null }));
vi.mock('../src/components/MarketInsightsPanel', () => ({ default: () => null }));
vi.mock('../src/components/WhaleTrackingPanel', () => ({ default: () => null }));
vi.mock('../src/components/CalmPanel', () => ({ default: () => <div data-testid="calm-tab-stub" /> }));
vi.mock('../src/components/SegIndicator', () => ({ default: () => <span className="seg-indicator" /> }));
vi.mock('../src/components/AnimatedIcon', () => ({
  AnimatedBell: () => <svg aria-hidden="true" />,
  AnimatedSearch: () => <svg aria-hidden="true" />,
  useStill: () => true
}));

const feed = {
  at: Date.now(),
  generated: false,
  items: [
    { id: 'one', title: 'Bitcoin liquidity reaches a new milestone', summary: 'A market summary', source: 'Desk One', lang: 'en', at: Date.now(), url: 'https://example.org/one', cats: ['events'] },
    { id: 'two', title: 'Ethereum developers ship an upgrade', summary: 'A protocol summary', source: 'Desk Two', lang: 'en', at: Date.now(), url: 'https://example.org/two', cats: ['future'] }
  ]
};

beforeEach(() => {
  mocks.getNews.mockReset();
  mocks.getNews.mockResolvedValue(feed);
  window.open = vi.fn();
});
afterEach(cleanup);

describe('modern News headline desk', () => {
  it('keeps navigation, search recovery, refresh and external reading operational', async () => {
    render(<MemoryRouter initialEntries={['/news']}><News /></MemoryRouter>);
    expect(await screen.findByText(feed.items[0].title)).toBeTruthy();
    expect(screen.getByText(en.news.topStory)).toBeTruthy();
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    expect(document.querySelectorAll('.news-tab-icon svg')).toHaveLength(4);

    const search = screen.getByRole('searchbox', { name: en.news.search });
    fireEvent.change(search, { target: { value: 'not-present' } });
    fireEvent.click(screen.getByRole('button', { name: en.news.clearFilters }));
    expect(await screen.findByText(feed.items[0].title)).toBeTruthy();
    expect(search.value).toBe('');

    fireEvent.click(screen.getByRole('button', { name: en.news.refresh }));
    await waitFor(() => expect(mocks.getNews).toHaveBeenLastCalledWith(expect.objectContaining({ force: true })));

    const article = screen.getByText(feed.items[0].title).closest('article');
    fireEvent.keyDown(article, { key: 'Enter' });
    expect(window.open).toHaveBeenCalledWith(feed.items[0].url, '_blank', 'noopener,noreferrer');

    const calmTab = screen.getByRole('tab', { name: en.news.tab.calm });
    fireEvent.click(calmTab);
    expect(await screen.findByTestId('calm-tab-stub')).toBeTruthy();
    expect(calmTab.getAttribute('aria-selected')).toBe('true');
  });
});

/**
 * ─── THIN LIST, UNDATED ITEM ────────────────────────────────────────────────
 * Two disclosures the page gained when the sweep became bounded and honest:
 *
 *   • the server reports how many of the 21 desks answered in this sweep, and
 *     the page prints it when the set is short. Four dead desks and a quiet
 *     news day must not look the same on screen — the whale board was fixed for
 *     exactly this reason.
 *   • a feed that publishes no date produces `at: null`. The card shows the
 *     source and NO clock; `timeAgo(null)` would either throw or print a
 *     20000-day-old timestamp depending on the helper, and both are worse than
 *     silence.
 */
describe('news coverage disclosure and undated items', () => {
  const undatedFeed = {
    at: Date.now(),
    generated: false,
    items: [
      { id: 'dated', title: 'A dated headline', summary: 's', source: 'Desk One', lang: 'en', at: Date.now() - 120_000, url: 'https://example.org/d', cats: ['events'] },
      { id: 'undated', title: 'A headline with no date', summary: 's', source: 'DW', lang: 'en', at: null, undated: true, url: 'https://example.org/u', cats: ['events'] }
    ],
    coverage: { feeds: 21, answered: 18, failed: [{ id: 'theblock', detail: 'HTTP 503' }], truncated: 0, undated: 1 }
  };

  it('says how many desks answered when the sweep was short', async () => {
    mocks.getNews.mockResolvedValue(undatedFeed);
    render(<MemoryRouter initialEntries={['/news']}><News /></MemoryRouter>);
    const note = await screen.findByTestId('news-coverage');
    expect(note.textContent).toContain('18');
    expect(note.textContent).toContain('21');
    expect(note.getAttribute('role')).toBe('status');
  });

  it('stays silent when every desk answered', async () => {
    mocks.getNews.mockResolvedValue({ ...undatedFeed, coverage: { ...undatedFeed.coverage, answered: 21, failed: [] } });
    render(<MemoryRouter initialEntries={['/news']}><News /></MemoryRouter>);
    expect(await screen.findByText('A dated headline')).toBeTruthy();
    expect(screen.queryByTestId('news-coverage')).toBeNull();
  });

  it('draws no clock for an item whose feed gave no date', async () => {
    mocks.getNews.mockResolvedValue(undatedFeed);
    render(<MemoryRouter initialEntries={['/news']}><News /></MemoryRouter>);
    const card = (await screen.findByText('A headline with no date')).closest('article');
    expect(card.querySelector('time')).toBeNull();
    const datedCard = screen.getByText('A dated headline').closest('article');
    expect(datedCard.querySelector('time')).not.toBeNull();
  });
});

/**
 * ─── THE WORLD TAB, DESK NAMES, LOCALIZED AGE, THUMBNAILS ───────────────────
 * Four things that were invisible or wrong on the read tab:
 *
 *   • seven of sixteen desks are world/business wires, `class: 'macro'`, and the
 *     chip row had no tab that could show them — the whole layer sat inside
 *     «همه» and the filter had no way to ask for it;
 *   • the card printed the desk ID (`bbc-world`, `marketwatch-top`) where a
 *     reader expects the outlet's name;
 *   • the clock said `3h` on a Persian card, because the app-wide `timeAgo`
 *     returns Latin digits and one-letter units;
 *   • seven desks ship images and the card had no slot for them.
 */
describe('world tab, desk names, localized age and thumbnails', () => {
  const worldFeed = {
    at: Date.now(),
    generated: false,
    items: [
      {
        id: 'w',
        title: 'Switzerland votes to ease arms export rules',
        summary: 'A world desk story',
        source: 'bbc-world',
        lang: 'en',
        at: Date.now() - 3 * 3600_000,
        url: 'https://example.org/w',
        cats: ['all', 'world', 'policy'],
        image: 'https://cdn.example.org/arms.jpg'
      },
      {
        id: 'c',
        title: 'Bitcoin holds above support',
        summary: 'A coin desk story',
        source: 'theblock',
        lang: 'en',
        at: Date.now() - 5 * 60_000,
        url: 'https://example.org/c',
        cats: ['all']
      }
    ]
  };

  it('has a world chip and filters on the server tags, not on words in the headline', async () => {
    mocks.getNews.mockResolvedValue(worldFeed);
    render(<MemoryRouter initialEntries={['/news']}><News /></MemoryRouter>);

    const chip = await screen.findByRole('button', { name: en.news.cat.world });
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(chip);

    expect(await screen.findByText('Switzerland votes to ease arms export rules')).toBeTruthy();
    expect(screen.queryByText('Bitcoin holds above support')).toBeNull();
    expect(chip.getAttribute('aria-pressed')).toBe('true');
  });

  it('names the outlet instead of printing our desk id', async () => {
    mocks.getNews.mockResolvedValue(worldFeed);
    render(<MemoryRouter initialEntries={['/news']}><News /></MemoryRouter>);
    expect(await screen.findByText('BBC News')).toBeTruthy();
    expect(screen.getByText('The Block')).toBeTruthy();
    expect(screen.queryByText('bbc-world')).toBeNull();
    expect(screen.queryByText('theblock')).toBeNull();
  });

  it('writes the age in words and gives the machine a real date', async () => {
    mocks.getNews.mockResolvedValue(worldFeed);
    render(<MemoryRouter initialEntries={['/news']}><News /></MemoryRouter>);
    const card = (await screen.findByText('Switzerland votes to ease arms export rules')).closest('article');
    const time = card.querySelector('time');
    expect(time.textContent).toBe('3 h ago');
    expect(new Date(time.getAttribute('datetime')).getTime()).toBe(worldFeed.items[0].at);
  });

  it('shows a thumbnail only for the desk that published one', async () => {
    mocks.getNews.mockResolvedValue(worldFeed);
    render(<MemoryRouter initialEntries={['/news']}><News /></MemoryRouter>);
    const withImage = (await screen.findByText('Switzerland votes to ease arms export rules')).closest('article');
    const without = screen.getByText('Bitcoin holds above support').closest('article');
    expect(withImage.querySelector('.news-story-media img')?.getAttribute('src')).toBe('https://cdn.example.org/arms.jpg');
    expect(without.querySelector('.news-story-media')).toBeNull();
  });
});
