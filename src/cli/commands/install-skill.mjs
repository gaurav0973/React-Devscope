// devscope install-skill: adds the Claude Code skill, so "set up DevScope in this app" works in
// any React or React Native project. init also installs it (unless --no-skill).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { color, okLine, say } from '../lib/output.mjs';
import { SKILL_FILE } from '../paths.mjs';

export const skillPath = () => path.join(os.homedir(), '.claude', 'skills', 'devscope-setup', 'SKILL.md');
export const shownSkillPath = () => skillPath().replace(os.homedir(), '~');

/** Writes the skill file. @returns {'installed' | 'updated' | 'unchanged'} */
export function writeSkill() {
  const file = skillPath();
  const wanted = fs.readFileSync(SKILL_FILE);
  const had = fs.existsSync(file) ? fs.readFileSync(file) : null;
  if (had && had.equals(wanted)) return 'unchanged';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, wanted);
  return had ? 'updated' : 'installed';
}

export const skillLine = state =>
  state === 'unchanged' ? `Claude Code skill already installed: ${shownSkillPath()}` : `${state === 'updated' ? 'Updated' : 'Installed'} the Claude Code skill: ${shownSkillPath()}`;

export default function installSkill(ctx) {
  if (ctx.dry) return say(`Would write ${shownSkillPath()}`);
  okLine(skillLine(writeSkill()));
  say(color.d('  In any React or React Native project, ask Claude: "set up DevScope in this app". Remove it by deleting that folder.\n'));
}
