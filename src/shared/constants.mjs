// Values shared by the viewer server and the setup CLI. One place, so they never drift apart.

/** Port the viewer listens on (override with the DEVSCOPE_PORT environment variable). */
export const DEFAULT_PORT = 7788;

/** The viewer only ever listens on the loopback interface. */
export const HOST = '127.0.0.1';

/** URL people open in their browser. */
export const viewerUrl = (port = DEFAULT_PORT) => `http://localhost:${port}`;

/** Every line the CLI adds to an app ends with this mark (uninstall looks for it). */
export const MARK = '// devscope';

/** JSX lines the CLI adds carry this mark instead (a // comment is not valid inside JSX). */
export const JSX_MARK = '{/* devscope */}';

/** File in the app that records what the CLI changed, so uninstall can restore it exactly. */
export const MANIFEST = '.devscope.json';

/** String inside the web client: a production build that contains it ships DevScope. */
export const WEB_MARKER = 'devscope-web';

/** Name of the MCP server in Claude Code. */
export const MCP_NAME = 'devscope';
