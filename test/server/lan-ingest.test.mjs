// The opt-in network port for physical phones: events in only, with the token. Nothing can be
// read through it, browsers are refused, and without DEVSCOPE_LAN_TOKEN it does not exist.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createEventStore } from '../../src/server/event-store.mjs';
import { createLanIngestServer } from '../../src/server/http-server.mjs';
import { ROOT } from '../helpers.mjs';

const TOKEN = 'a-long-enough-secret-123';
let store, server, base;

before(async () => {
  store = createEventStore();
  server = createLanIngestServer(store, TOKEN);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const post = (headers, body = '{"type":"screen","name":"Home"}') =>
  fetch(base + '/ingest', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });

test('takes an event with the token, and tells the app what to capture', async () => {
  const res = await post({ 'x-devscope-token': TOKEN });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('x-capture'), 'none');
  assert.ok(store.latest(e => e.type === 'screen' && e.name === 'Home'));
});

test('refuses a missing or wrong token, and any browser page', async () => {
  assert.equal((await post({})).status, 401);
  assert.equal((await post({ 'x-devscope-token': TOKEN + 'x' })).status, 401);
  assert.equal((await post({ 'x-devscope-token': TOKEN, origin: 'http://192.168.1.9:3000' })).status, 403);
});

test('nothing can be read or controlled through it', async () => {
  for (const [method, p] of [['GET', '/'], ['GET', '/events'], ['POST', '/clear'], ['POST', '/cmd'], ['POST', '/capture'], ['OPTIONS', '/ingest']]) {
    const res = await fetch(base + p, { method, headers: { 'x-devscope-token': TOKEN, 'x-viewer': '1', 'content-type': 'application/json' }, body: method === 'POST' ? '{}' : undefined });
    assert.equal(res.status, 404, `${method} ${p}`);
  }
});

function serve(env) {
  const child = spawn(process.execPath, [path.join(ROOT, 'bin', 'devscope.mjs'), 'serve'], { env: { ...process.env, ...env }, stdio: ['pipe', 'ignore', 'pipe'] });
  let log = '';
  child.stderr.on('data', d => (log += d));
  return { child, log: () => log, stop: () => (child.stdin.end(), child.kill()) };
}
const until = async (pred, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 25))) if (pred()) return;
  throw new Error('timed out');
};

test('devscope serve opens the network port only with a long enough token', async () => {
  const on = serve({ DEVSCOPE_PORT: '17791', DEVSCOPE_LAN_PORT: '17792', DEVSCOPE_LAN_TOKEN: TOKEN });
  try {
    await until(() => /network port 17792/.test(on.log()));
    const res = await fetch('http://127.0.0.1:17792/ingest', { method: 'POST', headers: { 'content-type': 'application/json', 'x-devscope-token': TOKEN }, body: '{"type":"hello"}' });
    assert.equal(res.status, 204);
  } finally {
    on.stop();
  }
  const short = serve({ DEVSCOPE_PORT: '17793', DEVSCOPE_LAN_PORT: '17794', DEVSCOPE_LAN_TOKEN: 'short' });
  try {
    await until(() => /viewer on/.test(short.log()));
    assert.match(short.log(), /shorter than 16 characters/);
    await assert.rejects(fetch('http://127.0.0.1:17794/ingest', { method: 'POST' }));
  } finally {
    short.stop();
  }
});
