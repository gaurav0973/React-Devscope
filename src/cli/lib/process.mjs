// Running other programs (npx, npm, claude, adb).
import { spawnSync } from 'node:child_process';

// Quoted for cmd.exe. Backslashes before the closing quote are doubled, else `dir\` + `"` would
// read as an escaped quote.
const quote = a => (/[\s"&|<>^()]/.test(a) ? `"${String(a).replace(/"/g, '""').replace(/(\\+)$/, '$1$1')}"` : a);

/**
 * Runs a command and waits. On Windows npx / npm / claude are .cmd files, which need a shell;
 * arguments are quoted for it. A missing program sets result.error, on every platform.
 */
export function run(cmd, args, opts = {}) {
  if (process.platform !== 'win32') return spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  const r = spawnSync([cmd, ...args].map(quote).join(' '), { shell: true, encoding: 'utf8', ...opts });
  if (r.status !== 0 && /is not recognized as an internal or external command/i.test(r.stderr || '')) r.error = new Error(`${cmd} not found`);
  return r;
}

/** First "error…" line of a failed command's output, for a one-line message. */
export function firstError(r, fallback = 'see the output above') {
  return ((r.stderr || r.stdout || '').match(/error[^\n]*/i) || [fallback])[0].slice(0, 200);
}
