/** `sokudo convert`: components from before v0.21 get plain state, `if={…}` and names that end in `.soku`. */
import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { isComponentFile } from '../bundler/component-files';
import { shownPath } from '../bundler/compiler/errors';
import type { SokudoConfig } from '../bundler/types';
import { planProject, type FileChange } from '../convert/project';
import { title } from '../terminal';
import { UsageError, type Options } from './args';

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function convertCommand(config: SokudoConfig, { dryRun, force }: Options) {
  const root = path.resolve(config.root), { changes, mentions } = planProject(config);
  const changed = changes.filter(({ from, to, before, after }) => from !== to || before !== after);
  if (!dryRun && !force) canBeUndone(root, changed);

  console.log(title('convert'));
  if (!dryRun) for (const { from, to, before, after } of changed) {
    if (from !== to) fs.renameSync(from, to);
    if (before !== after) fs.writeFileSync(to, after);
  }
  const components = changed.filter(({ from }) => isComponentFile(from)).length, others = changed.length - components;
  const what = [components && count(components, 'component'), others && count(others, 'other file')].filter(Boolean).join(' and ');
  if (!what) console.log(`  ${pc.green('✓')} There is nothing to convert`);
  else console.log(dryRun ? `  This would change ${what}` : `  ${pc.green('✓')} Changed ${what}`);

  const tell = (heading: string, lines: [file: string, line: number, text: string][]) => {
    if (lines.length) console.log(`\n  ${pc.yellow(heading)}\n${lines.map(([file, line, text]) => `  ${pc.cyan(`${shownPath(file)}:${line}`)} ${text}`).join('\n')}`);
  };
  /** Nothing was written, so a file still has its old name. */
  const nameOf = ({ from, to }: FileChange) => (dryRun ? from : to);
  tell('These still need signals. Change what it says, and run sokudo convert again:', changes.flatMap((change) => (change.kept ? [[nameOf(change), change.kept.line, change.kept.message]] : [])));
  tell('Look at these yourself:', changes.flatMap((change) => change.remarks.map(({ line, message }): [string, number, string] => [nameOf(change), line, message])));
  tell('These say .pulse:', mentions.map(({ change, line, text }) => [nameOf(change), line, pc.dim(text.length > 90 ? `${text.slice(0, 90)}…` : text)]));
  if (what) console.log(`\n  ${dryRun ? 'Run sokudo convert to write it.' : 'Next, run sokudo build, and look at the changes with git diff.'}`);
  console.log();
}

/** Many files change at once, so there has to be a way back. */
function canBeUndone(root: string, changed: FileChange[]) {
  if (!changed.length) return;
  const files = changed.map(({ from }) => path.relative(root, from)), again = 'sokudo convert --force';
  const git = Bun.spawnSync(['git', 'status', '--porcelain', '-z', '--', ...files], { cwd: root, stderr: 'ignore' });
  if (git.exitCode !== 0) throw new UsageError(`This would change ${count(files.length, 'file')}, and this folder is not in git, so there is no way back. Make a copy of it, and then run ${again}.`);
  const open = git.stdout.toString().split('\0').filter(Boolean).map((line) => line.slice(3));
  if (open.length) throw new UsageError(`${open.slice(0, 3).join(', ')}${open.length > 3 ? ` and ${open.length - 3} more` : ''} ${open.length === 1 ? 'has' : 'have'} changes that are not in git yet. Commit them first, or run ${again}.`);
}
