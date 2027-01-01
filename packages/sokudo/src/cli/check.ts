/**
 * `sokudo check`: finds type errors with tsrs, the TypeScript checker in Rust. TypeScript itself asks
 * `src/check/mapper.ts` how to read a component, so `tsc --noEmit --runExternalCode` finds the same.
 */
import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { isComponentFile } from '../bundler/component-files';
import { splitSections } from '../bundler/compiler/sections';
import type { SokudoConfig } from '../bundler/types';
import { formatTime, title } from '../terminal';
import { UsageError } from './args';

const SETTING = '"contentMappers": [{ "package": "sokudo" }]';

/** The checker of the project, in its folder or one above it. */
function findChecker(from: string): string {
  for (let folder = from; ; folder = path.dirname(folder)) {
    const file = path.join(folder, 'node_modules/tsrs/bin/tsrs');
    if (fs.existsSync(file)) return file;
    if (folder === path.dirname(folder)) throw new UsageError('sokudo check needs tsrs, the TypeScript checker in Rust. Add it with: bun add -d tsrs');
  }
}

const count = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

export async function checkCommand(config: SokudoConfig): Promise<void> {
  const root = path.resolve(config.root), settings = path.join(root, 'tsconfig.json'), start = performance.now();
  const command = [process.execPath, findChecker(root), '-p', settings];
  if (!fs.existsSync(settings)) throw new UsageError(`sokudo check needs a tsconfig.json, with ${SETTING}`);
  // The program that reads components runs on Bun, which is not always in PATH.
  const env = { ...process.env, PATH: [path.dirname(process.execPath), process.env.PATH].join(path.delimiter) };

  // Which files it takes. TS18003: it finds none. Other problems with the settings are reported by the check itself.
  const shown = Bun.spawnSync([...command, '--showConfig'], { cwd: root, env }).stdout.toString();
  const files: string[] | undefined = shown.startsWith('{') ? JSON.parse(shown).files ?? [] : shown.startsWith('error TS18003') ? [] : undefined;
  const components = files?.filter(isComponentFile), sections = components?.map((file) => splitSections(fs.readFileSync(path.resolve(root, file), 'utf8')));
  if (components?.length === 0) throw new UsageError(`TypeScript finds no components. Add ${SETTING} to tsconfig.json, next to "compilerOptions", and check that "include" has their folder.`);

  console.log(title('check'));
  const exit = await Bun.spawn([...command, '--noEmit', '--runExternalCode'], { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit'] }).exited;
  const time = pc.dim(`(${formatTime(performance.now() - start)})`);
  if (exit) {
    console.log(`  ${pc.red('✗')} There are errors ${time}\n`);
    process.exitCode = 1;
    return;
  }
  // Markup without a script is not counted: there is next to nothing to check.
  const typed = sections!.filter(({ isTypeScript }) => isTypeScript).length, others = sections!.filter(({ isTypeScript, script }) => !isTypeScript && script.trim()).length;
  console.log(`  ${pc.green('✓')} No type errors in ${count(typed, 'component')} ${time}`);
  if (others) console.log(pc.dim(`    ${count(others, 'component has', 'components have')} no <script lang="ts">, and ${others === 1 ? 'is' : 'are'} not checked`));
  console.log();
}
