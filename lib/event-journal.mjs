import { randomBytes } from 'node:crypto';
export class EventJournal {
  constructor({ maxEvents = 1500, maxBytes = 8 * 1024 * 1024 } = {}) {
    this.epoch = randomBytes(6).toString('hex'); this.sequence = 0; this.events = []; this.bytes = 0; this.maxEvents = maxEvents; this.maxBytes = maxBytes;
  }
  append(type, payload) {
    const id = `${this.epoch}:${++this.sequence}`;
    const wire = `id: ${id}\nevent: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
    const bytes = Buffer.byteLength(wire); this.events.push({ id, wire, bytes }); this.bytes += bytes;
    while (this.events.length > this.maxEvents || this.bytes > this.maxBytes) this.bytes -= this.events.shift().bytes;
    return wire;
  }
  since(id) {
    const at = this.events.findIndex(e => e.id === id);
    return at < 0 ? null : this.events.slice(at + 1).map(e => e.wire);
  }
  cursor() { return `${this.epoch}:${this.sequence}`; }
}
