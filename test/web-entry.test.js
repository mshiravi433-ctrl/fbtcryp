import { describe, expect, it, vi } from 'vitest';
import { usesAppWelcome, isOnboardedFromStorage, seoEntryHandoff, seoEntryRedirect } from '../src/lib/webEntry';

describe('first-run platform policy', () => {
  it.each([
    [false, false, false], [true, false, true], [false, true, true], [true, true, true]
  ])('native=%s standalone=%s → full app welcome=%s', (native, standalone, expected) => {
    expect(usesAppWelcome({ native, standalone })).toBe(expected);
  });
  it.each([
    'https://fbtswap.ir/', 'https://www.fbtswap.ir/', 'https://fbt.style.dev/',
    'http://localhost:5173/', 'https://fbtswap.ir/?app=1', 'https://fbtswap.ir/?welcome=1',
    'https://fbtswap.ir/#/swap', 'https://fbtswap.ir/#/pay/code',
    'https://fbtswap.ir/#/learn?tab=docs'
  ])('keeps the browser on its own app/destination: %s', href => {
    const location = { href, replace: vi.fn() };
    expect(seoEntryRedirect({ href })).toBeNull();
    expect(seoEntryHandoff({ location })).toBe(false);
    expect(location.replace).not.toHaveBeenCalled();
  });
  it('does not infer app mode from a mobile browser or URL query', () => {
    expect(usesAppWelcome()).toBe(false);
    expect(usesAppWelcome({ native: false, standalone: false, href: '?app=1' })).toBe(false);
  });
});
describe('persisted onboarding state', () => {
  const storage = value => ({ getItem: () => value });
  it('reads only the explicit onboarding flag', () => {
    expect(isOnboardedFromStorage(storage(JSON.stringify({ version: 3, state: { onboarded: true } })))).toBe(true);
    expect(isOnboardedFromStorage(storage(JSON.stringify({ state: { onboarded: false, guideReadAt: 1 } })))).toBe(false);
  });
  it('survives corrupt or inaccessible browser storage', () => {
    expect(isOnboardedFromStorage(storage('{oops'))).toBe(false);
    expect(isOnboardedFromStorage({ getItem: () => { throw Error('private'); } })).toBe(false);
    expect(isOnboardedFromStorage()).toBe(false);
  });
});
