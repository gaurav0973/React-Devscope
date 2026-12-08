// What Claude's tools do to the viewer, run by the process that owns the viewer: from its own MCP
// server, or (POST /cmd) for a second DevScope process whose MCP server has no viewer of its own.
//
// PRIVACY CONTRACT: the result is only ever one of the keys in RESULTS. Never data, counts,
// names, URLs, status codes or snippets.

/** Every possible result. mcp-server.mjs turns each into its constant text. */
export const RESULTS = Object.freeze(['shown', 'none', 'closed', 'cleared', 'error']);

const lc = v => String(v ?? '').toLowerCase().trim();
const isFailure = e => e.type === 'api' && (e.status === 0 || e.status >= 400);

function findScreen(store, query) {
  const q = lc(query);
  if (!q) return null;
  const screens = e => e.type === 'screen';
  const stripped = q.replace(/\s*screen$/, '');
  return (
    store.latest(e => screens(e) && lc(e.name) === q) ||
    store.latest(e => screens(e) && lc(e.name) === stripped) ||
    store.latest(e => screens(e) && lc(e.name).includes(stripped || q))
  );
}

// tool -> the viewer command for its arguments, or null (no match)
const MATCHERS = {
  show_screen_sequence: (store, { screen }) => {
    const ev = findScreen(store, screen);
    return ev ? { action: 'screen', seq: ev.seq } : null;
  },
  show_api_call: (store, { urlContains }) => {
    const q = lc(urlContains);
    if (!q) return null;
    const ev = store.latest(e => e.type === 'api' && lc(e.url).includes(q));
    return ev ? { action: 'call', seq: ev.seq } : null;
  },
  show_failures: store => (store.latest(isFailure) ? { action: 'failures' } : null),
  filter_viewer: (_store, { text }) => ({ action: 'filter', text: String(text ?? '').slice(0, 500) }),
};

export const TOOLS = Object.freeze([...Object.keys(MATCHERS), 'clear_viewer']);

/**
 * Runs one tool against the viewer.
 * @param {ReturnType<import('./event-store.mjs').createEventStore>} store
 * @returns {'shown'|'none'|'closed'|'cleared'|'error'}
 */
export function runViewerCommand(store, tool, args) {
  try {
    if (tool === 'clear_viewer') {
      store.clear();
      return 'cleared';
    }
    const match = Object.hasOwn(MATCHERS, tool) ? MATCHERS[tool] : null;
    if (!match) return 'error';
    if (store.clients.size === 0) return 'closed';
    const cmd = match(store, args && typeof args === 'object' ? args : {});
    if (!cmd) return 'none';
    store.broadcast({ type: 'cmd', ...cmd });
    return 'shown';
  } catch {
    return 'error';
  }
}
