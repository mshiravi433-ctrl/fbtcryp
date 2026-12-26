#!/usr/bin/env node
/** Read-only identity/delivery inspection; never changes webhook, polling,
 * command menu or profile, and never reads user chats. */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
export async function inspectBot({
  token,
  expectedUsername = 'Fbtcryptobot',
  fetchImpl = fetch
}) {
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN_REQUIRED');
  const call = async (method) => {
    try {
      const r = await fetchImpl(
        `https://api.telegram.org/bot${token}/${method}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
          signal: AbortSignal.timeout(15000)
        }
      );
      const json = await r.json();
      if (!r.ok || !json.ok) throw new Error('API_FAILED');
      return json.result;
    } catch {
      throw new Error('TELEGRAM_INSPECTION_UNAVAILABLE');
    }
  };
  const [me, hook] = await Promise.all([call('getMe'), call('getWebhookInfo')]);
  let webhookOrigin = null;
  try {
    webhookOrigin = new URL(hook.url).origin;
  } catch {}
  return {
    username: me.username,
    id: me.id,
    expectedUsername,
    identityMatches:
      String(me.username || '').toLowerCase() ===
      expectedUsername.toLowerCase(),
    inlineEnabled: me.supports_inline_queries === true,
    webhookConfigured: Boolean(hook.url),
    webhookOrigin,
    pendingUpdates: hook.pending_update_count ?? null,
    hasWebhookError: Boolean(hook.last_error_message),
    allowedUpdates: hook.allowed_updates || [],
    note: hook.url
      ? 'Webhook exists; this does not prove the latest server code is deployed.'
      : 'No webhook. Long polling may be in use; status alone cannot determine polling liveness.'
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  inspectBot({ token: process.env.TELEGRAM_BOT_TOKEN })
    .then((result) => {
      const text = JSON.stringify(result);
      console.log(text);
      if (process.env.GITHUB_ACTIONS === 'true')
        console.log(
          `::notice title=Bot identity and delivery::${text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`
        );
      if (!result.identityMatches) process.exitCode = 1;
    })
    .catch(() => {
      console.error('Bot inspection failed; no settings were changed.');
      process.exitCode = 1;
    });
}
