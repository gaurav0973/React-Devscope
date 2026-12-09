// devscope uninstall: puts every edited file back and removes what init added.
import { MANIFEST, MCP_NAME } from '../../shared/constants.mjs';
import { readManifest, removeAdded, restorePatches } from '../lib/manifest.mjs';
import { color, fail, say } from '../lib/output.mjs';

export default function uninstall(ctx) {
  const m = readManifest(ctx) || fail(`No ${MANIFEST} here, nothing to uninstall (a hand-wired setup must be removed by hand).`);
  const changedSince = restorePatches(ctx, m);
  removeAdded(ctx, m);
  say(color.g(`\nDevScope removed${changedSince ? ' (review the files marked !)' : ''}.`) + color.d(`  The MCP registration stays (claude mcp remove ${MCP_NAME} -s local), and so does the skill (delete ~/.claude/skills/devscope-setup).\n`));
}
