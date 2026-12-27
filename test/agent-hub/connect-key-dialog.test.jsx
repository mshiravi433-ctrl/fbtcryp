// @vitest-environment jsdom
/**
 * External agents — the key popup and the connection it claims.
 *
 * The complaint this feature answers was precise: a directory card opened the
 * vendor's website and stopped. So the assertions here are about behaviour, not
 * decoration:
 *
 *   · every external card has a key/connection entry point;
 *   · a connect attempt is a REAL request to the hub, carrying the pasted key
 *     exactly once, and the success text only appears when the server said ok;
 *   · a rejection is never dressed as success;
 *   · a vendor with no key bridge says so and shows no key field;
 *   · a connected AI seat can be asked a domain question and the answer carries
 *     the provider's own name.
 *
 * `fetch` is stubbed at the transport boundary; the component, the client and
 * the state machine are the real ones.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ConnectKeyDialog from '../../src/components/AgentHub/ConnectKeyDialog.jsx';
import RecommendedAgents from '../../src/components/AgentHub/RecommendedAgents.jsx';


const KEY = 'sk-test-key-abcdef123456';

const providersPayload = (overrides = {}) => ({
  ok: true,
  status: 200,
  capability: { supported: true, sealingConfigured: true, durable: true },
  providers: [
    {
      id: 'openai',
      name: 'OpenAI',
      vendor: 'OpenAI',
      kind: 'ai',
      requiresModel: true,
      docsUrl: 'https://platform.openai.com/docs',
      siteUrl: 'https://openai.com',
      keyUrl: 'https://platform.openai.com/api-keys',
      authLabel: 'authorization: …',
      defaultModel: 'gpt-4o-mini',
      domainUse: { fa: 'پرسش تحلیلی بازار', en: 'Market analysis questions' },
      connected: false,
      status: 'UNCONNECTED',
      ...overrides
    },
    {
      id: 'coingecko',
      name: 'CoinGecko',
      vendor: 'CoinGecko',
      kind: 'data',
      requiresModel: false,
      docsUrl: 'https://docs.coingecko.com',
      siteUrl: 'https://www.coingecko.com',
      keyUrl: 'https://www.coingecko.com/en/developers/dashboard',
      proofLabel: { fa: 'پاسخ زندهٔ CoinGecko', en: 'Live CoinGecko reply' },
      domainUse: { fa: 'قیمت', en: 'Prices' },
      connected: false,
      status: 'UNCONNECTED'
    }
  ]
});

function stubFetch({ list = providersPayload(), connect = null, ask = null } = {}) {
  const calls = [];
  global.fetch = vi.fn(async (url, init = {}) => {
    const target = String(url);
    calls.push({ url: target, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    let payload;
    if (target.endsWith('/provider-keys')) payload = list;
    else if (target.includes('/connect')) {
      payload =
        connect ||
        {
          ok: true,
          status: 200,
          provider: { ...providersPayload().providers[0], connected: true, status: 'ACTIVE', hint: '••••3456', model: 'gpt-4o-mini-2024-07-18' },
          verified: { latencyMs: 412, modelCount: 51, proof: null }
        };
    } else if (target.includes('/ask')) {
      payload = ask || { ok: true, status: 200, answer: 'بازار لانگ شلوغ است.', model: 'gpt-4o-mini', attribution: 'OpenAI · gpt-4o-mini', latencyMs: 880, asksRemaining: 19 };
    } else payload = { ok: false, status: 404, code: 'NOT_FOUND' };
    const status = payload.status || 200;
    return {
      ok: status < 400,
      status,
      async text() {
        return JSON.stringify(payload);
      }
    };
  });
  return calls;
}

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const DIRECTORY = [
  { id: 'openai', name: 'OpenAI', vendor: 'OpenAI', mark: 'AI', kind: 'ai', category: 'ai', requiresModel: true, siteUrl: 'https://openai.com', docsUrl: 'https://platform.openai.com/docs', keyUrl: 'https://platform.openai.com/api-keys', pricingUrl: 'https://openai.com/api/pricing/', authLabel: 'authorization: …', domainUse: { fa: 'پرسش تحلیلی بازار', en: 'Market analysis' } },
  { id: 'coingecko', name: 'CoinGecko', vendor: 'CoinGecko', mark: 'CG', kind: 'data', category: 'data', requiresModel: false, siteUrl: 'https://www.coingecko.com', docsUrl: 'https://docs.coingecko.com', keyUrl: 'https://www.coingecko.com/en/developers/dashboard', pricingUrl: 'https://www.coingecko.com/en/api/pricing', authLabel: 'x-cg-pro-api-key: …', domainUse: { fa: 'قیمت', en: 'Prices' } },
  { id: '1inch', name: '1inch', vendor: '1inch Network', mark: '1IN', kind: 'data', category: 'swap', requiresModel: false, siteUrl: 'https://1inch.io', docsUrl: 'https://portal.1inch.dev/documentation', keyUrl: 'https://portal.1inch.dev/dashboard', pricingUrl: 'https://business.1inch.dev', authLabel: 'authorization: …', domainUse: { fa: 'مسیریابی سواپ', en: 'Swap routing' } }
];

describe('the connectable directory', () => {
  it('renders one card per connectable provider, each with exactly one action and no outbound link', () => {
    stubFetch();
    const onOpenKey = vi.fn();
    render(<RecommendedAgents fa onOpenKey={onOpenKey} connectable={DIRECTORY} nativeAgents={[]} />);

    for (const provider of DIRECTORY) {
      const card = screen.getByTestId(`agent-hub-recommendation-${provider.id}`);
      expect(card).toBeTruthy();
      /* One action, and it is the connection check. */
      const buttons = card.querySelectorAll('button');
      expect(buttons).toHaveLength(1);
      expect(buttons[0].getAttribute('data-testid')).toBe(`agent-hub-recommendation-key-${provider.id}`);
      /* Website, docs and pricing are NOT on the page; they live in the popup. */
      expect(card.querySelectorAll('a')).toHaveLength(0);
    }

    fireEvent.click(screen.getByTestId('agent-hub-recommendation-key-1inch'));
    expect(onOpenKey).toHaveBeenCalledTimes(1);
    expect(onOpenKey.mock.calls[0][0].id).toBe('1inch');
  });

  it('never invents a card for a provider the server did not list', () => {
    stubFetch();
    render(<RecommendedAgents fa connectable={[]} nativeAgents={[]} />);
    /* With nothing connectable, the section says so and the old editorial
       cards (chatgpt, n8n, zapier…) do not exist at all. */
    return screen.findByTestId('agent-hub-connectable-empty').then(() => {
      expect(screen.queryByTestId('agent-hub-recommendation-chatgpt')).toBeNull();
      expect(screen.queryByTestId('agent-hub-recommendation-n8n')).toBeNull();
      expect(screen.queryByTestId('agent-hub-recommendation-list')).toBeNull();
    });
  });
});

