#!/usr/bin/env node
// devscope: the package's only executable.
//   devscope serve        viewer on http://localhost:7788 + MCP server on stdio (for Claude Code)
//   devscope <command>    setup CLI: init, doctor, update, uninstall, install-skill, help
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`DevScope needs Node.js 22.13 or newer (this is ${process.versions.node}).`);
  process.exit(1);
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'serve' || command === 'mcp') {
  const { startServer } = await import('../src/server/index.mjs');
  await startServer();
} else {
  const { runCli } = await import('../src/cli/index.mjs');
  await runCli(command === undefined ? [] : [command, ...rest]);
}
