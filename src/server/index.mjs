// Local-only DevScope: HTTP viewer on 127.0.0.1 + MCP server over stdio.
//
// PRIVACY CONTRACT
//  - MCP tool results are ONLY constant strings (see mcp-server.mjs). Never data, counts,
//    names, URLs, status codes or snippets.
//  - Events live in memory only (event-store.mjs). Nothing is written to disk. Restart wipes all.
//  - No outbound network calls. The viewer page loads nothing external (CSP enforced).
//  - stdout belongs to the MCP protocol. All logging goes to stderr (log.mjs) and never
//    includes event contents.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import os from 'node:os';
import { HOST, LAN_PORT, LAN_TOKEN, LAN_TOKEN_TOO_SHORT, PORT, VIEWER_URL } from './config.mjs';
import { createEventStore } from './event-store.mjs';
import { createHttpServer, createLanIngestServer } from './http-server.mjs';
import { log } from './log.mjs';
import { createMcpServer } from './mcp-server.mjs';

export async function startServer() {
  const store = createEventStore();
  const httpServer = createHttpServer(store);
  const status = { listening: false }; // false if another DevScope already has the port
  const mcp = createMcpServer(store, status);

  // Last resort: a stray rejection is logged (no event contents), not allowed to end the viewer.
  process.on('unhandledRejection', e => log('internal error:', (e && e.message) || e));

  function shutdown() {
    log('shutting down');
    for (const res of store.clients) {
      try {
        res.end();
      } catch {
        /* ignore */
      }
    }
    httpServer.close();
    process.exit(0);
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  // When the MCP client (Claude) goes away, stdin closes: exit so the port is freed.
  process.stdin.on('end', shutdown);
  process.stdin.on('close', shutdown);

  httpServer.listen(PORT, HOST, () => {
    status.listening = true;
    log(`viewer on http://${HOST}:${PORT} (open ${VIEWER_URL})`);
    // only the process that owns the viewer takes events from phones on the network
    if (LAN_TOKEN) startLanPort(store);
  });
  if (LAN_TOKEN_TOO_SHORT) log('DEVSCOPE_LAN_TOKEN is shorter than 16 characters: the network port stays off.');
  await mcp.connect(new StdioServerTransport());
}

/** Opt-in port on the network for physical phones: events in only, with the token. */
function startLanPort(store) {
  const lan = createLanIngestServer(store, LAN_TOKEN);
  lan.listen(LAN_PORT, '0.0.0.0', () => {
    const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
    log(`network port ${LAN_PORT} takes events from phones (token required; nothing can be read through it): ${ips.map(ip => `http://${ip}:${LAN_PORT}`).join(', ') || 'no network address found'}`);
  });
}
