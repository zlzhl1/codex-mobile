import assert from 'node:assert/strict';
import test from 'node:test';
import { readTurnPage, ownedEmptyHistory } from '../lib/thread-history.mjs';

const message = 'thread fresh-chat is not materialized yet; thread/turns/list is unavailable before first user message';
test('new threads open with empty history before their first message', async () => {
  const calls = [];
  const bridge = { call: async method => { calls.push(method); throw new Error(message); } };
  assert.deepEqual(await readTurnPage(bridge, 'fresh-chat'), { turns: [], nextCursor: null });
  assert.deepEqual(calls, ['thread/turns/list']);
});
test('existing message pagination retains chronological order and its cursor', async () => {
  const bridge = { call: async (method, params) => {
    assert.equal(params.cursor, 'older');
    return { data: [{ id: 'newer' }, { id: 'older' }], nextCursor: 'next' };
  } };
  assert.deepEqual(await readTurnPage(bridge, 'existing', 'older'), { turns: [{ id: 'older' }, { id: 'newer' }], nextCursor: 'next' });
});
test('unrelated history errors remain errors and legacy history still loads', async () => {
  await assert.rejects(readTurnPage({ call: async () => { throw new Error('database failure'); } }, 'a'), /database failure/);
  const bridge = { call: async method => {
    if (method === 'thread/turns/list') throw new Error('unsupported method');
    return { thread: { turns: [{ id: 'legacy' }] } };
  } };
  assert.deepEqual(await readTurnPage(bridge, 'a'), { turns: [{ id: 'legacy' }], nextCursor: null });
});
test('compatibility replies require an owned thread and preserve project and model', () => {
  const db = { threads: [{ id: 'fresh-chat', projectId: 'project', model: 'model', cwd: 'D:\\project' }], threadSettings: { 'fresh-chat': { model: 'model', effort: 'high' } } };
  assert.equal(ownedEmptyHistory(db, 'unknown', {}), null);
  const history = ownedEmptyHistory(db, 'fresh-chat', { desktopConnected: true });
  assert.equal(history.thread.uiProjectId, 'project');
  assert.deepEqual(history.thread.turns, []);
  assert.equal(history.settings.effort, 'high');
  assert.equal(history.canContinue, true);
});
