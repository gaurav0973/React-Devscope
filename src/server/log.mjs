// stdout belongs to the MCP protocol: all logging goes to stderr, and never includes event
// contents (URLs, bodies, headers, names).
export const log = (...args) => console.error('[devscope]', ...args);
