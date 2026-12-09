// The HTTP server, in-process on a free port: bad input must never take it down.
import assert from 'node:assert/strict';
import net from 'node:net';
import { after, before, test } from 'node:test';
import { DEFAULT_PORT } from '../../src/shared/constants.mjs';
import { createEventStore } from '../../src/server/event-store.mjs';
import { MAX_JSON_DEPTH } from '../../src/server/config.mjs';
import { createHttpServer, parseJsonBounded } from '../../src/server/http-server.mjs';
import { normalize } from '../../src/server/normalize.mjs';

let server, port;
const VIEWER_HOST = `localhost:${DEFAULT_PORT}`; // the Host the browser-facing routes accept

before(async () => {
  server = createHttpServer(createEventStore());
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(() => server.close());

/** Sends raw HTTP and returns the status line ('' if the connection was dropped). */
function raw(text) {
  return new Promise(resolve => {
    let out = '';
    const s = net.connect(port, '127.0.0.1', () => s.end(text));
    s.on('data', d => (out += d));
    s.on('close', () => resolve(out.split('\r\n')[0]));
    s.on('error', () => resolve(''));
  });
}

test('a malformed request target is a 400, and the server stays up', async () => {
  assert.match(await raw(`GET //[ HTTP/1.1\r\nHost: ${VIEWER_HOST}\r\nConnection: close\r\n\r\n`), / 400 /);
  assert.match(await raw(`GET / HTTP/1.1\r\nHost: ${VIEWER_HOST}\r\nConnection: close\r\n\r\n`), / 200 /);
});

test('an oversized /ingest body gets its 413 answer', async () => {
  const res = await fetch(`http://127.0.0.1:${port}/ingest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: 'x'.repeat(26 * 1024 * 1024),
  });
  assert.equal(res.status, 413);
});

test('JSON nested too deep is a 400, not a 500', async () => {
  const deep = '['.repeat(100000) + ']'.repeat(100000);
  const res = await fetch(`http://127.0.0.1:${port}/ingest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: `{"type":"api","url":"/x","resBody":${deep}}`,
  });
  assert.equal(res.status, 400);
});

// The limit is DevScope's own, so it is the same on every Node version and OS (JSON.parse's own
// limit is not: it once made the test above pass on some machines and fail on others).
test('JSON depth limit: exactly the limit parses, one more throws, brackets in strings do not count', () => {
  const nest = n => '['.repeat(n) + ']'.repeat(n);
  assert.doesNotThrow(() => parseJsonBounded(nest(MAX_JSON_DEPTH)));
  assert.throws(() => parseJsonBounded(nest(MAX_JSON_DEPTH + 1)), SyntaxError);
  assert.throws(() => parseJsonBounded(`{"a":${nest(MAX_JSON_DEPTH)}}`), SyntaxError);
  const tricky = JSON.stringify({ s: '['.repeat(5000) + '\\"{'.repeat(5000) });
  assert.deepEqual(parseJsonBounded(tricky), JSON.parse(tricky));
});

test('another page may not open the viewer stream', async () => {
  const ok = `GET /events HTTP/1.1\r\nHost: ${VIEWER_HOST}\r\nOrigin: http://evil.example\r\nConnection: close\r\n\r\n`;
  assert.match(await raw(ok), / 403 /);
});

test('request headers are bounded strings; kind must be a string; null numbers use defaults', () => {
  const many = Object.fromEntries(Array.from({ length: 500 }, (_, i) => ['h' + i, 'v']));
  const ev = normalize({ type: 'api', url: '/x', reqHeaders: { ...many, nested: { a: 1 } }, status: null, ts: null });
  assert.equal(Object.keys(ev.reqHeaders).length, 100);
  assert.equal('nested' in ev.reqHeaders, false);
  assert.equal(ev.status, 0);
  assert.ok(ev.ts > 0, 'ts: null falls back to now, not 1970');
  assert.equal(normalize({ type: 'ev', kind: ['console'] }), null);
});
