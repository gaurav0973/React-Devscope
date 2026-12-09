// init / doctor / update / uninstall on throwaway React web apps, one per bundler.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cli, exists, listFiles, makeApp, read, remove } from '../helpers.mjs';

const MAIN = "import React from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App';\n\ncreateRoot(document.getElementById('root')!).render(<App />);\n";
const LAYOUT = "export default function RootLayout({ children }: { children: React.ReactNode }) {\n  return (\n    <html lang=\"en\">\n      <body className=\"x\">{children}</body>\n    </html>\n  );\n}\n";

/** init, check, uninstall: every file must be back exactly as it was. */
function roundTrip(files, expect) {
  const dir = makeApp(files);
  try {
    const before = Object.fromEntries(listFiles(dir).map(f => [f, read(dir, f)]));
    const init = cli(dir, 'init');
    assert.equal(init.code, 0, init.out);
    expect(dir, init.out);
    const doctor = cli(dir, 'doctor');
    assert.equal(doctor.code, 0, doctor.out);
    assert.match(cli(dir, 'update').out, /already up to date/);
    assert.equal(cli(dir, 'init').code, 1, 'second init refuses');
    const un = cli(dir, 'uninstall');
    assert.equal(un.code, 0, un.out);
    assert.deepEqual(Object.fromEntries(listFiles(dir).map(f => [f, read(dir, f)])), before);
  } finally {
    remove(dir);
  }
}

test('Vite (TypeScript): entry from index.html, import.meta.env.DEV', () =>
  roundTrip(
    {
      'package.json': { dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' }, devDependencies: { vite: '^6.0.0' } },
      'index.html': '<div id="root"></div><script type="module" src="/src/main.tsx"></script>',
      'tsconfig.json': '{}',
      'src/main.tsx': MAIN,
      'src/App.tsx': 'export default () => null;\n',
    },
    (dir, out) => {
      assert.match(out, /React web \(Vite\)/);
      assert.match(read(dir, 'src/main.tsx').split('\n')[0], /^import '\.\/devscope\/boot'; \/\/ devscope/);
      assert.match(read(dir, 'src/devscope/boot.ts'), /if \(import\.meta\.env\.DEV\) installDevScope/);
      assert.ok(exists(dir, 'src/devscope/devscope.ts'));
    },
  ));

test('Create React App (JavaScript): types stripped, NODE_ENV check', () =>
  roundTrip(
    {
      'package.json': { dependencies: { react: '^18.2.0', 'react-scripts': '5.0.1' } },
      'src/index.js': "import React from 'react';\nimport App from './App';\n",
      'src/App.js': 'export default () => null;\n',
    },
    dir => {
      const client = read(dir, 'src/devscope/devscope.js');
      assert.doesNotMatch(client, /: string\b|export type /);
      assert.match(read(dir, 'src/devscope/boot.js'), /process\.env\.NODE_ENV === 'development'/);
    },
  ));

test('Next.js 15.3+: creates instrumentation-client, nothing edited', () =>
  roundTrip(
    {
      'package.json': { dependencies: { next: '15.4.0', react: '19.1.0' } },
      'tsconfig.json': '{}',
      'src/app/layout.tsx': LAYOUT,
      'src/app/page.tsx': 'export default () => null;\n',
    },
    (dir, out) => {
      assert.match(out, /React web \(Next\.js\)/);
      // either is right: a viewer may already be running on this machine
      assert.match(out, /viewer is already running|Start the DevScope viewer: in Claude Code run \/mcp/);
      assert.match(out, /if it is already running, stop it and start it again/);
      assert.match(read(dir, 'src/instrumentation-client.ts'), /import '\.\/devscope\/boot'; \/\/ devscope/);
      assert.ok(exists(dir, 'src/devscope/boot.ts'), 'DevScope folder is not inside app/');
      assert.doesNotMatch(read(dir, 'src/app/layout.tsx'), /devscope/i);
    },
  ));

test('Next.js 14, App Router: client component rendered in <body>', () =>
  roundTrip(
    {
      'package.json': { dependencies: { next: '^14.2.0', react: '18.3.1' } },
      'tsconfig.json': '{}',
      'app/layout.tsx': LAYOUT,
      'app/page.tsx': 'export default () => null;\n',
    },
    dir => {
      const layout = read(dir, 'app/layout.tsx');
      assert.match(layout.split('\n')[0], /^import DevScopeClient from '\.\.\/devscope\/DevScopeClient'; \/\/ devscope/);
      // on a line of its own, so removing the marked line can never take {children} with it
      assert.match(layout, /\n      <body className="x">\n        <DevScopeClient \/> \{\/\* devscope \*\/\}\n        \{children\}<\/body>/);
      assert.match(read(dir, 'devscope/DevScopeClient.tsx'), /^'use client';/);
    },
  ));

test('Next.js 13, Pages Router: import first in pages/_app', () =>
  roundTrip(
    {
      'package.json': { dependencies: { next: '13.5.0', react: '18.2.0' } },
      'pages/_app.js': "export default function App({ Component, pageProps }) {\n  return <Component {...pageProps} />;\n}\n",
      'pages/index.js': 'export default () => null;\n',
    },
    dir => assert.match(read(dir, 'pages/_app.js').split('\n')[0], /^import '\.\.\/devscope\/boot'; \/\/ devscope/),
  ));

test('Next.js 13, Pages Router without pages/_app: creates the default App with the import', () =>
  roundTrip(
    {
      'package.json': { dependencies: { next: '13.5.0', react: '18.2.0' } },
      'tsconfig.json': '{}',
      'pages/index.tsx': 'export default () => null;\n',
    },
    dir => {
      const app = read(dir, 'pages/_app.tsx');
      assert.match(app, /^\/\/ devscope: created by DevScope.*\nimport '\.\.\/devscope\/boot'; \/\/ devscope/);
      assert.match(app, /export default function App\(\{ Component, pageProps \}: AppProps\) \{\n  return <Component \{\.\.\.pageProps\} \/>;/);
    },
  ));

test('Next.js with both app/ and src/app/: uses the root app/, as Next.js does', () =>
  roundTrip(
    {
      'package.json': { dependencies: { next: '15.4.0', react: '19.1.0' } },
      'tsconfig.json': '{}',
      'app/layout.tsx': LAYOUT,
      'src/app/layout.tsx': LAYOUT,
      'src/lib/util.ts': 'export const x = 1;\n',
    },
    dir => {
      assert.ok(exists(dir, 'instrumentation-client.ts'), 'next to the app/ Next.js uses');
      assert.ok(!exists(dir, 'src/instrumentation-client.ts'));
      assert.match(read(dir, 'instrumentation-client.ts'), /import '\.\/src\/devscope\/boot'; \/\/ devscope/);
    },
  ));

test('a folder without React is refused with a clear message', () => {
  const dir = makeApp({ 'package.json': { dependencies: { express: '4' } } });
  try {
    const r = cli(dir, 'init');
    assert.equal(r.code, 1);
    assert.match(r.out, /does not look like a React or React Native app/);
  } finally {
    remove(dir);
  }
});

test('--dry-run writes nothing', () => {
  const dir = makeApp({ 'package.json': { dependencies: { react: '18', 'react-scripts': '5' } }, 'src/index.js': 'x;\n' });
  try {
    assert.equal(cli(dir, 'init', '--dry-run').code, 0);
    assert.deepEqual(listFiles(dir), ['package.json', 'src/index.js']);
  } finally {
    remove(dir);
  }
});
