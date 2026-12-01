import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
const source = await readFile(new URL('../client/request.js', import.meta.url), 'utf8');
function setup(responses) {
  const calls = [];
  const context = vm.createContext({
    fetch: async (...args) => {
      calls.push(args); const value = responses.shift();
      if (value instanceof Error) throw value;
      return value;
    },
    setTimeout: callback => callback()
  });
  vm.runInContext(source, context);
  return { calls, request: context.CodexRequest.json };
}
const ok = { ok: true, status: 200, json: async () => ({ online: true }) };
test('safe reads retry temporary network failures and truncated responses', async () => {
  const app = setup([new TypeError('network error'), { ok: true, json: async () => { throw new SyntaxError('truncated'); } }, ok]);
  assert.equal((await app.request('/api/state')).online, true);
  assert.equal(app.calls.length, 3);
});
test('authentication errors retain their status and do not retry', async () => {
  const app = setup([{ ok: false, status: 401, json: async () => ({ error: '请重新登录' }) }]);
  await assert.rejects(app.request('/api/state'), error => error.status === 401);
  assert.equal(app.calls.length, 1);
});
test('writes never retry an ambiguous outcome or duplicate a message', async () => {
  const app = setup([new TypeError('lost after sending'), ok]);
  await assert.rejects(app.request('/api/threads/a/turns', { method: 'POST', data: { text: 'hello' } }), /无法连接电脑/);
  assert.equal(app.calls.length, 1);
});
