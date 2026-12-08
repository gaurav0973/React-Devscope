// Terminal output: colours, one-line statuses, and a report that counts problems.

// No colours when NO_COLOR is set (https://no-color.org) or the output is not a terminal.
const useColor = !process.env.NO_COLOR && !!process.stdout.isTTY;
const paint = code => s => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
export const color = { b: paint(1), g: paint(32), y: paint(33), r: paint(31), d: paint(2) };

export const say = (...a) => console.log(...a);
export const okLine = m => say('  ' + color.g('✓') + ' ' + m);
export const warnLine = m => say('  ' + color.y('!') + ' ' + m);
const badLine = m => say('  ' + color.r('✗') + ' ' + m);
export const heading = m => say(color.b(m));

/** Thrown for a problem the user must fix; the CLI prints it and exits with 1. */
export class CliError extends Error {}
export function fail(msg) {
  throw new CliError(msg);
}

/** Collects doctor results: ok / warn / bad, counting the bad ones. */
export function createReport() {
  let problems = 0;
  return {
    ok: okLine,
    warn: warnLine,
    bad(m) {
      problems++;
      badLine(m);
    },
    /** true -> ok, false -> bad, null -> skipped (nothing printed). */
    check(passed, okMsg, badMsg) {
      if (passed === true) okLine(okMsg);
      else if (passed === false) this.bad(badMsg);
    },
    get problems() {
      return problems;
    },
  };
}
