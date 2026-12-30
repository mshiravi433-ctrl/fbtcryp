import { insurance } from './locales/en.json';

/** Called when the lazy Insurance shell loads, before its children render.
 * This supplies fallback English for every language, including partial ones.
 */
export function registerInsuranceEnglish(instance) {
  instance.addResourceBundle('en', 'translation', { insurance }, true, true);
}
