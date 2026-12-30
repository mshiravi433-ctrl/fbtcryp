// Test runner only. Blocks external HTTP/fetch in tests and child processes.
// This is a transport guard, not an OS sandbox; financial transports are mocks.
const http = require('node:http');
const https = require('node:https');
function allowed(host) { return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(String(host).replace(/:\d+$/, '').toLowerCase()); }
function deny(kind, host) { throw Object.assign(new Error(`AUDIT_OFFLINE: ${kind} blocked for ${host}`), { code: 'AUDIT_OFFLINE' }); }
const originalFetch = globalThis.fetch;
globalThis.fetch = (input, init) => { const u = new URL(typeof input === 'string' || input instanceof URL ? input : input.url); if (!allowed(u.hostname)) return Promise.reject(Object.assign(new Error('AUDIT_OFFLINE: external fetch blocked'), { code: 'AUDIT_OFFLINE' })); return originalFetch(input, init); };
for (const mod of [http, https]) for (const name of ['request', 'get']) {
 const original = mod[name];
 mod[name] = function(input, ...rest) {
  const host = typeof input === 'string' || input instanceof URL ? new URL(input).hostname : input?.hostname || input?.host || 'localhost';
  if (!allowed(host)) return deny(name, host);
  return original.call(this, input, ...rest);
 };
}
