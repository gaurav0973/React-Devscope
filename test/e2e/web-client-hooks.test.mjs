// The web client in a fake browser (no viewer process): bugs found in its hooks and masking,
// one assertion each, so they stay fixed. The client keeps module state, so one install serves
// every test in this file.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { pathToFileURL } from 'node:url';
import { before, test } from 'node:test';
import { ROOT } from '../helpers.mjs';

process.removeAllListeners('warning'); // Node's "type stripping is experimental" notice
const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
const posted = [];
const unhandled = [];
let installThrew = null;
let pulled = 0; // bytes the /big download has produced

/** A 20 MB download without content-length, 64 KB a millisecond (a slow network). */
function bigResponse() {
  const chunk = new TextEncoder().encode('x'.repeat(64 * 1024));
  const stream = new ReadableStream({
    async pull(c) {
      await tick(1);
      if (pulled >= 20 * 1024 * 1024) return c.close();
      pulled += chunk.length;
      c.enqueue(chunk);
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/plain' } });
}

class FakeXHR {
  static n = 0;
  constructor() { this.l = {}; this.readyState = 0; this.status = 0; this.responseType = ''; this.responseText = ''; }
  addEventListener(t, f) { (this.l[t] ||= []).push(f); }
  open() { this.readyState = 1; }
  setRequestHeader() {}
  send() {
    setTimeout(() => {
      this.status = 200;
      this.responseText = '{"n":' + ++FakeXHR.n + '}';
      this.readyState = 4;
      for (const t of ['load', 'loadend']) (this.l[t] || []).forEach(f => f());
    }, 5);
  }
}
class FakeWS {
  constructor(url) { this.url = url; this.l = {}; this.protocol = ''; }
  addEventListener(t, f) { (this.l[t] ||= []).push(f); }
  send() {}
  emit(t, e) { (this.l[t] || []).forEach(f => f(e)); }
}

before(async () => {
  const g = globalThis;
  g.window = g;
  g.addEventListener = () => {};
  g.document = { referrer: 'http://idp.example/login?session=SESS123' };
  const href = 'http://localhost:5173/cb#access_token=SECRETTOKEN&token_type=bearer';
  Object.defineProperty(g, 'location', { configurable: true, get: () => { const u = new URL(href); return { href, pathname: u.pathname, hash: u.hash, host: u.host, origin: u.origin }; } });
  g.history = { pushState() {}, replaceState() {} };
  g.XMLHttpRequest = FakeXHR;
  g.WebSocket = FakeWS;
  const shared = new Response('{"a":1}', { headers: { 'content-type': 'application/json' } });
  const appFetch = async (u, init) => {
    const url = u instanceof Request ? u.url : String(u);
    if (url.startsWith('http://localhost:7788')) {
      posted.push(JSON.parse(init.body));
      return new Response(null, { status: 204, headers: { 'x-capture': 'console,realtime,links' } });
    }
    if (url.endsWith('/shared')) return shared; // the same Response handed out twice
    if (url.includes('/big?')) return bigResponse();
    if (u instanceof Request) await u.text();
    return new Response('{"ok":1}', { headers: { 'content-type': 'application/json' } });
  };
  // a page that froze window.fetch (SES lockdown…): install must not throw into the app
  Object.defineProperty(g, 'fetch', { value: appFetch, writable: false, configurable: true });
  const realSetInterval = g.setInterval;
  g.setInterval = (f, ms) => realSetInterval(f, ms).unref();
  process.on('unhandledRejection', e => unhandled.push(e));

  const js = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'devscope-client-')), 'devscope.mjs');
  fs.writeFileSync(js, stripTypeScriptTypes(fs.readFileSync(path.join(ROOT, 'clients/web/devscope.ts'), 'utf8'), { mode: 'strip' }));
  const { installDevScope } = await import(pathToFileURL(js));
  try {
    installDevScope({ mask: true, ignoreUrls: [/analytics/g, 'ignored.test'] });
  } catch (e) {
    installThrew = e;
  }
  await tick();
  // fetch stayed frozen, so hook the app's calls by letting fetch be replaced from here on
  Object.defineProperty(g, 'fetch', { value: appFetch, writable: true, configurable: true });
});

test('install with a read-only window.fetch does not throw into the app', () => {
  assert.equal(installThrew, null);
});

test('masking: URL fragment and referrer', () => {
  const link = posted.find(e => e.kind === 'link');
  assert.equal(link.name, 'http://localhost:5173/cb#access_token=***&token_type=***');
  assert.equal(link.label, 'from http://idp.example/login?session=***');
});

