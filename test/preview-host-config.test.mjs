import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the deployed preview domain is permitted without disabling Vite host checks', () => {
  const source = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
  const list = source.match(/allowedHosts:\s*\[([^\]]+)\]/)?.[1];
  assert.ok(list, 'an explicit host allowlist is required');
  for (const host of ['fbt.style.dev', '.e2b.app', '.app.github.dev', 'localhost']) {
    assert.ok(list.includes(`'${host}'`), host);
  }
  assert.doesNotMatch(source, /allowedHosts:\s*true\b/);
  assert.ok(!list.includes("'*'"));
});
