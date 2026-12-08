// MCP server (stdio): lets Claude drive the viewer.
//
// PRIVACY CONTRACT: every tool result is one of the constant strings in TEXT. Never data, counts,
// names, URLs, status codes or snippets. Claude can point the viewer at something; it never
// receives what is shown.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { VIEWER_URL } from './config.mjs';
import { runViewerCommand } from './viewer-commands.mjs';
import { relayViewerCommand } from './viewer-relay.mjs';

const TEXT = Object.freeze({
  shown: 'Shown in local viewer.',
  none: 'No match. Nothing shown.',
  closed: `Viewer is not open. Open ${VIEWER_URL}`,
  elsewhere: 'Another program owns the DevScope viewer port, so the viewer cannot be driven. Close it (or an older DevScope version), then reconnect the devscope MCP.',
  cleared: 'Viewer cleared.',
  error: 'Viewer error. Nothing shown.',
});
const NOTE = "Displays in the user's LOCAL viewer, returns no data.";
const reply = key => ({ content: [{ type: 'text', text: TEXT[key] || TEXT.error }] });

/**
 * @param {ReturnType<import('./event-store.mjs').createEventStore>} store
 * @param {{ listening: boolean }} [status]  whether this process's viewer got the port
 */
export function createMcpServer(store, status = { listening: true }) {
  const mcp = new McpServer({ name: 'devscope', version: '0.2.0' });

  // This process's viewer, or the one another DevScope process owns. Always a constant string.
  const tool = name => async args => {
    try {
      return reply(status.listening ? runViewerCommand(store, name, args || {}) : await relayViewerCommand(name, args || {}));
    } catch {
      return reply('error');
    }
  };

  mcp.registerTool(
    'show_screen_sequence',
    {
      description: `Show, in order, the API calls made during the latest visit of a screen (e.g. "Orders", or a web route like "/orders"). ${NOTE}`,
      inputSchema: { screen: z.string().describe('Screen/route name, e.g. "Orders" or "/orders"') },
    },
    tool('show_screen_sequence'),
  );

  mcp.registerTool(
    'show_api_call',
    {
      description: `Open the latest API call whose URL contains the given text in the detail pane. ${NOTE}`,
      inputSchema: { urlContains: z.string().describe('Substring of the URL, e.g. "/menu"') },
    },
    tool('show_api_call'),
  );

  mcp.registerTool('show_failures', { description: `Show only failed API calls (network error or HTTP status >= 400). ${NOTE}`, inputSchema: {} }, tool('show_failures'));

  mcp.registerTool(
    'filter_viewer',
    {
      description: `Set the viewer's search box. All words must match; plain words search the URL, method, status, request headers and both bodies. Prefixes narrow a word: url: method: status: screen: header: body: req: res:. 2xx/4xx/5xx/failed filter by status. ${NOTE}`,
      inputSchema: { text: z.string().describe('Filter text') },
    },
    tool('filter_viewer'),
  );

  mcp.registerTool('clear_viewer', { description: `Clear all captured events from the viewer's memory. ${NOTE}`, inputSchema: {} }, tool('clear_viewer'));

  return mcp;
}
