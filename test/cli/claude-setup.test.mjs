// init's Claude Code half: with the Claude Code CLI on PATH, one init registers the MCP and
// installs the skill (in ~/.claude, never in the app); --no-mcp / --no-skill skip each part.
// A stand-in `claude` records its calls; HOME / USERPROFILE point at a throwaway folder.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT, listFiles, makeApp, read, remove } from '../helpers.mjs';

const BIN = path.join(ROOT, 'bin', 'devscope.mjs');
const APP = {
  'package.json': { dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' }, devDependencies: { vite: '^6.0.0' } },
  'index.html': '<div id="root"></div><script type="module" src="/src/main.jsx"></script>',
  'src/main.jsx': "import React from 'react';\n",
};

// `claude mcp get` fails until `claude mcp add` has run; every call is logged.
const FAKE = `import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
fs.appendFileSync(path.join(dir, 'calls.log'), args.join(' ') + '\\n');
const reg = path.join(dir, 'registered');
if (args[1] === 'get') process.exit(fs.existsSync(reg) ? 0 : 1);
if (args[1] === 'add') fs.writeFileSync(reg, '');
`;

function sandbox() {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'devscope-claude-'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'devscope-home-'));
  fs.writeFileSync(path.join(bin, 'fake-claude.mjs'), FAKE);
  if (process.platform === 'win32') fs.writeFileSync(path.join(bin, 'claude.cmd'), `@"${process.execPath}" "%~dp0fake-claude.mjs" %*\r\n`);
  else fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "\${0%/*}/fake-claude.mjs" "$@"\n` /* ${0%/*}, not dirname: PATH holds only this folder */, { mode: 0o755 });
  const run = (dir, ...args) => {
    const r = spawnSync(process.execPath, [BIN, ...args, dir], {
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1', PATH: bin, HOME: home, USERPROFILE: home },
    });
    return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
  };
  const calls = () => (fs.existsSync(path.join(bin, 'calls.log')) ? read(bin, 'calls.log') : '');
  const skill = path.join(home, '.claude', 'skills', 'devscope-setup', 'SKILL.md');
  return { run, calls, skill, cleanup: () => [bin, home].forEach(remove) };
}

test('one init: code setup + MCP + skill; the skill lives outside the app', () => {
  const s = sandbox();
  const dir = makeApp(APP);
  try {
    const dry = s.run(dir, 'init', '--dry-run');
    assert.equal(dry.code, 0, dry.out);
    assert.match(dry.out, /Claude Code[\s\S]*register the devscope MCP[\s\S]*install the setup skill/);
    assert.equal(s.calls(), '', 'dry run runs no claude command');
    assert.ok(!fs.existsSync(s.skill), 'dry run writes no skill');

    const init = s.run(dir, 'init');
    assert.equal(init.code, 0, init.out);
    assert.match(init.out, /Registered the devscope MCP/);
    assert.match(init.out, /Installed the Claude Code skill/);
    assert.match(s.calls(), /^mcp add devscope -s local -- /m);
    assert.equal(fs.readFileSync(s.skill, 'utf8'), read(ROOT, 'setup/SKILL.md'));
    assert.ok(!listFiles(dir).some(f => f.includes('.claude')), 'nothing Claude-related in the app');

    // after uninstall, a second init finds both already there
    assert.equal(s.run(dir, 'uninstall').code, 0);
    const again = s.run(dir, 'init');
    assert.match(again.out, /MCP already registered/);
    assert.match(again.out, /skill already installed/);
  } finally {
    remove(dir);
    s.cleanup();
  }
});

test('--no-mcp --no-skill: Claude Code is left alone', () => {
  const s = sandbox();
  const dir = makeApp(APP);
  try {
    const init = s.run(dir, 'init', '--no-mcp', '--no-skill');
    assert.equal(init.code, 0, init.out);
    assert.doesNotMatch(init.out, /register the devscope MCP|install the setup skill/);
    assert.equal(s.calls(), '');
    assert.ok(!fs.existsSync(s.skill));
  } finally {
    remove(dir);
    s.cleanup();
  }
});

test('--no-skill: MCP only', () => {
  const s = sandbox();
  const dir = makeApp(APP);
  try {
    const init = s.run(dir, 'init', '--no-skill');
    assert.equal(init.code, 0, init.out);
    assert.match(s.calls(), /mcp add devscope/);
    assert.ok(!fs.existsSync(s.skill));
  } finally {
    remove(dir);
    s.cleanup();
  }
});
