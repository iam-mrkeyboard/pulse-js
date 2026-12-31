/** The files of components. Before v0.21 they ended in `.pulse`, which still works (docs/decisions/0021). */
import fs from 'node:fs';
import path from 'node:path';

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

/** Why `file` cannot be used: an old copy that stays behind would be changed, or shown, by mistake. A package can have both, for apps on an older version. */
export function twinProblem(file: string): string | undefined {
  const twin = isComponentFile(file) && !file.split(path.sep).includes('node_modules') && twinOf(file);
  return twin ? `${path.basename(file)} and ${path.basename(twin)} are in the same folder. Keep one of them` : undefined;
}
