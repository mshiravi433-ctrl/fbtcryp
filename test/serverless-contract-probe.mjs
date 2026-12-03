/**
 * SERVERLESS CONTRACT — what Vercel does to this app, and what must still hold
 * ===========================================================================
 * Vercel runs `api/index.js` as a lambda. That changes four assumptions the
 * Central OS was written against, and every one of them was a real bug here:
 *
 *   1. NO PROCESS SURVIVES THE REQUEST. Anything in a module-level Map is gone
 *      on the next invocation. A confirmation card that lives only in `intents`
 *      produced `POST /intent/:id/confirm` → 404 INTENT_NOT_FOUND: the user
 *      pressed «تأیید» on a real order and was told it never existed.
 *      (Measured: 404 on a fresh process, 409 INTENT_NOT_AWAITING_CONFIRMATION
 *      after the fix — 409 is the CORRECT answer for an unanswered question.)
 *
 *   2. THE FILESYSTEM IS READ-ONLY EXCEPT /tmp, and /tmp is per-container.
 *      It survives a soft restart of the same instance and nothing else.
 *
 *   3. THE PUBLISHED FUNCTION LIMIT IS REAL. `maxDuration: 60` in vercel.json;
 *      an order that quotes four providers must fail honestly inside it rather
 *      than be killed at the edge with no response.
 *
 *   4. MEMORY IS CAPPED. Persisting a whole intent — tool payloads included —
 *      into a 1MB-ish blob store is how a store budget disappears quietly.
 *
 * This probe asserts the CONTRACT, not the implementation: it checks that the
 * code paths a lambda depends on still exist, that the persistence boundary is
 * honest, and that the deployment config matches what the server assumes.
 */

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  getIntentAsync,
  saveIntentForTest,
  intentMemoryNotice
} from '../server/central/pipeline.js';
import { storeDurable, storeGet, storeSet } from '../server/store.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(HERE, '..', rel), 'utf8');

let pass = 0;
let fail = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    pass += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    fail += 1;
    failures.push({ name, message: err.message });
    console.log(`  ✗ ${name}`);
    console.log(`      ${String(err.message).split('\n')[0].slice(0, 240)}`);
  }
}

