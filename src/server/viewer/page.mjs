// Builds the viewer page from its files (index.html, styles.css, theme-dark.css, app.js) once,
// at start-up. The page is self-contained: it loads nothing external, and event data is
// rendered with textContent only, never innerHTML.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = name => fs.readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8');

function build() {
  const dark = read('./theme-dark.css').trimEnd();
  const css = read('./styles.css').replace(/\n$/, '').split('/*@@THEME_DARK*/').join(dark);
  const js = read('./app.js').replace(/\n$/, '');
  // split/join, not String.replace: the CSS and JS contain "$" sequences
  return read('./index.html').replace(/\n$/, '').split('<!--@@STYLES-->').join(css).split('<!--@@SCRIPT-->').join(js);
}

export const VIEWER_HTML = build();

/** Response headers for the page: nothing external may load (strict CSP). */
export const VIEWER_HEADERS = Object.freeze({
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
});
