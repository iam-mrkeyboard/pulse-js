/** Files that are sent as they are: `public/` in development, the build output in `sokudo preview`. */
import fs from 'node:fs';
import path from 'node:path';

/** Names that start with a dot stay private (.env, .DS_Store). `.well-known` is there to be read. */
export const isHidden = (name: string) => name.startsWith('.') && name !== '.well-known';

export const isFile = (file: string) => {
  try { return fs.statSync(file).isFile(); } catch { return false; }
};

/** The file in `dir` that a URL path names, or its index.html. Never one outside `dir`. */
export function fileFor(dir: string, pathname: string): string | undefined {
  let names: string[];
  try { names = decodeURIComponent(pathname).split(/[\\/]/).filter(Boolean); } catch { return; } // malformed URL
  if (names.some((name) => isHidden(name) || name.includes('\0'))) return; // `..` too
  const file = path.join(dir, ...names);
  return [file, path.join(file, 'index.html')].find(isFile);
}

/** Every file in `dir`, relative to it, with `/` between names. */
export function publicFiles(dir: string, inside = ''): string[] {
  let names: string[];
  try { names = fs.readdirSync(path.join(dir, inside)).sort(); } catch { return []; }
  return names.filter((name) => !isHidden(name)).flatMap((name) => {
    const file = inside + name;
    return isFile(path.join(dir, file)) ? [file] : publicFiles(dir, `${file}/`);
  });
}