describe('connect a third-party key', () => {
  it('posts the pasted key once, then reports the verified seat', async () => {
    const calls = stubFetch();
    const onChanged = vi.fn();
    render(<ConnectKeyDialog fa target={{ id: 'chatgpt', name: 'ChatGPT', vendor: 'OpenAI', mark: 'AI', bridgeId: 'openai' }} onChanged={onChanged} />);

    const input = await screen.findByTestId('agent-hub-key-input');
    fireEvent.change(input, { target: { value: KEY } });
    const button = screen.getByTestId('agent-hub-key-connect');
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);

    await waitFor(() => expect(screen.getByTestId('agent-hub-key-verified')).toBeTruthy());
    const posted = calls.filter((call) => call.url.includes('/connect'));
    expect(posted).toHaveLength(1);
    expect(posted[0].url).toContain('/ai/agent-hub/provider-keys/openai/connect');
    expect(posted[0].body).toEqual({ secret: KEY });
    expect(input.value).toBe('', 'the pasted key is cleared from the field after a successful connect');
    expect(screen.getByTestId('agent-hub-key-verified').textContent).toContain('412ms');
    expect(onChanged).toHaveBeenCalled();
  });

  it('never dresses a rejected key as success', async () => {
    stubFetch({
      connect: { ok: false, status: 502, code: 'PROVIDER_REJECTED_KEY', detail: 'invalid api key provided' }
    });
    render(<ConnectKeyDialog fa target={{ id: 'chatgpt', name: 'ChatGPT', vendor: 'OpenAI', bridgeId: 'openai' }} />);
    fireEvent.change(await screen.findByTestId('agent-hub-key-input'), { target: { value: KEY } });
    fireEvent.click(screen.getByTestId('agent-hub-key-connect'));
    const error = await screen.findByTestId('agent-hub-key-error');
    expect(error.textContent).toContain('PROVIDER_REJECTED_KEY');
    expect(screen.queryByTestId('agent-hub-key-verified')).toBeNull();
    expect(screen.getByTestId('agent-hub-key-status').textContent).toContain('کلید ذخیره نشده');
  });

  it('does not offer a key field when the server cannot seal one', async () => {
    stubFetch({
      list: {
        ok: true,
        status: 200,
        providers: providersPayload().providers,
        capability: { supported: true, sealingConfigured: false, durable: true }
      }
    });
    render(<ConnectKeyDialog fa target={{ id: 'chatgpt', name: 'ChatGPT', vendor: 'OpenAI', bridgeId: 'openai' }} />);
    expect(await screen.findByTestId('agent-hub-key-not-configured')).toBeTruthy();
    expect(screen.queryByTestId('agent-hub-key-input')).toBeNull();
  });

  it('does not ask for a key on a vendor with no bridge, and says why', async () => {
    stubFetch();
    render(
      <ConnectKeyDialog
        fa
        target={{ id: '1inch', name: '1inch', vendor: '1inch Network', productUrl: 'https://1inch.io', docsUrl: 'https://docs.1inch.io', bridgeId: null }}
      />
    );
    expect(await screen.findByTestId('agent-hub-key-no-bridge')).toBeTruthy();
    expect(screen.queryByTestId('agent-hub-key-input')).toBeNull();
    expect(screen.queryByTestId('agent-hub-key-connect')).toBeNull();
  });
});

