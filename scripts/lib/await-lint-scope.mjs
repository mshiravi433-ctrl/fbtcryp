/** Names actually converted from exported synchronous declarations to async.
 * A formatting edit of a sync function, or of an already-async function, is
 * not a conversion. This remains a line-based lint scope, not a JS proof.
 */
export function changedToAsyncNames(diff = '') {
  const added = new Set(), removed = new Set();
  for (const line of String(diff).split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    const asyncDeclaration = line.match(/^\+\s*export\s+(?:async\s+function\s+([A-Za-z_$][\w$]*)|const\s+([A-Za-z_$][\w$]*)\s*=\s*async\b)/);
    if (asyncDeclaration) added.add(asyncDeclaration[1] || asyncDeclaration[2]);
    const syncDeclaration = line.match(/^-\s*export\s+(?:function\s+([A-Za-z_$][\w$]*)|const\s+([A-Za-z_$][\w$]*)\s*=\s*(?!\s*async\b)\S)/);
    if (syncDeclaration) removed.add(syncDeclaration[1] || syncDeclaration[2]);
  }
  return new Set([...added].filter(name => removed.has(name)));
}
