import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const base = new URL(process.argv[2] || 'http://desktop-dn73fkk.tailb9e2b8.ts.net');
const saved = JSON.parse(await readFile(new URL('../data/state.json', import.meta.url), 'utf8'));
let cookie = '';
async function request(path, options = {}) {
  const response = await fetch(new URL(path, base), {
    ...options,
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...options.headers },
    signal: AbortSignal.timeout(15000)
  });
  const body = await response.text();
  console.log(JSON.stringify({ path, status: response.status, type: response.headers.get('content-type'), bytes: Buffer.byteLength(body), encoding: response.headers.get('content-encoding'), wireBytes: response.headers.get('content-length'), mobileEntry: response.headers.get('x-codex-mobile-entry') }));
  assert.equal(response.status, 200, path + ': ' + body.slice(0, 180));
  return { response, body };
}
try {
  await request('/');
  const login = await request('/api/login', { method: 'POST', headers: { Origin: base.origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ token: saved.pairingToken }) });
  cookie = login.response.headers.get('set-cookie')?.split(';')[0] || '';
  assert.ok(cookie, 'No login cookie');
  assert.equal(JSON.parse(login.body).ok, true);
  const state = JSON.parse((await request('/api/state')).body);
  console.log(JSON.stringify({ online: state.online, projectCount: state.projects?.length, modelCount: state.models?.length }));
  await request('/api/history');
  const fixture = JSON.parse(await readFile(new URL('../data/vision-verification.json', import.meta.url), 'utf8'));
  const history = JSON.parse((await request('/api/threads/' + fixture.threadId)).body);
  const items = (history.thread.turns || []).flatMap(turn => turn.items || []);
  assert.ok(items.some(item => item.type === 'agentMessage' && item.text.includes('7429')));
  const image = items.flatMap(item => item.content || []).find(input => input.type === 'mobileImage');
  assert.ok(image);
  const imageResponse = await fetch(new URL(image.url, base), { headers: { Cookie: cookie }, signal: AbortSignal.timeout(10000) });
  assert.equal(imageResponse.status, 200);
  const expectedImage = await readFile(new URL('../data/vision-test.png', import.meta.url));
  const imageBytes = Buffer.from(await imageResponse.arrayBuffer());
  const digest = bytes => createHash('sha256').update(bytes).digest('hex');
  assert.equal(digest(imageBytes), digest(expectedImage));
  console.log('Selected history and authenticated image download: PASS');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(new URL('/api/events', base), { headers: { Cookie: cookie }, signal: controller.signal });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/event-stream/);
    const reader = response.body.getReader();
    const chunk = await reader.read();
    assert.equal(chunk.done, false);
    assert.match(new TextDecoder().decode(chunk.value), /event: snapshot/);
    await reader.cancel();
    console.log('Live event stream: HTTP 200, snapshot received');
  } finally { clearTimeout(timeout); controller.abort(); }
} finally {
  if (cookie) await request('/api/logout', { method: 'POST', headers: { Origin: base.origin, 'Content-Type': 'application/json' }, body: '{}' });
}
