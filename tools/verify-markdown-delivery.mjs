import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const base = process.argv[2] || 'http://127.0.0.1:18765';
const digest = text => createHash('sha256').update(text).digest('hex');
for (const file of ['app.js', 'replica.css']) {
  const response = await fetch(new URL('/' + file, base), { signal: AbortSignal.timeout(10000) });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const actual = await response.text();
  const expected = await readFile(new URL('../public/' + file, import.meta.url), 'utf8');
  assert.equal(digest(actual), digest(expected), file + ' differs from the built files');
  console.log(file + ': HTTP 200, no-store, content verified');
}
