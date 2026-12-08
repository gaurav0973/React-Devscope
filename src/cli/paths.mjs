// Where the tool's own files are. Resolved from this file, so the tool works from any folder:
// a git checkout, a global npm install, or the npx cache.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOOL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BIN_ENTRY = path.join(TOOL_ROOT, 'bin', 'devscope.mjs');
export const SKILL_FILE = path.join(TOOL_ROOT, 'setup', 'SKILL.md');
export const PACKAGE = JSON.parse(fs.readFileSync(path.join(TOOL_ROOT, 'package.json'), 'utf8'));

/** Browser client: devscope.ts, boot.ts, devscopeConfig.ts */
export const WEB_CLIENT_DIR = path.join(TOOL_ROOT, 'clients', 'web');

/** React Native client: devscope.ts, inspect.ts, and templates/ (boot.ts, devscopeConfig.ts) */
export const NATIVE_CLIENT_DIR = path.join(TOOL_ROOT, 'clients', 'native');
export const NATIVE_TEMPLATES_DIR = path.join(NATIVE_CLIENT_DIR, 'templates');

/**
 * The command that starts the viewer + MCP server, as registered in Claude Code.
 * Run through npx (temporary cache): register npx with the exact version, since the cache
 * path can disappear. Installed or checked out: run this copy directly.
 */
export function serverCommand() {
  if (/[\\/]_npx[\\/]/.test(TOOL_ROOT)) return ['npx', '-y', `${PACKAGE.name}@${PACKAGE.version}`, 'serve'];
  return ['node', BIN_ENTRY, 'serve'];
}
export const serverCommandLine = () => serverCommand().map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ');
