/** Completion of recorded plan steps, not evidence quality or model accuracy. */
export function workProgress(detail = {}) {
  const plan = detail?.mission?.plan, tasks = Array.isArray(detail?.tasks) ? detail.tasks : [];
  const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 100;
  const planned = Array.isArray(plan) && plan.length > 0 && plan.length <= 16 && plan.every(step => validId(step?.id)) && new Set(plan.map(step => step.id)).size === plan.length;
  const ids = planned ? [...new Set(plan.map(step => step.id))] : [];
  const rows = tasks.slice(0, 16).filter(task => task && validId(task.id));
  const identities = new Map(), conflicting = new Set();
  for (const row of rows) {
    const previous = identities.get(row.id);
    if (previous && (previous.agent_id !== row.agent_id || previous.status !== row.status)) conflicting.add(row.id);
    else identities.set(row.id, row);
  }
  const groups = new Map();
  for (const task of rows) {
    const key = planned ? task.agent_id : task.id;
    if (!validId(key) || (planned && !ids.includes(key))) continue;
    const group = groups.get(key) || [];
    if (!group.some(row => row.id === task.id && row.status === task.status)) group.push(task);
    groups.set(key, group);
  }
  const expected = planned ? ids : [...groups.keys()];
  const completedIds = expected.filter(id => {
    const group = groups.get(id);
    return group?.length === 1 && group[0].status === 'completed' && !conflicting.has(group[0].id);
  });
  const invalid = rows.length !== tasks.slice(0, 16).length;
  const truncated = tasks.length > 16 || (Array.isArray(plan) && plan.length > 16);
  const ambiguous = conflicting.size > 0 || [...groups.values()].some(group => group.length > 1);
  return { basis: planned ? 'plan' : 'observed', stepIds: expected, total: expected.length, completed: completedIds.length,
    missing: expected.filter(id => !completedIds.includes(id)),
    determinate: planned && !invalid && !truncated && !ambiguous, truncated,
    ambiguous };
}
