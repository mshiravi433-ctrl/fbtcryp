import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const REQUEST = 'virtual:fbt-english-boot';
const RESOLVED = '\0fbt-english-boot.js';
const SOURCE = fileURLToPath(new URL('../src/i18n/locales/en.json', import.meta.url));

/** Route-only insurance copy stays with its lazy screen. Canonical locale JSON
 * remains complete; the same disabled-feature projection as other locales runs
 * first, so the store build never regains removed speculative copy.
 */
export function englishBootCopy({ transformLocale } = {}) {
  return {
    name: 'english-boot-copy',
    resolveId(id) { return id === REQUEST ? RESOLVED : null; },
    load(id) {
      if (id !== RESOLVED) return null;
      this.addWatchFile?.(SOURCE);
      const raw = readFileSync(SOURCE, 'utf8');
      const projected = transformLocale?.(raw, SOURCE)?.code || raw;
      const { insurance: _insurance, ...boot } = JSON.parse(projected);
      return `export default ${JSON.stringify(boot)};`;
    }
  };
}
