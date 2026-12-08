// The React Native client against a real viewer server, in a simulated React Native runtime:
// XMLHttpRequest that answers fetch with Blobs (as React Native's whatwg-fetch asks for), FormData
// with _parts, React Navigation refs, ErrorUtils. The client keeps module state, so one install
// serves every test in this file.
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

process.removeAllListeners('warning'); // Node's "type stripping is experimental" notice
const PORT = 17789;
const VIEW = `http://127.0.0.1:${PORT}`;
let server, api, base, tmp, ds;
const seen = [];
const rn = { wrapper: null, globalHandlerCalls: [] };

const until = async (pred, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 25))) if (pred()) return;
  throw new Error('timed out');
};
const apiCalls = () => seen.filter(e => e.type === 'api').sort((a, b) => a.order - b.order);

/** React Native's XMLHttpRequest, enough of it: events in RN's order, Blob responses. */
class RNXHR {
  constructor() { this.l = {}; this.readyState = 0; this.status = 0; this.responseType = ''; this.responseText = ''; this.response = null; this.headers = {}; this.timeout = 0; }
  addEventListener(t, f) { (this.l[t] ||= []).push(f); }
  emit(t) { (this.l[t] || []).forEach(f => f({ type: t })); const on = this['on' + t]; if (on) on({ type: t }); }
  open(method, url) { this.method = method; this.url = url; this.readyState = 1; this.reqHeaders = {}; }
  setRequestHeader(k, v) { this.reqHeaders[k] = v; }
  getResponseHeader(k) { return this.headers[k.toLowerCase()] ?? null; }
  send(body) {
    const b = body && body._parts ? 'multipart' : body;
    globalThis.__nodeFetch(this.url, { method: this.method, headers: this.reqHeaders, body: this.method === 'GET' ? undefined : b }).then(
      async res => {
        this.status = res.status;
        this.headers = Object.fromEntries(res.headers);
        this.readyState = 2;
        this.emit('readystatechange');
        const text = await res.text();
        if (this.responseType === 'blob') this.response = new Blob([text], { type: res.headers.get('content-type') || '' });
        else this.responseText = text;
        this.readyState = 4;
        this.emit('readystatechange');
        this.emit('load');
        this.emit('loadend');
      },
      () => {
        this.readyState = 4;
        this.emit('readystatechange');
        this.emit('error');
        this.emit('loadend');
      },
    );
  }
}

/** React Native's fetch: the whatwg-fetch polyfill, on XMLHttpRequest with responseType blob. */
function rnFetch(url, init = {}) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open(init.method || 'GET', url);
    for (const [k, v] of Object.entries(init.headers || {})) x.setRequestHeader(k, v);
    x.responseType = 'blob';
    x.onload = () => resolve({ status: x.status, blob: () => Promise.resolve(x.response), text: () => x.response.text() });
    x.onerror = () => reject(new TypeError('Network request failed'));
    x.send(init.body ?? null);
  });
}
rnFetch.polyfill = true;

