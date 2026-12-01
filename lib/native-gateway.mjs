import { WebSocketServer, WebSocket } from 'ws';
import { EventEmitter } from 'node:events';
import { equal } from './security.mjs';

// The native desktop and browsers share one Codex connection and one set of
// thread writers. Browser access still goes through the authenticated HTTP API.
export class NativeGateway extends EventEmitter {
  constructor(server, bridge, { token, onRequest = async () => {} }) {
    super(); this.bridge = bridge; this.token = token; this.onRequest = onRequest;
    this.clients = new Set();
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 * 1024, perMessageDeflate: false });
    server.on('upgrade', (req, socket, head) => {
      const expected = '/native/' + this.token;
      const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
      // Native Node clients send no Origin. Browser scripts cannot use this
      // powerful local control socket even if they learn its URL.
      if (!local || req.headers.origin || req.headers['x-forwarded-for'] || req.headers['tailscale-user-login'] || !equal(req.url, expected)) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return;
      }
      this.wss.handleUpgrade(req, socket, head, ws => this.accept(ws));
    });
    bridge.on('message', message => this.broadcast(message));
    bridge.on('answered', ({ id, threadId }) => this.broadcast({ method: 'serverRequest/resolved', params: { threadId, requestId: id } }));
    bridge.on('offline', () => { for (const client of this.clients) client.ws.close(1012, 'Codex backend reconnecting'); });
  }
  status() {
    const ready = [...this.clients].filter(c => c.initialized);
    return { connectedClients: ready.length, desktopConnected: ready.some(c => /desktop|chatgpt|codex[-_ ]?app|^codex$/i.test(c.name)) };
  }
  changed() { this.emit('clients', this.status()); }
  send(client, message) {
    if (client.ws.readyState !== WebSocket.OPEN) return;
    if (client.ws.bufferedAmount > 8 * 1024 * 1024) { client.ws.close(1013, 'Client must resynchronize'); return; }
    client.ws.send(JSON.stringify(message));
  }
  broadcast(message) { for (const client of this.clients) if (client.initialized) this.send(client, message); }
  accept(ws) {
    const client = { ws, initialized: false, name: '' }; this.clients.add(client);
    ws.on('error', () => {});
    ws.on('close', () => { this.clients.delete(client); this.changed(); });
    ws.on('message', async (bytes, binary) => {
      let msg;
      try { msg = JSON.parse(bytes.toString()); }
      catch { this.send(client, { id: null, error: { code: -32700, message: 'Invalid JSON message' } }); return; }
      try {
        if (!msg.method) {
          if (!client.initialized) throw Object.assign(new Error('Not initialized'), { code: -32002 });
          if (msg.id !== undefined && msg.result !== undefined) this.bridge.respond(String(msg.id), msg.result);
          else if (msg.id !== undefined && msg.error) this.bridge.reject(String(msg.id), msg.error);
          return;
        }
        if (msg.method === 'initialize') {
          if (client.initialized) throw Object.assign(new Error('Already initialized'), { code: -32600 });
          await this.bridge.start();
          client.name = String(msg.params?.clientInfo?.name || 'native-client').slice(0, 100);
          this.send(client, { id: msg.id, result: this.bridge.initializeResult });
          client.initialized = true; this.changed(); return;
        }
        if (!client.initialized) throw Object.assign(new Error('Not initialized'), { code: -32002 });
        if (msg.method === 'initialized') return;
        if (msg.id === undefined) { this.bridge.send(msg); return; }
        // A client's navigation must not unsubscribe the other clients from
        // the shared upstream event connection.
        const result = msg.method === 'thread/unsubscribe' ? { status: 'unsubscribed' } : await this.bridge.call(msg.method, msg.params || {});
        try { await this.onRequest(msg.method, msg.params || {}, result, client); }
        catch (error) { this.emit('warning', error.message); }
        this.send(client, { id: msg.id, result });
      } catch (error) {
        if (msg.id !== undefined) this.send(client, { id: msg.id, error: { code: Number.isInteger(error.code) ? error.code : -32603, message: error.message, ...(error.data !== undefined ? { data: error.data } : {}) } });
      }
    });
  }
  close() { for (const c of this.clients) c.ws.close(1001, 'Service stopping'); this.wss.close(); }
}
