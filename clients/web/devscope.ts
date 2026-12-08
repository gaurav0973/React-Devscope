// DevScope web client: React apps that run in a browser (Vite, Create React App, Next.js,
// webpack…). Dev builds only.
//
// Sends what the page does to the local DevScope viewer (http://localhost:7788), in the same
// event format as the React Native client, so the viewer shows both the same way:
//   - API calls made with fetch or XMLHttpRequest. That covers axios, ky, SWR, React Query,
//     Apollo, RTK Query… with no per-library setup.
//   - route changes as "screens" (history.pushState / replaceState / back / forward / hash),
//     so React Router, Next.js, TanStack Router… all work
//   - WebSocket and EventSource traffic, console output, JS errors and links, when switched
//     on in the viewer (off by default)
//
// Release safety: importing this module does nothing. Nothing happens until
// installDevScope() runs, and the boot file only calls it behind the bundler's dev flag, so
// production builds leave it out. Check with: devscope doctor --bundle

export type DevScopeWebConfig = {
  /** Where the viewer listens. Default http://localhost:7788 */
  url?: string;
  /** Mask tokens, cookies, passwords… in the page before anything is sent (key-based). */
  mask?: boolean;
  /** More keys to mask (case-insensitive, part of the key is enough), on top of the defaults. */
  sensitiveKeys?: string[];
  /** URLs to leave out: part of the URL, or a RegExp. */
  ignoreUrls?: Array<string | RegExp>;
  /** The screen name for a location. Default: the path, with ids replaced by :id. */
  screenName?: (loc: Location) => string;
};

type Json = Record<string, unknown>;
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
  reqBody: string | null | Promise<string | null>;
};
type State = {
  url: string;
  mask: boolean;
  extraKeys: string[];
  ignore: Array<string | RegExp>;
  screenName: (loc: Location) => string;
  fetch: typeof fetch;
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
  openLink: string | null;
};
type ConsoleLevel = 'log' | 'info' | 'warn' | 'error' | 'debug';

const CLIENT = 'devscope-web';
const MAX_BODY = 10 * 1024 * 1024;
const MASK = '***';
// Matched against each word of a key (accessToken -> access, token; x-api-key -> x, api, key),
// so "author" or "cardinality" are not masked. SENSITIVE_KEY catches words run together.
const SENSITIVE_WORD = /^(auth|authorization|authentication|bearer|tokens?|cookies?|pass|passwd|password|passwords|passcode|pwd|secrets?|sessions?|sid|otp|cvv|cvc|pin|phone|mobile|e?mail|card|ssn)$/;
const SENSITIVE_KEY = /token|secret|passw|cookie|session|api[-_]?key|auth[-_]?key|credential|private[-_]?key|card[-_]?(number|no)|credit[-_]?card/i;
const TEXTY = /json|text|xml|javascript|ecmascript|x-www-form-urlencoded|graphql|html|csv/i;
// Requests the dev server makes for itself (hot reload, error overlay): not the app's calls.
const DEV_NOISE = /\.hot-update\.(json|js)|\/__nextjs|\/_next\/webpack-hmr|\/@vite\/|\/@react-refresh|\/__vite_ping|\/sockjs-node/;
const CATEGORY: Record<string, string> = { console: 'console', socket: 'realtime', sse: 'realtime', link: 'links', analytics: 'analytics' };
const LEVELS: ConsoleLevel[] = ['log', 'info', 'warn', 'error', 'debug'];

let S: State | null = null;

/** Starts DevScope in this page. Safe to call more than once (hot reload): only the first call counts. */
export function installDevScope(config: DevScopeWebConfig = {}): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return; // server rendering
  const w = window as any;
  if (w.__DEVSCOPE__) return;
  w.__DEVSCOPE__ = CLIENT;
  if (typeof w.fetch !== 'function') return;

  S = {
    url: (config.url || 'http://localhost:7788').replace(/\/+$/, ''),
    mask: !!config.mask,
    extraKeys: (config.sensitiveKeys || []).map(k => k.toLowerCase()),
    ignore: config.ignoreUrls || [],
    screenName: config.screenName || defaultScreenName,
    fetch: w.fetch.bind(w),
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
    openLink: null,
  };

  // boot imports this first, so a throw here would stop the app: each hook fails on its own,
  // silently (a frozen window.fetch, a WebSocket polyfill that cannot be subclassed…)
  for (const hook of [hookFetch, hookXhr, hookWebSocket, hookEventSource, hookHistory, hookPage, hookAnalytics]) {
    try {
      hook(w);
    } catch {
      /* that part of DevScope stays off; the app is unaffected */
    }
  }

  try {
    S.openLink = maskUrl(location.href);
    onLocation(true);
    hello();
    setInterval(hello, 20000); // 3 tries a minute while the viewer is closed
  } catch {
    /* never break the app */
  }
}

