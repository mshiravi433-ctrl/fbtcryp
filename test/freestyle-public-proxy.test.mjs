import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const { createPublicProxy } = createRequire(import.meta.url)('../scripts/freestyle-public-proxy.cjs');

const listen = server => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => resolve(server.address().port));
});
const close = server => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
const request = (port, path, method = 'GET', body = '') => new Promise((resolve, reject) => {
  const req = http.request({ port, hostname: '127.0.0.1', path, method, headers: { Host: 'fbt.style.dev', 'Content-Type': 'application/json' } }, res => {
    let text = '';
    res.setEncoding('utf8');
    res.on('data', part => { text += part; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
  });
  req.on('error', reject);
  req.end(body);
});

test('forwards the built frontend, response headers, query and original public host', async () => {
  const app = http.createServer((req, res) => {
    assert.equal(req.url, '/?app=1&v=test');
    assert.equal(req.headers.host, 'fbt.style.dev');
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'max-age=0, must-revalidate' });
    res.end('<script src="/assets/production.js"></script>');
  });
  const targetPort = await listen(app);
  const proxy = createPublicProxy({ targetPort });
  const port = await listen(proxy);
  try {
    const res = await request(port, '/?app=1&v=test');
    assert.equal(res.status, 200);
    assert.match(res.text, /assets\/production/);
    assert.equal(res.headers['content-type'], 'text/html');
    assert.equal(res.headers['cache-control'], 'max-age=0, must-revalidate');
  } finally { await close(proxy); await close(app); }
});

test('preserves API POST methods, body, status and cookies', async () => {
  const app = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      assert.equal(req.method, 'POST');
      assert.equal(req.url, '/api/test');
      res.writeHead(201, { 'Content-Type': 'application/json', 'Set-Cookie': 'test=1; HttpOnly; Secure' });
      res.end(body);
    });
  });
  const targetPort = await listen(app);
  const proxy = createPublicProxy({ targetPort });
  const port = await listen(proxy);
  try {
    const result = await request(port, '/api/test', 'POST', '{"sample":true}');
    assert.equal(result.status, 201);
    assert.deepEqual(JSON.parse(result.text), { sample: true });
    assert.deepEqual(result.headers['set-cookie'], ['test=1; HttpOnly; Secure']);
  } finally { await close(proxy); await close(app); }
});

test('keeps running across production server downtime and recovers without a proxy restart', async () => {
  const app = http.createServer((_req, res) => res.end('healthy'));
  const targetPort = await listen(app);
  const proxy = createPublicProxy({ targetPort });
  const port = await listen(proxy);
  await close(app);
  let recovered;
  try {
    const failed = await request(port, '/api/health');
    assert.equal(failed.status, 502);
    assert.equal(failed.headers['cache-control'], 'no-store');
    assert.match(failed.text, /production server/);
    recovered = http.createServer((_req, res) => res.end('healthy again'));
    await new Promise(resolve => recovered.listen(targetPort, '127.0.0.1', resolve));
    assert.equal((await request(port, '/api/health')).text, 'healthy again');
  } finally { await close(proxy); if (recovered) await close(recovered); }
});

test('bounds upstream timeouts without crashing the proxy', async () => {
  const app = http.createServer(() => {});
  const targetPort = await listen(app);
  const proxy = createPublicProxy({ targetPort, timeoutMs: 30 });
  const port = await listen(proxy);
  try { assert.equal((await request(port, '/api/hanging')).status, 502); }
  finally { await close(proxy); await close(app); }
});

test('installer is explicit, fail-closed, restartable and never kills existing processes', () => {
  const source = readFileSync('scripts/install-freestyle-proxy.sh', 'utf8');
  execFileSync('bash', ['-n', 'scripts/install-freestyle-proxy.sh']);
  assert.ok(source.indexOf('API_8787_UNAVAILABLE') < source.indexOf('systemctl restart'));
  assert.ok(source.indexOf('PORT_5173_BUSY') < source.indexOf('systemctl restart'));
  assert.match(source, /Restart=always/);
  assert.match(source, /WantedBy=multi-user.target/);
  assert.match(source, /ExecStart=\$node_bin/);
  assert.match(source, /sudo -n true/);
  assert.match(source, /UNMANAGED_SERVICE/);
  assert.doesNotMatch(source, /^\s*(?:sudo\s+)?(?:kill|pkill|killall|reboot|npm)\b/m);
  assert.match(source, /PROXY_NOT_READY/);
});
