// A tiny JS / TS source scanner and editor: enough to find matching brackets (skipping
// strings, templates and comments) and to add lines in the right place, without a parser.

/** Index of the bracket that closes the one at openIdx, or -1. */
export function matchClose(src, openIdx) {
  const pairs = { '(': ')', '[': ']', '{': '}' };
  const stack = [pairs[src[openIdx]]];
  for (let i = openIdx + 1; i < src.length; i++) {
    const ch = src[i], nx = src[i + 1];
    if (ch === '/' && nx === '/') { i = src.indexOf('\n', i); if (i < 0) return -1; continue; }
    if (ch === '/' && nx === '*') { i = src.indexOf('*/', i + 2) + 1; if (i <= 0) return -1; continue; }
    if (ch === '"' || ch === "'") { i = skipString(src, i, ch); if (i < 0) return -1; continue; }
    if (ch === '`') { i = skipTemplate(src, i); if (i < 0) return -1; continue; }
    if (pairs[ch]) stack.push(pairs[ch]);
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (stack.pop() !== ch) return -1;
      if (!stack.length) return i;
    }
  }
  return -1;
}

function skipString(src, i, q) {
  for (i++; i < src.length; i++) {
    if (src[i] === '\\') i++;
    else if (src[i] === q) return i;
    else if (src[i] === '\n') return -1;
  }
  return -1;
}

function skipTemplate(src, i) {
  for (i++; i < src.length; i++) {
    if (src[i] === '\\') i++;
    else if (src[i] === '`') return i;
    else if (src[i] === '$' && src[i + 1] === '{') { i = matchClose(src, i + 1); if (i < 0) return -1; }
  }
  return -1;
}

/** End of the statement whose last bracket is at closeIdx (after a ';' if there is one). */
export function statementEnd(src, closeIdx) {
  let i = closeIdx + 1;
  while (i < src.length && /[ \t]/.test(src[i])) i++;
  if (src[i] === ';') return i + 1;
  return closeIdx + 1;
}

/** The file's line ending, so added lines match it (CRLF files stay CRLF). */
export const eolOf = src => (src.includes('\r\n') ? '\r\n' : '\n');

/** Index just after a #! line, then a leading block of comments, blank lines and 'use strict'. */
function afterHeader(src) {
  const bang = /^#![^\n]*\n/.exec(src);
  const from = bang ? bang[0].length : 0;
  const m = /^(?:\s*(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/|['"]use strict['"];?)\s*\n)*/.exec(src.slice(from));
  return from + (m ? m[0].length : 0);
}

const DIRECTIVE = /^\s*(['"])use (client|server|strict)\1;?[^\n]*\n/;

/** Puts line first in the file: after a #! line, the header comments and any 'use client'. */
export function prependLine(src, line) {
  const at = afterHeader(src);
  const dir = DIRECTIVE.exec(src.slice(at));
  const pos = at + (dir ? dir[0].length : 0);
  return src.slice(0, pos) + line + eolOf(src) + src.slice(pos);
}

/** The first line of code (skipping header comments and directives), to check what comes first. */
export function firstCodeLine(src) {
  return src.slice(afterHeader(src)).split('\n').find(l => l.trim() && !DIRECTIVE.test(l + '\n')) || '';
}

/** Adds an import after the last top-level import (or first, if there is none). */
export function addImport(src, line) {
  const re = /(^|\n)import[\s\S]*?from\s*['"][^'"]+['"];?[^\n]*|(^|\n)import\s*['"][^'"]+['"];?[^\n]*/g;
  let last = null;
  for (const m of src.matchAll(re)) last = m;
  const eol = eolOf(src);
  if (last) {
    let at = last.index + last[0].length;
    if (src[at - 1] === '\r') at--; // keep "\r\n" together
    return src.slice(0, at) + eol + line + src.slice(at);
  }
  const at = afterHeader(src);
  return src.slice(0, at) + line + eol + src.slice(at);
}

/**
 * Where a line can be added after the statement that ends at stmtEnd: the end of that physical
 * line, if nothing but a comment follows the statement on it; otherwise -1 (the rest of the line
 * is more code, such as "; export default api" or ", b = 2", which a new line must not cut).
 */
export function lineEndAfter(src, stmtEnd) {
  let eol = src.indexOf('\n', stmtEnd);
  if (eol < 0) eol = src.length;
  if (src[eol - 1] === '\r') eol--;
  const rest = src.slice(stmtEnd, eol).trim();
  return rest === '' || rest.startsWith('//') ? eol : -1;
}

/** Applies { from, to, text } edits, last first, so earlier offsets stay valid. */
export function applyEdits(src, edits) {
  let out = src;
  for (const e of [...edits].sort((a, b) => b.from - a.from)) out = out.slice(0, e.from) + e.text + out.slice(e.to);
  return out;
}
