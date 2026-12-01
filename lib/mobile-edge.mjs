import http from 'node:http';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { gzipSync } from 'node:zlib';
import { isUnmaterializedHistory } from './thread-history.mjs';

// Only the selected chat needs message bodies; /api/threads/:id supplies them.
export function compactSnapshot(value) {
  if (!Array.isArray(value?.runtime)) return value;
  return { ...value, runtime: value.runtime.map(({ items, ...summary }) => summary) };
}

export class SnapshotStream extends Transform {
  constructor() { super(); this.buffer = ''; this.setDefaultEncoding('utf8'); this.decoder = new TextDecoder(); }
  emitEvent(event) {
    const lines = event.split('\n');
    if (lines.some(line => line.trim() === 'event: snapshot')) {
      const data = lines.filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
      const compact = JSON.stringify(compactSnapshot(JSON.parse(data)));
      this.push(lines.filter(line => !line.startsWith('data:')).join('\n') + '\ndata: ' + compact + '\n\n');
    } else this.push(event + '\n\n');
  }
  _transform(chunk, encoding, callback) {
    try {
      this.buffer += this.decoder.decode(chunk, { stream: true });
      let end;
      while ((end = this.buffer.indexOf('\n\n')) >= 0) {
        this.emitEvent(this.buffer.slice(0, end)); this.buffer = this.buffer.slice(end + 2);
      }
      if (Buffer.byteLength(this.buffer) > 32 * 1024 * 1024) throw new Error('Event exceeds size limit');
      callback();
    } catch (error) { callback(error); }
  }
  _flush(callback) {
    this.buffer += this.decoder.decode();
    if (this.buffer) this.push(this.buffer);
    callback();
  }
}

export function createMobileEdge({ upstreamPort, hostname, aliases = [], recoverEmptyThread }) {
  const accepted = new Set([hostname, '127.0.0.1', 'localhost', ...aliases]);
  return http.createServer(async (req, res) => {
    res.setHeader('X-Codex-Mobile-Entry', '1');
    const fail = (status, message) => {
      if (res.destroyed) return;
      if (res.headersSent) { res.destroy(); return; }
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify({ error: message }));
    };
    let host;
    try { host = new URL('http://' + req.headers.host).hostname; } catch { return fail(400, '访问地址无效'); }
    if (!accepted.has(host)) return fail(403, '访问主机不匹配');
    const headers = { ...req.headers, host: hostname, 'accept-encoding': 'identity' };
    if (!['GET', 'HEAD'].includes(req.method)) {
      let origin;
      try { origin = new URL(req.headers.origin); } catch { return fail(403, '请求来源不匹配'); }
      if (!['http:', 'https:'].includes(origin.protocol) || origin.host !== req.headers.host) return fail(403, '请求来源不匹配');
      headers.origin = origin.protocol + '//' + hostname;
    }
    delete headers.connection;
    const upstream = http.request({ hostname: '127.0.0.1', port: upstreamPort, path: req.url, method: req.method, headers });
    let response;
    upstream.on('error', () => fail(502, '本机服务暂时无法连接，请稍后重试'));
    req.on('aborted', () => upstream.destroy());
    res.on('close', () => { if (!res.writableEnded) { upstream.destroy(); response?.destroy(); } });
    upstream.on('response', async incoming => {
      response = incoming;
      try {
        const outputHeaders = { ...incoming.headers, 'cache-control': 'no-store' };
        delete outputHeaders.connection;
        delete outputHeaders['transfer-encoding'];
        const type = String(incoming.headers['content-type'] || '');
        if (type.startsWith('text/event-stream')) {
          delete outputHeaders['content-length'];
          res.writeHead(incoming.statusCode, outputHeaders); res.flushHeaders();
          await pipeline(incoming, new SnapshotStream(), res);
        } else if (/^(?:application\/json|text\/|application\/(?:javascript|manifest\+json))/.test(type)) {
          const chunks = []; let bytes = 0;
          for await (const chunk of incoming) {
            bytes += chunk.length;
            if (bytes > 40 * 1024 * 1024) throw new Error('Response exceeds size limit');
            chunks.push(chunk);
          }
          let body = Buffer.concat(chunks);
          let status = incoming.statusCode;
          const route = req.url.split('?')[0];
          const history = route.match(/^\/api\/threads\/([a-zA-Z0-9-]+)(?:\/attach)?$/);
          // Compatibility for a shared backend that is already running. Recover
          // only this exact error, after backend auth, for a known owned thread.
          if (status === 500 && history && /application\/json/.test(type) && recoverEmptyThread &&
              ((req.method === 'GET' && !route.endsWith('/attach')) || (req.method === 'POST' && route.endsWith('/attach')))) {
            const failure = JSON.parse(body);
            if (isUnmaterializedHistory(failure.error)) {
              const recovered = recoverEmptyThread(history[1]);
              if (recovered) { body = Buffer.from(JSON.stringify(recovered)); status = 200; }
            }
          }
          if (req.url.split('?')[0] === '/api/state' && incoming.statusCode === 200) body = Buffer.from(JSON.stringify(compactSnapshot(JSON.parse(body))));
          if (/\bgzip\b/.test(req.headers['accept-encoding'] || '') && body.length > 512) {
            body = gzipSync(body); outputHeaders['content-encoding'] = 'gzip'; outputHeaders.vary = 'Accept-Encoding';
          }
          outputHeaders['content-length'] = String(body.length);
          res.writeHead(status, outputHeaders); res.end(body);
        } else { res.writeHead(incoming.statusCode, outputHeaders); await pipeline(incoming, res); }
      } catch { fail(502, '数据传输中断，请重试连接'); }
    });
    req.pipe(upstream);
  });
}
