/** The command and options on the command line. A mistake gets one line that says what to do. */
import { parseArgs } from 'node:util';
import { createDefaultConfig } from '../bundler/types';

/** A mistake the user can correct. It is shown without a stack trace. */
export class UsageError extends Error {}

export const COMMANDS = ['dev', 'build', 'preview', 'analyze', 'check', 'convert', 'clean', 'help'];

const OPTIONS = {
  config: { type: 'string', short: 'c' },
  port: { type: 'string', short: 'p' },
  host: { type: 'string' },
  debug: { type: 'boolean', short: 'd' },
  minify: { type: 'boolean', short: 'm' },
  'no-minify': { type: 'boolean' },
  'dry-run': { type: 'boolean' },
  force: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const;

export interface Options {
  config?: string;
  port?: number;
  host?: string;
  debug?: boolean;
  minify?: boolean;
  dryRun?: boolean;
  force?: boolean;
  help?: boolean;
  version?: boolean;
}

export function readArgs(argv: string[]): { command: string; options: Options } {
  // `--host` alone means every address.
  const args = argv.map((arg, i) => (arg === '--host' && (argv[i + 1] ?? '-').startsWith('-') ? '--host=0.0.0.0' : arg));
  const { values, positionals, tokens } = parseArgs({ args, options: OPTIONS, strict: false, tokens: true, allowPositionals: true });

  for (const token of tokens) {
    if (token.kind !== 'option') continue;
    const { name, rawName, value } = token;
    if (!Object.hasOwn(OPTIONS, name)) throw new UsageError(`There is no option ${rawName}.${hint(name)}`);
    const takesValue = OPTIONS[name as keyof typeof OPTIONS].type === 'string';
    if (takesValue && (!value || (!token.inlineValue && value.startsWith('-')))) throw new UsageError(`${rawName} needs a value.`);
    if (!takesValue && value !== undefined) throw new UsageError(`${rawName} takes no value.`);
  }

  const [command = 'help', extra] = positionals;
  if (!COMMANDS.includes(command)) throw new UsageError(`There is no command ${command}.${meant(closest(command, COMMANDS))} The commands are ${COMMANDS.join(', ')}.`);
  if (extra !== undefined) throw new UsageError(`sokudo ${command} does not take "${extra}".`);

  for (const name of ['dry-run', 'force']) if (name in values && command !== 'convert') throw new UsageError(`--${name} is only for sokudo convert.`);

  const { port, 'no-minify': noMinify, 'dry-run': dryRun, ...options } = values as Record<string, any>;
  if (noMinify) options.minify = false;
  if (dryRun) options.dryRun = true;
  if (port !== undefined) {
    options.port = Number(port);
    if (!/^\d+$/.test(port) || options.port > 65535) throw new UsageError(`"${port}" is not a port. A port is a number from 0 to 65535.`);
  }
  return { command, options };
}

/** What someone who wrote an unknown option may be looking for. */
function hint(name: string): string {
  if (Object.hasOwn(createDefaultConfig(), name)) return ` Set ${name} in sokudo.config.ts.`;
  const option = closest(name, Object.keys(OPTIONS));
  return option ? meant(`--${option}`) : ' See sokudo help.';
}

const meant = (name?: string) => (name ? ` Did you mean ${name}?` : '');

/** The name that takes the fewest changes to get to, if they are at most half of it. */
function closest(name: string, names: string[]): string | undefined {
  const [best] = names.map((other) => ({ other, changes: distance(name.toLowerCase(), other) })).sort((a, b) => a.changes - b.changes);
  return best.changes <= Math.floor(best.other.length / 2) ? best.other : undefined;
}

/** Letters to add, remove or replace to turn `a` into `b`. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}
