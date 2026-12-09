// Bugs found in the setup CLI, one test each, so they stay fixed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { prependLine } from '../../src/cli/lib/js-source.mjs';
import { restorePatches } from '../../src/cli/lib/manifest.mjs';
import { overrideConflicts } from '../../src/cli/lib/project.mjs';
import { planFileEdits } from '../../src/cli/platforms/native/code-patches.mjs';
import { cli, exists, listFiles, makeApp, read, remove } from '../helpers.mjs';

const REACT = { react: '^19.0.0', 'react-dom': '^19.0.0' };
const MAIN = "import { createRoot } from 'react-dom/client';\ncreateRoot(document.body).render(null);\n";
const LAYOUT = 'export default function RootLayout({ children }) {\n  return (\n    <html>\n      <body>{children}</body>\n    </html>\n  );\n}\n';

/** Runs fn with a throwaway app, always cleaned up. */
function withApp(files, fn) {
  const dir = makeApp(files);
  try {
    fn(dir);
  } finally {
    remove(dir);
  }
}
const snapshot = dir => Object.fromEntries(listFiles(dir).map(f => [f, read(dir, f)]));
const ok = (r, msg) => assert.equal(r.code, 0, msg || r.out);

test('Next.js 14 layout edited after init: uninstall keeps {children}', () =>
  withApp({ 'package.json': { dependencies: { next: '14.2.0', react: '18.3.1' } }, 'app/layout.js': LAYOUT }, dir => {
    ok(cli(dir, 'init'));
    fs.appendFileSync(path.join(dir, 'app/layout.js'), '// edited\n');
    ok(cli(dir, 'uninstall'));
    const layout = read(dir, 'app/layout.js');
    assert.match(layout, /<body>\s*\{children\}<\/body>/);
    assert.doesNotMatch(layout, /DevScope/);
  }));

test('Next.js 15.4 instrumentation-client edited after init: uninstall keeps the app code', () =>
  withApp({ 'package.json': { dependencies: { next: '15.4.0', react: '19.1.0' } }, 'app/page.js': 'export default () => null;\n' }, dir => {
    ok(cli(dir, 'init'));
    fs.appendFileSync(path.join(dir, 'instrumentation-client.js'), 'Sentry.init({});\n');
    ok(cli(dir, 'uninstall'));
    assert.equal(read(dir, 'instrumentation-client.js'), 'Sentry.init({});\n');
  }));

test('Next.js "^14" is older than 15.3 (no instrumentation-client)', () =>
  withApp({ 'package.json': { dependencies: { next: '^14', react: '18.3.1' } }, 'app/layout.js': LAYOUT }, dir => {
    const r = cli(dir, 'init', '--dry-run');
    ok(r);
    assert.match(r.out, /app[\\/]layout\.js: DevScope import \+ <DevScopeClient \/>/);
    assert.doesNotMatch(r.out, /instrumentation-client\.js/, 'no instrumentation-client file is created');
  }));

test('CRA with vite in devDependencies stays CRA, and starts from src/index', () =>
  withApp(
    {
      'package.json': { dependencies: { ...REACT, 'react-scripts': '5.0.1' }, devDependencies: { vite: '^6.0.0' } },
      'src/index.js': MAIN,
      'src/main.js': 'export const x = 1;\n',
    },
    dir => {
      const r = cli(dir, 'init');
      ok(r);
      assert.match(r.out, /React web \(Create React App\)/);
      assert.match(read(dir, 'src/index.js').split('\n')[0], /devscope\/boot/);
      assert.equal(read(dir, 'src/main.js'), 'export const x = 1;\n');
      assert.match(read(dir, 'src/devscope/boot.js'), /process\.env\.NODE_ENV === 'development'/);
    },
  ));

test('manifest paths use "/" on every OS', () =>
  withApp({ 'package.json': { dependencies: REACT, devDependencies: { vite: '^6.0.0' } }, 'src/main.jsx': MAIN }, dir => {
    ok(cli(dir, 'init'));
    const m = JSON.parse(read(dir, '.devscope.json'));
    for (const p of [m.entry, m.dest, ...m.files, ...m.patches.map(x => x.file)]) assert.doesNotMatch(p, /\\/, p);
    assert.equal('tool' in m, false, 'no absolute install path in a file that may be committed');
  }));

