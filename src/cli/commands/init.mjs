// devscope init: shows what will be added and edited, then (unless --dry-run) does it.
import fs from 'node:fs';
import path from 'node:path';
import { MANIFEST, viewerUrl } from '../../shared/constants.mjs';
import { applyPlan, readManifest, removeAdded, restorePatches } from '../lib/manifest.mjs';
import { setUpClaude, startViewerHint, viewerRunning } from '../lib/mcp.mjs';
import { shownSkillPath } from './install-skill.mjs';
import { color, fail, heading, okLine, say, warnLine } from '../lib/output.mjs';
import { overrideConflictLines, readPackage } from '../lib/project.mjs';
import { detectPlatform } from '../platforms/index.mjs';

function printPlan(ctx, plan, pkg) {
  heading(`\nDevScope setup${ctx.dry ? ' (dry run: nothing is written)' : ''}`);
  say(color.d(`  app ${ctx.appDir}\n  ${plan.label}\n`));
  heading('Captured (dev builds only)');
  plan.hooks.forEach(okLine);
  heading('\nFiles to add');
  plan.files.forEach(f => okLine(ctx.rel(f.path)));
  say(color.b('\nEdits in your code') + color.d('  (each marked "// devscope"; uninstall restores the exact original)'));
  if (plan.patches.length) plan.patches.forEach(p => okLine(`${ctx.rel(p.file)}: ${p.changed.join(', ')}`));
  else okLine('none');
  const claude = [
    !ctx.flags.has('--no-mcp') && 'register the devscope MCP for this project (local scope: kept in your Claude Code settings, not in the app)',
    !ctx.flags.has('--no-skill') && `install the setup skill: ${shownSkillPath()}`,
  ].filter(Boolean);
  if (claude.length) {
    say(color.b('\nClaude Code') + color.d('  (only if the Claude Code CLI is installed; --no-mcp / --no-skill to skip)'));
    claude.forEach(okLine);
  }
  if (plan.manual.length) {
    heading('\nGood to know');
    plan.manual.forEach(warnLine);
  }
  const conflicts = overrideConflictLines(pkg);
  if (conflicts.length) {
    heading('\nFix in your package.json  ' + color.d('(not changed by DevScope: it is your file)'));
    conflicts.forEach(warnLine);
  }
}

function printNextSteps(platform, plan, running) {
  // Checked, not assumed: the usual setup runs init from inside a Claude Code session, which
  // does not start an MCP registered after it opened, so "open Claude Code" alone misleads.
  const steps = [
    running ? 'The DevScope viewer is already running' : `Start the DevScope viewer: ${startViewerHint()}`,
    ...platform.nextSteps(plan.meta),
    `Open ${color.b(viewerUrl())}`,
  ];
  heading('\nNext');
  steps.forEach((s, i) => say(`  ${i + 1}. ${s}`));
  say(`  Check any time: ${color.b('devscope doctor --bundle')}\n`);
}

export default async function init(ctx) {
  const { pkg, deps } = readPackage(ctx);
  if (fs.existsSync(path.join(ctx.appDir, MANIFEST))) {
    if (!ctx.force) fail(`DevScope is already set up here (${MANIFEST}). Use "update" to refresh it, or "uninstall" first.`);
    // --force on a set-up app: undo the old setup first, so imports are not added twice and
    // uninstall can still restore the original files
    if (ctx.dry) fail(`--force with --dry-run cannot show a reinstall: run "devscope uninstall --dry-run" to see what would be undone.`);
    heading('\nRemoving the current setup first (--force)');
    const old = readManifest(ctx);
    restorePatches(ctx, old);
    removeAdded(ctx, old);
  }
  const platform = detectPlatform(deps, ctx);
  const plan = platform.plan(ctx, pkg, deps);
  printPlan(ctx, plan, pkg);
  if (ctx.dry) return say(color.d('\nDry run: nothing was written. Run again without --dry-run to apply.\n'));
  applyPlan(ctx, plan);
  setUpClaude(ctx);
  printNextSteps(platform, plan, await viewerRunning());
}