// ---------------------------------------------------------------------------------------------
// talking to the viewer
// ---------------------------------------------------------------------------------------------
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
    if (s.queue.length < 200) s.queue.push(body); // until the first answer: the first calls of the page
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
    .fetch(s.url + '/ingest', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      credentials: 'omit',
      cache: 'no-store',
    })
    .then(
      res => {
        // Too large for the viewer (bodies count in characters here, bytes there): send the
        // event again without its bodies, so the call still shows.
        if (res.status === 413 && retry) return post(withoutBodies(body), isHello, false);
        // Only the viewer answers 2xx with X-Capture; anything else on that port is not it.
        if (!res.ok || !res.headers.has('x-capture')) return setConn(false);
        readCapture(res);
        setConn(true);
      },
      () => setConn(false),
    )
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
  } else if (was === 'off') {
    // viewer opened later: tell it where the app is now
    send({ type: 'screen', name: s.screen, ts: Date.now() });
  }
}

function readCapture(res: Response): void {
  const s = S!;
  const h = res.headers.get('x-capture');
  if (h == null) return;
  s.capture = new Set(h === 'none' ? [] : h.split(',').map(x => x.trim()));
  setConsoleHook(s.capture.has('console'));
  if (s.openLink && s.capture.has('links')) {
    const label = document.referrer ? 'from ' + maskUrl(document.referrer) : '';
    sendEv('link', 'open', s.openLink, label);
    s.openLink = null;
  }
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
function startCall(method: string, url: string, headers: Record<string, string>, body: Call['reqBody']): Call {
  const s = S!;
  const now = Date.now();
  // A new round: after a screen change or a click / key press, or after a quiet moment
  // (each poll, refresh or retry then shows as its own round in the viewer).
  if (s.newBurst || (s.inflight === 0 && now - s.lastActivity > 1500)) {
    s.burst++;
    s.newBurst = false;
  }
  s.inflight++;
  s.lastActivity = now;
  return { id: rid(), ts: now, t0: perfNow(), order: ++s.order, burst: s.burst, screen: s.screen, method, url: absolute(url), reqHeaders: headers, reqBody: body };
}

function endCall(c: Call, status: number, resBody: string | null, error?: string): void {
  const s = S;
  if (!s) return;
  s.inflight = Math.max(0, s.inflight - 1);
  s.lastActivity = Date.now();
  const ms = Math.round(perfNow() - c.t0);
  Promise.resolve(c.reqBody)
    .catch(() => '[body could not be read]')
    .then(reqBody => {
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
        reqBody: limit(maskBody(reqBody)),
        resBody: limit(maskBody(resBody)),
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
  const u = absolute(url);
  if (u.startsWith(s.url) || /^(data|blob|chrome-extension):/i.test(u) || DEV_NOISE.test(u)) return true;
  return s.ignore.some(p => {
    if (typeof p === 'string') return u.includes(p);
    p.lastIndex = 0; // a /g or /y RegExp keeps its position between test() calls
    return p.test(u);
  });
}

function hookFetch(w: any): void {
  const orig = S!.fetch;
  w.fetch = function devscopeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    let call: Call | null = null;
    try {
      const isReq = typeof Request !== 'undefined' && input instanceof Request;
      const url = isReq ? (input as Request).url : input instanceof URL ? input.href : String(input);
      if (!ignored(url)) {
        const method = String((init && init.method) || (isReq ? (input as Request).method : 'GET')).toUpperCase();
        const headers: Record<string, string> = {};
        const add = (h?: HeadersInit) => {
          if (h) new Headers(h).forEach((v, k) => (headers[k] = v));
        };
        // as fetch itself does: init.headers replaces the Request's headers, it does not add to them
        if (init && init.headers) add(init.headers);
        else if (isReq) add((input as Request).headers);
        let body: Call['reqBody'] = init && init.body != null ? reqBodyText(init.body) : null;
        if (body == null && isReq && method !== 'GET' && method !== 'HEAD') body = requestBody(input as Request);
        call = startCall(method, url, headers, body);
      }
    } catch {
      call = null;
    }
    const p = orig(input, init);
    const c = call;
    if (c) {
      p.then(
        res => {
          c.ttfb = Math.round(perfNow() - c.t0);
          let text: Promise<string | null>;
          try {
            text = resBodyText(res); // clone() throws if the app's layer already used the body
          } catch {
            text = Promise.resolve('[body could not be read]');
          }
          text.then(
            t => endCall(c, res.status, t),
            () => endCall(c, res.status, '[body could not be read]'),
          );
        },
        err => endCall(c, 0, null, errText(err)),
      ).catch(() => {
        /* DevScope's own errors never become the app's unhandled rejections */
      });
    }
    return p;
  };
}

/** A Request's own body, read the way its content type allows (multipart is masked per field). */
function requestBody(req: Request): Promise<string | null> {
  const type = req.headers.get('content-type') || '';
  const read = /multipart\/form-data/i.test(type)
    ? req.clone().formData().then(reqBodyText)
    : type && !TEXTY.test(type)
      ? Promise.resolve(`[non-text body: ${type}]`)
      : readCapped(req.clone());
  return read.catch(() => '[body could not be read]');
}

// Streams that never end, or that the app reads only part of, are not read to the end.
const STREAMING = /text\/event-stream|ndjson|application\/stream|x-stream/i;

function resBodyText(res: Response): Promise<string | null> {
  if (res.type === 'opaque' || res.type === 'opaqueredirect') return Promise.resolve('[non-text body: opaque response]');
  if (res.status === 204 || res.status === 304) return Promise.resolve(null);
  const type = res.headers.get('content-type') || '';
  const len = res.headers.get('content-length');
  if (STREAMING.test(type)) return Promise.resolve(`[non-text body: stream (${type})]`);
  if (type && !TEXTY.test(type)) return Promise.resolve(len ? `[binary ${len} bytes, ${type}]` : `[non-text body: ${type}]`);
  if (len && Number(len) > MAX_BODY) return Promise.resolve('[body omitted: too large]');
  return readCapped(res.clone(), res);
}

const CANCELLED = '[body omitted: the app cancelled the download]';

/**
 * Reads a cloned body as text, but stops (and cancels DevScope's copy) past MAX_BODY, so a large
 * download without content-length is not buffered whole a second time. When the app cancels its
 * own copy of a response (app), DevScope's copy stops too, so the download really ends.
 */
function readCapped(r: Request | Response, app?: Response): Promise<string | null> {
  const body = r.body;
  if (!body || typeof body.getReader !== 'function' || typeof TextDecoder === 'undefined') return r.text();
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let out = '';
  let stopped = false;
  if (app) {
    onAppCancel(app, () => {
      if (stopped) return;
      stopped = true;
      reader.cancel().catch(() => {}); // a pending read ends with done
    });
  }
  const step = (): Promise<string | null> =>
    reader.read().then(({ done, value }) => {
      if (stopped) return CANCELLED;
      if (done) return out + decoder.decode();
      out += decoder.decode(value, { stream: true });
      if (out.length > MAX_BODY) {
        reader.cancel().catch(() => {});
        return '[body omitted: too large]';
      }
      return step();
    });
  return step().catch(e => {
    if (stopped) return CANCELLED;
    throw e;
  });
}

/**
 * Calls stop when the app cancels its copy of the body: body.cancel(), reader.cancel(), or leaving
 * a for await…of loop early. (Aborting the fetch needs nothing: it ends both copies.) A cancelled
 * copy alone would not end the download while DevScope's copy is still being read.
 */
function onAppCancel(res: Response, stop: () => void): void {
  try {
    const b = res.body as any;
    if (!b) return;
    const wrap = (obj: any, name: string | symbol, after?: (r: any) => any) => {
      const orig = obj[name];
      if (typeof orig !== 'function') return;
      obj[name] = function (this: unknown, ...a: unknown[]) {
        if (!after) stop();
        const r = orig.apply(this, a);
        return after ? after(r) : r;
      };
    };
    wrap(b, 'cancel');
    wrap(b, 'getReader', rd => (rd && wrap(rd, 'cancel'), rd));
    const iterated = (it: any) => (it && wrap(it, 'return'), it);
    wrap(b, 'values', iterated);
    if (typeof Symbol !== 'undefined' && Symbol.asyncIterator) wrap(b, Symbol.asyncIterator, iterated);
  } catch {
    /* the app's response is never affected */
  }
}

function hookXhr(w: any): void {
  const X = w.XMLHttpRequest;
  if (!X || !X.prototype) return;
  const P = X.prototype as XMLHttpRequest;
  const open = P.open, setHeader = P.setRequestHeader, sendXhr = P.send;
  const meta = new WeakMap<XMLHttpRequest, { method: string; url: string; headers: Record<string, string> }>();

  P.open = function (this: XMLHttpRequest, method: string, url: string | URL) {
    try {
      meta.set(this, { method: String(method).toUpperCase(), url: String(url), headers: {} });
    } catch {
      /* ignore */
    }
    return (open as any).apply(this, arguments);
  } as XMLHttpRequest['open'];

  P.setRequestHeader = function (this: XMLHttpRequest, name: string, value: string) {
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
  const current = new WeakMap<XMLHttpRequest, Call>();
  const listening = new WeakSet<XMLHttpRequest>();
  const errors = new WeakMap<XMLHttpRequest, string>();

  function listen(xhr: XMLHttpRequest): void {
    if (listening.has(xhr)) return;
    listening.add(xhr);
    xhr.addEventListener('readystatechange', () => {
      const c = current.get(xhr);
      if (c && xhr.readyState === 2 && c.ttfb == null) c.ttfb = Math.round(perfNow() - c.t0);
    });
    xhr.addEventListener('error', () => errors.set(xhr, 'Network error'));
    xhr.addEventListener('timeout', () => errors.set(xhr, 'Timed out'));
    xhr.addEventListener('abort', () => errors.set(xhr, 'Aborted'));
    xhr.addEventListener('loadend', () => {
      const c = current.get(xhr);
      if (!c) return;
      current.delete(xhr);
      const error = errors.get(xhr);
      errors.delete(xhr);
      endCall(c, error ? 0 : xhr.status, error ? null : xhrBody(xhr), error);
    });
  }

  P.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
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

function xhrBody(xhr: XMLHttpRequest): string | null {
  try {
    const t = xhr.responseType;
    if (t === '' || t === 'text') return xhr.responseText;
    if (t === 'json') return xhr.response == null ? null : JSON.stringify(xhr.response);
    if (t === 'document') return '[non-text body: document]';
    const r = xhr.response;
    const size = r == null ? null : r.size != null ? r.size : r.byteLength;
    return size != null ? `[binary ${size} bytes]` : `[non-text body: ${t}]`;
  } catch {
    return '[body could not be read]';
  }
}

function reqBodyText(body: unknown): string | null {
  if (body == null) return null;
  if (typeof body === 'string') return body;
  if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) return body.toString();
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    const s = S;
    const out: Json[] = [];
    body.forEach((v, k) => {
      if (typeof v === 'string') out.push({ name: k, value: s && s.mask && isSensitive(k) ? MASK : v });
      else out.push({ name: k, file: { name: (v as File).name, type: v.type, size: v.size } });
    });
    return JSON.stringify({ __formData: out });
  }
  if (typeof Blob !== 'undefined' && body instanceof Blob) return `[binary ${body.size} bytes${body.type ? ', ' + body.type : ''}]`;
  if (body instanceof ArrayBuffer) return `[binary ${body.byteLength} bytes]`;
  if (ArrayBuffer.isView(body)) return `[binary ${body.byteLength} bytes]`;
  if (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream) return '[non-text body: stream]';
  if (typeof Document !== 'undefined' && body instanceof Document) return '[non-text body: document]';
  return String(body);
}

// ---------------------------------------------------------------------------------------------
// WebSocket and EventSource (sent when "Realtime" is on in the viewer)
// ---------------------------------------------------------------------------------------------
function isDevServerSocket(url: string, protocols: unknown): boolean {
  const list = ([] as unknown[]).concat(protocols == null ? [] : protocols);
  if (list.some(p => typeof p === 'string' && p.startsWith('vite-'))) return true;
  try {
    const u = new URL(url, location.href);
    if (u.host !== location.host) return false;
    if (/^\/(sockjs-node.*|_next\/webpack-hmr.*)$/.test(u.pathname)) return true;
    // "/ws" is webpack-dev-server's socket only in a webpack app; elsewhere (a Vite proxy…)
    // it is often the app's own socket
    return u.pathname === '/ws' && isWebpackDev();
  } catch {
    return false;
  }
}

function isWebpackDev(): boolean {
  try {
    return Object.keys(window).some(k => k.startsWith('webpackHotUpdate') || k.startsWith('webpackChunk'));
  } catch {
    return false;
  }
}

/** A socket URL as written ("/socket" resolves against the page, but with ws: / wss:). */
function socketUrl(url: string): string {
  return absolute(url).replace(/^http(s?):/i, 'ws$1:');
}

function payload(data: unknown): string | null {
  if (data == null) return null;
  if (typeof data === 'string') return limit(maskBody(data));
  if (typeof Blob !== 'undefined' && data instanceof Blob) return `[binary ${data.size} bytes]`;
  if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) return `[binary ${data.byteLength} bytes]`;
  return String(data);
}

function hookWebSocket(w: any): void {
  const Orig = w.WebSocket as typeof WebSocket | undefined;
  if (!Orig) return;
  class DevScopeWebSocket extends Orig {
    dsName: string | null = null;
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      try {
        const u = socketUrl(String(url));
        if (S && !ignored(u) && !isDevServerSocket(u, protocols)) {
          const name = maskUrl(u);
          this.dsName = name;
          this.addEventListener('open', () => sendEv('socket', 'open', name, this.protocol ? 'protocol ' + this.protocol : ''));
          this.addEventListener('message', e => sendEv('socket', 'receive', name, '', payload((e as MessageEvent).data)));
          this.addEventListener('close', e => {
            const ce = e as CloseEvent;
            sendEv('socket', 'close', name, 'code ' + ce.code + (ce.reason ? ', ' + ce.reason : ''));
          });
          this.addEventListener('error', () => sendEv('socket', 'error', name, '', null, 'WebSocket error'));
        }
      } catch {
        /* ignore */
      }
    }
    send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
      if (this.dsName) sendEv('socket', 'send', this.dsName, '', payload(data));
      super.send(data);
    }
  }
  w.WebSocket = DevScopeWebSocket;
}

