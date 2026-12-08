// MCP server (stdio): lets Claude drive the viewer.
//
// PRIVACY CONTRACT: every tool result is one of the constant strings in TEXT. Never data, counts,
// names, URLs, status codes or snippets. Claude can point the viewer at something; it never
// receives what is shown.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { VIEWER_URL } from './config.mjs';

const TEXT = Object.freeze({
  shown: 'Shown in local viewer.',
  none: 'No match. Nothing shown.',
  closed: `Viewer is not open. Open ${VIEWER_URL}`,
  elsewhere: 'Another DevScope process owns the viewer port, so this one cannot drive the viewer. Close the other one (another Claude Code session or a "devscope serve"), then reconnect the devscope MCP.',
  cleared: 'Viewer cleared.',
  error: 'Viewer error. Nothing shown.',
});
const NOTE = "Displays in the user's LOCAL viewer, returns no data.";
const reply = text => ({ content: [{ type: 'text', text }] });
const lc = v => String(v ?? '').toLowerCase().trim();
const isFailure = e => e.type === 'api' && (e.status === 0 || e.status >= 400);

/**
 * @param {ReturnType<import('./event-store.mjs').createEventStore>} store
 * @param {{ listening: boolean }} [status]  whether this process's viewer got the port
 */
export function createMcpServer(store, status = { listening: true }) {
  const mcp = new McpServer({ name: 'devscope', version: '0.2.0' });

  // Wraps a matcher so the result is always one of the constant strings.
  const viewerTool = fn => async args => {
    try {
      if (!status.listening) return reply(TEXT.elsewhere);
      if (store.clients.size === 0) return reply(TEXT.closed);
      const cmd = fn(args || {});
      if (!cmd) return reply(TEXT.none);
      store.broadcast({ type: 'cmd', ...cmd });
      return reply(TEXT.shown);
    } catch {
      return reply(TEXT.error);
    }
  };

  function findScreen(query) {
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

  mcp.registerTool(
    'show_screen_sequence',
    {
      description: `Show, in order, the API calls made during the latest visit of a screen (e.g. "Orders", or a web route like "/orders"). ${NOTE}`,
      inputSchema: { screen: z.string().describe('Screen/route name, e.g. "Orders" or "/orders"') },
    },
    viewerTool(({ screen }) => {
      const ev = findScreen(screen);
      return ev ? { action: 'screen', seq: ev.seq } : null;
    }),
  );

  mcp.registerTool(
    'show_api_call',
    {
      description: `Open the latest API call whose URL contains the given text in the detail pane. ${NOTE}`,
      inputSchema: { urlContains: z.string().describe('Substring of the URL, e.g. "/menu"') },
    },
    viewerTool(({ urlContains }) => {
      const q = lc(urlContains);
      if (!q) return null;
      const ev = store.latest(e => e.type === 'api' && lc(e.url).includes(q));
      return ev ? { action: 'call', seq: ev.seq } : null;
    }),
  );

  mcp.registerTool(
    'show_failures',
    { description: `Show only failed API calls (network error or HTTP status >= 400). ${NOTE}`, inputSchema: {} },
    viewerTool(() => (store.latest(isFailure) ? { action: 'failures' } : null)),
  );

  mcp.registerTool(
    'filter_viewer',
    {
      description: `Set the viewer's search box. All words must match; plain words search the URL, method, status, request headers and both bodies. Prefixes narrow a word: url: method: status: screen: header: body: req: res:. 2xx/4xx/5xx/failed filter by status. ${NOTE}`,
      inputSchema: { text: z.string().describe('Filter text') },
    },
    viewerTool(({ text }) => ({ action: 'filter', text: String(text ?? '') })),
  );

  mcp.registerTool(
    'clear_viewer',
    { description: `Clear all captured events from the viewer's memory. ${NOTE}`, inputSchema: {} },
    async () => {
      try {
        if (!status.listening) return reply(TEXT.elsewhere);
        store.clear();
        return reply(TEXT.cleared);
      } catch {
        return reply(TEXT.error);
      }
    },
  );

  return mcp;
}