class RNFormData {
  constructor() { this._parts = []; }
  append(k, v) { this._parts.push([k, v]); }
}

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
      r.end(JSON.stringify({ ok: true, path: q.url, token: 'abc', got: b.length }));
    });
  });
  await new Promise(r => api.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${api.address().port}`;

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

  // the React Native runtime
  const g = globalThis;
  g.XMLHttpRequest = RNXHR;
  g.FormData = RNFormData;
  g.FileReader = class { readAsText(b) { b.text().then(t => { this.result = t; this.onload(); }); } };
  g.ErrorUtils = { h: (e, fatal) => rn.globalHandlerCalls.push([e.message, fatal]), getGlobalHandler() { return this.h; }, setGlobalHandler(f) { this.h = f; } };
  g.__nodeFetch = g.fetch;
  g.fetch = rnFetch;

  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devscope-native-'));
  const mod = (name, src) => {
    const d = path.join(tmp, 'node_modules', name);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name, type: 'module', exports: './index.mjs' }));
    fs.writeFileSync(path.join(d, 'index.mjs'), src);
  };
  mod('react', 'export const createElement = (type, props, ...children) => ({ type, props, children });\n');
  mod('react-native', [
    'export const AppRegistry = { setWrapperComponentProvider(f) { globalThis.__rnWrapper = f; } };',
    "export const AppState = { addEventListener() { return { remove() {} }; } };",
    "export const Linking = { openURL: async () => true, getInitialURL: async () => null, addEventListener() { return { remove() {} }; } };",
    "export const NativeModules = { SourceCode: { scriptURL: 'http://localhost:8081/index.bundle?platform=android' } };",
    "export const Platform = { OS: 'android' };",
    "export const View = 'View';",
  ].join('\n'));
  const js = path.join(tmp, 'devscope.mjs');
  fs.writeFileSync(js, stripTypeScriptTypes(fs.readFileSync(path.join(ROOT, 'clients/native/devscope.ts'), 'utf8'), { mode: 'strip' }));
  ds = await import(pathToFileURL(js).href);
  const realSetInterval = g.setInterval;
  g.setInterval = (fn, ms) => realSetInterval(fn, ms).unref(); // the heartbeat must not keep the test alive
  ds.installDevScope({ url: VIEW, mask: true, sensitiveKeys: ['customerid'] });
  g.setInterval = realSetInterval;
  rn.wrapper = g.__rnWrapper;
});

after(() => {
  server.stdin.end();
  server.kill();
  api.closeAllConnections();
  api.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('fetch (Blob responses), XHR, FormData and failures reach the viewer once each, masked', async () => {
  await fetch(`${base}/menu?token=SECRET&x=1`, { method: 'POST', headers: { authorization: 'Bearer XYZ', 'content-type': 'application/json' }, body: JSON.stringify({ password: 'p', customerId: 7, item: 2 }) });
  const x = new XMLHttpRequest();
  x.open('GET', `${base}/xhr`);
  await new Promise(r => { x.onload = r; x.send(); });
  const fd = new FormData();
  fd.append('note', 'hi');
  fd.append('photo', { uri: 'file:///data/img/p.jpg', name: 'p.jpg', type: 'image/jpeg' });
  await fetch(`${base}/upload`, { method: 'POST', body: fd });
  await fetch(`${base}/fail`);
  await fetch('http://127.0.0.1:1/down').catch(() => {});
  await until(() => apiCalls().length >= 5);
  await new Promise(r => setTimeout(r, 100));

  const calls = apiCalls();
  assert.equal(calls.length, 5, 'fetch runs on XMLHttpRequest: each call shows once, not twice');
  const [menu, xhr, upload, fail, down] = calls;
  assert.equal(menu.method, 'POST');
  assert.equal(menu.status, 200);
  assert.match(menu.url, /token=\*\*\*&x=1$/);
  assert.equal(menu.reqHeaders.authorization, '***');
  assert.deepEqual(JSON.parse(menu.reqBody), { password: '***', customerId: '***', item: 2 });
  const body = JSON.parse(menu.resBody); // read from the Blob with FileReader
  assert.equal(body.token, '***');
  assert.equal(body.path, '/menu?token=SECRET&x=1');
  assert.equal(JSON.parse(xhr.resBody).path, '/xhr');
  assert.deepEqual(JSON.parse(upload.reqBody).__formData, [{ name: 'note', value: 'hi' }, { name: 'photo', file: { name: 'p.jpg', type: 'image/jpeg', size: null } }]);
  assert.equal(fail.status, 500);
  assert.equal(down.status, 0);
  assert.ok(down.error);
});

test('React Navigation: screen changes become screens, and later calls carry the screen', async () => {
  const listeners = [];
  let route = 'Home';
  const ref = { isReady: () => true, getCurrentRoute: () => ({ name: route }), addListener: (t, f) => listeners.push(f) };
  ds.attachNavigation(ref);
  ds.attachNavigation(ref); // every render (useNavigationContainerRef): attached once
  route = 'Orders';
  listeners.forEach(f => f());
  await fetch(`${base}/orders`);
  await until(() => apiCalls().some(c => c.url.endsWith('/orders')));
  assert.equal(listeners.length, 1);
  assert.deepEqual(seen.filter(e => e.type === 'screen').map(e => e.name), ['Home', 'Orders']);
  assert.equal(apiCalls().find(c => c.url.endsWith('/orders')).screen, 'Orders');
});

test('a createRef / useRef navigation ref is attached once the container sets it', async () => {
  const ref = { current: null };
  ds.attachNavigation(ref);
  ref.current = { isReady: () => true, getCurrentRoute: () => ({ name: 'Profile' }), addListener() {} };
  await until(() => seen.some(e => e.type === 'screen' && e.name === 'Profile'));
});

test('optional kinds: push, WebView, JS errors, analytics, payments once switched on', async () => {
  const on = await __nodeFetch(VIEW + '/capture', { method: 'POST', headers: { host: `localhost:${PORT}`, 'x-viewer': '1', 'content-type': 'application/json' }, body: JSON.stringify({ on: ['push', 'webview', 'console', 'analytics', 'payments'] }) });
  assert.equal(on.status, 204);
  await fetch(`${base}/refresh`); // the next answer tells the app what to capture
  await until(() => apiCalls().some(c => c.url.endsWith('/refresh')));
  await new Promise(r => setTimeout(r, 50));

  ds.pushEvent('firebase', 'background', { messageId: 'm1', notification: { title: 'Order shipped' }, data: { token: 'T' } });
  ds.webViewEvent('Pay', { nativeEvent: { data: '{"status":"paid"}', url: 'https://pay.example.com/?session=S' } });
  ErrorUtils.getGlobalHandler()(new Error('boom'), true);
  const analytics = { logEvent: (name, params) => ['logged', name, params] };
  ds.attachAnalytics({ firebase: analytics });
  assert.deepEqual(analytics.logEvent('add_to_cart', { item: 2 }), ['logged', 'add_to_cart', { item: 2 }], 'the app\'s call still runs and returns');
  const Razorpay = { open: options => (options.amount > 0 ? Promise.resolve({ razorpay_payment_id: 'pay_1' }) : Promise.reject({ description: 'Cancelled' })) };
  ds.attachRazorpay(Razorpay);
  await Razorpay.open({ description: 'Order 42', amount: 100, key: 'rzp_test' });
  await Razorpay.open({ description: 'Order 43', amount: 0 }).catch(() => {});

  await until(() => seen.filter(e => e.type === 'ev' && e.kind === 'payment').length >= 4 && seen.some(e => e.kind === 'webview'));
  const ev = kind => seen.filter(e => e.type === 'ev' && e.kind === kind);
  assert.equal(ev('push')[0].name, 'Order shipped');
  assert.equal(JSON.parse(ev('push')[0].data).data.token, '***');
  assert.equal(ev('webview')[0].name, 'Pay');
  assert.equal(ev('webview')[0].label, 'https://pay.example.com/?session=***');
  assert.equal(ev('console')[0].error, 'boom');
  assert.deepEqual(rn.globalHandlerCalls, [['boom', true]], "React Native's own error handler still runs");
  assert.equal(ev('analytics')[0].name, 'add_to_cart');
  assert.deepEqual(ev('payment').map(e => [e.action, e.name]), [['open', 'Order 42'], ['success', 'Order 42'], ['open', 'Order 43'], ['error', 'Order 43']]);
  assert.equal(ev('payment').at(-1).error, 'Cancelled');
});

test('axios with its own adapter (not XMLHttpRequest) is captured through interceptors', async () => {
  const req = [], res = [];
  const instance = {
    interceptors: { request: { use: f => req.push(f) }, response: { use: (ok, bad) => res.push([ok, bad]) } },
  };
  ds.attachAxios(instance);
  ds.attachAxios(instance); // twice: one set of interceptors
  assert.equal(req.length, 1);
  const config = { method: 'post', baseURL: 'https://pinned.example.com/v1/', url: '/pay', data: { amount: 5 }, headers: { 'x-a': '1' }, adapter: () => {} };
  req[0](config);
  res[0][0]({ config, status: 201, data: { id: 9 } });
  const xhrConfig = { method: 'get', url: 'https://plain.example.com/' }; // default adapter: XHR sees it
  req[0](xhrConfig);
  res[0][0]({ config: xhrConfig, status: 200, data: {} });
  await until(() => apiCalls().some(c => c.url === 'https://pinned.example.com/v1/pay'));
  const c = apiCalls().find(c => c.url === 'https://pinned.example.com/v1/pay');
  assert.equal(c.method, 'POST');
  assert.equal(c.status, 201);
  assert.deepEqual(JSON.parse(c.reqBody), { amount: 5 });
  assert.deepEqual(JSON.parse(c.resBody), { id: 9 });
  assert.ok(!apiCalls().some(c => c.url.startsWith('https://plain.example.com')));
});

test('touches start a new round of calls (wrapper View that never takes the touch)', async () => {
  assert.equal(typeof rn.wrapper, 'function');
  const Wrapper = rn.wrapper();
  const el = Wrapper({ children: 'app' });
  assert.equal(el.type, 'View');
  assert.deepEqual(el.children, ['app']);
  assert.equal(el.props.onStartShouldSetResponderCapture(), false);
});

test('inspect.ts: handlers unchanged in release, wrapped and still run in dev', async () => {
  const js = path.join(tmp, 'inspect.mjs');
  fs.writeFileSync(js, stripTypeScriptTypes(fs.readFileSync(path.join(ROOT, 'clients/native/inspect.ts'), 'utf8'), { mode: 'strip' }));
  const { inspectPushHandler, inspectWebViewMessage } = await import(pathToFileURL(js).href);
  const h = async m => 'handled ' + m;
  globalThis.__DEV__ = false;
  assert.equal(inspectPushHandler('firebase', h), h);
  assert.equal(inspectWebViewMessage('Pay', h), h);
  globalThis.__DEV__ = true;
  const w = inspectPushHandler('firebase', h);
  assert.notEqual(w, h);
  assert.equal(await w('x'), 'handled x');
  delete globalThis.__DEV__;
});
