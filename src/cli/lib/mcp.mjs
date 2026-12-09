// Claude Code integration (the devscope MCP server) and whether the viewer is running.
import net from 'node:net';
import { DEFAULT_PORT, HOST, MCP_NAME, viewerUrl } from '../../shared/constants.mjs';
import { skillLine, writeSkill } from '../commands/install-skill.mjs';
import { serverCommand, serverCommandLine } from '../paths.mjs';
import { okLine, warnLine } from './output.mjs';
import { run } from './process.mjs';

const addByHand = () => `claude mcp add ${MCP_NAME} -- ${serverCommandLine()}`;

/**
 * The Claude Code half of init, done only when the Claude Code CLI is found:
 * registers the devscope MCP for this project (local scope, unless --no-mcp) and installs the
 * setup skill in ~/.claude/skills (unless --no-skill). Neither writes into the app's folder.
 */
export function setUpClaude(ctx) {
  const wantMcp = !ctx.flags.has('--no-mcp');
  const wantSkill = !ctx.flags.has('--no-skill');
  if (!wantMcp && !wantSkill) return;
  const has = run('claude', ['mcp', 'get', MCP_NAME], { cwd: ctx.appDir });
  if (has.error) {
    const todo = [wantMcp && `run in this app: ${addByHand()}`, wantSkill && 'for the skill: devscope install-skill'].filter(Boolean);
    return warnLine(`Claude Code CLI not found, so Claude Code was not set up. Later, ${todo.join('\n      and ')}`);
  }
  if (wantMcp) {
    if (has.status === 0) okLine('devscope MCP already registered for this project');
    else {
      const add = run('claude', ['mcp', 'add', MCP_NAME, '-s', 'local', '--', ...serverCommand()], { cwd: ctx.appDir });
      if (add.status === 0) okLine('Registered the devscope MCP for this project (Claude Code, local scope)');
      else warnLine('Could not register the MCP automatically: ' + (add.stderr || add.stdout).trim());
    }
  }
  if (wantSkill) {
    try {
      okLine(skillLine(writeSkill()));
    } catch (e) {
      warnLine(`Could not install the Claude Code skill (${e.message}); run: devscope install-skill`);
    }
  }
}

/** Reports whether the MCP is registered (for doctor). */
export function reportMcp(ctx, report) {
  const r = run('claude', ['mcp', 'get', MCP_NAME], { cwd: ctx.appDir });
  if (r.error) report.warn('Claude Code CLI not found (MCP not checked)');
  else if (r.status === 0) report.ok('devscope MCP registered for this project');
  else report.warn(`devscope MCP not registered: ${addByHand()}`);
}

/** Whether something listens on the viewer port (for init and doctor). */
export function viewerRunning() {
  return new Promise(resolve => {
    const s = net.connect(DEFAULT_PORT, HOST, () => {
      s.destroy();
      resolve(true);
    });
    s.on('error', () => resolve(false));
  });
}

/**
 * How to start the viewer. Claude Code starts MCP servers only when a session opens, so a
 * session that was already open when init registered the MCP must reconnect it with /mcp.
 */
export const startViewerHint = () =>
  `in Claude Code run /mcp and reconnect devscope (a session open before init does not start it), or restart Claude Code here, or run ${serverCommandLine()}`;

/** Reports whether the viewer is listening (for doctor). */
export async function reportViewer(report) {
  if (await viewerRunning()) report.ok(`viewer running at ${viewerUrl()}`);
  else report.warn(`viewer not running: ${startViewerHint()}`);
}