function hookEventSource(w: any): void {
  const Orig = w.EventSource as typeof EventSource | undefined;
  if (!Orig) return;
  class DevScopeEventSource extends Orig {
    constructor(url: string | URL, init?: EventSourceInit) {
      super(url, init);
      try {
        const u = absolute(String(url));
        if (S && !ignored(u)) {
          const name = maskUrl(u);
          this.addEventListener('open', () => sendEv('sse', 'open', name));
          this.addEventListener('message', e => sendEv('sse', 'receive', name, (e as MessageEvent).lastEventId ? 'id ' + (e as MessageEvent).lastEventId : '', payload((e as MessageEvent).data)));
          this.addEventListener('error', () => sendEv('sse', 'error', name, '', null, this.readyState === 2 ? 'Closed' : 'Connection error'));
          // named events ("event: price") reach only listeners for that name: listen along with the app
          const self = this as any;
          const add = self.addEventListener;
          const named = new Set<string>();
          self.addEventListener = function (this: unknown, type: unknown, ...rest: unknown[]) {
            if (typeof type === 'string' && !/^(open|message|error)$/.test(type) && !named.has(type)) {
              named.add(type);
              add.call(self, type, (e: MessageEvent) => sendEv('sse', 'receive', name, 'event ' + type + (e.lastEventId ? ', id ' + e.lastEventId : ''), payload(e.data)));
            }
            return add.call(this, type, ...rest);
          };
        }
      } catch {
        /* ignore */
      }
    }
  }
  w.EventSource = DevScopeEventSource;
}

