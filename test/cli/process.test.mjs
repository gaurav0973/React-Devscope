// Running npx / npm / claude on Windows goes through cmd.exe: every argument must reach the
// program exactly (no %VAR% expansion, no & running a second command), .cmd files included.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { run } from '../../src/cli/lib/process.mjs';

const win = process.platform === 'win32';
const bs = String.fromCharCode(92); // a backslash
const ARGS = ['%PATH%', '100%', '%USERNAME%x%', 'a b', 'x&echo PWNED', 'q"uote', `C:${bs}dir with space${bs}`, '!USERNAME!', '^caret', '(paren)', 'semi;colon,comma', '', `a${bs}"b`];
const PRINT = 'console.log(JSON.stringify(process.argv.slice(1)))';

test('arguments reach an .exe exactly', { skip: !win && 'cmd.exe only' }, () => {
  const r = run(process.execPath, ['-e', PRINT, ...ARGS]);
  assert.deepEqual(JSON.parse(r.stdout), ARGS);
});

test('arguments reach a .cmd file exactly (npx, npm and claude are .cmd files)', { skip: !win && 'cmd.exe only' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devscope-cmd-'));
  try {
    fs.writeFileSync(path.join(dir, 'echoargs.cmd'), `@"${process.execPath}" -e "${PRINT}" %*\r\n`);
    const r = run('echoargs', ARGS, { env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH } });
    assert.deepEqual(JSON.parse(r.stdout), ARGS);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a missing program sets result.error', () => {
  assert.ok(run('no-such-program-devscope-xyz', ['a']).error);
});
