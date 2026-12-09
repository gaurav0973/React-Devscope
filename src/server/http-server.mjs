// HTTP server on 127.0.0.1 only.
//   POST /ingest   app (React Native or browser) -> viewer
//   GET  /         the viewer page
//   GET  /events   live stream of events to the viewer (server-sent events)
//   POST /clear    viewer: forget everything
//   POST /capture  viewer: which optional kinds to capture
//   POST /cmd      a second DevScope process: run one of Claude's tools on this viewer
// and, only with DEVSCOPE_LAN_TOKEN, a second port on the network that takes POST /ingest only
import crypto from 'node:crypto';
import http from 'node:http';
import { BROWSER_HOSTS, MAX_INGEST_BYTES, MAX_JSON_DEPTH, VIEWER_ORIGINS } from './config.mjs';
import { corsHeaders, isAllowedOrigin, preflightHeaders } from './cors.mjs';
import { EV_CATEGORY } from './event-store.mjs';
import { log } from './log.mjs';
import { normalize } from './normalize.mjs';
import { runViewerCommand, TOOLS } from './viewer-commands.mjs';
import { VIEWER_HEADERS, VIEWER_HTML } from './viewer/page.mjs';

const isJson = req => /^application\/json\b/i.test(req.headers['content-type'] || '');

const tooLarge = () => Object.assign(new Error('too large'), { code: 413 });

/** JSON.parse, but nesting deeper than max throws first (one pass; brackets in strings skipped). */
export function parseJsonBounded(text, max = MAX_JSON_DEPTH) {
  let depth = 0;
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (inStr) {
      if (c === 92) i++; // backslash: skip the escaped character
      else if (c === 34) inStr = false; // "
    } else if (c === 34) inStr = true;
    else if (c === 91 || c === 123) { // [ {
      if (++depth > max) throw new SyntaxError(`JSON nested deeper than ${max}`);
    } else if (c === 93 || c === 125) depth--; // ] }
  }
  return JSON.parse(text);
}