test('init --force twice, then uninstall: every file exactly as before', () =>
  withApp({ 'package.json': { dependencies: REACT, devDependencies: { vite: '^6.0.0' } }, 'src/main.jsx': MAIN }, dir => {
    const before = snapshot(dir);
    ok(cli(dir, 'init'));
    ok(cli(dir, 'init', '--force'));
    assert.equal(read(dir, 'src/main.jsx').match(/devscope\/boot/g).length, 1, 'one boot import, not two');
    ok(cli(dir, 'uninstall'));
    assert.deepEqual(snapshot(dir), before);
  }));

test('flags: a typo stops without writing; --entry takes a separate value', () =>
  withApp({ 'package.json': { dependencies: REACT, devDependencies: { vite: '^6.0.0' } }, 'src/main.jsx': MAIN, 'src/start.jsx': MAIN }, dir => {
    const typo = cli(dir, 'init', '--dryrun');
    assert.equal(typo.code, 1);
    assert.match(typo.out, /Unknown option '--dryrun'/);
    assert.equal(exists(dir, '.devscope.json'), false);
    const r = cli(dir, 'init', '--dry-run', '--entry', 'src/start.jsx');
    ok(r);
    assert.match(r.out, /src[\\/]start\.jsx: boot import/);
  }));

test('a broken package.json or manifest is one clean line, not a stack trace', () =>
  withApp({ 'package.json': '{ "dependencies": ' }, dir => {
    const r = cli(dir, 'doctor');
    assert.equal(r.code, 1);
    assert.match(r.out, /✗ Could not read package\.json/);
    assert.doesNotMatch(r.out, /\n\s+at /);
  }));

test('unknown commands, including Object.prototype names, are errors', () => {
  const r = cli(process.cwd(), 'toString');
  assert.equal(r.code, 1);
  assert.match(r.out, /Unknown command: toString/);
});

test('React Native release check: a closed if (__DEV__) block or a config.js file is no guard', () =>
  withApp(
    {
      'package.json': { dependencies: { react: '19.1.0', 'react-native': '0.81.4' } },
      'index.js': "if (__DEV__) { console.log('dev'); }\nconst { installDevScope } = require('./src/devtools/devscope');\ninstallDevScope({});\n",
      'src/devtools/devscope.ts': 'export function installDevScope() {}\n',
      'src/config.js': "export const ds = require('./devtools/devscope');\n",
      'src/guarded.js': "if (__DEV__) {\n  require('./devtools/devscope').attachNavigation(ref);\n}\n",
    },
    dir => {
      const r = cli(dir, 'doctor');
      assert.equal(r.code, 1, r.out);
      assert.match(r.out, /would ship in release\): index\.js:2, src[\\/]config\.js:1$/m);
    },
  ));

test('React Native attach line never cuts the rest of a line', () => {
  const manual = [];
  const file = path.join('/app', 'src', 'api.ts');
  const plan = (src, nav = []) => planFileEdits({ rel: p => p }, file, src, '/app/src/devscope', nav, manual);
  // code after the statement on the same line: no edit, a note instead
  assert.equal(plan("const api = axios.create({ baseURL: '/x' }); export default api;\n"), null);
  assert.equal(plan('const a = axios.create(), b = 2;\n'), null);
  assert.equal(manual.length, 2);
  // the usual case: a new line of its own, and CRLF files stay CRLF
  const p = plan("const api = axios.create({\r\n  baseURL: '/x',\r\n}); // the API\r\nexport default api;\r\n");
  assert.equal(p.after, "const api = axios.create({\r\n  baseURL: '/x',\r\n}); // the API\r\nif (__DEV__) require('./devscope/devscope').attachAxios(api); // devscope\r\nexport default api;\r\n");
});