describe('ask through the connected seat', () => {
  it('shows the answer with its provider attribution', async () => {
    const calls = stubFetch({
      list: providersPayload({
        connected: true,
        status: 'ACTIVE',
        hint: '••••3456',
        model: 'gpt-4o-mini-2024-07-18'
      })
    });
    render(<ConnectKeyDialog fa target={{ id: 'chatgpt', name: 'ChatGPT', vendor: 'OpenAI', bridgeId: 'openai' }} />);

    const box = await screen.findByTestId('agent-hub-key-question');
    fireEvent.change(box, { target: { value: 'ریسک لانگ ETH؟' } });
    fireEvent.click(screen.getByTestId('agent-hub-key-ask'));

    const answer = await screen.findByTestId('agent-hub-key-answer');
    expect(answer.textContent).toContain('OpenAI · gpt-4o-mini');
    const posted = calls.filter((call) => call.url.includes('/ask'));
    expect(posted).toHaveLength(1);
    expect(posted[0].body).toEqual({ question: 'ریسک لانگ ETH؟', context: '' });
  });

  it('does not offer a text question on a data-only seat', async () => {
    stubFetch({ list: providersPayload() });
    stubFetch({
      list: {
        ok: true,
        status: 200,
        capability: { sealingConfigured: true, durable: true },
        providers: [
          { ...providersPayload().providers[1], connected: true, status: 'ACTIVE', hint: '••••1234', proof: '(V3) To the Moon!' }
        ]
      }
    });
    render(<ConnectKeyDialog fa target={{ id: 'coingecko', name: 'CoinGecko', vendor: 'CoinGecko', bridgeId: 'coingecko' }} />);
    await waitFor(() => expect(screen.getByTestId('agent-hub-key-status').textContent).toContain('متصل'));
    expect(screen.queryByTestId('agent-hub-key-question')).toBeNull();
    /* The live value the vendor returned is the proof the key works. */
    expect(screen.getByTestId('agent-hub-key-dialog-coingecko').textContent).toContain('(V3) To the Moon!');
  });
});