// Over the limit: stop keeping the body but let it drain, so the 413 answer reaches the sender.
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length']) > limit) {
      req.resume();
      return reject(tooLarge());
    }
    let chunks = [];
    let size = 0;
    req.on('data', c => {
      if (!chunks) return;
      size += c.length;
      if (size > limit) {
        chunks = null;
        reject(tooLarge());
      } else chunks.push(c);
    });
    req.on('end', () => chunks && resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function send(res, code, body = '', headers = {}) {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', ...headers });
  res.end(body);
}

/** Reads one event from the app and keeps it (shared by the local server and the LAN port). */
async function receiveEvent(store, req, res, cors) {
  if (!isJson(req)) return send(res, 415, 'content-type must be application/json', cors);
  let ev;
  try {
    // normalize can throw too (a body nested too deep to re-serialize): still a bad request
    ev = normalize(parseJsonBounded(await readBody(req, MAX_INGEST_BYTES)));
  } catch (e) {
    if (e.code === 413) return send(res, 413, 'too large', cors);
    return send(res, 400, 'bad request', cors);
  }
  if (!ev) return send(res, 400, 'bad event', cors);
  const headers = { ...cors, ...store.captureHeader() };
  // Switched off in the viewer: not kept (the app stops sending once it sees the header).
  if (ev.type === 'ev' && !store.isCaptured(EV_CATEGORY[ev.kind])) return send(res, 204, '', headers);
  if (ev.type !== 'hello') store.push(ev);
  return send(res, 204, '', headers);
}

const digest = s => crypto.createHash('sha256').update(String(s)).digest();
const tokenMatches = (given, token) => typeof given === 'string' && crypto.timingSafeEqual(digest(given), digest(token));

/**
 * Opt-in (DEVSCOPE_LAN_TOKEN): a port on the network for phones that cannot reach this computer's
 * loopback (a physical iPhone, an Android phone over Wi-Fi). It ONLY takes events in: POST /ingest
 * with the token, from apps (a browser page is refused). Nothing can be read through it; the
 * viewer, its stream, /clear and /cmd stay on 127.0.0.1.
 * @param {ReturnType<import('./event-store.mjs').createEventStore>} store
 */
export function createLanIngestServer(store, token) {
  const server = http.createServer(async (req, res) => {
    try {
      const path = new URL(req.url || '/', 'http://x').pathname;
      if (req.method !== 'POST' || path !== '/ingest') return send(res, 404, 'not found');
      if (req.headers.origin !== undefined) return send(res, 403, 'forbidden');
      if (!tokenMatches(req.headers['x-devscope-token'], token)) return send(res, 401, 'token required');
      return await receiveEvent(store, req, res, {});
    } catch {
      if (!res.headersSent) send(res, 400, 'bad request');
    }
  });
  server.on('error', err => log('LAN port error:', err.code || err.message));
  return server;
}

/** @param {ReturnType<import('./event-store.mjs').createEventStore>} store */
export function createHttpServer(store) {
  // ---- app -> viewer (no Host check: the device reaches us as 10.0.2.2, localhost…) ----
  function preflight(req, res) {
    const origin = req.headers.origin;
    if (!isAllowedOrigin(origin)) return send(res, 403, 'forbidden');
    return send(res, 204, '', preflightHeaders(origin));
  }

  function ingest(req, res) {
    // A browser always sends Origin: only local dev-server pages may post. React Native sends none.
    const origin = req.headers.origin;
    if (origin !== undefined && !isAllowedOrigin(origin)) return send(res, 403, 'forbidden');
    return receiveEvent(store, req, res, origin ? corsHeaders(origin) : {});
  }

  // ---- viewer (browser on this computer) ----
  function stream(req, res) {
    // The viewer opens this same-origin (no Origin header). Another page's EventSource sends its
    // Origin: refuse it, so it gets no data and does not count as an open viewer for Claude.
    const origin = req.headers.origin;
    if (origin !== undefined && !VIEWER_ORIGINS.has(origin)) return send(res, 403, 'forbidden');
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write('retry: 1000\n\n');
    store.replay(res);
    store.clients.add(res);
    log(`viewer connected (${store.clients.size} open)`);
    req.on('close', () => {
      store.clients.delete(res);
      log(`viewer disconnected (${store.clients.size} open)`);
    });
  }

  // The custom x-viewer header forces a CORS preflight for cross-origin pages, never answered here.
  function clear(req, res) {
    if (req.headers['x-viewer'] !== '1') return send(res, 403, 'forbidden');
    store.clear();
    return send(res, 204);
  }

  async function capture(req, res) {
    if (req.headers['x-viewer'] !== '1' || !isJson(req)) return send(res, 403, 'forbidden');
    let body;
    try {
      body = JSON.parse(await readBody(req, 2048));
    } catch {
      return send(res, 400, 'bad request');
    }
    store.setCapture(Array.isArray(body && body.on) ? body.on : []);
    return send(res, 204);
  }

  // Same guards as /clear (x-viewer forces a preflight a browser never gets past). The answer is
  // only a constant result key, so even a local program learns nothing about the events.
  async function cmd(req, res) {
    if (req.headers['x-viewer'] !== '1' || !isJson(req)) return send(res, 403, 'forbidden');
    let body;
    try {
      body = JSON.parse(await readBody(req, 4096));
    } catch {
      return send(res, 400, 'bad request');
    }
    if (!body || !TOOLS.includes(body.tool)) return send(res, 400, 'bad request');
    const result = runViewerCommand(store, body.tool, body.args);
    return send(res, 200, JSON.stringify({ result }), { 'Content-Type': 'application/json', 'X-DevScope': '1' });
  }

  const appRoutes = { 'OPTIONS /ingest': preflight, 'POST /ingest': ingest };
  const viewerRoutes = {
    'GET /': (_req, res) => send(res, 200, VIEWER_HTML, VIEWER_HEADERS),
    'GET /events': stream,
    'POST /clear': clear,
    'POST /capture': capture,
    'POST /cmd': cmd,
  };

  const server = http.createServer(async (req, res) => {
    try {
      // inside the try: a malformed target such as "//[" makes new URL throw
      const key = `${req.method} ${new URL(req.url || '/', 'http://x').pathname}`;
      if (appRoutes[key]) return await appRoutes[key](req, res);
      // Browser-facing routes: only for a localhost Host header (blocks DNS rebinding).
      if (!BROWSER_HOSTS.has(req.headers.host || '')) return send(res, 403, 'forbidden');
      if (viewerRoutes[key]) return await viewerRoutes[key](req, res);
      return send(res, 404, 'not found');
    } catch {
      if (!res.headersSent) send(res, 400, 'bad request');
    }
  });

  // keep idle viewer streams open through proxies and sleep
  setInterval(() => {
    for (const res of store.clients) {
      try {
        res.write(': ping\n\n');
      } catch {
        /* ignore */
      }
    }
  }, 25000).unref();

  server.on('error', err => {
    if (err.code === 'EADDRINUSE') log('port is already in use; another devscope is probably running. Viewer disabled in this process.');
    else log('http server error:', err.code || err.message);
  });

  return server;
}
