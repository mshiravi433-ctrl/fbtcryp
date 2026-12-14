/* Propagate a disconnected browser to the provider fetch; req.close alone is
 * NOT cancellation (it also fires after an ordinary request body is read). */
export function gatewayRequestLifetime(req, res) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const close = () => { if (!res.writableEnded) abort(); };
  req.once('aborted', abort);
  res.once('close', close);
  if (req.aborted || res.destroyed) abort();
  return {
    signal: controller.signal,
    cleanup() { req.removeListener('aborted', abort); res.removeListener('close', close); }
  };
}
