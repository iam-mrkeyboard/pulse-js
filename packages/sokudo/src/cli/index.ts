/** The `sokudo` command. */
import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { holds, ownFilesIn } from '../bundler/out-dir';
import { createDefaultConfig, setDefaultRoot, type SokudoConfig } from '../bundler/types';
import { title } from '../terminal';
import { VERSION } from '../version';
import { UsageError, readArgs, type Options } from './args';

async function main() {
  const { command, options } = readArgs(Bun.argv.slice(2));
  if (options.version) return console.log(`Sokudo v${VERSION}`);
  if (options.help || command === 'help') return printHelp();

  const config = await loadConfig(options.config);
  if (options.port !== undefined) config.devServer.port = options.port;
  if (options.host !== undefined) config.devServer.host = options.host;
  if (options.debug !== undefined) config.debug = options.debug;
  if (options.minify !== undefined) config.build.minify = options.minify;
  await run(command, config, options);
}

async function run(command: string, config: SokudoConfig, { port, ...options }: Options): Promise<void> {
  // Each command loads only the code it needs. Only a port the user asked for has to be that one.
  const exactPort = port !== undefined;
  switch (command) {
    case 'dev': return (await import('./dev')).devCommand(config, exactPort);
    case 'build': return (await import('./build')).buildCommand(config);
    case 'preview': return (await import('./preview')).previewCommand(config, exactPort);
    case 'analyze': return (await import('./analyze')).analyzeCommand(config);
    case 'check': return (await import('./check')).checkCommand(config);
    case 'convert': return (await import('./convert')).convertCommand(config, options);
    case 'clean': return cleanCommand(config);
  }
}

async function loadConfig(configPath?: string): Promise<SokudoConfig> {
  const file = path.resolve(configPath ?? 'sokudo.config.ts');
  if (!fs.existsSync(file)) {
    if (configPath) throw new UsageError(`The config file ${configPath} does not exist`);
    console.log(pc.yellow('  ⚠ There is no sokudo.config.ts, so the defaults are used'));
    return createDefaultConfig();
  }
  if (configPath) setDefaultRoot(projectOf(file));
  // Errors in the file are shown. Using the defaults instead would build another site.
  const { default: config } = await import(file);
  if (!config || typeof config !== 'object') throw new UsageError(`${path.basename(file)} has no config: write export default createDefaultConfig({ … })`);
  return createDefaultConfig(config);
}

/** The project of a config file: in `configs/live.config.ts` it is not in the folder of the file. */
function projectOf(file: string): string {
  for (let folder = path.dirname(file); ; folder = path.dirname(folder)) {
    if (folder === process.cwd() || ['package.json', 'sokudo.config.ts'].some((name) => fs.existsSync(path.join(folder, name)))) return folder;
    if (folder === path.dirname(folder)) return path.dirname(file);
  }
}

function cleanCommand(config: SokudoConfig) {
  const outDir = path.resolve(config.root, config.outDir);
  const own = ownFilesIn(config) ?? (holds(outDir, path.resolve(config.root, config.publicDir)) ? 'publicDir' : undefined);
  if (own) throw new UsageError(`outDir is ${outDir}, which holds ${own}, so it was not deleted.`);
  for (const folder of [config.outDir, '.sokudo']) fs.rmSync(path.resolve(config.root, folder), { recursive: true, force: true });
  console.log(`  ${pc.green('✓')} Deleted ${config.outDir} and .sokudo`);
}

function printHelp() {
  const row = (name: string, text: string) => `  ${pc.cyan(name.padEnd(22))} ${text}`;
  console.log(`${title('A web framework that compiles components to HTML and small scripts')}
${pc.bold('USAGE:')}
  sokudo <command> [options]

${pc.bold('COMMANDS:')}
${row('dev', 'Start the development server, which reloads the page when you save')}
${row('build', 'Build the site')}
${row('preview', 'Serve the built site')}
${row('analyze', 'Show the sizes of the built site')}
${row('check', 'Find type errors, also in templates')}
${row('convert', 'Write components from before v0.21 in the new syntax')}
${row('clean', 'Delete the built site')}
${row('help', 'Show this help')}

${pc.bold('OPTIONS:')}
${row('-c, --config <file>', 'Config file (default: sokudo.config.ts), also of a project in another folder')}
${row('-p, --port <number>', 'Port for dev and preview (default: 3000, or the next free one)')}
${row('--host [address]', 'Open dev and preview to your network, or listen on one address')}
${row('-m, --minify', 'Minify the build (default)')}
${row('--no-minify', 'Do not minify the build')}
${row('--dry-run', 'With convert: only show what would change')}
${row('--force', 'With convert: also when git cannot bring the files back')}
${row('-d, --debug', 'Show stack traces, and what each component contains')}
${row('-h, --help', 'Show this help')}
${row('-v, --version', 'Show the version')}

${pc.bold('EXAMPLES:')}
  sokudo dev
  sokudo build --no-minify
  sokudo preview -p 8080

${pc.bold('DOCUMENTATION:')}
  ${pc.blue('https://github.com/iam-mrkeyboard/pulse-js#readme')}
`);
}

main().catch((error) => {
  const expected = error instanceof UsageError || ['EADDRINUSE', 'EACCES', 'EADDRNOTAVAIL'].includes(error.code);
  console.error(pc.red(expected ? error.message : `Fatal error: ${error.message}`));
  if (error.stack && !expected) console.error(pc.gray(error.stack));
  process.exit(1);
});
