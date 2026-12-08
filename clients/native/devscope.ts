// DevScope React Native client. Dev builds only.
//
// Sends what the app does to the local DevScope viewer (http://localhost:7788), in the same event
// format as the web client, so the viewer shows both the same way:
//   - API calls. React Native's fetch and axios both run on XMLHttpRequest, so hooking it covers
//     fetch, axios, React Query, SWR, Apollo, RTK Query… with no per-library setup. A native
//     fetch (one that does not use XMLHttpRequest) is hooked as well.
//   - screen changes from React Navigation (attachNavigation, added by init to the app's ref)
//   - WebSocket and EventSource traffic, console output, JS errors, links, push notifications,
//     analytics events, payments and WebView messages, when switched on in the viewer
//
// Release safety: importing this module does nothing, and the app only loads it behind
// if (__DEV__) (boot file and every attach line), which Metro removes from release bundles.
// Check with: devscope doctor --bundle
import * as React from 'react';
import { AppRegistry, AppState, Linking, NativeModules, Platform, View } from 'react-native';

export type DevScopeConfig = {
  /**
   * Where the viewer listens. Default: http://localhost:7788 (iOS simulator; Android with
   * adb reverse tcp:7788 tcp:7788), or http://10.0.2.2:7788 on an Android emulator whose
   * Metro runs at 10.0.2.2.
   */
  url?: string;
  /** Mask tokens, cookies, passwords… in the app before anything is sent (key-based). */
  mask?: boolean;
  /** More keys to mask (case-insensitive, part of the key is enough), on top of the defaults. */
  sensitiveKeys?: string[];
  /**
   * A physical phone on Wi-Fi (an iPhone cannot use adb reverse): the same secret as the
   * DEVSCOPE_LAN_TOKEN DevScope was started with (16+ characters). Events then go to the
   * computer's network port 7789, which takes events in only. Leave it out otherwise.
   */
  token?: string;
  /** URLs to leave out: part of the URL, or a RegExp. */
  ignoreUrls?: Array<string | RegExp>;
};

type Json = Record<string, unknown>;
type Body = string | null;
type Call = {
  id: string;
  ts: number;
  t0: number;
  ttfb?: number;
  order: number;
  burst: number;
  screen: string;
  method: string;
  url: string;
  reqHeaders: Record<string, string>;
  reqBody: Body;
};
type ConsoleLevel = 'log' | 'info' | 'warn' | 'error' | 'debug';
type State = {
  url: string;
  mask: boolean;
  extraKeys: string[];
  ignore: Array<string | RegExp>;
  post: (url: string, body: string) => Promise<{ status: number; capture: string | null }>;
  conn: 'unknown' | 'on' | 'off';
  queue: string[];
  chain: Promise<unknown>;
  capture: Set<string>;
  screen: string;
  order: number;
  burst: number;
  newBurst: boolean;
  inflight: number;
  lastActivity: number;
  console: Partial<Record<ConsoleLevel, (...a: unknown[]) => void>> | null;
  inConsole: boolean;
};

const CLIENT = 'devscope-native';
const MAX_BODY = 10 * 1024 * 1024;
const MASK = '***';
// Matched against each word of a key (accessToken -> access, token; x-api-key -> x, api, key),
// so "author" or "cardinality" are not masked. SENSITIVE_KEY catches words run together.
const SENSITIVE_WORD = /^(auth|authorization|authentication|bearer|tokens?|cookies?|pass|passwd|password|passwords|passcode|pwd|secrets?|sessions?|sid|otp|cvv|cvc|pin|phone|mobile|e?mail|card|ssn)$/;
const SENSITIVE_KEY = /token|secret|passw|cookie|session|api[-_]?key|auth[-_]?key|credential|private[-_]?key|card[-_]?(number|no)|credit[-_]?card/i;
const TEXTY = /json|text|xml|javascript|ecmascript|x-www-form-urlencoded|graphql|html|csv/i;
// Requests the dev tooling makes for itself (Metro, symbolication, hot reload): not the app's.
const DEV_NOISE = /:8081\/(symbolicate|logs|message|hot|inspector|status|open-stack-frame|reload|launch-js-devtools)|\/symbolicate$|\.bundle\?/;
const CATEGORY: Record<string, string> = {
  console: 'console', socket: 'realtime', sse: 'realtime', link: 'links', push: 'push',
  analytics: 'analytics', payment: 'payments', webview: 'webview',
};
const LEVELS: ConsoleLevel[] = ['log', 'info', 'warn', 'error', 'debug'];

const G = globalThis as any;
let S: State | null = null;

/** Starts DevScope in this app. Safe to call more than once (fast refresh): only the first call counts. */
export function installDevScope(config: DevScopeConfig = {}): void {
  if (G.__DEVSCOPE__) return;
  G.__DEVSCOPE__ = CLIENT;
  const XHR = G.XMLHttpRequest;
  if (!XHR && typeof G.fetch !== 'function') return;

  S = {
    url: (config.url || defaultUrl(config.token)).replace(/\/+$/, ''),
    mask: !!config.mask,
    extraKeys: (config.sensitiveKeys || []).map(k => k.toLowerCase()),
    ignore: config.ignoreUrls || [],
    post: makePoster(XHR, G.fetch, config.token),
    conn: 'unknown',
    queue: [],
    chain: Promise.resolve(),
    capture: new Set(),
    screen: '',
    order: 0,
    burst: 0,
    newBurst: true,
    inflight: 0,
    lastActivity: 0,
    console: null,
    inConsole: false,
  };

  // the boot file runs this first, so a throw here would stop the app: each hook fails on its
  // own, silently, and leaves that part of DevScope off
  for (const hook of [hookXhr, hookFetch, hookWebSocket, hookEventSource, hookErrors, hookLinking, hookAppState, hookTouches]) {
    try {
      hook();
    } catch {
      /* that part of DevScope stays off; the app is unaffected */
    }
  }

  try {
    hello();
    setInterval(hello, 20000); // 3 tries a minute while the viewer is closed
  } catch {
    /* never break the app */
  }
}

