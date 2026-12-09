// React web apps (Vite, Create React App, Next.js, webpack…): the browser client is copied in and
// ONE import is added where the app starts. fetch and XMLHttpRequest are hooked globally (axios,
// React Query, SWR, Apollo… included) and route changes become screens, so nothing else in the
// app is edited. The boot file starts DevScope behind the bundler's dev check.
import path from 'node:path';
import { JSX_MARK, MARK } from '../../../shared/constants.mjs';
import { eolOf, prependLine } from '../../lib/js-source.mjs';
import { color, fail } from '../../lib/output.mjs';
import { devscopeDir, entryFromFlag, isTypeScript, readText, relImport } from '../../lib/project.mjs';
import { clientSource, templateSource } from '../../lib/transpile.mjs';
import { WEB_CLIENT_DIR } from '../../paths.mjs';
import { definePlatform } from '../platform.mjs';
import { detectFlavor, flavorById } from './flavors.mjs';
import { nextNotes } from './next.mjs';
import { bundleCheck, staticCheck } from './release-check.mjs';

const CLIENT = path.join(WEB_CLIENT_DIR, 'devscope.ts');
const ext = ts => (ts ? '.ts' : '.js');
const noExt = p => p.replace(/\.[jt]sx?$/, '');
const ALREADY = /installDevScope|devscope\/boot|DevScope\/boot|DevScopeClient/;

const clientFile = (dest, ts) => ({ path: path.join(dest, 'devscope' + ext(ts)), body: clientSource(CLIENT, ts, 'clients/web/devscope.ts') });

function bootFiles(dest, flavor, ts) {
  const cfg = readText(path.join(WEB_CLIENT_DIR, 'devscopeConfig.ts'));
  const boot = readText(path.join(WEB_CLIENT_DIR, 'boot.ts')).replace('/*@@DEV*/', flavor.devCheck);
  return [
    { path: path.join(dest, 'devscopeConfig' + ext(ts)), body: templateSource(cfg, ts) },
    { path: path.join(dest, 'boot' + ext(ts)), body: templateSource(boot, ts) },
  ];
}

const importLine = (from, dest) => `import '${relImport(from, path.join(dest, 'boot'))}'; ${MARK}: dev-only debugging tool, first on purpose (does nothing in production)`;

/** Next.js < 15.3, App Router: a client component rendered first in <body>. */
function layoutPlan(start, dest, ts) {
  const comp = path.join(dest, 'DevScopeClient' + (ts ? '.tsx' : '.jsx'));
  const file = { path: comp, body: `'use client';\n// Starts DevScope in the browser (dev builds only: see boot). Renders nothing.\nimport './boot';\n\nexport default function DevScopeClient() {\n  return null;\n}\n` };
  const src = readText(start.path);
  const spec = relImport(start.path, noExt(comp));
  const body = /<body\b(?:[^>"'{]|"[^"]*"|'[^']*'|\{[^}]*\})*>/.exec(src);
  if (!body) fail(`${start.path}: could not find <body>. Add by hand: import DevScopeClient from '${spec}'; and render <DevScopeClient /> inside <body>.`);
  const at = body.index + body[0].length;
  // on a line of its own: whatever followed <body> (often {children}) stays on the next line, so
  // removing the marked line later never takes app code with it
  const eol = eolOf(src);
  const ind = /^[ \t]*/.exec(src.slice(src.lastIndexOf('\n', body.index) + 1))[0] + '  ';
  const nextLine = /^\r?\n/.test(src.slice(at)) ? '' : eol + ind; // already on its own line?
  const withComponent = src.slice(0, at) + `${eol}${ind}<DevScopeClient /> ${JSX_MARK}${nextLine}` + src.slice(at);
  const after = prependLine(withComponent, `import DevScopeClient from '${spec}'; ${MARK}: dev-only debugging tool (renders nothing, does nothing in production)`);
  return { file, patch: { file: start.path, before: src, after, changed: ['DevScope import + <DevScopeClient /> in <body>'] } };
}

export default definePlatform({
  id: 'web',
  name: 'React web',

  matches: deps => !!(deps.react || deps.next),

  plan(ctx, _pkg, deps) {
    const flavor = detectFlavor(deps, ctx);
    const forced = entryFromFlag(ctx);
    const ts = isTypeScript(ctx, forced);
    const start = forced ? { kind: 'file', path: forced } : flavor.startPoint(ctx, deps, ts);
    if (!start) fail('Could not find the app entry (src/main.tsx, src/index.js …). Pass it with --entry=<file>.');
    const lang = isTypeScript(ctx, start.kind === 'create' ? null : start.path);
    // Next.js: not inside app/ (that is where routes live)
    const dest = devscopeDir(ctx, { avoidAppDir: flavor.id === 'next' });

    const files = [clientFile(dest, lang), ...bootFiles(dest, flavor, lang)];
    const patches = [];
    if (start.kind === 'create') {
      // a new file that only starts DevScope (instrumentation-client), or app code with the import first (pages/_app)
      const head = start.body ? `${MARK}: created by DevScope (uninstall removes it if unchanged)\n` : `${MARK}: runs DevScope in the browser before the app (Next.js instrumentation-client)\n`;
      files.push({ path: start.path, body: head + importLine(start.path, dest) + '\n' + (start.body ? '\n' + start.body : '') });
    } else {
      const src = readText(start.path);
      if (ALREADY.test(src) && !ctx.force) fail(`${ctx.rel(start.path)} already starts DevScope. Run "doctor" to check it.`);
      if (start.kind === 'layout') {
        const l = layoutPlan(start, dest, lang);
        files.push(l.file);
        patches.push(l.patch);
      } else {
        patches.push({ file: start.path, before: src, after: prependLine(src, importLine(start.path, dest)), changed: ['boot import (first line)'] });
      }
    }

    return {
      label: `React web (${flavor.name}) · entry ${ctx.rel(start.path)} · ${lang ? 'TypeScript' : 'JavaScript'} · DevScope folder ${ctx.rel(dest)}`,
      hooks: [
        'fetch and XMLHttpRequest: every API call, axios / React Query / SWR / Apollo included',
        'route changes as screens (React Router, Next.js, TanStack Router, hash routes)',
        'WebSocket, EventSource (named events too), console, JS errors, links, analytics: gtag / GTM dataLayer, Segment (when switched on in the viewer)',
      ],
      dest, files, patches,
      manual: flavor.id === 'next' && !forced ? nextNotes(ctx, deps, ctx.rel(start.path)) : [],
      meta: { platform: 'web', flavor: flavor.id, language: lang ? 'ts' : 'js', entry: ctx.rel(start.path) },
    };
  },

  clientFiles(ctx, m) {
    return [clientFile(path.join(ctx.appDir, m.dest), m.language === 'ts')];
  },

  handWired: () => false, // web is only ever set up by init

  doctor(ctx, m, report) {
    const boot = m ? path.join(ctx.appDir, m.dest, 'boot' + ext(m.language === 'ts')) : '';
    staticCheck(ctx, boot, report);
  },

  bundleCheck(ctx, pkg, deps, report) {
    bundleCheck(ctx, detectFlavor(deps, ctx), pkg, report);
  },

  // A dev server started before init may not load a newly created entry file (Next.js
  // instrumentation-client is read at startup), so the page would send nothing.
  nextSteps: meta => {
    const dev = (flavorById(meta.flavor) || {}).devCommand || 'npm run dev';
    return [`Start the app in dev mode (${color.b(dev)}; if it is already running, stop it and start it again) and open it in a browser on this computer`];
  },
});
