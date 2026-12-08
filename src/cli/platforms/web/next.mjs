// Next.js: where DevScope starts in the browser.
//   15.3+   instrumentation-client.(ts|js): runs before the app, App and Pages Router alike
//   older   Pages Router: pages/_app imports the boot file
//           App Router: app/layout renders a tiny 'use client' component that imports it
//           (a server component cannot start anything in the browser by itself)
import fs from 'node:fs';
import path from 'node:path';
import { fail } from '../../lib/output.mjs';
import { findFile } from '../../lib/project.mjs';

/** The Next.js version: the installed one if there is one, else the package.json range. */
function nextVersion(ctx, deps) {
  try {
    return JSON.parse(fs.readFileSync(path.join(ctx.appDir, 'node_modules', 'next', 'package.json'), 'utf8')).version;
  } catch {
    return String(deps.next || '');
  }
}

function supportsInstrumentationClient(ctx, deps) {
  // "^14", "14.x", "~13" have no minor: it counts as 0 ("14" is not 15.3+)
  const m = /(\d+)(?:\.(\d+))?/.exec(nextVersion(ctx, deps));
  if (!m) return true; // "latest", "canary", a git tag: assume recent
  const [major, minor] = [Number(m[1]), Number(m[2] || 0)];
  return major > 15 || (major === 15 && minor >= 3);
}

const isDir = (ctx, rel) => fs.existsSync(path.join(ctx.appDir, rel)) && fs.statSync(path.join(ctx.appDir, rel)).isDirectory();

/**
 * Where Next.js reads app/ and pages/ from: the project root, or src/. When both have them,
 * Next.js uses the root ones and ignores src/app and src/pages, so the root comes first.
 * @returns {''|'src/'}
 */
function routerRoot(ctx) {
  if (isDir(ctx, 'app') || isDir(ctx, 'pages')) return '';
  if (isDir(ctx, 'src/app') || isDir(ctx, 'src/pages')) return 'src/';
  return '';
}

// Next.js < 15.3, Pages Router without pages/_app: Next.js's own default App, plus the boot import
const pagesApp = ts =>
  ts
    ? "import type { AppProps } from 'next/app';\n\nexport default function App({ Component, pageProps }: AppProps) {\n  return <Component {...pageProps} />;\n}\n"
    : 'export default function App({ Component, pageProps }) {\n  return <Component {...pageProps} />;\n}\n';

/** @returns {import('./flavors.mjs').StartPoint} */
export function nextStartPoint(ctx, deps, ts) {
  const base = routerRoot(ctx);
  if (supportsInstrumentationClient(ctx, deps)) {
    const existing = findFile(ctx, [base + 'instrumentation-client'], ['.ts', '.js', '.tsx', '.jsx', '.mjs']);
    if (existing) return { kind: 'file', path: existing };
    return { kind: 'create', path: path.join(ctx.appDir, base + 'instrumentation-client' + (ts ? '.ts' : '.js')) };
  }
  const layout = findFile(ctx, [base + 'app/layout']);
  if (layout) return { kind: 'layout', path: layout };
  const appFile = findFile(ctx, [base + 'pages/_app']);
  if (appFile) return { kind: 'file', path: appFile };
  if (isDir(ctx, base + 'pages')) {
    return { kind: 'create', path: path.join(ctx.appDir, base + 'pages', '_app' + (ts ? '.tsx' : '.js')), body: pagesApp(ts) };
  }
  fail(`Next.js older than 15.3 and no ${base}app/layout or ${base}pages/ found. Upgrade Next.js, or pass the file to start from with --entry=<file>.`);
}

/** What a Next.js user should know after setup. */
export function nextNotes(ctx, deps, start) {
  const notes = [];
  if (!supportsInstrumentationClient(ctx, deps)) {
    notes.push(`Next.js ${nextVersion(ctx, deps)} is older than 15.3 (no instrumentation-client), so DevScope starts from ${start}. It starts when the page's JavaScript runs, so calls made before hydration are not seen.`);
  }
  notes.push('Next.js: calls made on the server (Server Components, route handlers, getServerSideProps) do not run in the browser, so DevScope does not see them. Browser calls, client navigation and RSC fetches are captured.');
  return notes;
}
