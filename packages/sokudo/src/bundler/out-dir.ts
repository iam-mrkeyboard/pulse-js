import fs from 'node:fs';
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

/** What is wrong when there is no folder for the pages. */
export function noPages({ root, pages }: SokudoConfig): string | undefined {
  const folder = path.resolve(root, pages.dir);
  return fs.existsSync(folder) ? undefined : `There is no folder ${path.relative(root, folder) || folder}, where the pages belong. For another place, set pages.dir in sokudo.config.ts.`;
}

export const isPublicDir = ({ root, outDir, publicDir }: SokudoConfig) => path.resolve(root, outDir) === path.resolve(root, publicDir);

/** What a build writes about itself: every file it made, and which of those it copied from public/. */
export const OUTPUT_RECORD = '.sokudo-files.json';

/** The files that a build copied from public/, relative to outDir. */
export function copiedFiles(outDir: string): string[] {
  try {
    const { public: copied } = JSON.parse(fs.readFileSync(path.join(outDir, OUTPUT_RECORD), 'utf8'));
    return Array.isArray(copied) ? copied : [];
  } catch {
    return [];
  }
}
