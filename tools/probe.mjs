import { CodexBridge } from '../lib/codex.mjs';
const bridge = new CodexBridge({ cwd: 'D:\\技能大赛' });
bridge.on('diagnostic', text => { if (/ERROR|failed/i.test(text)) process.stderr.write(text.slice(0, 1000)); });
try {
  await bridge.start();
  const account = await bridge.call('account/read', { refreshToken: false });
  const models = await bridge.call('model/list', { limit: 20 });
  const threads = await bridge.call('thread/list', { limit: 3, sortKey: 'updated_at', modelProviders: [] });
  const settings = await bridge.call('config/read', { includeLayers: false });
  console.log(JSON.stringify({ accountType: account.account?.type, requiresOpenaiAuth: account.requiresOpenaiAuth, models: models.data?.map(m => ({ id: m.id, model: m.model, isDefault: m.isDefault })), threads: threads.data?.map(t => ({ id: t.id, name: t.name, cwd: t.cwd, status: t.status })), config: { model: settings.config?.model, provider: settings.config?.model_provider, sandbox: settings.config?.sandbox_mode, approval: settings.config?.approval_policy } }, null, 2));
} finally { bridge.stop(); }
