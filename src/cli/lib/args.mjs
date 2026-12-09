// Command line -> { command, ctx }. ctx is passed to every command and platform, instead of
// module-level globals, so each part can be used (and tested) on its own.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs as parse } from 'node:util';
import { fail } from './output.mjs';

/**
 * @typedef {object} Ctx
 * @property {string} appDir   the app being set up
 * @property {Set<string>} flags  the flags given, as typed (--no-mcp, --bundle…)
 * @property {boolean} dry     --dry-run: show, write nothing
 * @property {boolean} force   --force
 * @property {string} entry    --entry=<file> (or --entry <file>), or ''
 * @property {(p: string) => string} rel  path relative to the app, for messages
 */

/**
 * The app folder as spelled on disk. Entry files are resolved the same way (to match their exact
 * case), so the folder must be too: otherwise /var vs /private/var (macOS symlink) or RUNNER~1 vs
 * runneradmin (a Windows short name) made them differ, and the boot import became
 * '../../../../private/var/…/devscope/boot'. A folder that does not exist stays as given.
 */
function realDir(p) {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return p;
  }
}

// Strict: an unknown flag (a typo such as --dryrun) stops instead of being ignored.
const OPTIONS = {
  entry: { type: 'string' },
  'dry-run': { type: 'boolean' },
  force: { type: 'boolean' },
  'no-mcp': { type: 'boolean' },
  'no-skill': { type: 'boolean' },
  bundle: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
};

/** @returns {{ command: string, ctx: Ctx }} */
export function parseArgs(argv) {
  let values, positionals;
  try {
    ({ values, positionals } = parse({ args: argv, options: OPTIONS, allowPositionals: true, strict: true }));
  } catch (e) {
    return fail(`${e.message.replace(/\. To specify a positional argument.*$/s, '.')} Run "devscope help" for the options.`);
  }
  const [command = 'help', app, ...extra] = positionals;
  if (extra.length) fail(`Unexpected argument: ${extra[0]}. Give at most one app folder.`);
  if (values.entry === '') fail('--entry needs a file, e.g. --entry=src/main.tsx');
  const flags = new Set(Object.keys(values).filter(k => values[k] === true).map(k => '--' + k));
  const appDir = realDir(path.resolve(app || process.cwd()));
  return {
    command: values.help ? 'help' : command,
    ctx: {
      appDir,
      flags,
      dry: !!values['dry-run'],
      force: !!values.force,
      entry: values.entry || '',
      rel: p => path.relative(appDir, p) || '.',
    },
  };
}
