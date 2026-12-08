// React Native: the marked edits init makes in the app's own code.
//   - one attach line after each axios.create() and navigation ref
//   - background push handlers and WebView onMessage handlers wrapped
import fs from 'node:fs';
import path from 'node:path';
import { MARK } from '../../../shared/constants.mjs';
import { addImport, applyEdits, eolOf, lineEndAfter, matchClose, statementEnd } from '../../lib/js-source.mjs';
import { color } from '../../lib/output.mjs';
import { relImport, sourceFiles } from '../../lib/project.mjs';

const ASSIGN = name => String.raw`(^|\n)([ \t]*)(?:export\s+)?(?:const|let|var)\s+(` + name + String.raw`)\s*(?::[^=\n]+)?=\s*`;
const GENERIC = String.raw`\s*(?:<[^>()]*>)?\(`;

// "const x = <call>(" -> one attach line after the statement
const ATTACH = [
  { re: new RegExp(ASSIGN('[A-Za-z_$][\\w$]*') + String.raw`axios\s*\.\s*create` + GENERIC, 'g'), fn: 'attachAxios', what: 'axios instance' },
  { re: new RegExp(ASSIGN('[A-Za-z_$][\\w$]*') + 'createNavigationContainerRef' + GENERIC, 'g'), fn: 'attachNavigation', what: 'navigation ref' },
  // inside a component: the hook returns the same ref every render; attaching is once-only
  { re: new RegExp(ASSIGN('[A-Za-z_$][\\w$]*') + 'useNavigationContainerRef' + GENERIC, 'g'), fn: 'attachNavigation', what: 'navigation ref' },
];

/** Names of refs given to <NavigationContainer ref={...}> anywhere in the app. */
export function navigationRefs(ctx) {
  const names = [];
  for (const f of sourceFiles(ctx)) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/<NavigationContainer\b/g)) {
      let close = m.index;
      do { close = src.indexOf('>', close + 1); } while (close > 0 && src[close - 1] === '='); // skip "=>" in props
      const tag = src.slice(m.index, close > 0 ? close + 1 : m.index + 2000);
      const r = /\bref=\{\s*([A-Za-z_$][\w$]*)\s*\}/.exec(tag);
      if (r && !names.includes(r[1])) names.push(r[1]);
    }
  }
  return names;
}

const isWired = src => src.includes(MARK) || /installDevScope|attachNavigation\(|DevTools\/DevScope|inspectPushHandler\(/.test(src);

/**
 * The edits for one source file, or null if it needs none.
 * @returns {{ file, before, after, changed: string[] } | null}
 */
export function planFileEdits(ctx, file, src, dest, navRefs, manual) {
  if (isWired(src)) return null;
  const devscope = relImport(file, path.join(dest, 'devscope'));
  const inspect = relImport(file, path.join(dest, 'inspect'));
  const edits = [];
  const eol = eolOf(src);
  const byHand = (what, name, fn) => manual.push(`${ctx.rel(file)}: could not add the line for the ${what} "${name}"; attach it by hand: if (__DEV__) require('${devscope}').${fn}(${name});`);
  // The attach line goes on its own line after the statement, never in the middle of a line.
  const attachLine = (m, fn, close, what) => {
    const at = lineEndAfter(src, statementEnd(src, close));
    if (at < 0) return byHand(what, m[3], fn);
    edits.push({ from: at, to: at, text: `${eol}${m[2]}if (__DEV__) require('${devscope}').${fn}(${m[3]}); ${MARK}`, label: `${what} ${color.b(m[3])}` });
  };

  for (const a of ATTACH) {
    for (const m of src.matchAll(a.re)) {
      const close = matchClose(src, m.index + m[0].length - 1);
      if (close < 0) { byHand(a.what, m[3], a.fn); continue; }
      attachLine(m, a.fn, close, a.what);
    }
  }
  // refs passed to <NavigationContainer ref={X}> and created with createRef() / useRef()
  for (const name of navRefs) {
    const re = new RegExp(ASSIGN(name) + String.raw`(?:React\s*\.\s*)?(?:createRef|useRef)` + GENERIC, 'g');
    for (const m of src.matchAll(re)) {
      const close = matchClose(src, m.index + m[0].length - 1);
      if (close >= 0) attachLine(m, 'attachNavigation', close, 'navigation ref');
    }
  }

  // wrap the argument of a call / JSX prop
  const wrap = (re, make, label, needs) => {
    for (const m of src.matchAll(re)) {
      const open = m.index + m[0].length - 1;
      const close = matchClose(src, open);
      if (close < 0 || close === open + 1) continue;
      edits.push({ from: open + 1, to: close, text: make(src.slice(open + 1, close).trim()), label, needs });
    }
  };
  wrap(/\.setBackgroundMessageHandler\s*\(/g, a => `inspectPushHandler('firebase', ${a})`, 'Firebase background handler', 'inspectPushHandler');
  wrap(/\bnotifee\s*\.\s*onBackgroundEvent\s*\(/g, a => `inspectPushHandler('notifee', ${a})`, 'Notifee background handler', 'inspectPushHandler');
  if (/react-native-webview/.test(src)) {
    const screen = path.basename(file).replace(/\.\w+$/, '');
    wrap(/\bonMessage=\{/g, a => `inspectWebViewMessage('${screen}', ${a})`, 'WebView onMessage', 'inspectWebViewMessage');
  }
  if (!edits.length) return null;

  let after = applyEdits(src, edits);
  const needs = [...new Set(edits.map(e => e.needs).filter(Boolean))];
  if (needs.length) after = addImport(after, `import { ${needs.join(', ')} } from '${inspect}'; ${MARK}`);
  return { file, before: src, after, changed: [...edits].sort((a, b) => b.from - a.from).map(e => e.label) };
}
