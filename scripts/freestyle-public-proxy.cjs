#!/usr/bin/env node
'use strict';

// A fixed public VM port forwards to the existing production server. No Vite,
// build step, wallet operations, or third-party dependencies belong here.
const http = require('node:http');

function createPublicProxy({ targetPort = 8787, timeoutMs = 120_000 } = {}) {
  const server = http.createServer((req, res) => {
    const upstream = http.request({
      hostname: '127.0.0.1', port: targetPort,
      path: req.url, method: req.method, headers: req.headers
    }, reply => {
      res.writeHead(reply.statusCode, reply.headers);
      reply.on('error', () => res.destroy());
      reply.pipe(res);
    });
    upstream.setTimeout(timeoutMs, () => upstream.destroy(new Error('UPSTREAM_TIMEOUT')));
    upstream.on('error', () => {
      if (res.destroyed || res.writableEnded) return;
      if (res.headersSent) { res.destroy(); return; }
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('FBT production server on port 8787 is unavailable.\n');
    });
    req.on('aborted', () => upstream.destroy());
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  });
  // No unhandled rejected upgrades and no fake support for dev-server HMR.
  server.on('upgrade', (_req, socket) => socket.end('HTTP/1.1 501 Not Implemented\r\nConnection: close\r\n\r\n'));
  return server;
}

if (require.main === module) {
  const server = createPublicProxy();
  server.on('error', error => {
    console.error(`FBT proxy failed: ${error.code || 'LISTEN_ERROR'}`);
    process.exitCode = 1;
  });
  // Unspecified host binds both IPv6 and IPv4 where supported, rather than
  // relying on the gateway resolving localhost to the same address family.
  server.listen(5173, () => console.log('READY: public 5173 -> production 8787'));
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = { createPublicProxy };