test('XHR reused for two requests: two events, each with its own body', async () => {
  const x = new XMLHttpRequest();
  x.open('GET', 'http://api.test/x1');
  x.send();
  await tick();
  x.open('GET', 'http://api.test/x2');
  x.send();
  await tick(80);
  const calls = posted.filter(e => e.type === 'api' && /\/x[12]$/.test(e.url));
  assert.deepEqual(calls.map(e => [e.url.slice(-2), JSON.parse(e.resBody).n]), [['x1', 1], ['x2', 2]]);
});

test('sockets honour ignoreUrls; the app\'s own /ws socket is captured', async () => {
  new WebSocket('ws://localhost:5173/ws').emit('message', { data: 'app' });
  new WebSocket('wss://ignored.test/feed').emit('message', { data: 'no' });
  await tick();
  assert.deepEqual(posted.filter(e => e.kind === 'socket').map(e => e.name), ['ws://localhost:5173/ws']);
});

// The checks below need the fetch hook, which the frozen window.fetch kept out. Install it on a
// fresh writable window by re-running the hook through a second module instance.
test('fetch: masking, headers, Request bodies, ignored URLs, unreadable bodies', async () => {
  const js = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'devscope-client-')), 'devscope.mjs');
  fs.writeFileSync(js, stripTypeScriptTypes(fs.readFileSync(path.join(ROOT, 'clients/web/devscope.ts'), 'utf8'), { mode: 'strip' }));
  delete globalThis.__DEVSCOPE__;
  const { installDevScope } = await import(pathToFileURL(js) + '?second');
  installDevScope({ mask: true, ignoreUrls: [/analytics/g] });
  await tick();
  const post = (url, body, headers) => fetch(url, { method: 'POST', body, headers });

  let deep = { password: 'DEEP' };
  for (let i = 0; i < 22; i++) deep = { a: deep };
  await post('http://api.test/deep', JSON.stringify(deep), { 'content-type': 'application/json' });
  await post('http://api.test/form', 'password=PW1&user=x&');
  await post('http://api.test/author', JSON.stringify({ author: { name: 'Ann' }, cardinality: 3, accessToken: 't' }));
  const fd = new FormData();
  fd.append('password', 'FD');
  await fetch(new Request('http://api.test/kyform', { method: 'POST', body: fd }));
  await fetch(new Request('http://api.test/hdr', { headers: { 'x-a': '1' } }), { headers: { 'x-b': '2' } });
  for (let i = 0; i < 4; i++) await fetch('http://analytics.test/hit?i=' + i);
  await (await fetch('http://api.test/shared')).text();
  await fetch('http://api.test/shared'); // body already used: DevScope must not raise
  await tick(80);

  const by = suffix => posted.find(e => e.type === 'api' && e.url.endsWith(suffix));
  assert.doesNotMatch(by('/deep').reqBody, /DEEP/);
  assert.equal(by('/form').reqBody, 'password=***&user=x&');
  assert.deepEqual(JSON.parse(by('/author').reqBody), { author: { name: 'Ann' }, cardinality: 3, accessToken: '***' });
  assert.deepEqual(JSON.parse(by('/kyform').reqBody).__formData[0], { name: 'password', value: '***' });
  assert.deepEqual(by('/hdr').reqHeaders, { 'x-b': '2' });
  assert.equal(posted.filter(e => e.type === 'api' && e.url.includes('analytics')).length, 0);
  assert.deepEqual(unhandled, []);
});

test('a download the app cancels is not read on by DevScope', async () => {
  for (const how of ['reader', 'iterator']) {
    pulled = 0;
    const res = await fetch('http://api.test/big?how=' + how);
    if (how === 'reader') {
      const r = res.body.getReader();
      await r.read();
      await r.cancel();
    } else {
      for await (const _chunk of res.body) break; // leaving the loop cancels the body
    }
    await tick(150);
    const after = pulled;
    await tick(150);
    assert.ok(after < 2 * 1024 * 1024, `${how}: only the start was downloaded (${after} bytes)`);
    assert.equal(pulled, after, `${how}: the download stopped`);
    const ev = posted.find(e => e.type === 'api' && e.url.endsWith('/big?how=' + how));
    assert.equal(ev && ev.resBody, '[body omitted: the app cancelled the download]');
  }
  assert.deepEqual(unhandled, []);
});
