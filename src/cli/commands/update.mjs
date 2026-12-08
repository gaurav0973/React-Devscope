// devscope update: refreshes DevScope's own client files in the app after the tool changed.
// The app's own files (devscopeConfig, boot) are left alone.
import fs from 'node:fs';
import path from 'node:path';
import { MANIFEST } from '../../shared/constants.mjs';
import { readManifest } from '../lib/manifest.mjs';
import { color, fail, okLine, say } from '../lib/output.mjs';
import { platformById } from '../platforms/index.mjs';

export default function update(ctx) {
  const m = readManifest(ctx) || fail(`No ${MANIFEST} here. Run "init" first.`);
  for (const f of platformById(m.platform).clientFiles(ctx, m)) {
    if (fs.existsSync(f.path) && fs.readFileSync(f.path, 'utf8') === f.body) okLine(`${ctx.rel(f.path)} already up to date`);
    else {
      if (!ctx.dry) {
        fs.mkdirSync(path.dirname(f.path), { recursive: true }); // the folder may have been deleted
        fs.writeFileSync(f.path, f.body);
      }
      okLine(`${ctx.rel(f.path)} updated`);
    }
  }
  say(color.d('  Reload the app; reconnect the devscope MCP (/mcp) for viewer changes.\n'));
}
