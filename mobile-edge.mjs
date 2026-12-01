import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMobileEdge } from './lib/mobile-edge.mjs';
import { ownedEmptyHistory } from './lib/thread-history.mjs';
const root = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8'));
const edge = JSON.parse(fs.readFileSync(path.join(root, 'data/mobile-edge.json'), 'utf8'));
const server = createMobileEdge({ upstreamPort: config.port, hostname: config.tailnetHost, aliases: edge.aliases,
  recoverEmptyThread: id => {
    const db = JSON.parse(fs.readFileSync(path.join(root, 'data/state.json'), 'utf8'));
    const sharedBackend = JSON.parse(fs.readFileSync(path.join(root, 'data/native-status.json'), 'utf8'));
    return ownedEmptyHistory(db, id, sharedBackend);
  }
});
server.listen(edge.port, '127.0.0.1', () => {
  fs.writeFileSync(path.join(root, 'data/mobile-edge.pid'), String(process.pid));
  console.log('Mobile entry listening at 127.0.0.1:' + edge.port);
});
process.on('SIGTERM', () => server.close());
process.on('SIGINT', () => server.close());
