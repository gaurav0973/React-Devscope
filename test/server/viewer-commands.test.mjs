// Claude's tools on the viewer: results are only constant keys; POST /cmd is guarded like
// /clear; a viewer tab that stops reading is let go instead of buffering forever.
import assert from 'node:assert/strict';
import http from 'node:http';
import { PassThrough } from 'node:stream';
import { after, before, test } from 'node:test';
import { MAX_STREAM_BACKLOG } from '../../src/server/config.mjs';
import { createEventStore } from '../../src/server/event-store.mjs';
import { createHttpServer } from '../../src/server/http-server.mjs';
import { RESULTS, runViewerCommand } from '../../src/server/viewer-commands.mjs';
import { DEFAULT_PORT } from '../../src/shared/constants.mjs';

let store, server, port;
before(async () => {
  store = createEventStore();
  server = createHttpServer(store);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(() => server.close());

/** POST with node:http (fetch does not let a test choose the Host header). */
function request(method, pathname, headers, body = '') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: pathname, headers: { host: `localhost:${DEFAULT_PORT}`, ...headers } }, res => {
      let text = '';
      res.on('data', c => (text += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, json: () => JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
const cmd = (body, headers = {}) => request('POST', '/cmd', { 'content-type': 'application/json', 'x-viewer': '1', ...headers }, JSON.stringify(body));

/** A fake viewer stream: records what is written, and can pretend to be stalled. */
function fakeViewer(stalledBytes = 0) {
  const s = new PassThrough();
  const got = [];
  s.write = chunk => (got.push(String(chunk)), true);
  s.unsent = stalledBytes;
  Object.defineProperty(s, 'writableLength', { get: () => s.unsent });
  s.got = got;
  s.ended = false;
  s.end = () => (s.ended = true);
  return s;
}

test('results are constant keys; no viewer open is "closed"', () => {
  store.push({ type: 'api', url: 'https://x.test/menu', status: 500 });
  assert.equal(runViewerCommand(store, 'show_failures', {}), 'closed');
  const v = fakeViewer();
  store.clients.add(v);
  assert.equal(runViewerCommand(store, 'show_api_call', { urlContains: '/menu' }), 'shown');
  assert.equal(runViewerCommand(store, 'show_api_call', { urlContains: '/nothing' }), 'none');
  assert.equal(runViewerCommand(store, 'no_such_tool', {}), 'error');
  for (const r of ['shown', 'none', 'closed', 'cleared', 'error']) assert.ok(RESULTS.includes(r));
  assert.match(v.got.at(-1), /"type":"cmd","action":"call"/);
  store.clients.delete(v);
});

test('POST /cmd runs a tool for a second DevScope process and answers only the key', async () => {
  const v = fakeViewer();
  store.clients.add(v);
  const res = await cmd({ tool: 'filter_viewer', args: { text: 'orders' } });
  assert.equal(res.status, 200);
  assert.equal(res.headers['x-devscope'], '1');
  assert.deepEqual(await res.json(), { result: 'shown' });
  assert.match(v.got.at(-1), /"action":"filter","text":"orders"/);
  store.clients.delete(v);
});

test('POST /cmd is refused without x-viewer, with a foreign Host, or for unknown tools', async () => {
  assert.equal((await cmd({ tool: 'clear_viewer' }, { 'x-viewer': '' })).status, 403);
  assert.equal((await cmd({ tool: 'clear_viewer' }, { host: 'evil.example' })).status, 403);
  assert.equal((await cmd({ tool: 'constructor' })).status, 400);
  const pre = await request('OPTIONS', '/cmd', { origin: 'https://evil.example' });
  assert.notEqual(pre.status, 204, 'no CORS preflight, so no web page can call it');
});

test('a stalled viewer stream is closed instead of buffering forever; a large replay alone is fine', () => {
  const replayed = fakeViewer(0);
  store.replay(replayed);
  replayed.dsBacklog = MAX_STREAM_BACKLOG; // as if its replay was still unsent
  replayed.unsent = MAX_STREAM_BACKLOG + 10;
  const stalled = fakeViewer(MAX_STREAM_BACKLOG + 1);
  store.clients.add(replayed);
  store.clients.add(stalled);
  store.push({ type: 'screen', name: 'Home' });
  assert.ok(stalled.ended && !store.clients.has(stalled), 'stalled viewer let go (it reconnects and gets a replay)');
  assert.ok(!replayed.ended && store.clients.has(replayed));
  store.clients.delete(replayed);
});