describe('visible, fail-closed connection lifecycle', () => {
  it('portals outside a transformed/scrolled AI pane and restores keyboard focus', async () => {
    stubFetch();
    const close = vi.fn();
    const trigger = document.createElement('button'); document.body.append(trigger); trigger.focus();
    const { unmount } = render(<div style={{ transform: 'translateZ(0)', overflow: 'hidden' }}><ConnectKeyDialog target={{ bridgeId: 'openai', name: 'OpenAI' }} onClose={close} /></div>);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.parentElement.parentElement).toBe(document.body);
    expect(document.body.style.overflow).toBe('hidden');
    const buttons = dialog.querySelectorAll('button, a[href], input, textarea');
    const last = buttons[buttons.length - 1]; last.focus();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(document.activeElement).toBe(buttons[0]);
    fireEvent.keyDown(window, { key: 'Escape' }); expect(close).toHaveBeenCalledOnce();
    unmount(); expect(document.activeElement).toBe(trigger); trigger.remove();
    expect(document.body.style.overflow).not.toBe('hidden');
  });
  it('opens a real replacement form rather than leaving an unchanged connected view', async () => {
    const calls = stubFetch({ list: providersPayload({ connected: true, status: 'ACTIVE' }) });
    render(<ConnectKeyDialog target={{ bridgeId: 'openai', name: 'OpenAI' }} />);
    fireEvent.click(await screen.findByTestId('agent-hub-key-replace'));
    const input = screen.getByTestId('agent-hub-key-input'); fireEvent.change(input, { target: { value: KEY } });
    fireEvent.keyDown(input, { key: 'Enter' }); fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByTestId('agent-hub-key-verified');
    expect(calls.filter(c => c.url.includes('/connect'))).toHaveLength(1);
    expect(screen.queryByTestId('agent-hub-key-input')).toBeNull();
  });
  it('never requests a secret before storage capability is read, or after a failed status read', async () => {
    let finish;
    global.fetch = vi.fn(() => new Promise(resolve => { finish = resolve; }));
    render(<ConnectKeyDialog target={{ bridgeId: 'openai', name: 'OpenAI' }} />);
    expect(screen.queryByTestId('agent-hub-key-input')).toBeNull();
    finish({ ok: false, status: 503, text: async () => JSON.stringify({ ok: false, code: 'CREDENTIAL_STORE_UNAVAILABLE' }) });
    await screen.findByTestId('agent-hub-key-list-error');
    expect(screen.queryByTestId('agent-hub-key-input')).toBeNull();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });
  it('keeps questions attributed and cooperates only after an explicit handoff', async () => {
    const calls = stubFetch({ list: providersPayload({ connected: true, status: 'ACTIVE' }) }), collaborate = vi.fn();
    render(<ConnectKeyDialog target={{ bridgeId: 'openai', name: 'OpenAI' }} onCollaborate={collaborate} />);
    fireEvent.change(await screen.findByTestId('agent-hub-key-question'), { target: { value: 'Review ETH risk' } });
    fireEvent.change(screen.getByTestId('agent-hub-key-context'), { target: { value: 'My chosen context' } });
    fireEvent.click(screen.getByTestId('agent-hub-key-ask'));
    await screen.findByTestId('agent-hub-key-answer'); expect(collaborate).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId('agent-hub-key-question'), { target: { value: 'Different unsent draft' } });
    fireEvent.click(screen.getByTestId('agent-hub-key-collaborate'));
    expect(collaborate.mock.calls[0][0].question).toBe('Review ETH risk');
    expect(calls.filter(c => c.url.includes('/ask'))[0].body).toEqual({ question: 'Review ETH risk', context: 'My chosen context' });
    expect(calls.filter(c => c.method !== 'GET')).toHaveLength(1);
    expect(JSON.stringify(localStorage)).not.toContain(KEY);
  });
  it('renders provider logos as local images, not remote tracking pixels', () => {
    stubFetch();
    const xai = { id: 'xai', name: 'Grok', vendor: 'xAI', kind: 'ai', category: 'ai' };
    render(<RecommendedAgents connectable={[xai]} onOpenKey={() => {}} />);
    const img = screen.getByAltText('Grok logo');
    expect(img.getAttribute('src')).toBe('/agent-providers/xai.svg');
  });
});

describe('credential transport failures', () => {
  it('does not echo malformed HTML or fetch exception arguments containing the key', async () => {
    const { connectProviderKey } = await import('../../src/lib/intent-ai/agentHub/client.js');
    global.fetch = vi.fn(async () => ({ ok: true, status: 200, text: async () => `<html>${KEY}</html>` }));
    expect(await connectProviderKey('openai', KEY)).toEqual({ ok: false, status: 200, code: 'INVALID_RESPONSE' });
    global.fetch = vi.fn(async () => { throw new Error(`failed with body ${KEY}`); });
    const failure = await connectProviderKey('openai', KEY);
    expect(failure.ok).toBe(false); expect(JSON.stringify(failure)).not.toContain(KEY);
  });
  it('has a real deadline even when the native fetch or body ignores AbortSignal', async () => {
    const { listProviderKeys } = await import('../../src/lib/intent-ai/agentHub/client.js');
    vi.useFakeTimers();
    try {
      for (const fetchImpl of [() => new Promise(() => {}), async () => ({ ok: true, status: 200, text: () => new Promise(() => {}) })]) {
        global.fetch = vi.fn(fetchImpl);
        const pending = listProviderKeys();
        await vi.advanceTimersByTimeAsync(15001);
        expect((await pending).code).toBe('TIMEOUT'); expect(global.fetch).toHaveBeenCalledOnce();
      }
    } finally { vi.useRealTimers(); }
  });
});
