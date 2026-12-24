import path from 'node:path';
import type { SokudoConfig } from './types';

/** Whether `folder` is `target`, or has it somewhere inside. */
export function holds(folder: string, target: string): boolean {
  const relative = path.relative(folder, target);
  // Absolute: on another drive.
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/** What of the project is in outDir, where a build would mix with it and `clean` would delete it. */
export function ownFilesIn({ root, outDir, srcDir, pages }: SokudoConfig): string | undefined {
  const out = path.resolve(root, outDir);
  return [[root, 'the whole project'], [srcDir, 'srcDir'], [pages.dir, 'the pages']].find(([folder]) => holds(out, path.resolve(root, folder)))?.[1];
}

export const isPublicDir = ({ root, outDir, publicDir }: SokudoConfig) => path.resolve(root, outDir) === path.resolve(root, publicDir);
