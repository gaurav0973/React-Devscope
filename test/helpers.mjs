// Test helpers: throwaway app folders, and running the CLI against them.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin', 'devscope.mjs');

/** Creates an app folder from { 'relative/path': contents } (objects become JSON). */
export function makeApp(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devscope-test-'));
  for (const [rel, body] of Object.entries(files)) {
    const p = path.join(dir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, typeof body === 'string' ? body : JSON.stringify(body, null, 2));
  }
  return dir;
}

export const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
export const exists = (dir, rel) => fs.existsSync(path.join(dir, rel));
export const remove = dir => fs.rmSync(dir, { recursive: true, force: true });

/** Runs `devscope <args>` in dir; never registers an MCP or starts a viewer. */
export function cli(dir, ...args) {
  const r = spawnSync(process.execPath, [BIN, ...args, dir, ...(args[0] === 'init' ? ['--no-mcp', '--no-skill'] : [])], {
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1', PATH: '' }, // PATH empty: no claude / adb / npx found
  });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

/** Every file in dir (relative), for "uninstall leaves nothing behind" checks. */
export function listFiles(dir, base = dir, out = []) {
  for (const n of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, n.name);
    if (n.isDirectory()) listFiles(p, base, out);
    else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out.sort();
}
