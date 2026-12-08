// Claude Code integration (the devscope MCP server) and whether the viewer is running.
import net from 'node:net';
import { DEFAULT_PORT, HOST, MCP_NAME, viewerUrl } from '../../shared/constants.mjs';
import { serverCommand, serverCommandLine } from '../paths.mjs';
import { okLine, warnLine } from './output.mjs';
import { run } from './process.mjs';

const addByHand = () => `claude mcp add ${MCP_NAME} -- ${serverCommandLine()}`;

/** Registers the MCP for this project (local scope) unless --no-mcp or already there. */
export function registerMcp(ctx) {
  if (ctx.flags.has('--no-mcp')) return;
  const has = run('claude', ['mcp', 'get', MCP_NAME], { cwd: ctx.appDir });
  if (has.error) return warnLine(`Claude Code CLI not found. To let Claude drive DevScope, run in this app:\n      ${addByHand()}`);
  if (has.status === 0) return okLine('devscope MCP already registered for this project');
  const add = run('claude', ['mcp', 'add', MCP_NAME, '-s', 'local', '--', ...serverCommand()], { cwd: ctx.appDir });
  if (add.status === 0) okLine('Registered the devscope MCP for this project (Claude Code, local scope)');
  else warnLine('Could not register the MCP automatically: ' + (add.stderr || add.stdout).trim());
}

/** Reports whether the MCP is registered (for doctor). */
export function reportMcp(ctx, report) {
  const r = run('claude', ['mcp', 'get', MCP_NAME], { cwd: ctx.appDir });
  if (r.error) report.warn('Claude Code CLI not found (MCP not checked)');
  else if (r.status === 0) report.ok('devscope MCP registered for this project');
  else report.warn(`devscope MCP not registered: ${addByHand()}`);
}

/** Reports whether the viewer is listening (for doctor). */
export async function reportViewer(report) {
  const up = await new Promise(resolve => {
    const s = net.connect(DEFAULT_PORT, HOST, () => {
      s.destroy();
      resolve(true);
    });
    s.on('error', () => resolve(false));
  });
  if (up) report.ok(`viewer running at ${viewerUrl()}`);
  else report.warn(`viewer not running (start it from Claude Code, or: ${serverCommandLine()})`);
}
