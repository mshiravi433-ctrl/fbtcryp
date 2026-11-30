/**
 * FIRST PAINT MUST NOT CARRY THE ENV OBJECT
 * ---------------------------------------------------------------------------
 * Vite replaces `import.meta.env.VITE_FOO` with the literal value — but only
 * when the key is written literally. `import.meta.env?.[name]`, or handing
 * `import.meta.env` itself to a function, defeats that, and Rollup inlines the
 * ENTIRE env object into the chunk that contains it: every `VITE_*` value the
 * build carries, read or not.
 *
 * Measured on 2026-11-29 with eight throwaway `VITE_PROBE*` variables of ~180
 * bytes each: 1 440 bytes of env grew first paint by 4 570 bytes, because the
 * eager entry chunk held THREE copies (one per module reading env by computed
 * key). On Vercel the same three copies carry the project's real env — payout
 * tables, RPC hosts, project ids — and the first-paint ratchet failed there at
 * 1860.99 KB against its 1860 KB ceiling while the sandbox build passed at
 * 1848.13 KB.
 *
 * The fix is `src/lib/buildEnv.js`: one literal-key snapshot, one copy, and
 * nothing unused. This file keeps it that way. It checks the modules that are
 * in the EAGER graph today; a lazy page that inlines env only wastes bytes in
 * its own chunk, which is a different (smaller) problem and not asserted here.
 */
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

/* Comments mention the hazard by name, so they must not be graded as code. */
const codeLines = (src) =>
  src
    .split('\n')
    .map((line, i) => ({ line, no: i + 1 }))
    .filter(({ line }) => {
      const t = line.trim();
      return !(t.startsWith('*') || t.startsWith('//') || t.startsWith('/*'));
    });

/** Modules measured inside the eager (first-paint) chunk on 2026-11-29. */
const EAGER = [
  'src/lib/features.js',
  'src/lib/chains.js',
  'src/lib/payout.js',
  'src/lib/vault.js',
  'src/lib/hardware.js',
  'src/lib/rampDirectory.js',
  'src/lib/shopLinks.js',
  'src/lib/thorchain.js',
  'src/lib/venueReferral.js',
  'src/lib/defi/splitRouter.js',
  'src/lib/rewards/season.js',
  'src/lib/loopFeatureFlags.js',
  'src/lib/telegramBot.js'
];

/* A computed read: `import.meta.env?.[key]` or `import.meta.env[key]`. */
const COMPUTED = /import\.meta\.env\s*\??\.?\s*\[/;
/* The bare object: `import.meta.env` not followed by `.KEY` / `?.KEY`. */
const BARE = /import\.meta\.env(?!\s*\??\.\s*[A-Z])/;

for (const rel of EAGER) {
  test(`${rel}: no computed env read (the whole object would be inlined)`, () => {
    const hit = codeLines(read(rel)).find(({ line }) => COMPUTED.test(line));
    assert.equal(hit, undefined, hit ? `${rel}:${hit.no} reads env by a computed key` : '');
  });

  test(`${rel}: never hands the env object itself to any reader`, () => {
    const hit = codeLines(read(rel)).find(({ line }) => line.includes('import.meta.env') && BARE.test(line));
    assert.equal(hit, undefined, hit ? `${rel}:${hit.no} references the whole env object` : '');
  });
}

test('every buildEnv(key) call is listed literally in src/lib/buildEnv.js', () => {
  const registry = read('src/lib/buildEnv.js');
  const callers = new Set(EAGER);
  const missing = [];
  for (const rel of callers) {
    const src = read(rel);
    for (const m of src.matchAll(/buildEnv\('([A-Z0-9_]+)'\)/g)) {
      const key = m[1];
      if (!registry.includes(`${key}: import.meta.env.${key}`)) missing.push(`${rel}: ${key}`);
    }
  }
  assert.deepEqual(missing, [], `keys read but not declared in buildEnv.js:\n${missing.join('\n')}`);
});

test('buildEnv never reads env by a computed key itself', () => {
  const hit = codeLines(read('src/lib/buildEnv.js')).find(({ line }) => COMPUTED.test(line));
  assert.equal(hit, undefined, hit ? `buildEnv.js:${hit.no} reads env by a computed key` : '');
});
