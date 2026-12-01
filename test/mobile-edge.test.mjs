import assert from 'node:assert/strict';
import http from 'node:http';
import { Readable } from 'node:stream';
import { once } from 'node:events';
import test from 'node:test';
import { compactSnapshot, SnapshotStream, createMobileEdge } from '../lib/mobile-edge.mjs';
import { ownedEmptyHistory } from '../lib/thread-history.mjs';

test('startup snapshots keep runtime status and omit duplicate item bodies', () => {
  const value = { online: true, pending: [{ id: 1 }], runtime: [{ threadId: 'a', turnId: 'b', status: 'running', items: [{ text: 'history' }] }] };
  assert.deepEqual(compactSnapshot(value), { online: true, pending: [{ id: 1 }], runtime: [{ threadId: 'a', turnId: 'b', status: 'running' }] });
  assert.equal(value.runtime[0].items.length, 1, 'source remains intact for native and selected-chat reads');
});

test('running-backend empty-chat recovery preserves auth and unrelated failures', async t => {
  const upstream = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.headers.cookie !== 'valid') { res.statusCode = 401; return res.end('{"error":"unauthorized"}'); }
    res.statusCode = 500;
    res.end(JSON.stringify({ error: req.url.includes('broken') ? 'database failure' : 'thread fresh is not materialized yet; thread/turns/list is unavailable before first user message' }));
  });
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening');
  const db = { threads: [{ id: 'fresh', model: 'model', projectId: 'project' }], threadSettings: {} };
  const edge = createMobileEdge({ upstreamPort: upstream.address().port, hostname: 'computer.test', recoverEmptyThread: id => ownedEmptyHistory(db, id, {}) });
  edge.listen(0, '127.0.0.1'); await once(edge, 'listening');
  t.after(() => { edge.closeAllConnections(); edge.close(); upstream.closeAllConnections(); upstream.close(); });
  const base = 'http://127.0.0.1:' + edge.address().port;
  assert.equal((await fetch(base + '/api/threads/fresh')).status, 401);
  for (const [path, method] of [['/api/threads/fresh', 'GET'], ['/api/threads/fresh/attach', 'POST']]) {
    const response = await fetch(base + path, { method, headers: { Cookie: 'valid', Origin: base } });
    assert.equal(response.status, 200);
    const value = await response.json(); assert.deepEqual(value.thread.turns, []); assert.equal(value.canContinue, true);
  }
  assert.equal((await fetch(base + '/api/threads/unknown', { headers: { Cookie: 'valid' } })).status, 500);
  assert.equal((await fetch(base + '/api/threads/broken', { headers: { Cookie: 'valid' } })).status, 500);
});

test('event stream compacts snapshots and preserves UTF-8 deltas, IDs and heartbeats', async () => {
  const wire = 'event: snapshot\ndata: ' + JSON.stringify({ runtime: [{ threadId: 'a', items: [{ text: '大'.repeat(1000) }] }] }) + '\n\nid: e:1\nevent: rpc\ndata: {"delta":"你好"}\n\n: heartbeat\n\n';
  const bytes = Buffer.from(wire), chunks = Array.from({ length: bytes.length }, (_, i) => bytes.subarray(i, i + 1));
  let result = '';
  for await (const chunk of Readable.from(chunks).pipe(new SnapshotStream())) result += chunk;
  assert.equal(result, 'event: snapshot\ndata: {"runtime":[{"threadId":"a"}]}\n\nid: e:1\nevent: rpc\ndata: {"delta":"你好"}\n\n: heartbeat\n\n');
});

test('mobile entry preserves auth, selected history and cross-origin protection', async t => {
  const calls = [];
  const upstream = http.createServer((req, res) => {
    calls.push({ path: req.url, host: req.headers.host, origin: req.headers.origin, cookie: req.headers.cookie });
    if (req.url === '/api/login') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'codex_mobile=test; HttpOnly; Path=/; SameSite=Strict' });
      return res.end('{"ok":true}');
    }
    if (req.headers.cookie !== 'codex_mobile=test') { res.writeHead(401, { 'Content-Type': 'application/json' }); return res.end('{"error":"unauthorized"}'); }
    res.setHeader('Content-Type', 'application/json');
    const payload = { runtime: [{ threadId: 'a', status: 'running', turnId: 'b', items: [{ text: '历史内容'.repeat(1000) }] }] };
    res.end(JSON.stringify(req.url === '/api/state' ? { ...payload, models: ['x'.repeat(1000)] } : payload));
  });
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening');
  const edge = createMobileEdge({ upstreamPort: upstream.address().port, hostname: 'computer.test', aliases: ['100.69.100.92'] });
  edge.listen(0, '127.0.0.1'); await once(edge, 'listening');
  t.after(() => { edge.closeAllConnections(); edge.close(); upstream.closeAllConnections(); upstream.close(); });
  const base = 'http://127.0.0.1:' + edge.address().port;
  const login = await fetch(base + '/api/login', { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body: '{"token":"test"}' });
  assert.equal(login.status, 200); assert.match(login.headers.get('set-cookie'), /HttpOnly/);
  const unauthorized = await fetch(base + '/api/state'); assert.equal(unauthorized.status, 401);
  const headers = { Cookie: 'codex_mobile=test', 'Accept-Encoding': 'gzip' };
  const state = await fetch(base + '/api/state', { headers });
  assert.equal(state.headers.get('content-encoding'), 'gzip');
  assert.equal(state.headers.get('cache-control'), 'no-store');
  assert.ok(Number(state.headers.get('content-length')) < 300);
  assert.equal((await state.json()).runtime[0].items, undefined);
  const history = await fetch(base + '/api/threads/a', { headers });
  assert.equal((await history.json()).runtime[0].items[0].text, '历史内容'.repeat(1000));
  const before = calls.length;
  const foreign = await fetch(base + '/api/login', { method: 'POST', headers: { Origin: 'http://evil.test' }, body: '{}' });
  assert.equal(foreign.status, 403); assert.equal(calls.length, before);
  assert.equal(calls[0].host, 'computer.test'); assert.equal(calls[0].origin, 'http://computer.test');
  // Exercise the numeric-IP alias without relying on a local Tailscale daemon.
  const alias = await new Promise((resolve, reject) => {
    const req = http.request(base + '/api/login', { method: 'POST', headers: { Host: '100.69.100.92', Origin: 'http://100.69.100.92' } }, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject); req.end('{}');
  });
  assert.equal(alias, 200);
});