// ---------------------------------------------------------------------------------------------
// analytics (sent when "Analytics" is on in the viewer): gtag and Google Tag Manager push to
// window.dataLayer; Segment's analytics.js is window.analytics
// ---------------------------------------------------------------------------------------------
function hookAnalytics(w: any): void {
  watchGlobal(w, 'dataLayer', v => Array.isArray(v) && tapDataLayer(v));
  // Segment's snippet is an Array stub that queues calls and replays them on the real object:
  // only the real one is tapped, so each call is reported once
  watchGlobal(w, 'analytics', v => v && typeof v === 'object' && !Array.isArray(v) && tapSegment(v));
}

/** Calls onValue with window[name] now and each time the page assigns it. */
function watchGlobal(w: any, name: string, onValue: (v: any) => unknown): void {
  const d = Object.getOwnPropertyDescriptor(w, name);
  const safe = (v: unknown) => {
    try {
      onValue(v);
    } catch {
      /* ignore */
    }
  };
  if (d && (!d.configurable || d.get || d.set)) return safe(w[name]); // someone else's: tap what is there
  let value = d ? d.value : undefined;
  if (value !== undefined) safe(value);
  Object.defineProperty(w, name, {
    configurable: true,
    enumerable: true,
    get: () => value,
    set: v => {
      value = v;
      safe(v);
    },
  });
}

