// React Native release safety: every DevScope require sits behind __DEV__ (Metro removes those
// branches in release), checked statically and, with --bundle, in a real release bundle.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { matchClose } from '../../lib/js-source.mjs';
import { color, say } from '../../lib/output.mjs';
import { firstError, run } from '../../lib/process.mjs';
import { sourceFiles } from '../../lib/project.mjs';

const DEVSCOPE_REQUIRE = /require\(['"][^'"]*(?:DevScope\/devscope|\/devscope|ApiInspector\/)[^'"]*['"]\)/g;
const IF_DEV = /if\s*\(\s*__DEV__\s*\)\s*\{/g;
// __DEV__ ? require(…) : …  /  __DEV__ && require(…), in the same statement
const INLINE_GUARD = /__DEV__\s*(\?|&&)/;
// old heuristic, only for a file the bracket matcher cannot read (regex literals…)
const NEAR_GUARD = /if\s*\(\s*__DEV__\s*\)\s*\{|__DEV__\s*\?|__DEV__\s*&&/;

/** [open, close] of every if (__DEV__) { … } block, or null if one cannot be matched. */
function devBlocks(src) {
  const blocks = [];
  for (const m of src.matchAll(IF_DEV)) {
    const open = m.index + m[0].length - 1;
    const close = matchClose(src, open);
    if (close < 0) return null;
    blocks.push([open, close]);
  }
  return blocks;
}

function isGuarded(src, at, blocks) {
  const lineStart = src.lastIndexOf('\n', at) + 1;
  const lineEnd = src.indexOf('\n', at);
  if (/__DEV__/.test(src.slice(lineStart, lineEnd < 0 ? undefined : lineEnd))) return true;
  const statement = src.slice(Math.max(0, at - 300), at).split(/[;{}]/).pop();
  if (INLINE_GUARD.test(statement)) return true;
  if (blocks) return blocks.some(([o, c]) => at > o && at < c);
  return NEAR_GUARD.test(src.slice(Math.max(0, lineStart - 600), at)); // unreadable file: best effort
}

export function staticCheck(ctx, report) {
  const risky = [];
  for (const f of sourceFiles(ctx)) {
    const src = fs.readFileSync(f, 'utf8');
    const hits = [...src.matchAll(DEVSCOPE_REQUIRE)];
    if (!hits.length) continue;
    const blocks = devBlocks(src);
    for (const m of hits) {
      if (!isGuarded(src, m.index, blocks)) risky.push(`${ctx.rel(f)}:${src.slice(0, m.index).split('\n').length}`);
    }
  }
  report.check(!risky.length, 'every DevScope require is behind __DEV__ (static check)', 'DevScope required outside an if (__DEV__) block (would ship in release): ' + risky.join(', '));
}

export function bundleCheck(ctx, entry, report) {
  say(color.d('  building a release bundle to check (about a minute)…'));
  const out = path.join(os.tmpdir(), `devscope-release-${process.pid}.js`);
  const assets = path.join(os.tmpdir(), `devscope-assets-${process.pid}`);
  const r = run('npx', ['react-native', 'bundle', '--platform', 'android', '--dev', 'false', '--minify', 'false', '--entry-file', ctx.rel(entry), '--bundle-output', out, '--assets-dest', assets], { cwd: ctx.appDir });
  try {
    if (r.status !== 0) return report.bad('could not build a release bundle, so release safety is NOT verified: ' + firstError(r, 'see Metro output'));
    const hits = (fs.readFileSync(out, 'utf8').match(/installDevScope|attachNavigation|x-capture/g) || []).length;
    report.check(!hits, 'release bundle contains no DevScope code', `release bundle contains DevScope code (${hits} hits)`);
  } finally {
    fs.rmSync(out, { force: true });
    fs.rmSync(assets, { recursive: true, force: true });
  }
}