test('uninstall unwraps handlers that contain )) and )}', () => {
  const dir = makeApp({});
  try {
    const before = 'messaging().setBackgroundMessageHandler(async msg => { await show(format(msg)) });\n<WebView onMessage={e => {handle(e)}} />\n';
    const after = "import { inspectPushHandler, inspectWebViewMessage } from './inspect'; // devscope\nmessaging().setBackgroundMessageHandler(inspectPushHandler('firebase', async msg => { await show(format(msg)) }));\n<WebView onMessage={inspectWebViewMessage('Home', e => {handle(e)})} />\n";
    fs.writeFileSync(path.join(dir, 'a.js'), after + '// edited since\n');
    restorePatches({ appDir: dir, dry: false }, { patches: [{ file: 'a.js', before, after }] });
    assert.equal(read(dir, 'a.js'), before + '// edited since\n');
  } finally {
    remove(dir);
  }
});

test('prependLine keeps a #! line first', () => {
  assert.equal(prependLine('#!/usr/bin/env node\nrun();\n', "import './boot';"), "#!/usr/bin/env node\nimport './boot';\nrun();\n");
});

test('files git rewrote with CRLF (core.autocrlf) still count as unchanged on uninstall', () =>
  withApp({ 'package.json': { dependencies: { next: '15.4.0', react: '19.1.0' } }, 'app/page.js': 'export default () => null;\n', 'pages-unused.js': 'x;\n' }, dir => {
    ok(cli(dir, 'init'));
    const crlf = f => fs.writeFileSync(path.join(dir, f), read(dir, f).replace(/\n/g, '\r\n'));
    crlf('instrumentation-client.js'); // created by init
    const un = cli(dir, 'uninstall');
    ok(un);
    assert.doesNotMatch(un.out, /changed since setup/);
    assert.ok(!exists(dir, 'instrumentation-client.js'));
  }));

test('an edited file git rewrote with CRLF is restored exactly, keeping CRLF', () =>
  withApp({ 'package.json': { dependencies: { ...REACT, vite: '^6.0.0' } }, 'src/main.js': MAIN }, dir => {
    ok(cli(dir, 'init'));
    fs.writeFileSync(path.join(dir, 'src/main.js'), read(dir, 'src/main.js').replace(/\n/g, '\r\n'));
    const un = cli(dir, 'uninstall');
    ok(un);
    assert.doesNotMatch(un.out, /changed since setup/);
    assert.equal(read(dir, 'src/main.js'), MAIN.replace(/\n/g, '\r\n'));
  }));

test('overrides npm rejects (EOVERRIDE) are found, with the edit that fixes them', () => {
  const pkg = {
    dependencies: { zod: '^4.6.7', a: '1.0.0', b: '^2.0.0', c: '^3.0.0' },
    devDependencies: { d: '^1.0.0' },
    overrides: { zod: '^4.6.6', a: '1.0.0', b: '$b', c: { '.': '^3.1.0', x: '1.0.0' }, d: '', e: '9.0.0' },
  };
  assert.deepEqual(
    overrideConflicts(pkg).map(c => [c.name, c.field, c.spec, c.override]),
    [['zod', 'dependencies', '^4.6.7', '^4.6.6'], ['c', 'dependencies', '^3.0.0', '^3.1.0'], ['d', 'devDependencies', '^1.0.0', '*']],
  );
  assert.deepEqual(overrideConflicts({ dependencies: { zod: '^4.6.7' } }), []);
});

test('init and doctor print the override fix; init leaves package.json alone', () =>
  withApp({ 'package.json': { dependencies: { ...REACT, vite: '^6.0.0', zod: '^4.6.7' }, overrides: { zod: '^4.6.6' } }, 'src/main.js': MAIN }, dir => {
    const before = read(dir, 'package.json');
    const init = cli(dir, 'init');
    ok(init);
    assert.match(init.out, /overrides\.zod is "\^4\.6\.6" but dependencies\.zod is "\^4\.6\.7".*EOVERRIDE.*set overrides\.zod to "\$zod"/);
    assert.equal(read(dir, 'package.json'), before);
    const doctor = cli(dir, 'doctor');
    assert.equal(doctor.code, 1, doctor.out);
    assert.match(doctor.out, /✗ package\.json: overrides\.zod/);
  }));
