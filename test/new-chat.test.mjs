import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
const context = vm.createContext({});
vm.runInContext(await readFile(new URL('../client/new-chat.js', import.meta.url), 'utf8'), context);

test('retrying a failed initial open reuses the created chat instead of creating another', async () => {
  let creations = 0, openings = 0, registrations = 0;
  const flow = context.CodexNewChat.flow({
    create: async () => { creations++; return { id: 'new-chat' }; },
    register: () => { registrations++; },
    select: async id => { assert.equal(id, 'new-chat'); if (++openings === 1) throw new Error('temporary disconnect'); }
  });
  await assert.rejects(flow.run({}), /temporary disconnect/);
  assert.equal((await flow.run({})).id, 'new-chat');
  assert.equal(creations, 1); assert.equal(registrations, 1); assert.equal(openings, 2);
});
test('double submission shares one operation and an explicit new chat starts fresh', async () => {
  let creations = 0, resume;
  const flow = context.CodexNewChat.flow({
    create: async () => { creations++; await new Promise(resolve => { resume = resolve; }); return { id: 'new' }; },
    register: () => {}, select: async () => {}
  });
  const first = flow.run({}), duplicate = flow.run({});
  assert.equal(first, duplicate); assert.equal(creations, 1);
  resume(); await first;
  flow.reset(); const next = flow.run({});
  assert.equal(creations, 2); resume(); await next;
});
