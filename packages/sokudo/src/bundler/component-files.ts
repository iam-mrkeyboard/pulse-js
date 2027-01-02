/** The files of components. Before v0.21 they ended in `.pulse`, which still works (docs/decisions/0021). */
import fs from 'node:fs';
import path from 'node:path';
import type { SokudoConfig } from './types';

const ENDINGS = ['.soku', '.pulse'];

/** For Bun, which takes a pattern and not a function. */
export const COMPONENT_FILES = /\.(?:soku|pulse)$/;

export const isComponentFile = (file: string) => COMPONENT_FILES.test(file);

export const withoutEnding = (file: string) => file.replace(COMPONENT_FILES, '');

const isFile = (file: string) => fs.statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;

/** The component at a path without its ending. */
export const findComponent = (base: string) => ENDINGS.map((ending) => base + ending).find(isFile);

/** The file next to `file` that has the same name and the other ending. */
export const twinOf = (file: string) => ENDINGS.map((ending) => withoutEnding(file) + ending).find((other) => other !== file && isFile(other));

const inPackage = (file: string) => file.split(path.sep).includes('node_modules');

/** Whether a folder is a package with a name, and not only a package.json with settings. */
const isPackage = (folder: string) => {
  try { return !!JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')).name; } catch { return false; }
};

/** A package of a workspace: its link in `node_modules` leads to a folder outside of that, which can be in the project. */
function inLinkedPackage(file: string, root: string): boolean {
  for (let folder = path.dirname(file); !`${root}${path.sep}`.startsWith(folder + path.sep) && folder !== path.dirname(folder); folder = path.dirname(folder)) if (isPackage(folder)) return true;
  return false;
}

/** Why `file` cannot be used: an old copy that stays behind would be changed, or shown, by mistake. A package can have both, for apps on an older version. */
export function twinProblem(file: string, root: string): string | undefined {
  const twin = isComponentFile(file) && !inPackage(file) && twinOf(file);
  return twin && !inLinkedPackage(path.resolve(file), path.resolve(root)) ? `${path.basename(file)} and ${path.basename(twin)} are in the same folder. Keep one of them` : undefined;
}

/** A warning about the files that still end in `.pulse`: those of the project, and what it uses from elsewhere. Those in a package are for its authors to change. */
export async function oldNames({ root, srcDir, pages }: SokudoConfig, used: Iterable<string> = []): Promise<{ file: string; message: string } | undefined> {
  const found = new Set(used);
  for (const folder of [srcDir, pages.dir].map((dir) => path.resolve(root, dir))) {
    if (fs.existsSync(folder)) for await (const file of new Bun.Glob('**/*.pulse').scan({ cwd: folder, absolute: true })) found.add(file);
  }
  const [first, ...others] = [...found].filter((file) => file.endsWith('.pulse') && !inPackage(file)).sort();
  if (!first) return;
  return {
    file: path.relative(root, first),
    message: `this name ${others.length ? `and ${others.length} more end` : 'ends'} in .pulse, which stops working in the release after v0.21. Change it to .soku with: bunx sokudo convert`,
  };
}