/**
 * dataLayer.push, kept tapped even when GTM replaces push with its own function. GTM keeps the
 * push it found (this one) and calls it from its own: that call, made while a push is already
 * being reported, goes straight to the array's push (no loop, reported once).
 */
function tapDataLayer(dl: any[]): void {
  if (Object.getOwnPropertyDescriptor(dl, 'push')?.get) return;
  const base: (...items: unknown[]) => number = dl.push;
  let push = base;
  let inPush = false;
  const tapped = function (this: unknown, ...items: unknown[]) {
    if (inPush) return base.apply(this, items);
    for (const it of items) {
      try {
        dataLayerEvent(it);
      } catch {
        /* ignore */
      }
    }
    inPush = true;
    try {
      return push.apply(this, items);
    } finally {
      inPush = false;
    }
  };
  Object.defineProperty(dl, 'push', { configurable: true, enumerable: false, get: () => tapped, set: f => (push = f) });
}

function dataLayerEvent(it: any): void {
  if (it == null || typeof it !== 'object') return;
  // gtag('event', 'purchase', {...}) pushes its arguments object
  if (typeof it.length === 'number' && typeof it[0] === 'string') {
    const [cmd, target, params] = [it[0], it[1], it[2]];
    if (cmd === 'js') return;
    sendEv('analytics', cmd, typeof target === 'string' ? target : cmd, 'gtag', maskBody(safeStringify(cmd === 'event' ? params : Array.prototype.slice.call(it, 1))));
    return;
  }
  if (typeof it.event === 'string') sendEv('analytics', 'event', it.event, 'dataLayer', maskBody(safeStringify(it)));
}

