import { describe, it, expect } from 'vitest';
import { createInstance } from 'i18next';
import boot from 'virtual:fbt-english-boot';
import full from '../../src/i18n/locales/en.json';
import { registerInsuranceEnglish } from '../../src/i18n/insuranceEnglish.js';
import { englishBootCopy } from '../../scripts/english-boot-copy.mjs';

describe('insurance route-only fallback copy', () => {
  it('keeps every other English namespace in boot, without eager insurance copy', () => {
    expect(boot.insurance).toBeUndefined();
    const { insurance: _, ...expected } = full;
    expect(boot).toEqual(expected);
  });
  it('installs the complete English insurance fallback before route rendering', async () => {
    const instance = createInstance();
    await instance.init({ lng: 'tr', fallbackLng: 'en', resources: { en: { translation: boot } } });
    registerInsuranceEnglish(instance);
    expect(instance.getResourceBundle('en', 'translation').insurance).toEqual(full.insurance);
    expect(instance.t('insurance.quote.verificationRetryNote')).toBe(full.insurance.quote.verificationRetryNote);
    expect(instance.t('nav.swap')).toBe(full.nav.swap);
    registerInsuranceEnglish(instance);
    expect(instance.getResourceBundle('en', 'translation').insurance).toEqual(full.insurance);
  });
  it('never changes canonical JSON or any non-boot locale import', () => {
    const plugin = englishBootCopy();
    expect(plugin.resolveId('/src/i18n/locales/en.json')).toBeNull();
    expect(plugin.resolveId('/src/i18n/locales/fa.json')).toBeNull();
    expect(plugin.load('/src/i18n/locales/en.json')).toBeNull();
  });
});

it('applies the existing disabled-feature projection before boot code generation', () => {
  const plugin = englishBootCopy({ transformLocale: (raw) => {
    const data = JSON.parse(raw); delete data.perp; delete data.invest; delete data.predict;
    return { code: JSON.stringify(data) };
  } });
  const source = plugin.load(plugin.resolveId('virtual:fbt-english-boot'));
  const data = JSON.parse(source.slice('export default '.length, -1));
  expect(data.insurance).toBeUndefined(); expect(data.perp).toBeUndefined();
  expect(data.invest).toBeUndefined(); expect(data.predict).toBeUndefined();
  expect(data.nav).toEqual(full.nav);
});
