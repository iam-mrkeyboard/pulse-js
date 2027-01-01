/**
 * Every component of a project with the syntax and the file names of v0.21 (docs/decisions/0020 and 0021).
 * This only works out what has to change. `sokudo convert` writes it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { COMPONENT_FILES, isComponentFile, twinOf, withoutEnding } from '../bundler/component-files';
import type { SokudoConfig } from '../bundler/types';
import { ComponentCompiler } from '../server/component-compiler';
import { resolveFile } from '../server/packages';
import { convertComponent, type Remark } from './component';

export interface FileChange {
  /** Absolute paths. They differ when the file gets a new name. */
  from: string;
  to: string;
  before: string;
  after: string;
  remarks: Remark[];
  /** Why its script still has signals, or why nothing in the file changed. */
  kept?: Remark;
}

export interface Plan {
  changes: FileChange[];
  /** Places that still name `.pulse`, such as a pattern in a config file, or the text of a page. */
  mentions: { change: FileChange; line: number; text: string }[];
}

const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx)$/, TEXT = /\.(?:json|jsonc|ya?ml|toml|md|mdx|html?|css|scss|txt)$|^\.[\w.-]+$/;
const SKIPPED = new Set(['node_modules', '.git', '.sokudo']);
/** A file name in quotes that ends in `.pulse`. */
const NAME = /(['"`])((?:(?!\1)[^\\\n])+\.pulse)\1/g;
/** `*.pulse`, `about.pulse`, and the types of `.pulse` files. A folder `.pulse` is something else. */
const OLD_NAME = /[\w*})\]]\.pulse\b|\bsokudo\/pulse\b/;

export function planProject(config: SokudoConfig): Plan {
  const root = path.resolve(config.root), files = filesIn(root, path.resolve(root, config.outDir)), plan: Plan = { changes: [], mentions: [] };
  /** The new names of files. */
  const moves = new Map<string, string>();
  for (const file of files) if (file.endsWith('.pulse') && !twinOf(file)) moves.set(file, `${withoutEnding(file)}.soku`);

  const compiler = new ComponentCompiler(config);
  for (const file of files) {
    const isComponent = isComponentFile(file), name = path.basename(file);
    if (!isComponent && !SCRIPT.test(name) && !TEXT.test(name)) continue;
    const before = fs.readFileSync(file, 'utf8'), change: FileChange = { from: file, to: moves.get(file) ?? file, before, after: before, remarks: [] };
    if (isComponent) {
      Object.assign(change, converted(compiler, file, before));
      if (file.endsWith('.pulse') && !moves.has(file)) change.kept = { message: `${path.basename(twinOf(file)!)} is in the same folder, so this file keeps its name. Delete one of them`, line: 1 };
    }
    const isCode = isComponent || SCRIPT.test(name), fileOf = (target: string) => resolveFile(target, path.dirname(file), root);
    if (isCode) change.after = change.after.replace(NAME, (text, quote, target) => (moves.has(fileOf(target) ?? '') ? `${quote}${target.replace(COMPONENT_FILES, '.soku')}${quote}` : text));
    if (/^tsconfig.*\.json$/.test(name)) change.after = before.replace(/(["'])sokudo\/pulse\1/g, '$1sokudo/soku$1');
    if (change.after !== before || change.to !== file || change.kept || change.remarks.length) plan.changes.push(change);
    // A name that still has its file is right, such as that of a component in a package.
    const unclear = isCode ? change.after.replace(NAME, (text, _quote, target) => (fileOf(target) ? '' : text)) : change.after, lines = change.after.split('\n');
    unclear.split('\n').forEach((text, i) => { if (OLD_NAME.test(text)) plan.mentions.push({ change, line: i + 1, text: lines[i]!.trim() }); });
  }
  return plan;
}

/** A component that is the same for a visitor, or the file as it was. */
function converted(compiler: ComponentCompiler, file: string, before: string): Partial<FileChange> {
  try {
    const { code, remarks, kept } = convertComponent(before, (after) => compiler.namesThatFollow(file, after));
    return { after: code, remarks, kept };
  } catch (error: any) {
    return { kept: { message: `this file cannot be read: ${String(error.message).replace(/^Sokudo Error: /, '')}`, line: 1 } };
  }
}

/** The files of the project, without what git ignores. */
function filesIn(root: string, outDir: string): string[] {
  const git = Bun.spawnSync(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, stderr: 'ignore' });
  const names = git.exitCode === 0 ? [...new Set(git.stdout.toString().split('\0').filter(Boolean))] : [...new Bun.Glob('**/*').scanSync({ cwd: root, dot: true })];
  return names.filter((name) => !name.split(/[\\/]/).some((part) => SKIPPED.has(part))).map((name) => path.join(root, name))
    .filter((file) => !file.startsWith(outDir + path.sep) && fs.statSync(file, { throwIfNoEntry: false })?.isFile()).sort();
}
