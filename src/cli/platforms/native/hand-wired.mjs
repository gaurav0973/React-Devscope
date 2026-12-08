// React Native set up by hand (no .devscope.json): the entry file starts DevScope itself.
// Checks that every DevScope file it loads is really there: a missing one breaks the dev build.
import path from 'node:path';
import { MANIFEST } from '../../../shared/constants.mjs';
import { isFile, readText } from '../../lib/project.mjs';

// './src/devtools/devscope', '../DevTools/DevScope/devscopeConfig'… in require() or import
const DEVSCOPE_SPEC = /(?:require\(\s*|from\s*|import\s*)['"](\.{1,2}\/[^'"]*devscope[^'"]*)['"]/gi;
const RESOLVE = ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js', '/index.jsx'];

/** Reports a hand-wired setup and any DevScope file it is missing. @returns {boolean} hand-wired? */
export function checkHandWired(ctx, entry, report) {
  const src = readText(entry);
  if (!/installDevScope/.test(src)) return false;
  report.ok(`wired by hand (no ${MANIFEST}): installDevScope found in ${ctx.rel(entry)}`);
  const specs = new Set([...src.matchAll(DEVSCOPE_SPEC)].map(m => m[1]));
  for (const spec of specs) {
    const base = path.resolve(path.dirname(entry), spec);
    if (!RESOLVE.some(ext => isFile(base + ext))) {
      report.bad(`${ctx.rel(entry)} loads ${spec}, which does not exist (the dev build will fail). Put the DevScope files back there, or remove the hand-wired lines and run "devscope init"`);
    }
  }
  return true;
}
