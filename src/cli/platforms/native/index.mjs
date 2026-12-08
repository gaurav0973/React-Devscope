// React Native apps: the DevScope client is copied in, the entry file imports a boot file first,
// and SDK objects (axios instances, navigation refs, push handlers, WebViews) get one marked
// attach line each. Everything sits behind __DEV__; Metro removes it in release builds.
import fs from 'node:fs';
import path from 'node:path';
import { MARK } from '../../../shared/constants.mjs';
import { prependLine } from '../../lib/js-source.mjs';
import { color, fail } from '../../lib/output.mjs';
import { run } from '../../lib/process.mjs';
import { devscopeDir, entryFromFlag, findFile, isTypeScript, readText, relImport, sourceFiles } from '../../lib/project.mjs';
import { clientSource, templateSource } from '../../lib/transpile.mjs';
import { NATIVE_CLIENT_DIR, NATIVE_TEMPLATES_DIR } from '../../paths.mjs';
import { definePlatform } from '../platform.mjs';
import { nativeBoot } from './boot.mjs';
import { navigationRefs, planFileEdits } from './code-patches.mjs';
import { checkHandWired } from './hand-wired.mjs';
import { bundleCheck, staticCheck } from './release-check.mjs';

const CLIENT_FILES = ['devscope', 'inspect']; // DevScope's own (refreshed by update)

function requireClient() {
  const need = [...CLIENT_FILES.map(n => path.join(NATIVE_CLIENT_DIR, n + '.ts')), path.join(NATIVE_TEMPLATES_DIR, 'boot.ts'), path.join(NATIVE_TEMPLATES_DIR, 'devscopeConfig.ts')];
  const missing = need.filter(f => !fs.existsSync(f));
  if (missing.length) fail(`The React Native client is not in this copy of DevScope:\n    ${missing.join('\n    ')}\n  Put devscope.ts and inspect.ts in clients/native/, and boot.ts and devscopeConfig.ts in clients/native/templates/.`);
}

function findEntry(ctx, pkg) {
  const forced = entryFromFlag(ctx);
  if (forced) return forced;
  // "main" may point into node_modules (classic Expo: node_modules/expo/AppEntry.js), which must
  // never be edited; Expo's AppEntry imports App first, so App.* is the app's own start.
  const main = pkg.main && !/(^|[\\/])node_modules[\\/]/.test(pkg.main) ? pkg.main : null;
  // Expo Router ("main": "expo-router/entry", often no index file): the root layout is loaded
  // before any screen, and editing it keeps package.json untouched
  const entry = findFile(ctx, [main, 'index', 'App'].filter(Boolean), ['', '.js', '.ts', '.tsx', '.jsx'])
    || findFile(ctx, ['app/_layout', 'src/app/_layout']);
  if (!entry) fail('Could not find the app entry (index.js / index.ts / App.tsx / app/_layout.tsx). Set package.json "main", or pass --entry=<file>.');
  return fs.realpathSync.native(entry); // as spelled on disk, like the paths sourceFiles returns
}

export default definePlatform({
  id: 'native',
  name: 'React Native',

  matches: deps => !!deps['react-native'],

  plan(ctx, pkg, deps) {
    requireClient();
    const entry = findEntry(ctx, pkg);
    const ts = isTypeScript(ctx, entry);
    // Expo Router turns every file under app/ into a route: keep DevScope out of it
    const dest = devscopeDir(ctx, { avoidAppDir: !!deps['expo-router'] });
    const ext = ts ? '.ts' : '.js';
    const entrySrc = readText(entry);
    if (/installDevScope|DevScope\/devscope|devtools\/devscope/.test(entrySrc) && !ctx.force) {
      fail('This app already has DevScope wired by hand (found in the entry file). Run "doctor" to check it.');
    }

    const boot = nativeBoot(deps);
    const files = [
      ...CLIENT_FILES.map(n => ({ path: path.join(dest, n + ext), body: clientSource(path.join(NATIVE_CLIENT_DIR, n + '.ts'), ts) })),
      { path: path.join(dest, 'devscopeConfig' + ext), body: templateSource(readText(path.join(NATIVE_TEMPLATES_DIR, 'devscopeConfig.ts')), ts) },
      { path: path.join(dest, 'boot' + ext), body: templateSource(boot.src, ts) },
    ];

    const manual = [];
    const navRefs = navigationRefs(ctx);
    const patches = [];
    let entryPatch = null;
    for (const f of sourceFiles(ctx)) {
      const p = planFileEdits(ctx, f, readText(f), dest, navRefs, manual);
      if (!p) continue;
      if (f === entry) entryPatch = p;
      else patches.push(p);
    }
    // the one line in the entry file, added last so it is the very first import
    const bootImport = `import '${relImport(entry, path.join(dest, 'boot'))}'; ${MARK}: dev-only debugging tool, first on purpose (does nothing in release)`;
    patches.unshift({
      file: entry,
      before: entrySrc,
      after: prependLine(entryPatch ? entryPatch.after : entrySrc, bootImport),
      changed: ['boot import (first line)', ...(entryPatch ? entryPatch.changed : [])],
    });
    const navFound = patches.some(p => p.changed.some(x => x.startsWith('navigation ref')));
    if (!navFound && sourceFiles(ctx).some(f => /NavigationContainer/.test(readText(f)))) {
      manual.push("Screen names: no createNavigationContainerRef() found. Create one, pass it as <NavigationContainer ref={navigationRef}>, and add:\n      if (__DEV__) require('<DevScope folder>/devscope').attachNavigation(navigationRef);");
    }

    return {
      label: `React Native · entry ${ctx.rel(entry)} · ${ts ? 'TypeScript' : 'JavaScript'} · DevScope folder ${ctx.rel(dest)}`,
      hooks: [
        'fetch and XMLHttpRequest: every API call, axios / React Query / SWR / Apollo included',
        'screens from React Navigation (navigation ref); a touch starts a new round of calls',
        'WebSocket, EventSource, console, JS errors, links, push, WebView (when switched on in the viewer)',
        ...boot.found,
      ],
      dest, files, patches, manual,
      meta: { platform: 'native', language: ts ? 'ts' : 'js', entry: ctx.rel(entry) },
    };
  },

  clientFiles(ctx, m) {
    const ts = m.language === 'ts';
    return CLIENT_FILES.map(n => ({ path: path.join(ctx.appDir, m.dest, n + (ts ? '.ts' : '.js')), body: clientSource(path.join(NATIVE_CLIENT_DIR, n + '.ts'), ts) }));
  },

  handWired(ctx, pkg, report) {
    return checkHandWired(ctx, findEntry(ctx, pkg), report);
  },

  doctor(ctx, _m, report) {
    staticCheck(ctx, report);
  },

  bundleCheck(ctx, pkg, _deps, report) {
    bundleCheck(ctx, findEntry(ctx, pkg), report);
  },

  environment(_ctx, report) {
    const adb = run('adb', ['reverse', '--list']);
    if (adb.error) return;
    if (/tcp:7788/.test(adb.stdout)) report.ok('adb reverse tcp:7788 active');
    else report.warn('Android: run adb reverse tcp:7788 tcp:7788 (after each device connection)');
  },

  nextSteps: () => [
    `Android: ${color.b('adb reverse tcp:7788 tcp:7788')}   (iOS simulator: nothing to do)`,
    'Run a debug build of the app',
  ],
});
