// In-memory event store: the ring buffer of events, the open viewer streams, and what the user
// chose to capture. Nothing is ever written to disk; restarting wipes everything.
import { MAX_BUFFER_BYTES, MAX_EVENTS, MAX_STREAM_BACKLOG } from './config.mjs';

/** What the user can switch on in the viewer, besides API calls (always captured). */
const CAPTURE_KINDS = ['push', 'realtime', 'polling', 'links', 'analytics', 'payments', 'webview', 'console'];

/** The kinds the app itself sends ('polling' is worked out by the viewer from API calls). */
const DEVICE_KINDS = ['push', 'realtime', 'links', 'analytics', 'payments', 'webview', 'console'];

/** Event kind -> capture switch. */
export const EV_CATEGORY = {
  push: 'push', socket: 'realtime', sse: 'realtime', firestore: 'realtime', link: 'links',
  analytics: 'analytics', payment: 'payments', webview: 'webview', console: 'console',
};

const len = v => (typeof v === 'string' ? v.length : 0);
const headerSize = h => (h ? Object.entries(h).reduce((n, [k, v]) => n + k.length + len(v), 0) : 0);
/** Approximate memory an event holds: everything that can be large, not only the bodies. */
const sizeOf = e => len(e.resBody) + len(e.reqBody) + len(e.data) + len(e.url) + len(e.label) + len(e.error) + headerSize(e.reqHeaders);

export function createEventStore() {
  // seq starts again at 1 on every start: the viewer uses boot to tell a restart from a reconnect
  const boot = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  let seq = 0;
  let buffer = [];
  let bufferBytes = 0;
  let capture = new Set();
  const clients = new Set();

  function write(res, obj) {
    try {
      res.write(`data: ${JSON.stringify(obj)}\n\n`);
    } catch {
      /* client gone */
    }
  }
  // A viewer tab that stops reading (frozen, debugger paused, slow machine) must not make this
  // process buffer every new event for it forever: past the limit, on top of what was still unsent
  // when it connected, its stream is closed. The viewer reconnects by itself and gets a replay.
  function broadcast(obj) {
    for (const res of clients) {
      if (res.writableLength > (res.dsBacklog || 0) + MAX_STREAM_BACKLOG) {
        clients.delete(res);
        try {
          res.end();
        } catch {
          /* already gone */
        }
        continue;
      }
      write(res, obj);
    }
  }
  // When full, console lines go first (a log loop must not push API calls out of memory).
  function evictOne() {
    const logs = buffer.reduce((n, e) => n + (e.kind === 'console' ? 1 : 0), 0);
    const i = logs > MAX_EVENTS / 2 ? buffer.findIndex(e => e.kind === 'console') : 0;
    const [gone] = buffer.splice(i < 0 ? 0 : i, 1);
    if (gone) bufferBytes -= sizeOf(gone);
  }

  return {
    clients,

    push(ev) {
      ev.seq = ++seq;
      buffer.push(ev);
      bufferBytes += sizeOf(ev);
      while (buffer.length > MAX_EVENTS || (bufferBytes > MAX_BUFFER_BYTES && buffer.length > 1)) evictOne();
      broadcast(ev);
    },

    clear() {
      buffer = [];
      bufferBytes = 0;
      broadcast({ type: 'reset', reason: 'clear' });
    },

    /** Newest event matching pred, or null. */
    latest(pred) {
      for (let i = buffer.length - 1; i >= 0; i--) if (pred(buffer[i])) return buffer[i];
      return null;
    },

    /** Sends everything kept so far to a viewer that just connected. */
    replay(res) {
      write(res, { type: 'reset', reason: 'replay', boot });
      write(res, { type: 'capture', on: [...capture] });
      for (const ev of buffer) write(res, ev);
      res.dsBacklog = res.writableLength || 0; // a large replay is not, by itself, a stalled viewer
    },

    broadcast,

    isCaptured(category) {
      return capture.has(category);
    },

    setCapture(on) {
      capture = new Set(CAPTURE_KINDS.filter(k => on.includes(k)));
      broadcast({ type: 'capture', on: [...capture] });
    },

    /** Response header telling the app which optional kinds to send. */
    captureHeader() {
      return { 'X-Capture': DEVICE_KINDS.filter(k => capture.has(k)).join(',') || 'none' };
    },
  };
}
