// Server settings. Read once from the environment at start-up.
import { DEFAULT_PORT, HOST, viewerUrl } from '../shared/constants.mjs';

// DEVSCOPE_PORT, not PORT: dev setups often export PORT (3000…) for the app's own server, and the
// MCP server inherits that environment, so it would take the app's port.
const port = Number(process.env.DEVSCOPE_PORT);
export const PORT = Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_PORT;
export { HOST };
export const VIEWER_URL = viewerUrl(PORT);

/** Events kept in memory; the oldest go first beyond this. */
export const MAX_EVENTS = 2000;

/** Largest single POST /ingest. Bodies arrive whole (up to 10 MB each, request + response). */
export const MAX_INGEST_BYTES = 25 * 1024 * 1024;

/** Memory budget for all bodies together: the oldest events go first beyond this. */
export const MAX_BUFFER_BYTES = 300 * 1024 * 1024;

/** Unsent bytes a viewer stream may pile up (beyond its replay) before it is closed and reconnects. */
export const MAX_STREAM_BACKLOG = 64 * 1024 * 1024;

/** Host headers the browser-facing routes accept (blocks DNS rebinding). */
export const BROWSER_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

/** Origins of the viewer page itself (the only pages that may open GET /events). */
export const VIEWER_ORIGINS = new Set([...BROWSER_HOSTS].map(h => `http://${h}`));

/** Origin as a browser sends it ("http://MyApp.test:80/" -> "http://myapp.test"), or null. */
function toOrigin(s) {
  try {
    const o = new URL(s).origin;
    return o === 'null' ? null : o;
  } catch {
    return null;
  }
}

/**
 * Extra page origins allowed to POST /ingest, besides http(s)://localhost / 127.0.0.1 / [::1]
 * on any port. Comma-separated, e.g. DEVSCOPE_ORIGINS=http://myapp.test:8080
 */
export const EXTRA_ORIGINS = new Set(
  String(process.env.DEVSCOPE_ORIGINS || '')
    .split(',')
    .map(s => toOrigin(s.trim()))
    .filter(Boolean),
);
