// The web client against a real viewer server, in a simulated browser: API calls, screens,
// FormData, failures and masking arrive in the viewer; websites are refused.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../helpers.mjs';

const PORT = 17788;
const VIEW = `http://127.0.0.1:${PORT}`;
const APP_ORIGIN = 'http://localhost:5173';
let server, api, apiPort, tmp, realFetch;
const seen = [];

const until = async (pred, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 25))) if (pred()) return;
  throw new Error('timed out');
};

before(async () => {
  server = spawn(process.execPath, [path.join(ROOT, 'bin', 'devscope.mjs'), 'serve'], { env: { ...process.env, DEVSCOPE_PORT: String(PORT) }, stdio: ['pipe', 'ignore', 'pipe'] });
  await new Promise((resolve, reject) => {
    server.stderr.on('data', d => /viewer on/.test(String(d)) && resolve());
    server.on('exit', c => reject(new Error('server exited ' + c)));
  });
  api = http.createServer((q, r) => {
    let b = '';
    q.on('data', c => (b += c));
    q.on('end', () => {
      r.writeHead(q.url.includes('fail') ? 500 : 200, { 'content-type': 'application/json' });
      r.end(JSON.stringify({ ok: true, token: 'abc', got: b.length }));
    });
  });
  await new Promise(r => api.listen(0, '127.0.0.1', r));
  apiPort = api.address().port;

  // viewer stream (what the viewer page receives)
  const res = await fetch(VIEW + '/events', { headers: { host: `localhost:${PORT}` } });
  (async () => {
    const dec = new TextDecoder();
    let buf = '';
    for await (const chunk of res.body) {
      buf += dec.decode(chunk);
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const m = /^data: (.*)$/m.exec(buf.slice(0, i));
        buf = buf.slice(i + 2);
        if (m) seen.push(JSON.parse(m[1]));
      }
    }
  })().catch(() => {});

  // a minimal browser
  let href = `${APP_ORIGIN}/orders/123`;
  const g = globalThis;
  g.window = g;
  g.addEventListener = () => {};
  g.document = { referrer: '' };
  Object.defineProperty(g, 'location', { configurable: true, get: () => { const u = new URL(href); return { href, pathname: u.pathname, hash: u.hash, host: u.host, origin: u.origin }; } });
  g.history = { pushState: (_d, _t, url) => (href = new URL(url, href).href), replaceState: (_d, _t, url) => (href = new URL(url, href).href) };
  realFetch = g.fetch; // a browser adds Origin to cross-origin requests
  g.fetch = (u, init = {}) => realFetch(u, { ...init, headers: { ...Object.fromEntries(new Headers(init.headers || {})), origin: APP_ORIGIN } });

  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devscope-e2e-'));
  const js = path.join(tmp, 'devscope.mjs');
  fs.writeFileSync(js, stripTypeScriptTypes(fs.readFileSync(path.join(ROOT, 'clients/web/devscope.ts'), 'utf8'), { mode: 'strip' }));
  const { installDevScope } = await import(pathToFileURL(js).href);
  // the client's heartbeat timer must not keep this test process alive (a browser tab doesn't care)
  const realSetInterval = g.setInterval;
  g.setInterval = (fn, ms) => realSetInterval(fn, ms).unref();
  installDevScope({ url: VIEW, mask: true });
  g.setInterval = realSetInterval;
});

after(() => {
  server.stdin.end(); // the server exits when its MCP client goes away
  server.kill();
  api.closeAllConnections();
  api.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('API calls, screens and failures reach the viewer, masked', async () => {
  const base = `http://127.0.0.1:${apiPort}`;
  await fetch(`${base}/menu?token=SECRET&x=1`, { method: 'POST', headers: { authorization: 'Bearer XYZ', 'content-type': 'application/json' }, body: JSON.stringify({ password: 'p', item: 2 }) });
  history.pushState({}, '', '/cart');
  const fd = new FormData();
  fd.append('note', 'hi');
  fd.append('file', new Blob(['abc'], { type: 'text/plain' }), 'a.txt');
  await fetch(`${base}/upload`, { method: 'POST', body: fd });
  await fetch(`${base}/fail`);
  await fetch('http://127.0.0.1:1/down').catch(() => {});
  await until(() => seen.filter(e => e.type === 'api').length >= 4);

  const screens = seen.filter(e => e.type === 'screen').map(e => e.name);
  assert.deepEqual(screens.slice(0, 2), ['/orders/:id', '/cart']);
  // events arrive as calls finish; the viewer orders them by start (order), so do the same
  const [menu, upload, fail, down] = seen.filter(e => e.type === 'api').sort((a, b) => a.order - b.order);

  assert.equal(menu.method, 'POST');
  assert.equal(menu.status, 200);
  assert.equal(menu.screen, '/orders/:id');
  assert.match(menu.url, /token=\*\*\*&x=1$/);
  assert.equal(menu.reqHeaders.authorization, '***');
  assert.deepEqual(JSON.parse(menu.reqBody), { password: '***', item: 2 });
  assert.equal(JSON.parse(menu.resBody).token, '***');
  assert.equal(menu.masked, true);

  assert.equal(upload.screen, '/cart');
  assert.deepEqual(JSON.parse(upload.reqBody).__formData, [{ name: 'note', value: 'hi' }, { name: 'file', file: { name: 'a.txt', type: 'text/plain', size: 3 } }]);
  assert.equal(fail.status, 500);
  assert.equal(down.status, 0);
  assert.ok(down.error);
});

test('the viewer refuses pages from other websites', async () => {
  const pre = await realFetch(VIEW + '/ingest', { method: 'OPTIONS', headers: { origin: 'https://evil.com' } });
  assert.equal(pre.status, 403);
  const post = await realFetch(VIEW + '/ingest', { method: 'POST', headers: { origin: 'https://evil.com', 'content-type': 'application/json' }, body: '{"type":"hello"}' });
  assert.equal(post.status, 403);
  const ok = await realFetch(VIEW + '/ingest', { method: 'OPTIONS', headers: { origin: APP_ORIGIN } });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-origin'), APP_ORIGIN);
  const native = await realFetch(VIEW + '/ingest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"type":"hello"}' });
  assert.equal(native.status, 204, 'React Native (no Origin) is unaffected');
  assert.equal(native.headers.get('x-capture'), 'none');
});
