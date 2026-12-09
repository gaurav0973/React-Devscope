// devscope doctor: checks the setup, release / production safety, the MCP and the viewer.
import fs from 'node:fs';
import path from 'node:path';
import { MANIFEST, MARK } from '../../shared/constants.mjs';
import { firstCodeLine } from '../lib/js-source.mjs';
import { manifestEntry, readManifest } from '../lib/manifest.mjs';
import { reportMcp, reportViewer } from '../lib/mcp.mjs';
import { color, createReport, say } from '../lib/output.mjs';
import { overrideConflictLines, readPackage, readText } from '../lib/project.mjs';
import { detectPlatform } from '../platforms/index.mjs';

/** Checks every platform shares: files present, client current, entry imports DevScope first. */
function checkSetup(ctx, platform, m, report) {
  report.ok(`set up by the tool (${MANIFEST}, ${platform.name}, ${String(m.language || 'js').toUpperCase()}, folder ${m.dest})`);
  for (const f of m.files) if (!fs.existsSync(path.join(ctx.appDir, f))) report.bad(`missing ${f}`);
  for (const f of platform.clientFiles(ctx, m)) {
    if (fs.existsSync(f.path) && readText(f.path) !== f.body) report.warn(`${ctx.rel(f.path)} is older than the DevScope tool: run "devscope update"`);
  }
  const entry = manifestEntry(m);
  if (entry && fs.existsSync(path.join(ctx.appDir, entry))) {
    const first = firstCodeLine(readText(path.join(ctx.appDir, entry)));
    report.check(first.includes(MARK) && /boot|DevScopeClient/.test(first), `${entry} imports DevScope first`, `${entry}: the DevScope import is missing or not first`);
  }
  for (const p of m.patches.filter(p => p.file !== entry)) {
    const f = path.join(ctx.appDir, p.file);
    if (fs.existsSync(f) && readText(f).includes(MARK)) report.ok(`${p.file}: hooks in place`);
    else report.warn(`${p.file}: DevScope lines were removed`);
  }
}

export default async function doctor(ctx) {
  const { pkg, deps } = readPackage(ctx);
  const platform = detectPlatform(deps, ctx);
  const m = readManifest(ctx);
  say(color.b('\nDevScope doctor') + color.d(`  ${ctx.appDir}  ·  ${platform.name}\n`));
  const report = createReport();
  overrideConflictLines(pkg).forEach(l => report.bad(l));

  if (m && (m.platform || 'native') !== platform.id) report.bad(`${MANIFEST} was made for another kind of app. Run "devscope uninstall", then "devscope init"`);
  else if (m) checkSetup(ctx, platform, m, report);
  else if (!platform.handWired(ctx, pkg, report)) report.bad('DevScope is not set up in this app: run "devscope init"');

  platform.doctor(ctx, m, report);
  if (ctx.flags.has('--bundle')) platform.bundleCheck(ctx, pkg, deps, report);
  else say(color.d('  (add --bundle to also make a release / production build and check it has no DevScope code)'));

  reportMcp(ctx, report);
  await reportViewer(report);
  if (platform.environment) platform.environment(ctx, report);

  say(report.problems ? color.r(`\n${report.problems} problem(s) found.\n`) : color.g('\nAll good.\n'));
  process.exitCode = report.problems ? 1 : 0;
}
