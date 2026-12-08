// A second DevScope process (another Claude Code session) cannot open the viewer port. Its MCP
// tools are passed on to the process that owns the port (POST /cmd), which runs them against its
// viewer and answers with one of the constant result keys: still no data crosses over.
import { PORT } from './config.mjs';
import { RESULTS } from './viewer-commands.mjs';

/** @returns {Promise<string>} a key of RESULTS, or 'elsewhere' if the owner is not a DevScope that can take it */
export async function relayViewerCommand(tool, args) {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/cmd`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-viewer': '1' },
      body: JSON.stringify({ tool, args }),
      signal: AbortSignal.timeout(3000),
    });
    if (res.status !== 200 || res.headers.get('x-devscope') !== '1') return 'elsewhere';
    const { result } = await res.json();
    return RESULTS.includes(result) ? result : 'elsewhere';
  } catch {
    return 'elsewhere';
  }
}
