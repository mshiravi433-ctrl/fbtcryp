// Public projection of explicit operator checks, never an upstream read. Do not
// publish account configuration, hardware names, presigned URLs or raw errors.
export const QUANTUM_SUMMARY_SCHEMA = 'fbt.openquantum-summary.v1';
export const QUANTUM_CHECK_MAX_AGE_MS = 5 * 60 * 1000;
const JOB_STATES = new Set(['Pending', 'Queued', 'Running', 'Completed', 'Failed', 'Canceled']);
export function openQuantumSummary({ connection = null, job = null, now = Date.now() } = {}) {
  const project = (entry, isJob) => {
    if (!entry) return { status: 'not-checked', checkedAt: null, providerState: null };
    const checkedAt = Number.isFinite(entry.checkedAt) ? entry.checkedAt : null;
    const fresh = checkedAt !== null && checkedAt <= now && now - checkedAt < QUANTUM_CHECK_MAX_AGE_MS;
    const verified = isJob
      ? entry.value?.providerMetadataVerified === true && JOB_STATES.has(entry.value?.status)
      : entry.value?.credentialsVerified === true && entry.value?.status === 'connected';
    return {
      status: !fresh ? 'stale' : verified ? 'metadata-verified' : 'unavailable',
      checkedAt,
      providerState: isJob && fresh && verified ? entry.value.status : null,
    };
  };
  return {
    schema: QUANTUM_SUMMARY_SCHEMA,
    sourceMode: 'cached-operator-check',
    connection: project(connection, false),
    job: project(job, true),
    countsMatched: false,
    qpuExecutionVerified: false,
    financialResearchConnected: false,
    jobSubmissionEnabled: false,
    canExecute: false,
    canSign: false,
    canMoveFunds: false,
  };
}
