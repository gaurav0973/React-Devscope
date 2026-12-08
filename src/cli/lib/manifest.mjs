// .devscope.json: what init added and changed, so update and uninstall know exactly what is theirs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { JSX_MARK, MANIFEST, MARK } from '../../shared/constants.mjs';
import { matchClose } from './js-source.mjs';
import { color, fail, okLine, say, warnLine } from './output.mjs';

/**
 * @typedef {object} Plan  what init will do
 * @property {string} dest                folder for DevScope's files
 * @property {{path: string, body: string}[]} files    files to add
 * @property {{file: string, before: string, after: string, changed: string[]}[]} patches  edits
 * @property {string[]} manual            things the user should know or do
 * @property {object} meta                stored in the manifest (platform, language, entry…)
 */

export function readManifest(ctx) {
  const p = path.join(ctx.appDir, MANIFEST);
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    return fail(`Could not read ${MANIFEST}: ${e.message}`);
  }
}

// Paths in the manifest use "/" on every OS, so a teammate on macOS can uninstall what was set
// up on Windows (path.join accepts "/" everywhere).
const posix = p => p.split(path.sep).join('/');
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
// git with core.autocrlf rewrites files with CRLF on checkout / stash / branch switch: that is
// not a change to the code, so line endings are ignored when comparing with what init wrote
const lf = text => text.replace(/\r\n/g, '\n');
const sameCode = (a, b) => a === b || lf(a) === lf(b);
const unchangedHash = (text, h) => hash(text) === h || hash(lf(text)) === h;
/** text with the line endings of like (CRLF if like has them) */
const withEolOf = (text, like) => (like.includes('\r\n') && !text.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text);

/** The file that imports DevScope first (newer manifests record it; older: the first patch). */
export function manifestEntry(m) {
  return m.entry || (m.patches[0] && m.patches[0].file) || null;
}

/** Writes the plan's files and edits, and records them. */
export function applyPlan(ctx, plan) {
  const createdDirs = [];
  for (let d = plan.dest; d !== ctx.appDir && !fs.existsSync(d); d = path.dirname(d)) createdDirs.push(posix(ctx.rel(d)));
  // Files created outside DevScope's folder (Next.js instrumentation-client) are the app's too:
  // remember their content, so uninstall deletes them only if nobody added code since.
  const inDest = p => !path.relative(plan.dest, p).startsWith('..');
  const created = Object.fromEntries(plan.files.filter(f => !inDest(f.path)).map(f => [posix(ctx.rel(f.path)), hash(f.body)]));
  fs.mkdirSync(plan.dest, { recursive: true });
  for (const f of plan.files) {
    fs.mkdirSync(path.dirname(f.path), { recursive: true });
    fs.writeFileSync(f.path, f.body);
  }
  for (const p of plan.patches) fs.writeFileSync(p.file, p.after);
  const manifest = {
    version: 2,
    at: new Date().toISOString(),
    ...plan.meta,
    ...(plan.meta.entry ? { entry: posix(plan.meta.entry) } : {}),
    dest: posix(ctx.rel(plan.dest)),
    createdDirs,
    created,
    files: plan.files.map(f => posix(ctx.rel(f.path))),
    patches: plan.patches.map(p => ({ file: posix(ctx.rel(p.file)), before: p.before, after: p.after })),
  };
  fs.writeFileSync(path.join(ctx.appDir, MANIFEST), JSON.stringify(manifest, null, 2) + '\n');
  say(color.g(`\nDone: DevScope is set up (recorded in ${MANIFEST}).`));
}

// Wrappers init puts around app code: wrapper('label', <app's handler>). Uninstall unwraps them
// in files edited since, with the bracket matcher (the handler can contain any brackets).
const WRAPPERS = ['inspectPushHandler', 'inspectWebViewMessage'];

function unwrap(src) {
  for (const name of WRAPPERS) {
    for (let at = src.indexOf(name + '('); at >= 0; at = src.indexOf(name + '(', at + 1)) {
      const open = at + name.length;
      const close = matchClose(src, open);
      if (close < 0) continue;
      const m = /^\s*'[^']*'\s*,/.exec(src.slice(open + 1, close)); // the label argument
      if (!m) continue;
      src = src.slice(0, at) + src.slice(open + 1 + m[0].length, close).trim() + src.slice(close + 1);
    }
  }
  return src;
}

/** Removes DevScope's lines (every added line is a whole line carrying the mark) and wrappers. */
function withoutDevScope(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  return unwrap(text.split(eol).filter(l => !l.includes(MARK) && !l.includes(JSX_MARK)).join(eol));
}

/** Puts every edited file back (exactly, if untouched since; else only DevScope's lines removed). */
export function restorePatches(ctx, m) {
  let changedSince = 0;
  for (const p of m.patches) {
    const f = path.join(ctx.appDir, p.file);
    const now = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
    if (now !== null && sameCode(now, p.after)) {
      if (!ctx.dry) fs.writeFileSync(f, now === p.after ? p.before : withEolOf(p.before, now));
      okLine(`restored ${p.file}`);
    } else if (now !== null) {
      if (!ctx.dry) fs.writeFileSync(f, withoutDevScope(now));
      warnLine(`${p.file} changed since setup: removed only the DevScope lines (please review the diff)`);
      changedSince++;
    } else {
      warnLine(`${p.file} no longer exists: nothing to restore there`);
    }
  }
  return changedSince;
}

/** Deletes the files init added, the folders it created (if empty), and the manifest. */
export function removeAdded(ctx, m) {
  const created = m.created || {};
  for (const f of m.files) {
    const p = path.join(ctx.appDir, f);
    if (!fs.existsSync(p)) continue;
    const now = fs.readFileSync(p, 'utf8');
    if (created[f] && !unchangedHash(now, created[f])) {
      // a file DevScope created, where the app has added its own code since: keep that code
      const rest = withoutDevScope(now);
      if (!ctx.dry) rest.trim() ? fs.writeFileSync(p, rest) : fs.unlinkSync(p);
      warnLine(`${f} changed since setup: removed only the DevScope lines (please review it)`);
      continue;
    }
    if (!ctx.dry) fs.unlinkSync(p);
    okLine(`removed ${f}`);
  }
  for (const dir of m.createdDirs || [m.dest]) {
    const d = path.join(ctx.appDir, dir);
    if (!ctx.dry && fs.existsSync(d) && !fs.readdirSync(d).length) fs.rmdirSync(d);
  }
  if (!ctx.dry) fs.unlinkSync(path.join(ctx.appDir, MANIFEST));
}
