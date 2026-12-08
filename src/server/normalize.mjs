// Turns an incoming event (from the app: React Native or browser) into the shape the viewer
// expects, with every field bounded. Anything else is rejected (null).
import { EV_CATEGORY } from './event-store.mjs';

const str = (v, max = 4096) => (v == null ? '' : String(v).slice(0, max));
// null / '' / true would become 0 or 1 with Number(): use the default instead
const num = (v, dflt) => ((typeof v === 'number' || (typeof v === 'string' && v.trim())) && Number.isFinite(Number(v)) ? Number(v) : dflt);
const isObj = v => v != null && typeof v === 'object' && !Array.isArray(v);
const bodyField = v => (v == null ? null : typeof v === 'string' ? v : JSON.stringify(v));

/** Request headers as at most 100 string -> string pairs (they count toward memory). */
function headers(h) {
  const out = {};
  if (!isObj(h)) return out;
  for (const [k, v] of Object.entries(h).slice(0, 100)) {
    if (v == null || typeof v === 'object') continue;
    out[str(k, 256)] = str(v, 8192);
  }
  return out;
}

function withError(out, ev) {
  if (ev.error != null && ev.error !== '') out.error = str(ev.error, 2000);
  return out;
}

export function normalize(ev) {
  if (!isObj(ev)) return null;
  if (ev.type === 'screen' && typeof ev.name === 'string' && ev.name) {
    return { type: 'screen', name: str(ev.name, 200), ts: num(ev.ts, Date.now()) };
  }
  if (ev.type === 'api') {
    return withError(
      {
        type: 'api',
        id: str(ev.id, 100),
        ts: num(ev.ts, Date.now()),
        order: num(ev.order, 0),
        burst: num(ev.burst, 0),
        ms: num(ev.ms, 0),
        ttfb: num(ev.ttfb, num(ev.ms, 0)),
        screen: str(ev.screen, 200),
        method: str(ev.method, 16).toUpperCase() || 'GET',
        url: str(ev.url, 8192),
        status: num(ev.status, 0),
        reqHeaders: headers(ev.reqHeaders),
        reqBody: bodyField(ev.reqBody),
        resBody: bodyField(ev.resBody),
        masked: ev.masked !== false,
      },
      ev,
    );
  }
  // Push notifications, realtime messages, links, console… (masked in the app when enabled).
  if (ev.type === 'ev' && typeof ev.kind === 'string' && Object.hasOwn(EV_CATEGORY, ev.kind)) {
    return withError(
      {
        type: 'ev',
        id: str(ev.id, 100),
        ts: num(ev.ts, Date.now()),
        kind: ev.kind,
        action: str(ev.action, 60),
        name: str(ev.name, 300),
        label: str(ev.label, 2000),
        screen: str(ev.screen, 200),
        data: bodyField(ev.data),
        masked: ev.masked !== false,
      },
      ev,
    );
  }
  if (ev.type === 'hello') return { type: 'hello' };
  return null;
}
