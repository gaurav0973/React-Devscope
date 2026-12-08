// Who may send events from a browser page.
//
// POST /ingest requires application/json, so a web page can only send it cross-origin after a
// CORS preflight. The preflight is answered only for pages served from this computer
// (http(s)://localhost, 127.0.0.1 or [::1], any port: your React / Next.js dev server), plus any
// origin in DEVSCOPE_ORIGINS. Websites open in your browser get no answer, so they cannot inject
// events. A React Native app is not a browser (it sends no Origin) and is unaffected.
import { EXTRA_ORIGINS } from './config.mjs';

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;

export function isAllowedOrigin(origin) {
  if (!origin || origin === 'null') return false;
  return EXTRA_ORIGINS.has(origin) || LOCAL_ORIGIN.test(origin);
}

/** Headers for a response to an allowed page (the app reads X-Capture from it). */
export function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Expose-Headers': 'X-Capture',
    Vary: 'Origin',
  };
}

/** Headers for the preflight (OPTIONS) answer. */
export function preflightHeaders(origin) {
  return {
    ...corsHeaders(origin),
    'Access-Control-Allow-Methods': 'POST',
    'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Allow-Private-Network': 'true',
    'Access-Control-Max-Age': '600',
  };
}
