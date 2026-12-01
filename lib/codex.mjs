import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { EventEmitter } from 'node:events';
import path from 'node:path';

export class CodexBridge extends EventEmitter {
  constructor({ cwd, executable, args } = {}) {
    super();
    this.cwd = cwd;
    this.executable = executable || process.env.CODEX_EXE || path.join(process.env.LOCALAPPDATA || '', 'OpenAI', 'Codex', 'bin', 'codex.exe');
    this.args = args || ['app-server'];
    this.sequence = 0;
    this.waiters = new Map();
    this.pending = new Map();
    this.online = false;
    this.starting = null;
  }
  async start() {
    if (this.online) return;
    if (this.starting) return this.starting;
    this.starting = this.connect().finally(() => { this.starting = null; });
    return this.starting;
  }
  async connect() {
    const child = spawn(this.executable, this.args, { cwd: this.cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.child = child;
    const fail = error => {
      if (this.child !== child) return;
      this.online = false;
      this.starting = null;
      for (const { reject, timer } of this.waiters.values()) { clearTimeout(timer); reject(error); }
      this.waiters.clear();
      this.pending.clear();
      this.emit('offline', error.message);
    };
    child.on('error', fail);
    child.on('exit', (code, signal) => fail(new Error(`Codex 连接已关闭 (${code ?? signal})`)));
    child.stderr.on('data', chunk => this.emit('diagnostic', chunk.toString()));
    createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', line => {
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      if (msg.method) {
        if (msg.id !== undefined) this.pending.set(String(msg.id), msg);
        if (msg.method === 'serverRequest/resolved') this.pending.delete(String(msg.params?.requestId));
        if (msg.method === 'turn/completed') {
          for (const [key, request] of this.pending) {
            if (request.params?.threadId === msg.params?.threadId && request.params?.turnId === msg.params?.turn?.id) this.pending.delete(key);
          }
        }
        this.emit('message', msg);
      } else if (msg.id !== undefined) {
        const waiter = this.waiters.get(msg.id);
        if (!waiter) return;
        this.waiters.delete(msg.id);
        clearTimeout(waiter.timer);
        if (msg.error) waiter.reject(Object.assign(new Error(msg.error.message), { code: msg.error.code, data: msg.error.data }));
        else waiter.resolve(msg.result);
      }
    });
    this.initializeResult = await this.call('initialize', {
      clientInfo: { name: 'codex_mobile_local', title: 'Codex Mobile Local', version: '1.0.0' },
      capabilities: { experimentalApi: true },
    });
    this.send({ method: 'initialized', params: {} });
    this.online = true;
    this.emit('online');
  }
  send(message) {
    if (!this.child?.stdin.writable) throw new Error('Codex 尚未连接');
    this.child.stdin.write(JSON.stringify(message) + '\n');
  }
  call(method, params = {}, timeout = 90000) {
    return new Promise((resolve, reject) => {
      const id = ++this.sequence;
      const timer = setTimeout(() => { this.waiters.delete(id); reject(new Error(`${method} 请求超时，请刷新查看状态后再操作`)); }, timeout);
      this.waiters.set(id, { resolve, reject, timer });
      try { this.send({ id, method, params }); } catch (error) { clearTimeout(timer); this.waiters.delete(id); reject(error); }
    });
  }
  respond(key, result) {
    const request = this.pending.get(String(key));
    if (!request) throw new Error('这个请求已经结束，请刷新页面');
    this.send({ id: request.id, result });
    this.pending.delete(String(key));
    this.emit('answered', { id: request.id, threadId: request.params?.threadId });
  }
  reject(key, error) {
    const request = this.pending.get(String(key));
    if (!request) return;
    this.send({ id: request.id, error }); this.pending.delete(String(key));
    this.emit('answered', { id: request.id, threadId: request.params?.threadId });
  }
  stop() { this.child?.kill(); }
}