function tapSegment(a: any): void {
  const calls: Record<string, (args: any[]) => [string, unknown]> = {
    track: x => [String(x[0]), x[1]],
    page: x => [typeof x[0] === 'string' ? (typeof x[1] === 'string' ? x[0] + ' / ' + x[1] : x[0]) : location.pathname, x.find((v: unknown) => v && typeof v === 'object')],
    screen: x => [String(x[0]), x[1]],
    identify: x => [typeof x[0] === 'string' ? 'identify' : 'identify (anonymous)', typeof x[0] === 'string' ? { userId: x[0], traits: x[1] } : x[0]],
    group: x => [String(x[0]), x[1]],
    alias: x => [String(x[0]), null],
  };
  for (const m of Object.keys(calls)) {
    const orig = a[m];
    if (typeof orig !== 'function' || orig.__devscope) continue;
    const tapped = function (this: unknown, ...args: any[]) {
      try {
        const [name, data] = calls[m](args);
        sendEv('analytics', m, name, 'Segment', maskBody(safeStringify(data)));
      } catch {
        /* ignore */
      }
      return orig.apply(this, args);
    };
    (tapped as any).__devscope = true;
    a[m] = tapped;
  }
}

// ---------------------------------------------------------------------------------------------
// screens, clicks, errors, links
// ---------------------------------------------------------------------------------------------
function defaultScreenName(loc: Location): string {
  const path = loc.hash.startsWith('#/') ? loc.hash.slice(1).split('?')[0] : loc.pathname;
  const name = path
    .split('/')
    .map(seg => (/^\d+$|^[0-9a-f]{8}-[0-9a-f-]{27,}$|^[0-9a-f]{16,}$|^[A-Za-z0-9_-]{24,}$/i.test(seg) ? ':id' : seg))
    .join('/');
  return name.length > 1 ? name.replace(/\/$/, '') : '/';
}

