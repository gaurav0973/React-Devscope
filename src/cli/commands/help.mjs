// devscope help
import { color, say } from '../lib/output.mjs';
import { PACKAGE } from '../paths.mjs';

export default function help() {
  const b = color.b;
  say(`${b('DevScope')} ${PACKAGE.version}: see every API call your React or React Native app makes (dev builds only)

  ${b('devscope init')} [app] [--dry-run] [--no-mcp] [--entry=<file>]
        add DevScope to the app. Shows every edit first; --dry-run writes nothing.
        --entry: the file the app starts from, if it is not found by itself
  ${b('devscope doctor')} [app] [--bundle]
        check the setup; --bundle makes a release / production build and checks it is clean
  ${b('devscope update')} [app]       refresh DevScope's client files after upgrading the tool
  ${b('devscope uninstall')} [app]    remove DevScope and restore every edited file
  ${b('devscope serve')}              start the viewer (http://localhost:7788) and the MCP server for Claude
  ${b('devscope install-skill')}      add the Claude Code skill ("set up DevScope in this app")

  app defaults to the current folder.
  Supports React Native, and React web with Vite, Create React App, Next.js or webpack.`);
}
