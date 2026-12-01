import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { CodexBridge } from './lib/codex.mjs';
import { hash, equal, cookies, imageType, approvalResult } from './lib/security.mjs';
import { DesktopCatalog } from './lib/catalog.mjs';
import { NativeGateway } from './lib/native-gateway.mjs';
import { EventJournal } from './lib/event-journal.mjs';
import { readTurnPage } from './lib/thread-history.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8'));
const dataDir = process.env.CODEX_MOBILE_DATA || path.join(root, 'data');
fs.mkdirSync(path.join(dataDir, 'uploads'), { recursive: true });
const dbFile = path.join(dataDir, 'state.json');
const db = fs.existsSync(dbFile) ? JSON.parse(fs.readFileSync(dbFile, 'utf8')) : { pairingToken: randomBytes(24).toString('base64url'), sessions: [], threads: [], uploads: {}, sends: {} };
db.nativeToken ||= randomBytes(32).toString('base64url');
db.threadSettings ||= {};
function save() {
  fs.writeFileSync(dbFile + '.tmp', JSON.stringify(db, null, 2), { mode: 0o600 });
  fs.renameSync(dbFile + '.tmp', dbFile);
}
save();
const bridge = new CodexBridge({ cwd: config.defaultCwd, executable: config.codexExecutable });
const catalog = new DesktopCatalog(bridge, () => db.threads);
const streams = new Set();
const runtime = new Map();
const loaded = new Set();
const sending = new Set();
const historyImages = new Map();
const journal = new EventJournal();
let nativeGateway, desktopSessionSeen = false;
let lastError = '', models = [], currentModel = '';
function broadcast(type, payload) {
  const text = journal.append(type, payload);
  for (const stream of streams) { if (stream.writableLength > 4 * 1024 * 1024) { stream.destroy(); streams.delete(stream); } else stream.write(text); }
}
function getRuntime(id) {
  if (!runtime.has(id)) runtime.set(id, { status: 'idle', turnId: null, items: new Map() });
  return runtime.get(id);
}
function publicRuntime(id, state) { return { threadId: id, status: state.status, turnId: state.turnId, items: [...state.items.values()] }; }
bridge.on('message', message => {
  const p = message.params || {};
  if (p.threadId) {
    const rt = getRuntime(p.threadId);
    if (message.method === 'turn/started') { rt.status = 'running'; rt.turnId = p.turn.id; }
    if (message.method === 'turn/completed') { rt.status = p.turn.status; rt.turnId = null; loaded.add(p.threadId); }
    if (message.method === 'item/started' || message.method === 'item/completed') rt.items.set(p.item.id, p.item);
    if (message.method === 'item/agentMessage/delta') {
      const item = rt.items.get(p.itemId) || { id: p.itemId, type: 'agentMessage', text: '' };
      item.text += p.delta; rt.items.set(p.itemId, item);
    }
    if (message.method === 'item/commandExecution/outputDelta') {
      const item = rt.items.get(p.itemId);
      if (item) item.aggregatedOutput = ((item.aggregatedOutput || '') + p.delta).slice(-200000);
    }
    if (message.method === 'thread/settings/updated') recordSettings(p.threadId, p.threadSettings);
  }
  broadcast('rpc', message);
});
bridge.on('answered', payload => broadcast('answered', payload));
bridge.on('online', () => broadcast('connection', { online: true }));
bridge.on('offline', error => {
  lastError = error; loaded.clear();
  for (const state of runtime.values()) { state.status = 'interrupted'; state.turnId = null; }
  broadcast('connection', { online: false, error });
});
// Diagnostics stay on this computer. Do not forward configuration or authentication data.
bridge.on('diagnostic', text => {
  if (/\bERROR\b/.test(text)) console.error(text.replace(/("(?:access_token|refresh_token|api_key|authorization)"\s*:\s*")[^"]+/ig, '$1[redacted]').slice(0, 1500));
});
async function ready() {
  await bridge.start();
  lastError = '';
  if (!models.length) {
    const [modelResult, settings] = await Promise.all([bridge.call('model/list', { limit: 100 }), bridge.call('config/read', { includeLayers: false })]);
    models = (modelResult.data || []).map(m => ({ id: m.model || m.id, name: m.displayName || m.model || m.id, inputModalities: m.inputModalities, isDefault: m.isDefault, supportedReasoningEfforts: m.supportedReasoningEfforts || [], defaultReasoningEffort: m.defaultReasoningEffort }));
    currentModel = settings.config?.model || models.find(m => m.isDefault)?.id || '';
  }
}
function httpError(status, message) { return Object.assign(new Error(message), { status }); }
function authenticated(req) {
  const session = cookies(req.headers.cookie).codex_mobile;
  return typeof session === 'string' && db.sessions.some(s => s.expires > Date.now() && equal(s.hash, hash(session)));
}
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { const u = new URL(origin); return ['http:', 'https:'].includes(u.protocol) && u.host === req.headers.host; } catch { return false; }
}
async function body(req, limit = 1024 * 1024) {
  const declared = Number(req.headers['content-length']);
  if (declared > limit) throw httpError(413, '文件太大，请压缩后重试');
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > limit) throw httpError(413, '文件太大，请压缩后重试'); chunks.push(chunk); }
  return Buffer.concat(chunks);
}
async function jsonBody(req) {
  try { return JSON.parse((await body(req)).toString('utf8')); } catch (e) { if (e.status) throw e; throw httpError(400, '请求格式有误'); }
}
function json(res, status, payload, headers = {}) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers }); res.end(JSON.stringify(payload)); }
function sharedStatus() { return { ...(nativeGateway?.status() || { connectedClients: 0, desktopConnected: false }), desktopSessionSeen }; }
function canContinue(id) { return loaded.has(id) || db.threads.some(t => t.id === id) || desktopSessionSeen; }
function recordSettings(id, settings) {
  if (!settings?.model) return;
  db.threadSettings[id] = { model: settings.model, effort: settings.effort ?? settings.reasoningEffort ?? null, serviceTier: settings.serviceTier ?? null };
  const thread = db.threads.find(t => t.id === id); if (thread) thread.model = settings.model;
  save();
}
async function ensureThread(id) {
  if (loaded.has(id)) return;
  if (!canContinue(id)) throw httpError(409, '原生桌面尚未连接共用后端。请通过「原生桌面同步模式」启动后直接继续此聊天，无需 Fork。');
  const result = await bridge.call('thread/resume', { threadId: id, excludeTurns: true });
  loaded.add(id); recordSettings(id, result); return result;
}
function metadata(thread, model) { return { id: thread.id, name: thread.name || '新对话', cwd: thread.cwd, model: model || currentModel, projectId: catalog.annotate(thread).uiProjectId, createdAt: thread.createdAt, updatedAt: Date.now() / 1000 }; }
function validCwd(value) {
  const cwd = value || config.defaultCwd;
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw httpError(400, '请输入电脑上的完整工作目录');
  try { if (!fs.statSync(cwd).isDirectory()) throw new Error(); } catch { throw httpError(400, '工作目录不存在'); }
  return path.resolve(cwd);
}
async function history(id, cursor) {
  const result = await bridge.call('thread/read', { threadId: id });
  const page = await readTurnPage(bridge, id, cursor);
  result.thread.turns = page.turns; result.nextCursor = page.nextCursor;
  const rt = runtime.get(id);
  result.runtime = rt ? publicRuntime(id, rt) : null;
  result.owned = db.threads.some(t => t.id === id);
  result.canContinue = canContinue(id) && result.thread.canAcceptDirectInput !== false;
  result.sharedBackend = sharedStatus();
  result.settings = db.threadSettings[id] || { model: result.thread.model || currentModel, effort: result.thread.reasoningEffort ?? null };
  result.thread = catalog.annotate(result.thread);
  for (const turn of result.thread.turns || []) for (const item of turn.items || []) {
    if (item.type !== 'userMessage') continue;
    item.content = (item.content || []).map(input => {
      if (input.type !== 'localImage' || !path.isAbsolute(input.path || '')) return input;
      try {
        const stat = fs.statSync(input.path);
        if (!stat.isFile() || stat.size > 40 * 1024 * 1024) return input;
        const key = hash(`${db.pairingToken}:${input.path}`);
        if (!historyImages.has(key)) {
          const bytes = Buffer.alloc(12), fd = fs.openSync(input.path, 'r');
          try { fs.readSync(fd, bytes, 0, 12, 0); } finally { fs.closeSync(fd); }
          const type = imageType(bytes);
          if (!type) return input;
          historyImages.set(key, { path: input.path, mime: type.mime });
        }
        return { type: 'mobileImage', url: `/api/history-images/${key}` };
      } catch { return input; }
    });
  }
  result.eventCursor = journal.cursor();
  return result;
}
const failures = new Map();
const server = http.createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try {
    const host = (req.headers.host || '').toLowerCase();
    if (![config.tailnetHost, 'localhost', '127.0.0.1'].some(h => host === h || host.startsWith(h + ':'))) throw httpError(403, '访问主机不匹配');
    const url = new URL(req.url, 'http://localhost');
    if (!['GET','HEAD'].includes(req.method) && !sameOrigin(req)) throw httpError(403, '请求来源不匹配');
    if (req.method === 'GET' && url.pathname === '/healthz') return json(res, 200, { ok: true, codex: bridge.online });
    const assets = { '/': ['index.html','text/html; charset=utf-8'], '/app.js': ['app.js','text/javascript; charset=utf-8'], '/style.css': ['style.css','text/css; charset=utf-8'], '/replica.css': ['replica.css','text/css; charset=utf-8'], '/icon.svg': ['icon.svg','image/svg+xml'], '/manifest.webmanifest': ['manifest.webmanifest','application/manifest+json'] };
    assets['/sync.css'] = ['sync.css', 'text/css; charset=utf-8'];
    if (req.method === 'GET' && assets[url.pathname]) {
      const [file, type] = assets[url.pathname]; res.writeHead(200, { 'Content-Type': type }); return res.end(fs.readFileSync(path.join(root, 'public', file)));
    }
    if (req.method === 'POST' && url.pathname === '/api/login') {
      const address = req.headers['tailscale-user-login'] || req.socket.remoteAddress;
      const attempt = failures.get(address);
      if (attempt?.count >= 12 && Date.now() - attempt.at < 60000) throw httpError(429, '尝试次数过多，请一分钟后重试');
      const input = await jsonBody(req);
      if (!equal(input.token, db.pairingToken)) { failures.set(address, { count: (attempt?.count || 0) + 1, at: Date.now() }); throw httpError(401, '访问码不正确'); }
      failures.delete(address);
      const session = randomBytes(32).toString('base64url');
      db.sessions = db.sessions.filter(s => s.expires > Date.now()).slice(-19);
      db.sessions.push({ hash: hash(session), expires: Date.now() + 30 * 86400000 }); save();
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      return json(res, 200, { ok: true }, { 'Set-Cookie': `codex_mobile=${session}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000${secure}` });
    }
    if (!authenticated(req)) throw httpError(401, '请使用配对链接或输入访问码');
    if (req.method === 'POST' && url.pathname === '/api/logout') {
      const session = cookies(req.headers.cookie).codex_mobile;
      db.sessions = db.sessions.filter(s => !equal(s.hash, hash(session))); save();
      return json(res, 200, { ok: true }, { 'Set-Cookie': 'codex_mobile=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0' });
    }
    if (req.method === 'GET' && url.pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
      const replay = req.headers['last-event-id'] ? journal.since(req.headers['last-event-id']) : null;
      if (replay) for (const event of replay) res.write(event);
      else res.write(`event: snapshot\ndata: ${JSON.stringify({ pending: [...bridge.pending.values()], runtime: [...runtime].map(([id, rt]) => publicRuntime(id, rt)), settings: db.threadSettings, sharedBackend: sharedStatus(), online: bridge.online })}\n\n`);
      streams.add(res); const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 15000);
      req.on('close', () => { clearInterval(heartbeat); streams.delete(res); }); return;
    }
    if (req.method === 'GET' && url.pathname === '/api/state') {
      await ready();
      const projects = await catalog.projects();
      return json(res, 200, { online: bridge.online, error: lastError, sharedBackend: sharedStatus(), settings: db.threadSettings, defaultCwd: config.defaultCwd, model: currentModel, models, projects, threads: db.threads, pending: [...bridge.pending.values()], runtime: [...runtime].map(([id, rt]) => publicRuntime(id, rt)) });
    }
    if (req.method === 'GET' && url.pathname === '/api/projects') {
      await ready(); return json(res, 200, { data: await catalog.projects() });
    }
    const projectMatch = url.pathname.match(/^\/api\/projects\/([a-zA-Z0-9-]+)\/threads$/);
    if (req.method === 'GET' && projectMatch) {
      await ready();
      const offset = Math.max(0, Number.parseInt(url.searchParams.get('cursor') || '0', 10));
      if (!Number.isFinite(offset)) throw httpError(400, '分页编号无效');
      return json(res, 200, await catalog.projectThreads(projectMatch[1], { offset, query: (url.searchParams.get('q') || '').slice(0,200) }));
    }
    if (req.method === 'GET' && url.pathname === '/api/history') {
      await ready();
      const result = await bridge.call('thread/list', { limit: 30, modelProviders: [], sortKey: 'updated_at', ...(url.searchParams.get('cursor') ? { cursor: url.searchParams.get('cursor') } : {}), ...(url.searchParams.get('q') ? { searchTerm: url.searchParams.get('q').slice(0, 200) } : {}) });
      result.data = result.data.map(thread => catalog.annotate(thread));
      return json(res, 200, result);
    }
    if (req.method === 'POST' && url.pathname === '/api/threads') {
      const input = await jsonBody(req); await ready();
      const project = input.projectId ? await catalog.find(input.projectId) : null;
      const cwd = validCwd(input.cwd || project?.roots[0]?.path);
      const model = input.model || currentModel;
      if (model && !models.some(m => m.id === model)) throw httpError(400, '请选择可用模型');
      const result = await bridge.call('thread/start', { cwd, model, ...(project?.nativeId ? { projectId: project.nativeId } : {}), sandbox: 'workspace-write', approvalPolicy: 'on-request', approvalsReviewer: 'user' });
      const thread = metadata(result.thread, result.model || model);
      thread.projectId = project?.id || null;
      if (thread.projectId) catalog.assignThread(thread.id, thread.projectId);
      db.threads.unshift(thread); save(); catalog.invalidate(); loaded.add(thread.id);
      return json(res, 200, { thread });
    }
    if (req.method === 'POST' && url.pathname === '/api/uploads') {
      const bytes = await body(req, 12 * 1024 * 1024); const type = imageType(bytes);
      if (!type) throw httpError(415, '请选择 PNG、JPEG、WebP 或 GIF 图片；HEIC 请转换为 JPEG');
      const id = randomBytes(16).toString('hex');
      let name = '图片'; try { name = decodeURIComponent(req.headers['x-file-name'] || '图片'); } catch {}
      const item = { id, file: `${id}.${type.ext}`, name: path.basename(name).slice(0, 200), mime: type.mime, size: bytes.length, createdAt: Date.now() };
      fs.writeFileSync(path.join(dataDir, 'uploads', item.file), bytes, { mode: 0o600 });
      db.uploads[id] = item; save(); return json(res, 200, { id, name: item.name, url: `/api/images/${id}`, size: item.size });
    }
    let match;
    if (req.method === 'GET' && (match = url.pathname.match(/^\/api\/history-images\/([a-f0-9]{64})$/))) {
      const item = historyImages.get(match[1]);
      if (!item || !fs.existsSync(item.path)) throw httpError(404, '原始图片已不在电脑上');
      res.writeHead(200, { 'Content-Type': item.mime }); return fs.createReadStream(item.path).pipe(res);
    }
    if (req.method === 'GET' && (match = url.pathname.match(/^\/api\/images\/([a-f0-9]{32})$/))) {
      const item = db.uploads[match[1]]; if (!item) throw httpError(404, '图片不存在');
      res.writeHead(200, { 'Content-Type': item.mime }); return fs.createReadStream(path.join(dataDir, 'uploads', item.file)).pipe(res);
    }
    if ((match = url.pathname.match(/^\/api\/threads\/([a-zA-Z0-9-]+)(?:\/(fork|turns|interrupt|attach|settings))?$/))) {
      const id = match[1], action = match[2]; await ready();
      if (req.method === 'GET' && !action) return json(res, 200, await history(id, url.searchParams.get('cursor')));
      if (req.method === 'POST' && action === 'attach') {
        await ensureThread(id); return json(res, 200, await history(id));
      }
      if (req.method === 'POST' && action === 'settings') {
        const input = await jsonBody(req);
        const model = models.find(m => m.id === input.model);
        if (!model) throw httpError(400, '请选择可用模型');
        const efforts = model.supportedReasoningEfforts.map(e => e.reasoningEffort || e.effort || e);
        if (input.effort && !efforts.includes(input.effort)) throw httpError(400, '该模型不支持这个思考强度');
        await ensureThread(id);
        await bridge.call('thread/settings/update', { threadId: id, model: input.model, ...(input.effort ? { effort: input.effort } : {}) });
        return json(res, 200, { settings: db.threadSettings[id] });
      }
      if (req.method === 'POST' && action === 'fork') {
        const input = await jsonBody(req);
        if (input.turnId && (typeof input.turnId !== 'string' || !/^[a-zA-Z0-9-]{1,100}$/.test(input.turnId))) throw httpError(400, '回答编号无效');
        const source = await bridge.call('thread/read', { threadId: id });
        const sourceProjectId = catalog.annotate(source.thread).uiProjectId;
        const result = await bridge.call('thread/fork', { threadId: id, ...(input.turnId ? { lastTurnId: input.turnId } : {}), excludeTurns: true, sandbox: 'workspace-write', approvalPolicy: 'on-request', approvalsReviewer: 'user' });
        const thread = metadata(result.thread, result.model);
        thread.name = `${(source.thread.name || source.thread.preview || '聊天').slice(0, 45)} · 分支`;
        thread.projectId = sourceProjectId;
        if (sourceProjectId) {
          const project = await catalog.find(sourceProjectId);
          if (project.nativeId) await bridge.call('thread/metadata/update', { threadId: thread.id, projectId: project.nativeId });
          catalog.assignThread(thread.id, sourceProjectId);
        }
        await bridge.call('thread/name/set', { threadId: thread.id, name: thread.name });
        db.threads.unshift(thread); save(); catalog.invalidate(); loaded.add(thread.id); return json(res, 200, { thread });
      }
      let thread = db.threads.find(t => t.id === id);
      if (!canContinue(id)) throw httpError(409, '原生桌面尚未连接共用后端，暂不能接管此聊天。接入后可以直接续聊，无需 Fork。');
      if (req.method === 'POST' && action === 'interrupt') {
        const turnId = getRuntime(id).turnId;
        if (turnId) await bridge.call('turn/interrupt', { threadId: id, turnId });
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && action === 'turns') {
        const input = await jsonBody(req);
        if (typeof input.requestId !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(input.requestId)) throw httpError(400, '消息编号无效');
        const requestKey = `${id}:${input.requestId}`;
        if (db.sends[requestKey]) return json(res, 200, db.sends[requestKey]);
        if (sending.has(id) || getRuntime(id).turnId) throw httpError(409, '这个对话正在运行，请等待完成或停止后发送');
        if (typeof input.text !== 'string' || input.text.length > 100000 || !Array.isArray(input.images) || input.images.length > 6) throw httpError(400, '消息格式不正确，每次最多 6 张图片');
        if (!input.text.trim() && !input.images.length) throw httpError(400, '请输入文字或添加图片');
        const items = input.text.trim() ? [{ type: 'text', text: input.text.trim() }] : [];
        for (const image of input.images) {
          const upload = typeof image === 'string' ? db.uploads[image] : null;
          if (!upload) throw httpError(400, '图片已失效，请重新上传');
          items.push({ type: 'localImage', path: path.join(dataDir, 'uploads', upload.file) });
        }
        sending.add(id);
        try {
          await ensureThread(id);
          if (!thread) { const original = await bridge.call('thread/read', { threadId: id }); thread = metadata(original.thread); db.threads.unshift(thread); }
          const result = await bridge.call('turn/start', { threadId: id, input: items });
          const rt = getRuntime(id);
          if (rt.status === 'idle' || rt.status === 'interrupted') { rt.status = 'running'; rt.turnId = result.turn.id; }
          thread.updatedAt = Date.now() / 1000;
          if (thread.name === '新对话') {
            thread.name = (input.text.trim() || '图片对话').slice(0, 55);
            await bridge.call('thread/name/set', { threadId: id, name: thread.name }).catch(() => {});
          }
          const reply = { turn: { id: result.turn.id, status: result.turn.status }, thread };
          db.sends[requestKey] = reply;
          const keys = Object.keys(db.sends); for (const key of keys.slice(0, Math.max(0, keys.length - 500))) delete db.sends[key];
          save(); return json(res, 200, reply);
        } finally { sending.delete(id); }
      }
    }
    if (req.method === 'POST' && (match = url.pathname.match(/^\/api\/requests\/([^/]+)$/))) {
      const key = decodeURIComponent(match[1]), request = bridge.pending.get(key);
      if (!request) throw httpError(409, '这个请求已经结束');
      if (!canContinue(request.params?.threadId)) throw httpError(403, '此聊天尚未接入共用后端');
      const input = await jsonBody(req);
      bridge.respond(key, approvalResult(request, input)); return json(res, 200, { ok: true });
    }
    throw httpError(404, '页面不存在');
  } catch (error) {
    if (res.headersSent) return res.end();
    json(res, error.status || 500, { error: error.message });
  }
});
server.requestTimeout = 120000;
nativeGateway = new NativeGateway(server, bridge, {
  token: db.nativeToken,
  onRequest: async (method, params, result) => {
    if (['thread/start', 'thread/resume', 'thread/fork'].includes(method) && result?.thread?.id) {
      loaded.add(result.thread.id); recordSettings(result.thread.id, result);
      if (['thread/start','thread/fork'].includes(method)) {
        const projectId = catalog.annotate(result.thread).uiProjectId;
        if (projectId) catalog.assignThread(result.thread.id, projectId);
      }
      catalog.invalidate();
      broadcast('catalogChanged', { threadId: result.thread.id });
    }
  },
});
let catalogVersion = 0;
const catalogWatch = setInterval(() => {
  try { catalog.read(); if (catalog.stateMtime !== catalogVersion) { const hadVersion = catalogVersion; catalogVersion = catalog.stateMtime; if (hadVersion) broadcast('catalogChanged', {}); } } catch {}
}, 2000);
catalogWatch.unref();
nativeGateway.on('clients', status => {
  if (status.desktopConnected) desktopSessionSeen = true;
  fs.writeFileSync(path.join(dataDir, 'native-status.json'), JSON.stringify({ ...status, at: Date.now() }));
  broadcast('sharedBackend', sharedStatus());
});
nativeGateway.on('warning', message => console.error('Native gateway metadata update:', message));
fs.writeFileSync(path.join(dataDir, 'native-status.json'), JSON.stringify({ ...nativeGateway.status(), at: Date.now() }));
fs.writeFileSync(path.join(dataDir, 'desktop-connection.json'), JSON.stringify({ websocketUrl: `ws://127.0.0.1:${config.port}/native/${db.nativeToken}` }, null, 2), { mode: 0o600 });
server.listen(config.port, '127.0.0.1', () => {
  console.log(`Codex Mobile listening at http://127.0.0.1:${config.port}`);
  fs.writeFileSync(path.join(dataDir, 'server.pid'), String(process.pid));
  ready().then(() => console.log('Codex connected')).catch(e => { lastError = e.message; console.error('Codex connection failed:', e.message); });
});
function close() { clearInterval(catalogWatch); nativeGateway.close(); bridge.stop(); catalog.settings?.close(); for (const s of streams) s.end(); server.close(); }
process.on('SIGINT', close); process.on('SIGTERM', close);
