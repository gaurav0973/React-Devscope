// The web client's analytics hooks (gtag / Google Tag Manager dataLayer, Segment) and named
// EventSource events, in a fake browser with Analytics and Realtime switched on in the viewer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { pathToFileURL } from 'node:url';
import { before, test } from 'node:test';
import { ROOT } from '../helpers.mjs';

process.removeAllListeners('warning');
const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
const posted = [];
const ev = kind => posted.filter(e => e.type === 'ev' && e.kind === kind);

class FakeES {
  constructor(url) { this.url = url; this.l = {}; this.readyState = 1; }
  addEventListener(t, f) { (this.l[t] ||= []).push(f); }
  emit(t, e) { (this.l[t] || []).forEach(f => f(e)); }
}

before(async () => {
  const g = globalThis;
  g.window = g;
  g.addEventListener = () => {};
  g.document = { referrer: '' };
  const href = 'http://localhost:3000/shop';
  Object.defineProperty(g, 'location', { configurable: true, get: () => { const u = new URL(href); return { href, pathname: u.pathname, hash: u.hash, host: u.host, origin: u.origin }; } });
  g.history = { pushState() {}, replaceState() {} };
  g.EventSource = FakeES;
  g.fetch = async (u, init) => {
    if (String(u).startsWith('http://localhost:7788')) {
      posted.push(JSON.parse(init.body));
      return new Response(null, { status: 204, headers: { 'x-capture': 'analytics,realtime' } });
    }
    return new Response('{}', { headers: { 'content-type': 'application/json' } });
  };
  const realSetInterval = g.setInterval;
  g.setInterval = (f, ms) => realSetInterval(f, ms).unref();
  const js = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'devscope-client-')), 'devscope.mjs');
  fs.writeFileSync(js, stripTypeScriptTypes(fs.readFileSync(path.join(ROOT, 'clients/web/devscope.ts'), 'utf8'), { mode: 'strip' }));
  const { installDevScope } = await import(pathToFileURL(js));
  installDevScope({ mask: true });
  await tick();
});

test('gtag and Google Tag Manager: events reported, still pushed, also after GTM replaces push', async () => {
  window.dataLayer = window.dataLayer || [];
  function gtag() {
    window.dataLayer.push(arguments);
  }
  gtag('js', new Date());
  gtag('config', 'G-123');
  gtag('event', 'purchase', { value: 5, email: 'a@b.c' });
  // GTM takes over push once it loads, calling the array's push itself
  const arrayPush = window.dataLayer.push;
  window.dataLayer.push = function (...items) {
    return arrayPush.apply(this, items);
  };
  window.dataLayer.push({ event: 'signup', plan: 'pro' });
  await tick();
  assert.equal(window.dataLayer.length, 4, 'every push still lands in dataLayer');
  assert.deepEqual(ev('analytics').map(e => [e.action, e.name, e.label]), [['config', 'G-123', 'gtag'], ['event', 'purchase', 'gtag'], ['event', 'signup', 'dataLayer']]);
  assert.deepEqual(JSON.parse(ev('analytics')[1].data), { value: 5, email: '***' });
});

test('Segment: the snippet stub is left alone, the loaded analytics.js is tapped', async () => {
  const before = ev('analytics').length;
  window.analytics = []; // the snippet's queue
  window.analytics.track = () => 'queued';
  window.analytics.track('Queued');
  window.analytics = { track: (e, p) => ['sent', e, p], page() {}, identify() {} };
  assert.deepEqual(window.analytics.track('Clicked', { token: 't' }), ['sent', 'Clicked', { token: 't' }]);
  window.analytics.identify('user-1', { plan: 'pro' });
  await tick();
  const got = ev('analytics').slice(before);
  assert.deepEqual(got.map(e => [e.action, e.name, e.label]), [['track', 'Clicked', 'Segment'], ['identify', 'identify', 'Segment']]);
  assert.deepEqual(JSON.parse(got[0].data), { token: '***' });
});

test('EventSource: named events are captured alongside the app\'s listener', async () => {
  const es = new EventSource('http://localhost:3000/stream');
  const appGot = [];
  es.addEventListener('price', e => appGot.push(e.data));
  es.addEventListener('price', () => {}); // a second listener: still one report per event
  es.emit('price', { data: '{"p":1}', lastEventId: '7' });
  es.emit('message', { data: 'plain' });
  await tick();
  assert.deepEqual(appGot, ['{"p":1}']);
  assert.deepEqual(ev('sse').map(e => [e.action, e.label, e.data]), [['receive', 'event price, id 7', '{"p":1}'], ['receive', '', 'plain']]);
});
