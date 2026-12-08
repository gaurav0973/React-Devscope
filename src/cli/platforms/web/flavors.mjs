// React web bundlers. Each one says how to recognise it, what "dev build" is in its code, where
// the app starts, and how to make a production build into a folder we can check.
// A new bundler = one more entry here.
import fs from 'node:fs';
import path from 'node:path';
import { color } from '../../lib/output.mjs';
import { findFile, isFile, readText } from '../../lib/project.mjs';
import { run } from '../../lib/process.mjs';
import { nextStartPoint } from './next.mjs';

const NODE_ENV_DEV = "process.env.NODE_ENV === 'development'";
const COMMON_ENTRIES = ['src/main', 'src/index', 'src/main.client', 'src/client', 'index', 'main'];
const fileStart = p => (p ? { kind: 'file', path: p } : null);

/**
 * @typedef {object} StartPoint  where DevScope's boot import goes
 * @property {'file'|'create'|'layout'} kind  file: add the import first; create: new file with
 *           only the import; layout: Next.js root layout, render a client component
 * @property {string} path
 * @property {string} [body]  create only: app code to put after the import (Next.js pages/_app)
 */

/** Vite: the module script in index.html is the entry. */
function viteEntry(ctx) {
  const html = path.join(ctx.appDir, 'index.html');
  if (!fs.existsSync(html)) return null;
  for (const tag of readText(html).match(/<script\b[^>]*>/gi) || []) {
    const src = /\bsrc=["']([^"']+)["']/i.exec(tag);
    if (/type=["']module["']/i.test(tag) && src && !/^https?:/i.test(src[1])) {
      const p = path.join(ctx.appDir, src[1].replace(/^\//, ''));
      if (isFile(p)) return p;
    }
  }
  return null;
}

const FLAVORS = [
  {
    id: 'next',
    name: 'Next.js',
    devCheck: NODE_ENV_DEV,
    devCommand: 'next dev',
    matches: deps => !!deps.next,
    startPoint: (ctx, deps, ts) => nextStartPoint(ctx, deps, ts),
    build: ctx => ({
      warn: 'Next.js builds into .next: stop "next dev" first, and start it again afterwards',
      result: run('npx', ['next', 'build'], { cwd: ctx.appDir }),
      outDir: path.join(ctx.appDir, '.next', 'static'),
    }),
  },
  // before Vite: CRA apps often have vite in devDependencies (vitest, Storybook), but
  // react-scripts builds them, and import.meta.env does not exist there
  {
    id: 'cra',
    name: 'Create React App',
    devCheck: NODE_ENV_DEV,
    devCommand: 'npm start',
    matches: deps => !!deps['react-scripts'],
    startPoint: ctx => fileStart(findFile(ctx, ['src/index'])), // CRA always starts from src/index
    build: (ctx, tmp) => ({ result: run('npx', ['react-scripts', 'build'], { cwd: ctx.appDir, env: { ...process.env, BUILD_PATH: tmp, CI: 'false' } }), outDir: tmp }),
  },
  {
    id: 'vite',
    name: 'Vite',
    devCheck: 'import.meta.env.DEV',
    devCommand: 'npm run dev',
    matches: (deps, ctx) => !!deps.vite || ['js', 'mjs', 'cjs', 'ts', 'mts'].some(e => fs.existsSync(path.join(ctx.appDir, 'vite.config.' + e))),
    startPoint: ctx => fileStart(viteEntry(ctx) || findFile(ctx, COMMON_ENTRIES)),
    build: (ctx, tmp) => ({ result: run('npx', ['vite', 'build', '--outDir', tmp, '--emptyOutDir', '--logLevel', 'error'], { cwd: ctx.appDir }), outDir: tmp }),
  },
  {
    id: 'webpack',
    name: 'webpack / other bundler',
    devCheck: NODE_ENV_DEV,
    devCommand: 'npm run dev / npm start',
    matches: () => true, // fallback: any bundler that replaces process.env.NODE_ENV
    startPoint: ctx => fileStart(findFile(ctx, COMMON_ENTRIES)),
    build: (ctx, tmp, pkg) => {
      if (!(pkg.scripts && pkg.scripts.build)) return { skip: 'no build script in package.json: production build not checked' };
      return {
        warn: `unknown bundler: running ${color.b('npm run build')} (writes your usual build folder)`,
        result: run('npm', ['run', 'build'], { cwd: ctx.appDir, env: { ...process.env, NODE_ENV: 'production' } }),
        outDir: ['dist', 'build', 'out'].map(d => path.join(ctx.appDir, d)).find(d => fs.existsSync(d)) || tmp,
      };
    },
  },
];

export const detectFlavor = (deps, ctx) => FLAVORS.find(f => f.matches(deps, ctx));
export const flavorById = id => FLAVORS.find(f => f.id === id);
