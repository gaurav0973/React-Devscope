// CLI: parses the command line and runs one command. Problems the user must fix (CliError)
// print as one red line; anything else is a bug and shows its stack.
import { parseArgs } from './lib/args.mjs';
import { CliError, color } from './lib/output.mjs';
import doctor from './commands/doctor.mjs';
import help from './commands/help.mjs';
import init from './commands/init.mjs';
import installSkill from './commands/install-skill.mjs';
import uninstall from './commands/uninstall.mjs';
import update from './commands/update.mjs';

const COMMANDS = { init, doctor, update, uninstall, help, 'install-skill': installSkill };

export async function runCli(argv) {
  try {
    const { command, ctx } = parseArgs(argv);
    const fn = Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : null; // not "toString"…
    if (!fn) {
      help();
      console.error(color.r('✗ ') + `Unknown command: ${command}`);
      process.exitCode = 1;
      return;
    }
    await fn(ctx);
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    console.error(color.r('✗ ') + e.message);
    process.exitCode = 1;
  }
}
