// Running other programs (npx, npm, claude, adb).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// cmd.exe (as cross-spawn does it): each argument is quoted for the program (a quote becomes \",
// backslashes before a quote or the end are doubled), then EVERY cmd.exe special character,
// quotes included, gets a ^. So cmd.exe sees no quoted text at all: "%NAME%" cannot expand
// (cmd.exe looks up NAME^ instead, finds nothing, and the ^ is dropped), and & | < > ( ) ! do
// nothing. The program then gets each argument back exactly.
// A .cmd / .bat file (npx, npm, claude) passes its arguments on through %*, which cmd.exe reads
// a second time: those get a second round of ^.
const CMD_META = /([()\][%!^"`<>&|;, *?])/g;
export function cmdQuote(arg, batch = false) {
  const quoted = '"' + String(arg).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1') + '"';
  const once = quoted.replace(CMD_META, '^$1');
  return batch ? once.replace(CMD_META, '^$1') : once;
}
// The program itself: cmd.exe splits its name at a space even after ^, so a path with spaces
// (C:\Program Files\…) is quoted instead.
const cmdName = c => (/\s/.test(c) ? `"${c}"` : String(c).replace(CMD_META, '^$1'));

/**
 * Whether cmd.exe would run a batch file for this command: a path as given, or the first match on
 * PATH (the PATH the command gets) by PATHEXT. The current folder is not searched: cmd.exe skips
 * it too when NoDefaultCurrentDirectoryInExePath is set, and our commands come from PATH.
 */
function isBatch(cmd, env = process.env, cwd = process.cwd()) {
  if (/\.(cmd|bat)$/i.test(cmd)) return true;
  if (/\.[a-z0-9]+$/i.test(path.basename(cmd))) return false;
  const exts = (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  const explicit = path.isAbsolute(cmd) || /[\\/]/.test(cmd);
  const dirs = explicit ? [cwd] : String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const ext of exts) {
      if (fs.existsSync(path.resolve(dir, cmd + ext))) return /^\.(cmd|bat)$/i.test(ext);
    }
  }
  return false;
}

/**
 * Runs a command and waits. On Windows npx / npm / claude are .cmd files, which need cmd.exe;
 * arguments are escaped for it. A missing program sets result.error, on every platform.
 */
export function run(cmd, args, opts = {}) {
  if (process.platform !== 'win32') return spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  const batch = isBatch(cmd, opts.env, opts.cwd);
  const line = [cmdName(cmd), ...args.map(a => cmdQuote(a, batch))].join(' ');
  const shell = process.env.comspec || 'cmd.exe';
  const r = spawnSync(shell, ['/d', '/s', '/c', `"${line}"`], { encoding: 'utf8', windowsVerbatimArguments: true, ...opts });
  if (r.status !== 0 && /is not recognized as an internal or external command/i.test(r.stderr || '')) r.error = new Error(`${cmd} not found`);
  return r;
}

/** First "error…" line of a failed command's output, for a one-line message. */
export function firstError(r, fallback = 'see the output above') {
  return ((r.stderr || r.stdout || '').match(/error[^\n]*/i) || [fallback])[0].slice(0, 200);
}
