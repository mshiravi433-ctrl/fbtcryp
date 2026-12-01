/**
 * THE CRON RUN LOG — what the nightly jobs saw, kept where someone can read it.
 * ============================================================================
 *
 * `readCronRun` turns one run's facts into a verdict. A verdict that lives only
 * in the HTTP response of a cron invocation is a verdict nobody reads: Vercel's
 * cron caller discards the body, and the operator looking at 3 a.m. on the next
 * day has nothing to compare the silence against.
 *
 * So every wired cron appends its reading here, and `GET /api/cron/status`
 * publishes the recent ones beside the channel booleans it already reports. The
 * useful question — "did the jobs get quieter, or did they stop seeing?" — is
 * answerable only with a history, never with one snapshot.
 *
 * Storage rules, borrowed from the rest of this repo:
 *   · a bounded ring (30 entries, one document) — a log is not a database;
 *   · the durable backend is optional; when it is absent the ring lives in the
 *     instance memory and the record says `durable: false` rather than
 *     pretending it survived a cold start;
 *   · a write failure never fails a cron. The job already did its work; losing
 *     the note about it is not a reason to report a failure that did not happen.
 */

import { blobGet, blobSet, blobConfigured } from '../blobCache.js';
import { readCronRun } from './dataRead.js';

export const CRON_RUN_LOG_SCHEMA = 'fbt.ai.cron-run-log.v1';
export const CRON_RUN_LOG_KEY = 'fbt:ai:cron-run-log:v1';
export const CRON_RUN_LOG_MAX = 30;
/** A fortnight is enough to see a weekly pattern twice. */
const TTL_MS = 14 * 24 * 60 * 60 * 1000;

/** The ring, in this instance. Survives everything except a cold start. */
let memory = [];

const clone = (list) => list.map((r) => ({ ...r }));

function sanitize(reading) {
  if (!reading || typeof reading !== 'object') return null;
  return {
    job: String(reading.job || '').slice(0, 60),
    verdict: String(reading.verdict || 'unmeasured'),
    summary: String(reading.summary || '').slice(0, 400),
    falsifier: Array.isArray(reading.falsifiers) && reading.falsifiers[0] ? String(reading.falsifiers[0]).slice(0, 300) : null,
    steps: reading.steps && typeof reading.steps === 'object'
      ? {
        total: Number(reading.steps.total) || 0,
        failed: Array.isArray(reading.steps.failed) ? reading.steps.failed.slice(0, 8).map(String) : [],
        skipped: Array.isArray(reading.steps.skipped) ? reading.steps.skipped.slice(0, 8).map(String) : []
      }
      : null,
    observed: Number.isFinite(reading.observed) ? reading.observed : null,
    delivered: Number.isFinite(reading.delivered) ? reading.delivered : null,
    errors: Array.isArray(reading.errors) ? reading.errors.slice(0, 6).map(String) : [],
    locale: String(reading.locale || 'en').slice(0, 5),
    at: String(reading.measuredAt || new Date().toISOString())
  };
}

/**
 * Record one reading. Never throws: a log write must not fail a cron.
 *
 * @returns {Promise<{stored: boolean, size: number, durable: boolean}>}
 */
export async function recordCronReading(reading) {
  const row = sanitize(reading);
  if (!row) return { stored: false, size: memory.length, durable: false };
  memory = [...memory, row].slice(-CRON_RUN_LOG_MAX);
  const durable = blobConfigured();
  if (!durable) return { stored: true, size: memory.length, durable: false };
  try {
    const existing = await blobGet(CRON_RUN_LOG_KEY).catch(() => null);
    const previous = Array.isArray(existing?.entries) ? existing.entries : [];
    const entries = [...previous, row].slice(-CRON_RUN_LOG_MAX);
    await blobSet(CRON_RUN_LOG_KEY, { schema: CRON_RUN_LOG_SCHEMA, entries }, TTL_MS);
    memory = entries.slice(-CRON_RUN_LOG_MAX);
    return { stored: true, size: memory.length, durable: true };
  } catch {
    return { stored: true, size: memory.length, durable: false };
  }
}

/**
 * The recent readings, newest last. Durable entries win when the backend holds
 * more than this instance does (a cold start starts from the store).
 */
export async function recentCronReadings({ limit = 12 } = {}) {
  const cap = Math.max(1, Math.min(CRON_RUN_LOG_MAX, Number(limit) || 12));
  let entries = memory;
  if (blobConfigured()) {
    const stored = await blobGet(CRON_RUN_LOG_KEY).catch(() => null);
    if (Array.isArray(stored?.entries) && stored.entries.length > entries.length) entries = stored.entries;
  }
  return {
    schema: CRON_RUN_LOG_SCHEMA,
    durable: blobConfigured(),
    total: entries.length,
    recent: clone(entries).slice(-cap)
  };
}

/**
 * Read a run and record it in one step — the shape every cron route uses, so no
 * call site can log a reading that differs from the one it returned.
 */
export async function readAndRecordCronRun({ job, facts, locale, now } = {}) {
  const reading = readCronRun({ job, facts, locale, now });
  const stored = await recordCronReading(reading);
  return { ...reading, logged: stored.stored, logDurable: stored.durable };
}

/** Test seam: the ring is module state. */
export function __resetCronRunLogForTests() {
  memory = [];
}