/**
 * The viewer as the device sees it: the computer's loopback (adb reverse, iOS simulator, or
 * 10.0.2.2). With a token (a physical phone on Wi-Fi): the computer Metro runs on, at DevScope's
 * network port 7789 (the server must be started with the same DEVSCOPE_LAN_TOKEN).
 */
function defaultUrl(token: string | undefined): string {
  try {
    const script: string = (NativeModules && NativeModules.SourceCode && NativeModules.SourceCode.scriptURL) || '';
    const host = /^https?:\/\/([^/:?#]+)/.exec(script);
    if (token && host && !/^(localhost|127\.0\.0\.1)$/.test(host[1])) return 'http://' + host[1] + ':7789';
    if (Platform.OS === 'android' && /^https?:\/\/10\.0\.(2|3)\.2[:/]/.test(script)) return 'http://' + /10\.0\.\d\.2/.exec(script)![0] + ':7788';
  } catch {
    /* fall through */
  }
  return 'http://localhost:7788';
}

// ---------------------------------------------------------------------------------------------
// talking to the viewer: with the original XMLHttpRequest (before the hook), so DevScope's own
// posts are never captured and never loop
// ---------------------------------------------------------------------------------------------
function makePoster(XHR: any, origFetch: any, token?: string): State['post'] {
  const headers: Record<string, string> = token ? { 'content-type': 'application/json', 'x-devscope-token': token } : { 'content-type': 'application/json' };
  const open = XHR && XHR.prototype.open;
  const setHeader = XHR && XHR.prototype.setRequestHeader;
  const sendXhr = XHR && XHR.prototype.send;
  return (url, body) =>
    new Promise(resolve => {
      if (!XHR) {
        origFetch(url, { method: 'POST', headers, body }).then(
          (r: any) => resolve({ status: r.status, capture: r.headers.get('x-capture') }),
          () => resolve({ status: 0, capture: null }),
        );
        return;
      }
      const x = new XHR();
      let done = false;
      const finish = () => {
        if (done || x.readyState !== 4) return;
        done = true;
        let capture: string | null = null;
        try {
          capture = x.getResponseHeader('x-capture');
        } catch {
          /* ignore */
        }
        resolve({ status: x.status || 0, capture });
      };
      x.onreadystatechange = finish;
      x.onerror = x.ontimeout = () => {
        done = true;
        resolve({ status: 0, capture: null });
      };
      try {
        open.call(x, 'POST', url);
        for (const k of Object.keys(headers)) setHeader.call(x, k, headers[k]);
        x.timeout = 5000;
        sendXhr.call(x, body);
      } catch {
        resolve({ status: 0, capture: null });
      }
    });
}

function hello(): void {
  enqueue(JSON.stringify({ type: 'hello', client: CLIENT }), true);
}

function send(ev: Json): void {
  const s = S;
  if (!s || s.conn === 'off') return;
  let body: string;
  try {
    body = JSON.stringify(ev);
  } catch {
    return;
  }
  if (s.conn === 'unknown') {
    if (s.queue.length < 200) s.queue.push(body); // until the first answer: the app's first calls
    return;
  }
  enqueue(body, false);
}

// One request at a time, so events reach the viewer in the order they happened.
function enqueue(body: string, isHello: boolean): void {
  const s = S;
  if (!s) return;
  s.chain = s.chain.then(() => post(body, isHello));
}

function post(body: string, isHello: boolean, retry = true): Promise<void> {
  const s = S!;
  if (!isHello && s.conn === 'off') return Promise.resolve();
  return s
    .post(s.url + '/ingest', body)
    .then(res => {
      // Too large for the viewer: send the event again without its bodies, so the call still shows.
      if (res.status === 413 && retry) return post(withoutBodies(body), isHello, false);
      // Only the viewer answers 2xx with X-Capture; anything else on that port is not it.
      if (res.status < 200 || res.status >= 300 || res.capture == null) return setConn(false);
      readCapture(res.capture);
      setConn(true);
    })
    .catch(() => {
      /* never let DevScope's own errors reach the app */
    });
}

function withoutBodies(body: string): string {
  try {
    const ev = JSON.parse(body);
    for (const k of ['reqBody', 'resBody', 'data']) if (ev[k] != null) ev[k] = '[body omitted: too large]';
    return JSON.stringify(ev);
  } catch {
    return body;
  }
}

function setConn(on: boolean): void {
  const s = S!;
  const was = s.conn;
  if (!on) {
    s.conn = 'off';
    s.queue = [];
    return;
  }
  s.conn = 'on';
  if (was === 'unknown') {
    const q = s.queue;
    s.queue = [];
    q.forEach(b => enqueue(b, false));
  } else if (was === 'off' && s.screen) {
    // viewer opened later: tell it where the app is now
    send({ type: 'screen', name: s.screen, ts: Date.now() });
  }
}

function readCapture(h: string): void {
  const s = S!;
  s.capture = new Set(h === 'none' ? [] : h.split(',').map(x => x.trim()));
  setConsoleHook(s.capture.has('console'));
}

function sendEv(kind: string, action: string, name: string, label = '', data: string | null = null, error?: string): void {
  const s = S;
  if (!s || !s.capture.has(CATEGORY[kind])) return;
  const ev: Json = { type: 'ev', id: rid(), ts: Date.now(), kind, action, name, label, screen: s.screen, data, masked: s.mask };
  if (error) ev.error = error;
  send(ev);
}

// ---------------------------------------------------------------------------------------------
// API calls
// ---------------------------------------------------------------------------------------------
function startCall(method: string, url: string, headers: Record<string, string>, body: Body): Call {
  const s = S!;
  const now = Date.now();
  // A new round: after a screen change or a touch, or after a quiet moment (each poll, refresh
  // or retry then shows as its own round in the viewer).
  if (s.newBurst || (s.inflight === 0 && now - s.lastActivity > 1500)) {
    s.burst++;
    s.newBurst = false;
  }
  s.inflight++;
  s.lastActivity = now;
  return { id: rid(), ts: now, t0: perfNow(), order: ++s.order, burst: s.burst, screen: s.screen, method, url, reqHeaders: headers, reqBody: body };
}

function endCall(c: Call, status: number, resBody: Body | Promise<Body>, error?: string): void {
  const s = S;
  if (!s) return;
  s.inflight = Math.max(0, s.inflight - 1);
  s.lastActivity = Date.now();
  const ms = Math.round(perfNow() - c.t0);
  Promise.resolve(resBody)
    .catch(() => '[body could not be read]')
    .then(body => {
      const ev: Json = {
        type: 'api',
        id: c.id,
        ts: c.ts,
        order: c.order,
        burst: c.burst,
        ms,
        ttfb: c.ttfb != null ? c.ttfb : ms,
        screen: c.screen,
        method: c.method,
        url: maskUrl(c.url),
        status,
        reqHeaders: maskHeaders(c.reqHeaders),
        reqBody: limit(maskBody(c.reqBody)),
        resBody: limit(maskBody(body)),
        masked: s.mask,
      };
      if (error) ev.error = error;
      send(ev);
    })
    .catch(() => {
      /* never let DevScope's own errors reach the app */
    });
}

function ignored(url: string): boolean {
  const s = S;
  if (!s) return true;
  if (url.startsWith(s.url) || /^(data|blob|file|content|asset):/i.test(url) || DEV_NOISE.test(url)) return true;
  return s.ignore.some(p => {
    if (typeof p === 'string') return url.includes(p);
    p.lastIndex = 0; // a /g or /y RegExp keeps its position between test() calls
    return p.test(url);
  });
}

function hookXhr(): void {
  const X = G.XMLHttpRequest;
  if (!X || !X.prototype) return;
  const P = X.prototype;
  const open = P.open, setHeader = P.setRequestHeader, sendXhr = P.send;
  const meta = new WeakMap<object, { method: string; url: string; headers: Record<string, string> }>();

  P.open = function (this: any, method: string, url: string) {
    try {
      meta.set(this, { method: String(method).toUpperCase(), url: String(url), headers: {} });
    } catch {
      /* ignore */
    }
    return open.apply(this, arguments as any);
  };

  P.setRequestHeader = function (this: any, name: string, value: string) {
    try {
      const m = meta.get(this);
      if (m) {
        // the same header set twice is sent as "a, b"
        const k = String(name).toLowerCase();
        m.headers[k] = k in m.headers ? m.headers[k] + ', ' + String(value) : String(value);
      }
    } catch {
      /* ignore */
    }
    return setHeader.call(this, name, value);
  };

  // An XHR can be opened and sent again: only the current send's listeners may report.
  const current = new WeakMap<object, Call>();
  const listening = new WeakSet<object>();
  const errors = new WeakMap<object, string>();

  const finish = (xhr: any) => {
    const c = current.get(xhr);
    if (!c) return;
    current.delete(xhr);
    const error = errors.get(xhr);
    errors.delete(xhr);
    endCall(c, error ? 0 : xhr.status, error ? null : xhrBody(xhr), error || (xhr.status === 0 ? 'Network error' : undefined));
  };

  function listen(xhr: any): void {
    if (listening.has(xhr)) return;
    listening.add(xhr);
    xhr.addEventListener('readystatechange', () => {
      const c = current.get(xhr);
      if (c && xhr.readyState === 2 && c.ttfb == null) c.ttfb = Math.round(perfNow() - c.t0);
      // React Native reports error / timeout / abort right after readyState 4, in the same
      // turn: wait for them (loadend, where it fires, finishes first)
      if (c && xhr.readyState === 4) setTimeout(() => current.get(xhr) === c && finish(xhr), 0);
    });
    xhr.addEventListener('error', () => errors.set(xhr, 'Network error'));
    xhr.addEventListener('timeout', () => errors.set(xhr, 'Timed out'));
    xhr.addEventListener('abort', () => errors.set(xhr, 'Aborted'));
    xhr.addEventListener('loadend', () => finish(xhr));
  }

  P.send = function (this: any, body?: unknown) {
    const xhr = this;
    let c: Call | null = null;
    try {
      const m = meta.get(xhr);
      if (m && !ignored(m.url)) {
        listen(xhr);
        errors.delete(xhr);
        c = startCall(m.method, m.url, m.headers, reqBodyText(body));
        current.set(xhr, c);
      }
    } catch {
      /* never break the app's request */
    }
    try {
      return sendXhr.call(xhr, body);
    } catch (e) {
      // send refused (wrong state…): the call never started, so it must not stay in flight
      if (c && current.get(xhr) === c) {
        current.delete(xhr);
        if (S) S.inflight = Math.max(0, S.inflight - 1);
      }
      throw e;
    }
  };
}

/** The response as text. fetch asks XMLHttpRequest for a Blob, which is read with FileReader. */
function xhrBody(xhr: any): Body | Promise<Body> {
  try {
    const t = xhr.responseType;
    if (t === '' || t === 'text') return xhr.responseText;
    if (t === 'json') return xhr.response == null ? null : JSON.stringify(xhr.response);
    const r = xhr.response;
    if (r == null) return null;
    let type = '';
    try {
      type = xhr.getResponseHeader('content-type') || '';
    } catch {
      /* ignore */
    }
    if (t === 'blob' && typeof r.size === 'number') {
      if (type && !TEXTY.test(type)) return `[binary ${r.size} bytes, ${type}]`;
      if (r.size > MAX_BODY) return '[body omitted: too large]';
      if (r.size === 0) return null;
      return readBlob(r);
    }
    const size = r.size != null ? r.size : r.byteLength;
    return size != null ? `[binary ${size} bytes${type ? ', ' + type : ''}]` : `[non-text body: ${t}]`;
  } catch {
    return '[body could not be read]';
  }
}

function readBlob(blob: unknown): Promise<Body> {
  return new Promise(resolve => {
    if (typeof G.FileReader !== 'function') return resolve('[body could not be read]');
    const fr = new G.FileReader();
    fr.onload = () => resolve(typeof fr.result === 'string' ? fr.result : null);
    fr.onerror = () => resolve('[body could not be read]');
    fr.readAsText(blob);
  });
}

/**
 * A fetch that does not run on XMLHttpRequest (expo/fetch, a native fetch): hooked too. React
 * Native's own fetch is the whatwg-fetch polyfill (fetch.polyfill === true), already covered.
 */
function hookFetch(): void {
  const orig = G.fetch;
  if (typeof orig !== 'function' || orig.polyfill || isXhrFetch(orig)) return;
  G.fetch = function devscopeFetch(input: any, init?: any): Promise<any> {
    let call: Call | null = null;
    try {
      const isReq = input && typeof input === 'object' && typeof input.url === 'string';
      const url = isReq ? input.url : String(input);
      if (!ignored(url)) {
        const method = String((init && init.method) || (isReq && input.method) || 'GET').toUpperCase();
        call = startCall(method, url, headerObject((init && init.headers) || (isReq ? input.headers : null)), init && init.body != null ? reqBodyText(init.body) : null);
      }
    } catch {
      call = null;
    }
    const p = orig.apply(this, arguments as any);
    const c = call;
    if (c && p && typeof p.then === 'function') {
      p.then(
        (res: any) => {
          c.ttfb = Math.round(perfNow() - c.t0);
          endCall(c, res.status, fetchBody(res));
        },
        (err: any) => endCall(c, 0, null, errText(err)),
      ).catch(() => {
        /* DevScope's own errors never become the app's unhandled rejections */
      });
    }
    return p;
  };
}

/** RN's whatwg-fetch has `polyfill`; older copies are recognised by their source. */
function isXhrFetch(f: any): boolean {
  try {
    return /XMLHttpRequest/.test(Function.prototype.toString.call(f));
  } catch {
    return false;
  }
}

function fetchBody(res: any): Promise<Body> | Body {
  try {
    if (res.status === 204 || res.status === 304) return null;
    const type = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
    const len = res.headers && res.headers.get && res.headers.get('content-length');
    if (/text\/event-stream|ndjson|application\/stream|x-stream/i.test(type)) return `[non-text body: stream (${type})]`;
    if (type && !TEXTY.test(type)) return len ? `[binary ${len} bytes, ${type}]` : `[non-text body: ${type}]`;
    if (len && Number(len) > MAX_BODY) return '[body omitted: too large]';
    return res.clone().text();
  } catch {
    return '[body could not be read]';
  }
}

function headerObject(h: any): Record<string, string> {
  const out: Record<string, string> = {};
  if (!h) return out;
  try {
    if (typeof h.forEach === 'function' && !Array.isArray(h)) h.forEach((v: string, k: string) => (out[String(k).toLowerCase()] = String(v)));
    else if (Array.isArray(h)) for (const [k, v] of h) out[String(k).toLowerCase()] = String(v);
    else for (const k of Object.keys(h)) out[k.toLowerCase()] = String(h[k]);
  } catch {
    /* ignore */
  }
  return out;
}

function reqBodyText(body: any): Body {
  if (body == null) return null;
  if (typeof body === 'string') return body;
  if (typeof G.URLSearchParams !== 'undefined' && body instanceof G.URLSearchParams) return String(body);
  // React Native's FormData keeps [name, value] pairs in _parts (it has no forEach)
  const parts = formParts(body);
  if (parts) {
    const s = S;
    const out = parts.map(([k, v]: [string, any]) =>
      typeof v === 'string' || typeof v === 'number'
        ? { name: k, value: s && s.mask && isSensitive(k) ? MASK : String(v) }
        : v && typeof v === 'object' && (v.uri || v.name)
          ? { name: k, file: { name: v.name || v.fileName || String(v.uri || '').split('/').pop(), type: v.type || '', size: v.size != null ? v.size : null } }
          : { name: k, value: safeStringify(v) },
    );
    return JSON.stringify({ __formData: out });
  }
  if (typeof body.size === 'number' && typeof body.slice === 'function') return `[binary ${body.size} bytes${body.type ? ', ' + body.type : ''}]`;
  if (typeof ArrayBuffer !== 'undefined' && (body instanceof ArrayBuffer || ArrayBuffer.isView(body))) return `[binary ${body.byteLength} bytes]`;
  return String(body);
}

function formParts(body: any): Array<[string, unknown]> | null {
  if (typeof G.FormData === 'undefined' || !(body instanceof G.FormData)) return null;
  try {
    if (typeof body.getParts === 'function') {
      return body.getParts().map((p: any) => {
        const name = /name="([^"]*)"/.exec((p.headers && p.headers['content-disposition']) || '');
        return [p.fieldName || (name ? name[1] : ''), p.string != null ? p.string : p];
      });
    }
    if (Array.isArray(body._parts)) return body._parts;
    const out: Array<[string, unknown]> = [];
    if (typeof body.forEach === 'function') body.forEach((v: unknown, k: string) => out.push([k, v]));
    return out;
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------------------------
// axios: its default adapters (xhr, fetch) are already seen through XMLHttpRequest / fetch. An
// instance with its own adapter function (SSL pinning, native networking) is captured here.
// ---------------------------------------------------------------------------------------------
const attachedAxios = new WeakSet<object>();

/** Captures calls of an axios instance (or the global axios) that bypass XMLHttpRequest. */
export function attachAxios(instance: any): any {
  try {
    if (!S || !instance || !instance.interceptors || attachedAxios.has(instance)) return instance;
    attachedAxios.add(instance);
    const calls = new WeakMap<object, Call>();
    const custom = (cfg: any) => cfg && typeof cfg.adapter === 'function';
    instance.interceptors.request.use((cfg: any) => {
      try {
        if (custom(cfg)) {
          const url = joinUrl(cfg.baseURL, cfg.url || '');
          if (!ignored(url)) calls.set(cfg, startCall(String(cfg.method || 'GET').toUpperCase(), url, headerObject(flatHeaders(cfg.headers)), reqBodyText(typeof cfg.data === 'object' && !formParts(cfg.data) ? safeStringify(cfg.data) : cfg.data)));
        }
      } catch {
        /* ignore */
      }
      return cfg;
    });
    const done = (cfg: any, status: number, data: unknown, error?: string) => {
      const c = cfg && calls.get(cfg);
      if (!c) return;
      calls.delete(cfg);
      endCall(c, status, data == null ? null : typeof data === 'string' ? data : safeStringify(data), error);
    };
    instance.interceptors.response.use(
      (res: any) => {
        try {
          done(res && res.config, res.status, res.data);
        } catch {
          /* ignore */
        }
        return res;
      },
      (err: any) => {
        try {
          done(err && err.config, (err && err.response && err.response.status) || 0, err && err.response ? err.response.data : null, err && !err.response ? errText(err) : undefined);
        } catch {
          /* ignore */
        }
        return Promise.reject(err);
      },
    );
  } catch {
    /* never break the app */
  }
  return instance;
}

function flatHeaders(h: any): Record<string, string> {
  if (!h) return {};
  const plain = typeof h.toJSON === 'function' ? h.toJSON() : h;
  const out: Record<string, string> = {};
  for (const k of Object.keys(plain)) {
    const v = plain[k];
    if (v != null && typeof v !== 'object' && typeof v !== 'function') out[k] = String(v);
  }
  return out;
}

function joinUrl(base: string | undefined, url: string): string {
  if (!base || /^[a-z][a-z\d+.-]*:\/\//i.test(url)) return url;
  return base.replace(/\/+$/, '') + '/' + url.replace(/^\/+/, '');
}

// ---------------------------------------------------------------------------------------------
// WebSocket and EventSource (sent when "Realtime" is on in the viewer)
// ---------------------------------------------------------------------------------------------
function payload(data: unknown): string | null {
  if (data == null) return null;
  if (typeof data === 'string') return limit(maskBody(data));
  const d = data as any;
  if (typeof d.size === 'number') return `[binary ${d.size} bytes]`;
  if (typeof d.byteLength === 'number') return `[binary ${d.byteLength} bytes]`;
  return String(data);
}

function hookWebSocket(): void {
  const Orig = G.WebSocket;
  if (typeof Orig !== 'function') return;
  class DevScopeWebSocket extends Orig {
    dsName: string | null = null;
    constructor(url: string, protocols?: string | string[], options?: unknown) {
      super(url, protocols, options);
      try {
        const u = String(url);
        // Metro / React DevTools sockets are the dev tooling's, not the app's
        if (S && !ignored(u) && !/:8081\/|:8097\b|\/hot\b|\/message\b|\/inspector\//.test(u)) {
          const name = maskUrl(u);
          this.dsName = name;
          const self = this as any;
          self.addEventListener('open', () => sendEv('socket', 'open', name, self.protocol ? 'protocol ' + self.protocol : ''));
          self.addEventListener('message', (e: any) => sendEv('socket', 'receive', name, '', payload(e && e.data)));
          self.addEventListener('close', (e: any) => sendEv('socket', 'close', name, 'code ' + (e && e.code) + (e && e.reason ? ', ' + e.reason : '')));
          self.addEventListener('error', (e: any) => sendEv('socket', 'error', name, '', null, (e && e.message) || 'WebSocket error'));
        }
      } catch {
        /* ignore */
      }
    }
    send(data: unknown): void {
      if (this.dsName) sendEv('socket', 'send', this.dsName, '', payload(data));
      (Orig.prototype.send as Function).call(this, data);
    }
  }
  // the static readyState constants (CONNECTING, OPEN…) are inherited from the original
  G.WebSocket = DevScopeWebSocket;
}

/** A global EventSource polyfill (react-native-sse sets none; event-source-polyfill does). */
function hookEventSource(): void {
  const Orig = G.EventSource;
  if (typeof Orig !== 'function') return;
  class DevScopeEventSource extends Orig {
    constructor(url: string, init?: unknown) {
      super(url, init);
      try {
        const u = String(url);
        if (S && !ignored(u)) {
          const name = maskUrl(u);
          const self = this as any;
          self.addEventListener('open', () => sendEv('sse', 'open', name));
          self.addEventListener('message', (e: any) => sendEv('sse', 'receive', name, e && e.lastEventId ? 'id ' + e.lastEventId : '', payload(e && e.data)));
          self.addEventListener('error', () => sendEv('sse', 'error', name, '', null, self.readyState === 2 ? 'Closed' : 'Connection error'));
        }
      } catch {
        /* ignore */
      }
    }
  }
  G.EventSource = DevScopeEventSource;
}

// ---------------------------------------------------------------------------------------------
// screens (React Navigation), touches, errors, links, app state
// ---------------------------------------------------------------------------------------------
function onScreen(name: string | undefined): void {
  const s = S;
  if (!s || !name || name === s.screen) return;
  s.screen = name;
  s.newBurst = true;
  send({ type: 'screen', name, ts: Date.now() });
}

const attachedNav = new WeakSet<object>();

/**
 * Turns React Navigation screen changes into screens in the viewer. Takes the ref given to
 * <NavigationContainer ref={…}>: from createNavigationContainerRef / useNavigationContainerRef,
 * or a createRef / useRef (read once it is set). Safe to call on every render.
 */
export function attachNavigation(ref: any): void {
  try {
    if (!S || !ref || typeof ref !== 'object' || attachedNav.has(ref)) return;
    attachedNav.add(ref);
    const nav = () => (typeof ref.addListener === 'function' ? ref : ref.current);
    const routeName = (n: any) => {
      try {
        const r = n.getCurrentRoute && n.getCurrentRoute();
        return r && r.name;
      } catch {
        return undefined;
      }
    };
    let tries = 0;
    const tryAttach = () => {
      const n = nav();
      // the container mounts after this runs; isReady() turns true once it has a state
      if (n && typeof n.addListener === 'function' && (!n.isReady || n.isReady())) {
        n.addListener('state', () => onScreen(routeName(n)));
        onScreen(routeName(n));
        return;
      }
      if (++tries < 240) setTimeout(tryAttach, 250); // up to a minute
    };
    tryAttach();
  } catch {
    /* never break the app */
  }
}

/** Every touch starts a new round of calls in the viewer (a wrapper View that never takes the touch). */
function hookTouches(): void {
  if (!AppRegistry || typeof AppRegistry.setWrapperComponentProvider !== 'function') return;
  const onTouch = () => {
    if (S) S.newBurst = true;
    return false;
  };
  const Wrapper = (props: { children?: unknown }) =>
    React.createElement(View as any, { style: { flex: 1 }, collapsable: false, onStartShouldSetResponderCapture: onTouch }, props.children as any);
  AppRegistry.setWrapperComponentProvider(() => Wrapper as any);
}

function hookErrors(): void {
  const EU = G.ErrorUtils;
  if (!EU || typeof EU.getGlobalHandler !== 'function') return;
  const prev = EU.getGlobalHandler();
  EU.setGlobalHandler((err: any, isFatal?: boolean) => {
    try {
      const msg = (err && err.message) || String(err);
      sendEv('console', 'error', msg, isFatal ? 'fatal' : '', maskBody(safeStringify(err)), msg);
    } catch {
      /* ignore */
    }
    if (prev) prev(err, isFatal);
  });
}

function hookLinking(): void {
  if (!Linking) return;
  const open = Linking.openURL;
  if (typeof open === 'function') {
    (Linking as any).openURL = function (url: string) {
      sendEv('link', 'leave', maskUrl(String(url)));
      return open.apply(Linking, arguments as any);
    };
  }
  // the app opened from a link (deep link, universal link) or got one while running
  if (typeof Linking.addEventListener === 'function') Linking.addEventListener('url', (e: any) => e && e.url && sendEv('link', 'open', maskUrl(e.url)));
  if (typeof Linking.getInitialURL === 'function') {
    Linking.getInitialURL().then(
      (url: string | null | undefined) => {
        // sent once the viewer has said what it captures
        if (url) setTimeout(() => sendEv('link', 'open', maskUrl(url), 'launch'), 1500);
      },
      () => {},
    );
  }
}

function hookAppState(): void {
  if (!AppState || typeof AppState.addEventListener !== 'function') return;
  AppState.addEventListener('change', (st: string) => {
    if (st === 'active' && S) S.newBurst = true;
  });
}

// ---------------------------------------------------------------------------------------------
// push notifications, analytics, payments (SDKs the boot file found in package.json)
// ---------------------------------------------------------------------------------------------
function remoteMessage(source: string, action: string, m: any): void {
  const n = (m && m.notification) || {};
  sendEv('push', action, n.title || (m && m.data && (m.data.title || m.data.type)) || (m && m.messageId) || 'message', source, maskBody(safeStringify(m)));
}

/** Push notifications as an exported helper, for inspect.ts (background handlers). */
export function pushEvent(source: string, action: string, message: unknown): void {
  try {
    if (source === 'notifee') notifeeEvent(action, message);
    else remoteMessage(source === 'firebase' ? 'Firebase' : source, action, message);
  } catch {
    /* ignore */
  }
}

/** Firebase Cloud Messaging: foreground messages and notifications that opened the app. */
export function attachFirebaseMessaging(messaging: any): void {
  try {
    if (!S || !messaging) return;
    if (typeof messaging.onMessage === 'function') messaging.onMessage((m: any) => remoteMessage('Firebase', 'receive', m));
    if (typeof messaging.onNotificationOpenedApp === 'function') messaging.onNotificationOpenedApp((m: any) => remoteMessage('Firebase', 'open', m));
  } catch {
    /* never break the app */
  }
}

const NOTIFEE_TYPES: Record<number, string> = { 0: 'unknown', 1: 'dismissed', 2: 'press', 3: 'action press', 4: 'delivered', 7: 'trigger created' };

function notifeeEvent(action: string, e: any): void {
  const n = (e && e.detail && e.detail.notification) || {};
  const type = e && typeof e.type === 'number' ? NOTIFEE_TYPES[e.type] || 'event ' + e.type : action;
  sendEv('push', type, n.title || n.id || 'notification', 'Notifee', maskBody(safeStringify(e)));
}

/** Notifee: foreground events (delivered, pressed, dismissed…). */
export function attachNotifee(notifee: any): void {
  try {
    if (!S || !notifee) return;
    const n = notifee.default || notifee;
    if (typeof n.onForegroundEvent === 'function') n.onForegroundEvent((e: any) => notifeeEvent('foreground', e));
  } catch {
    /* never break the app */
  }
}

/** Replaces obj[name] with a function that reports, then calls the original. */
function tap(obj: any, name: string, report: (args: any[]) => void): void {
  if (!obj || typeof obj[name] !== 'function' || obj[name].__devscope) return;
  const orig = obj[name];
  const wrapped = function (this: any) {
    try {
      report(Array.prototype.slice.call(arguments));
    } catch {
      /* ignore */
    }
    return orig.apply(this, arguments as any);
  };
  (wrapped as any).__devscope = true;
  obj[name] = wrapped;
}

const json = (v: unknown) => maskBody(safeStringify(v));

/** Analytics SDKs: Firebase Analytics (an analytics instance) and Facebook's AppEventsLogger. */
export function attachAnalytics(sdks: { firebase?: any; facebook?: any }): void {
  try {
    if (!S || !sdks) return;
    const fa = sdks.firebase;
    if (fa) {
      tap(fa, 'logEvent', a => sendEv('analytics', 'event', String(a[0]), 'Firebase', json(a[1])));
      tap(fa, 'logScreenView', a => sendEv('analytics', 'screen', String((a[0] && (a[0].screen_name || a[0].screen_class)) || 'screen'), 'Firebase', json(a[0])));
      tap(fa, 'setUserId', a => sendEv('analytics', 'user id', 'setUserId', 'Firebase', json(a[0])));
      tap(fa, 'setUserProperty', a => sendEv('analytics', 'user property', String(a[0]), 'Firebase', json(a[1])));
      tap(fa, 'setUserProperties', a => sendEv('analytics', 'user property', 'setUserProperties', 'Firebase', json(a[0])));
    }
    const fb = sdks.facebook;
    if (fb) {
      tap(fb, 'logEvent', a => sendEv('analytics', 'event', String(a[0]), 'Facebook', json(a.slice(1))));
      tap(fb, 'logPurchase', a => sendEv('analytics', 'purchase', String(a[0]) + ' ' + String(a[1] || ''), 'Facebook', json(a[2])));
      tap(fb, 'setUserID', a => sendEv('analytics', 'user id', 'setUserID', 'Facebook', json(a[0])));
    }
  } catch {
    /* never break the app */
  }
}

/** WebEngage: the class the app makes its instance from (track, screen, user login). */
export function attachWebEngageClass(WebEngage: any): void {
  try {
    const P = S && WebEngage && WebEngage.prototype;
    if (!P) return;
    tap(P, 'track', a => sendEv('analytics', 'event', String(a[0]), 'WebEngage', json(a[1])));
    tap(P, 'screen', a => sendEv('analytics', 'screen', String(a[0]), 'WebEngage', json(a[1])));
  } catch {
    /* never break the app */
  }
}

/** Razorpay checkout: open(options) and how it ended. */
export function attachRazorpay(Razorpay: any): void {
  try {
    const R = S && Razorpay && (Razorpay.default || Razorpay);
    if (!R || typeof R.open !== 'function' || R.open.__devscope) return;
    const open = R.open;
    const wrapped = function (this: any, options: any) {
      const name = String((options && (options.description || options.name || options.order_id)) || 'checkout');
      sendEv('payment', 'open', name, 'Razorpay', json(options));
      const p = open.apply(this, arguments as any);
      if (p && typeof p.then === 'function') {
        p.then(
          (r: unknown) => sendEv('payment', 'success', name, 'Razorpay', json(r)),
          (e: any) => sendEv('payment', 'error', name, 'Razorpay', json(e), (e && (e.description || e.message)) || 'Payment failed'),
        ).catch(() => {});
      }
      return p;
    };
    (wrapped as any).__devscope = true;
    R.open = wrapped;
  } catch {
    /* never break the app */
  }
}

/** WebView messages, for inspect.ts. */
export function webViewEvent(screen: string, e: any): void {
  try {
    const data = e && e.nativeEvent ? e.nativeEvent.data : e;
    const url = e && e.nativeEvent && e.nativeEvent.url ? maskUrl(String(e.nativeEvent.url)) : '';
    sendEv('webview', 'receive', screen, url, payload(data));
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------------------------
// console: wrapped only while "Console" is on in the viewer
// ---------------------------------------------------------------------------------------------
const wrappers: Partial<Record<ConsoleLevel, (...a: unknown[]) => void>> = {};

function setConsoleHook(on: boolean): void {
  const s = S!;
  const c = console as any;
  if (on && !s.console) {
    const saved: State['console'] = {};
    for (const lv of LEVELS) {
      const orig = c[lv];
      if (typeof orig !== 'function') continue;
      saved[lv] = orig;
      c[lv] = wrappers[lv] = function (...args: unknown[]) {
        const st = S;
        if (st && !st.inConsole) {
          st.inConsole = true;
          try {
            // masked like bodies when mask is on (a logged object can hold a token)
            const first = typeof args[0] === 'string' ? args[0] : maskBody(safeStringify(args[0])) || '';
            const action = lv === 'error' ? 'error' : lv === 'warn' ? 'warn' : 'log';
            sendEv('console', action, first.slice(0, 300), lv, maskBody(safeStringify(args.length === 1 ? args[0] : args)), lv === 'error' ? first.slice(0, 300) : undefined);
          } catch {
            /* ignore */
          } finally {
            st.inConsole = false;
          }
        }
        return orig.apply(console, args);
      };
    }
    s.console = saved;
  } else if (!on && s.console) {
    // put back only what is still DevScope's: a wrapper added later (Reactotron, Sentry) stays
    for (const lv of LEVELS) if (s.console[lv] && c[lv] === wrappers[lv]) c[lv] = s.console[lv];
    s.console = null;
  }
}

// ---------------------------------------------------------------------------------------------
// masking (only with mask: true) and helpers
// ---------------------------------------------------------------------------------------------
function isSensitive(key: string): boolean {
  const s = S;
  const k = key.toLowerCase();
  if (s && s.extraKeys.some(x => k.includes(x))) return true;
  if (SENSITIVE_KEY.test(k)) return true;
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/);
  return words.some(w => SENSITIVE_WORD.test(w));
}

function maskValue(v: unknown, depth: number): unknown {
  if (v == null || typeof v !== 'object') return v;
  if (depth > 20) return MASK; // too deep to check: hide it rather than send it unchecked
  if (Array.isArray(v)) return v.map(x => maskValue(x, depth + 1));
  const out: Json = {};
  for (const k of Object.keys(v as Json)) {
    const x = (v as Json)[k];
    out[k] = isSensitive(k) && x != null && x !== '' ? MASK : maskValue(x, depth + 1);
  }
  return out;
}

function maskParams(qs: string): string {
  return qs
    .split('&')
    .map(p => {
      const i = p.indexOf('=');
      if (i < 0) return p;
      let k = p.slice(0, i);
      try {
        k = decodeURIComponent(k.replace(/\+/g, ' '));
      } catch {
        /* keep raw */
      }
      return isSensitive(k) ? p.slice(0, i) + '=' + MASK : p;
    })
    .join('&');
}

function maskBody(text: string | null): string | null {
  const s = S;
  if (!s || !s.mask || text == null) return text;
  const t = text.trim();
  if (t[0] === '{' || t[0] === '[') {
    try {
      return JSON.stringify(maskValue(JSON.parse(t), 0));
    } catch {
      /* not JSON */
    }
  }
  // form-urlencoded: k=v pairs, also with a trailing "&" or a key without a value
  if (t.includes('=') && /^[^=&\s]+(=[^&\s]*)?(&([^=&\s]+(=[^&\s]*)?)?)*$/.test(t)) return maskParams(t);
  return text;
}

function maskUrl(url: string): string {
  const s = S;
  if (!s || !s.mask) return url;
  const h = url.indexOf('#');
  const main = h < 0 ? url : url.slice(0, h);
  // a fragment can carry parameters too (OAuth: #access_token=…)
  const hash = h < 0 ? '' : '#' + (url.includes('=', h) ? maskParams(url.slice(h + 1)) : url.slice(h + 1));
  const q = main.indexOf('?');
  if (q < 0) return main + hash;
  return main.slice(0, q + 1) + maskParams(main.slice(q + 1)) + hash;
}

function maskHeaders(h: Record<string, string>): Record<string, string> {
  const s = S;
  if (!s || !s.mask) return h;
  const out: Record<string, string> = {};
  for (const k of Object.keys(h)) out[k] = isSensitive(k) ? MASK : h[k];
  return out;
}

function limit(text: string | null): string | null {
  return text != null && text.length > MAX_BODY ? '[body omitted: too large]' : text;
}

function safeStringify(v: unknown): string | null {
  if (v === undefined) return null;
  const seen = new WeakSet<object>();
  try {
    const out = JSON.stringify(v, (_k, x) => {
      if (typeof x === 'bigint') return x.toString() + 'n';
      if (typeof x === 'function') return '[Function ' + (x.name || 'anonymous') + ']';
      if (typeof x === 'symbol') return x.toString();
      if (x instanceof Error) return { name: x.name, message: x.message, stack: x.stack };
      if (x && typeof x === 'object') {
        if (seen.has(x)) return '[Circular]';
        seen.add(x);
      }
      return x;
    });
    return out === undefined ? String(v) : limit(out);
  } catch {
    return String(v);
  }
}

function errText(err: unknown): string {
  const e = err as { name?: string; message?: string } | null;
  if (e && e.name === 'AbortError') return 'Aborted';
  return (e && e.message) || String(err) || 'Network error';
}

function perfNow(): number {
  return G.performance && typeof G.performance.now === 'function' ? G.performance.now() : Date.now();
}

function rid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