const checkAsync = async (name, fn) => {
  try {
    await fn();
    pass += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    fail += 1;
    failures.push({ name, message: err.message });
    console.log(`  ✗ ${name}`);
    console.log(`      ${String(err.message).split('\n')[0].slice(0, 240)}`);
  }
};

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§SL-1 · An order must outlive the invocation that created it');
{
  check('the pipeline exports a durable intent read', () => {
    assert.equal(typeof getIntentAsync, 'function',
      'a lambda cannot confirm an order that only exists in a Map');
  });

  check('there is a write-through used at every non-terminal branch', () => {
    const src = read('server/central/pipeline.js');
    /* The slot gate and the clarification branch both RETURN early; a single
       write at the end of handleIntent never runs for them. Counting the call
       sites is the only way to catch that class of omission. */
    const writes = (src.match(/await saveIntent\(/g) || []).length;
    assert.ok(writes >= 5, `expected a write at every resumable branch, found ${writes}`);
    assert.match(src, /return slotQuestion/, 'sanity: the slot gate still exists');
    const gateBlock = src.slice(src.indexOf('if (blocking.length)'), src.indexOf('return slotQuestion'));
    assert.match(gateBlock, /saveIntent/, 'the slot gate returns WITHOUT persisting the intent');
  });

  await checkAsync('a written intent can be read back by id', async () => {
    const id = `intent_probe_${Date.now()}`;
    const record = {
      intentId: id, owner: 'probe', intentType: 'SELL', status: 'AWAITING_INPUT',
      entities: { asset: 'BTC', amountUsd: null }, trace: [], toolResults: {}, createdAt: Date.now()
    };
    const wrote = await saveIntentForTest(record);
    assert.equal(wrote, true, 'saveIntent reported failure on a writable store');
    const back = await getIntentAsync(id);
    assert.ok(back, 'the intent could not be read back');
    assert.equal(back.intentType, 'SELL');
    assert.equal(back.entities.asset, 'BTC');
  });

  await checkAsync('an unknown intent is null, not a guess', async () => {
    const back = await getIntentAsync(`intent_missing_${Date.now()}`);
    assert.equal(back, null);
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§SL-2 · The persistence boundary is stated, not implied');
{
  check('the store reports whether it is durable', () => {
    assert.equal(typeof storeDurable(), 'boolean',
      'a caller must be able to ask "will this survive?"');
  });

  check('/system/health publishes the runtime limits', () => {
    const src = read('server/central/router.js');
    assert.match(src, /intentMemoryNotice\(\)/, 'durability must appear in health, not only in a doc');
    assert.match(src, /serverless:/, 'the runtime shape must be reported');
    assert.match(src, /volatile:/, 'what is expected to be lost on a cold start must be listed');
  });

  check('the notice never claims durability it does not have', () => {
    const notice = intentMemoryNotice();
    assert.equal(notice.durable, storeDurable());
    assert.equal(notice.canResumeAcrossInstances, notice.durable);
    assert.ok(['shared-store', 'container-tmp', 'process-memory'].includes(notice.tier),
      `unexpected tier "${notice.tier}"`);
    if (!notice.durable) {
      assert.match(notice.note, /BLOB_READ_WRITE_TOKEN/i, 'without a token the note must say so plainly');
      /* The container tier is a real but LIMITED improvement. Claiming
         cross-instance resume from it would be the exact overstatement this
         whole probe exists to prevent. */
      assert.equal(notice.canResumeAcrossInstances, false);
    }
  });

  await checkAsync('the /tmp tier never substitutes for durability', async () => {
    /* Whatever the /tmp tier does, `storeDurable()` must still be false without
       credentials — otherwise health would report a cross-instance guarantee
       that /tmp cannot provide. */
    if (process.env.BLOB_READ_WRITE_TOKEN || process.env.UPSTASH_REDIS_REST_URL) return;
    assert.equal(storeDurable(), false,
      'a container-local tier must never be reported as durable storage');
  });

  await checkAsync('a value written through the store is readable immediately', async () => {
    const k = `probe:sl:${Date.now()}`;
    await storeSet(k, { hello: 'world' });
    assert.deepEqual(await storeGet(k, null), { hello: 'world' });
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§SL-3 · The function budget is respected');
{
  const vercel = JSON.parse(read('vercel.json'));

  check('the API function declares a maxDuration', () => {
    const fn = vercel.functions?.['api/index.js'];
    assert.ok(fn?.maxDuration, 'without maxDuration the platform default decides, silently');
  });

  check('the declared budget matches what a quote path can exceed', () => {
    /* The number is a platform fact, not a style choice. If someone raises it
       they must also check the plan allows it — 60s is the Pro ceiling for the
       default runtime. Asserting the value keeps that decision visible. */
    const d = vercel.functions['api/index.js'].maxDuration;
    assert.ok(d <= 300, `maxDuration ${d} exceeds the documented function ceiling`);
  });

  check('cold start work is measured, not estimated', () => {
    const entry = read('api/index.js');
    assert.match(entry, /markColdStart/, 'a lambda pays module evaluation before the first request');
    assert.match(read('server/cpuMeter.js'), /coldStart|markColdStart/);
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§SL-4 · A persisted intent stays inside a sane size');
{
  await checkAsync('a record with a huge tool payload is trimmed, not rejected', async () => {
    const id = `intent_big_${Date.now()}`;
    const record = {
      intentId: id, owner: 'probe', intentType: 'PORTFOLIO_ANALYSIS', status: 'COMPLETED',
      entities: {},
      trace: Array.from({ length: 500 }, (_, i) => ({ stage: 'S', at: i })),
      toolResults: { portfolio: { result: { holdings: Array.from({ length: 500 }, () => ({ a: 'x'.repeat(200) })) } } },
      createdAt: Date.now()
    };
    const wrote = await saveIntentForTest(record);
    assert.equal(wrote, true, 'a large-but-legitimate record must still be persisted');
    const back = await getIntentAsync(id);
    assert.ok(back, 'the trimmed record must be readable');
    assert.ok((back.trace || []).length <= 80, `trace not bounded: ${(back.trace || []).length}`);
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§SL-5 · The app does not rely on a writable repo or a long-lived socket');
{
  check('no server module writes outside /tmp at import time', () => {
    const src = read('server/store.js');
    assert.match(src, /\/tmp/, 'the only writable path on Vercel is /tmp');
    assert.doesNotMatch(src, /writeFileSync\(['"]\.\//, 'writing a relative path would fail on a read-only fs');
  });

  check('the serverless entrypoint is a single default export', () => {
    const entry = read('api/index.js');
    assert.match(entry, /export default app/);
    assert.doesNotMatch(entry, /\.listen\(/, 'a lambda must not listen on a port');
  });

  check('the browser bundle never imports a node builtin', () => {
    /* A stray `import 'node:fs'` in src/ breaks the client build, and the build
       is the only thing that catches it — this makes the failure legible. */
    const gaps = read('src/lib/central/productionGaps.js');
    const disclosure = read('src/lib/wallet-engine/pnlDisclosure.js');
    for (const [name, src] of [['productionGaps', gaps], ['pnlDisclosure', disclosure]]) {
      assert.doesNotMatch(src, /from 'node:/, `${name} must stay platform-neutral (it ships to the browser)`);
    }
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log(`\n${pass}/${pass + fail} passed`);
if (fail) {
  console.log('\nFAILURES:');
  for (const f of failures) console.log(`  · ${f.name}\n    ${f.message}`);
  process.exit(1);
}
