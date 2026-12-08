// React web production safety: only the boot file starts DevScope, behind the bundler's dev
// check (static), and, with --bundle, a real production build contains none of its code.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WEB_MARKER } from '../../../shared/constants.mjs';
import { color, say } from '../../lib/output.mjs';
import { firstError } from '../../lib/process.mjs';
import { readText, sourceFiles } from '../../lib/project.mjs';

const DEV_GUARDED_INSTALL = /if\s*\(\s*(import\.meta\.env\.DEV|process\.env\.NODE_ENV\s*[!=]==?\s*['"](development|production)['"])\s*\)\s*installDevScope/;
const CLIENT_IMPORT = /(?:from\s*|import\s*\(\s*|require\(\s*)['"][^'"]*devscope\/devscope['"]/i;

export function staticCheck(ctx, bootFile, report) {
  if (fs.existsSync(bootFile)) {
    report.check(DEV_GUARDED_INSTALL.test(readText(bootFile)), `${ctx.rel(bootFile)} starts DevScope only in dev builds`, `${ctx.rel(bootFile)}: installDevScope is not behind a dev check`);
  }
  const outside = sourceFiles(ctx).filter(f => CLIENT_IMPORT.test(readText(f))).map(ctx.rel);
  report.check(!outside.length, 'DevScope is only started from its boot file (static check)', 'DevScope client imported outside its boot file (could ship in production): ' + outside.join(', '));
}

function jsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const n of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, n.name);
    if (n.isDirectory()) jsFiles(p, out);
    else if (/\.(m?js|html)$/.test(n.name)) out.push(p);
  }
  return out;
}

/** Builds for production (into a temp folder where the bundler allows) and looks for the client. */
export function bundleCheck(ctx, flavor, pkg, report) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devscope-web-'));
  try {
    say(color.d('  making a production build to check (can take a minute)…'));
    const b = flavor.build(ctx, tmp, pkg);
    if (b.skip) return report.warn(b.skip);
    if (b.warn) report.warn(b.warn);
    if (b.result.status !== 0) return report.bad('the production build failed, so production safety is NOT verified: ' + firstError(b.result, 'see the build output'));
    const files = jsFiles(b.outDir);
    if (!files.length) return report.warn(`no JavaScript found in ${ctx.rel(b.outDir)}: production build not checked`);
    const hits = files.filter(f => readText(f).includes(WEB_MARKER)).map(ctx.rel);
    report.check(!hits.length, `production build contains no DevScope code (${files.length} files checked)`, `production build contains DevScope code: ${hits.slice(0, 3).join(', ')}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
