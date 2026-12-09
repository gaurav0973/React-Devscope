// Reading the app: package.json, its source files, its language, where DevScope goes.
import fs from 'node:fs';
import path from 'node:path';
import { fail } from './output.mjs';

const SOURCE_EXTS = ['.tsx', '.ts', '.jsx', '.js'];

export function readPackage(ctx) {
  const p = path.join(ctx.appDir, 'package.json');
  if (!fs.existsSync(p)) fail(`No package.json in ${ctx.appDir}. Run this inside your React or React Native app (or pass its path).`);
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    fail(`Could not read package.json: ${e.message}`);
  }
  if (!pkg || typeof pkg !== 'object') fail('package.json does not hold an object.');
  return { pkg, deps: { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) } };
}

const DIRECT = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

/**
 * Overrides npm refuses (EOVERRIDE): an override for a direct dependency must be the dependency's
 * own spec, or a "$name" reference. npm stops every command in the folder on one, npx included, so
 * "npx react-devscope" never starts there; init and doctor name the exact fix.
 * @returns {{ name: string, field: string, spec: string, override: string }[]}
 */
export function overrideConflicts(pkg) {
  const overrides = pkg.overrides;
  if (!overrides || typeof overrides !== 'object') return [];
  const out = [];
  for (const field of DIRECT) {
    const deps = pkg[field];
    if (!deps || typeof deps !== 'object') continue;
    for (const [name, spec] of Object.entries(deps)) {
      if (!Object.hasOwn(overrides, name) || out.some(c => c.name === name)) continue;
      let value = overrides[name];
      if (value && typeof value === 'object') value = value['.']; // { ".": "1.2.3", "child": … }
      if (value === '') value = '*';
      if (typeof value !== 'string' || typeof spec !== 'string') continue;
      if (!value.startsWith('$') && value !== spec) out.push({ name, field, spec, override: value });
    }
  }
  return out;
}

/** One line per conflict: what is wrong and the edit that fixes it. */
export const overrideConflictLines = pkg =>
  overrideConflicts(pkg).map(
    c => `package.json: overrides.${c.name} is "${c.override}" but ${c.field}.${c.name} is "${c.spec}", so npm stops every command in this folder (EOVERRIDE), npx included. Fix: set overrides.${c.name} to "$${c.name}".`,
  );

export const isFile = p => fs.existsSync(p) && fs.statSync(p).isFile();
export const readText = p => fs.readFileSync(p, 'utf8');

/** First existing file among base paths x extensions (relative to the app), or null. */
export function findFile(ctx, bases, exts = SOURCE_EXTS) {
  for (const base of bases) {
    for (const ext of exts) {
      const p = path.join(ctx.appDir, base + ext);
      if (isFile(p)) return p;
    }
  }
  return null;
}

/** The --entry=<file> the user gave, checked, or null. */
export function entryFromFlag(ctx) {
  if (!ctx.entry) return null;
  const p = path.resolve(ctx.appDir, ctx.entry);
  if (!isFile(p)) fail(`--entry: ${ctx.entry} not found.`);
  // the path as it is on disk (INDEX.js -> index.js on Windows / macOS), so it equals the paths
  // sourceFiles finds and the same file is never edited twice
  return fs.realpathSync.native(p);
}

const SKIP_DIRS = new Set(['node_modules', 'android', 'ios', '.git', 'vendor', 'build', 'dist', 'coverage', '__tests__', '__mocks__', '.expo', 'Pods', 'public', 'out', '.next']);
const DEVSCOPE_DIR = /DevTools[\\/]DevScope$|[\\/]devscope$/;
// tool config files, not app code (src/config.js is app code and is kept)
const TOOL_CONFIG = /^(metro|babel|webpack|vite|next|jest|tailwind|postcss|eslint|prettier|rollup|craco|react-native|app)\.config\.[cm]?[jt]s$/;

/** The app's own JS / TS sources (not dependencies, builds, tests, or DevScope's folder). */
export function sourceFiles(ctx, dir = ctx.appDir, out = []) {
  for (const n of fs.readdirSync(dir, { withFileTypes: true })) {
    if (n.name.startsWith('.') || SKIP_DIRS.has(n.name)) continue;
    const p = path.join(dir, n.name);
    if (n.isDirectory()) {
      if (!DEVSCOPE_DIR.test(p)) sourceFiles(ctx, p, out);
    } else if (/\.(js|jsx|ts|tsx)$/.test(n.name) && !/\.(test|spec)\./.test(n.name) && !TOOL_CONFIG.test(n.name)) out.push(p);
  }
  return out;
}

/** Whether to write DevScope as TypeScript: the entry says so, or most of the app's sources do. */
export function isTypeScript(ctx, entry) {
  if (entry && /\.tsx?$/.test(entry)) return true;
  if (!fs.existsSync(path.join(ctx.appDir, 'tsconfig.json'))) return false;
  // a TS config alone is common in JS apps; look at the app's own sources
  let ts = 0, js = 0;
  for (const f of sourceFiles(ctx)) /\.tsx?$/.test(f) ? ts++ : js++;
  return ts > 0 && ts >= js; // a tie (index.js + App.tsx, the React Native template) is a TS app
}

/** Where DevScope's files go in the app, following the app's own layout. */
export function devscopeDir(ctx, { avoidAppDir = false } = {}) {
  // exact name: existsSync('App') is also true for app/ on Windows and macOS
  const names = new Set(fs.readdirSync(ctx.appDir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name));
  const has = d => names.has(d);
  if (!avoidAppDir && has('App')) return path.join(ctx.appDir, 'App/DevTools/DevScope');
  if (has('src')) return path.join(ctx.appDir, 'src/devscope');
  if (!avoidAppDir && has('app')) return path.join(ctx.appDir, 'app/devscope');
  return path.join(ctx.appDir, 'devscope');
}

/** Import specifier from one file to another, e.g. './devscope/boot'. */
export function relImport(fromFile, target) {
  let r = path.relative(path.dirname(fromFile), target).split(path.sep).join('/');
  if (!r.startsWith('.')) r = './' + r;
  return r;
}