function onLocation(first = false): void {
  const s = S;
  if (!s) return;
  let name: string;
  try {
    name = s.screenName(location) || '/';
  } catch {
    name = location.pathname;
  }
  if (!first && name === s.screen) return;
  s.screen = name;
  s.newBurst = true;
  send({ type: 'screen', name, ts: Date.now() });
}

function hookHistory(w: any): void {
  const h = w.history as History | undefined;
  if (h) {
    for (const m of ['pushState', 'replaceState'] as const) {
      const orig = h[m];
      h[m] = function (this: History, data: unknown, unused: string, url?: string | URL | null) {
        const r = orig.call(this, data, unused, url);
        try {
          onLocation();
        } catch {
          /* ignore */
        }
        return r;
      };
    }
  }
  w.addEventListener('popstate', () => onLocation());
  w.addEventListener('hashchange', () => onLocation());
}

function hookPage(w: any): void {
  // a click or Enter starts a new round of calls in the viewer
  const touch = () => {
    if (S) S.newBurst = true;
  };
  w.addEventListener('pointerdown', touch, true);
  w.addEventListener('submit', touch, true);
  w.addEventListener('keydown', (e: KeyboardEvent) => e.key === 'Enter' && touch(), true);

  w.addEventListener('error', (e: ErrorEvent) => {
    if (!e.message) return; // a resource failed to load (img, script): not a JS error
    const where = e.filename ? maskUrl(e.filename) + ':' + e.lineno + ':' + e.colno : '';
    sendEv('console', 'error', e.message, where, e.error ? maskBody(safeStringify(e.error)) : null, e.message);
  });
  w.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
    const r = e.reason;
    const msg = 'Unhandled promise rejection: ' + (r && r.message ? r.message : String(r));
    sendEv('console', 'error', msg, '', maskBody(safeStringify(r)), msg);
  });

  // links that leave the app
  w.addEventListener(
    'click',
    (e: MouseEvent) => {
      const a = e.target && (e.target as Element).closest ? (e.target as Element).closest('a[href]') : null;
      if (!a) return;
      try {
        // in SVG, a.href is not a string: read the attribute
        const raw = (a as HTMLAnchorElement).href;
        const href = typeof raw === 'string' ? raw : a.getAttribute('href') || a.getAttribute('xlink:href') || '';
        const u = new URL(href, location.href);
        if (u.origin !== location.origin) sendEv('link', 'leave', maskUrl(u.href), (a as HTMLAnchorElement).target === '_blank' ? 'new tab' : '');
      } catch {
        /* ignore */
      }
    },
    true,
  );
  const open = w.open;
  if (typeof open === 'function') {
    w.open = function (url?: string | URL, ...rest: unknown[]) {
      if (url != null && url !== '') sendEv('link', 'window.open', maskUrl(absolute(String(url))));
      return open.call(w, url, ...rest);
    };
  }
}

// ---------------------------------------------------------------------------------------------
// console: wrapped only while "Console" is on in the viewer, so DevTools keeps showing the real
// file and line for each log the rest of the time
// ---------------------------------------------------------------------------------------------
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
    // put back only what is still DevScope's: a wrapper added later (DevTools, Sentry) stays
    for (const lv of LEVELS) if (s.console[lv] && c[lv] === wrappers[lv]) c[lv] = s.console[lv];
    s.console = null;
  }
}
const wrappers: Partial<Record<ConsoleLevel, (...a: unknown[]) => void>> = {};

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
      if (typeof Element !== 'undefined' && x instanceof Element) return '<' + x.tagName.toLowerCase() + '>';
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

function absolute(url: string): string {
  try {
    return new URL(url, location.href).href;
  } catch {
    return url;
  }
}

function errText(err: unknown): string {
  const e = err as { name?: string; message?: string } | null;
  if (e && e.name === 'AbortError') return 'Aborted';
  return (e && e.message) || String(err) || 'Network error';
}

function perfNow(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function rid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
