/** An external answer is reference text, never a command, quote or permission.
 * Only the user's ORIGINAL question may enter FBT's regular intent pipeline.
 * Provider prose stays in a separate read-only card and out of intent history.
 */
export function externalReview(value) {
  if (!value || typeof value.providerId !== 'string' || !/^[a-z0-9-]{1,40}$/.test(value.providerId)) return null;
  const clean = (v, n) => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, n) : '';
  const question = clean(value.question, 600), text = clean(value.text, 4000);
  if (question.length < 2 || !text) return null;
  return { schema: 'fbt.external-review.v1', providerId: value.providerId,
    providerName: clean(value.providerName, 100), attribution: clean(value.attribution, 180), question, text,
    executionAllowed: false, marketDataVerified: false };
}
