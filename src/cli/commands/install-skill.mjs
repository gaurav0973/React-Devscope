// devscope install-skill: adds the Claude Code skill, so "set up DevScope in this app" works in
// any React or React Native project.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { color, okLine, say } from '../lib/output.mjs';
import { SKILL_FILE } from '../paths.mjs';

export default function installSkill(ctx) {
  const dir = path.join(os.homedir(), '.claude', 'skills', 'devscope-setup');
  const file = path.join(dir, 'SKILL.md');
  const shown = file.replace(os.homedir(), '~');
  if (ctx.dry) return say(`Would write ${shown}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(SKILL_FILE, file);
  okLine(`Installed the Claude Code skill: ${shown}`);
  say(color.d('  In any React or React Native project, ask Claude: "set up DevScope in this app". Remove it by deleting that folder.\n'));
}
