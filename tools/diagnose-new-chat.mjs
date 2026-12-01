import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const base = new URL(process.argv.find(value => /^https?:/.test(value)) || 'http://100.69.100.92:18766');
const saved = JSON.parse(await readFile(new URL('../data/state.json', import.meta.url), 'utf8'));
let cookie;
async function api(path, data) {
  const start = Date.now();
  const response = await fetch(new URL(path, base), { method: data ? 'POST' : 'GET', headers: { ...(cookie ? { Cookie: cookie } : {}), ...(data ? { Origin: base.origin, 'Content-Type': 'application/json' } : {}) }, body: data ? JSON.stringify(data) : undefined, signal: AbortSignal.timeout(30000) });
  const result = await response.json();
  if (path === '/api/login' && response.ok) cookie = response.headers.get('set-cookie').split(';')[0];
  console.log(JSON.stringify({ path, status: response.status, elapsed: Date.now() - start, ...(result.error ? { error: result.error } : {}) }));
  return { result, status: response.status };
}
try {
  await api('/api/login', { token: saved.pairingToken });
  const { result: state } = await api('/api/state');
  const project = state.projects.find(project => project.name === '技能大赛') || state.projects[0];
  const reused = process.argv.includes('--reuse') ? JSON.parse(await readFile(new URL('../data/new-chat-diagnostic.json', import.meta.url), 'utf8')).threadId : null;
  const { result: created, status } = reused ? { result: { thread: { id: reused } }, status: 200 } : await api('/api/threads', { projectId: project.id, cwd: project.roots[0].path, model: state.model });
  if (status !== 200) throw new Error(created.error);
  console.log(JSON.stringify({ createdThreadId: created.thread.id, project: project.name, model: created.thread.model }));
  const group = await api('/api/projects/' + project.id + '/threads');
  const attached = await api('/api/threads/' + created.thread.id + '/attach', {});
  const history = await api('/api/threads/' + created.thread.id);
  await writeFile(new URL('../data/new-chat-diagnostic.json', import.meta.url), JSON.stringify({ at: new Date().toISOString(), threadId: created.thread.id, projectId: project.id, creationStatus: status, listingStatus: group.status, attachStatus: attached.status, readStatus: history.status, attachError: attached.result.error, readError: history.result.error }, null, 2));
  assert.equal(attached.status, 200); assert.equal(history.status, 200);
  assert.equal(history.result.canContinue, true);
  const screenshot = await api('/api/threads/01a226de-3eb9-7f92-8525-b5eacf5db2af');
  assert.equal(screenshot.status, 200, 'Previously created empty chat must also open');
  if (process.argv.includes('--send')) {
    const first = await api('/api/threads/' + created.thread.id + '/turns', { text: '新建聊天功能验收：请只回复“新建聊天正常”。不要使用工具，不修改任何文件。', images: [], requestId: randomUUID() });
    assert.equal(first.status, 200);
    const deadline = Date.now() + 60000; let answer = '';
    while (Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 1200));
      const current = await api('/api/threads/' + created.thread.id);
      assert.equal(current.status, 200);
      if (!current.result.runtime?.turnId) {
        answer = (current.result.thread.turns || []).flatMap(turn => turn.items || []).filter(item => item.type === 'agentMessage').map(item => item.text).join('\n');
        if (answer) break;
      }
    }
    assert.match(answer, /新建聊天正常/);
    console.log('First message and saved reply: PASS');
  }
} finally { if (cookie) await api('/api/logout', {}); }
