// doctor on a React Native app wired by hand (no .devscope.json).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cli, makeApp, remove } from '../helpers.mjs';

const PKG = { dependencies: { react: '19.1.0', 'react-native': '0.81.4' } };
const ENTRY = [
  "import { AppRegistry } from 'react-native';",
  'if (__DEV__) {',
  "  const { installDevScope } = require('./src/devtools/devscope');",
  "  const { DEVSCOPE_CONFIG } = require('./src/devtools/devscopeConfig');",
  '  installDevScope(DEVSCOPE_CONFIG);',
  '}',
  "AppRegistry.registerComponent('App', () => () => null);",
  '',
].join('\n');

test('hand-wired: missing DevScope files are a problem', () => {
  const dir = makeApp({ 'package.json': PKG, 'index.js': ENTRY });
  try {
    const r = cli(dir, 'doctor');
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /wired by hand/);
    assert.match(r.out, /loads \.\/src\/devtools\/devscope, which does not exist/);
    assert.match(r.out, /loads \.\/src\/devtools\/devscopeConfig, which does not exist/);
  } finally {
    remove(dir);
  }
});

test('hand-wired: files present passes', () => {
  const dir = makeApp({
    'package.json': PKG,
    'index.js': ENTRY,
    'src/devtools/devscope.ts': 'export function installDevScope() {}\n',
    'src/devtools/devscopeConfig.ts': 'export const DEVSCOPE_CONFIG = {};\n',
  });
  try {
    const r = cli(dir, 'doctor');
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /wired by hand/);
    assert.doesNotMatch(r.out, /does not exist/);
  } finally {
    remove(dir);
  }
});
