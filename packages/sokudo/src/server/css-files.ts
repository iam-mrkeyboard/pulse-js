/**
 * CSS files that code imports: `import '../styles.css'`. They are for the whole page, and go into
 * its stylesheet as they are, with what they `@import` in them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { bundleAsync } from 'lightningcss';
import { BROWSERS } from '../bundler/compiler/scope-css';

const isInPackage = (file: string) => file.includes(`${path.sep}node_modules${path.sep}`);
const changedAt = (file: string) => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
/** Not a path to a file next to the CSS: `/logo.png`, `https://…`, `data:…`, `#shape`. */
const isElsewhere = (url: string) => /^(?:[/#]|[a-z][a-z\d+.-]*:|$)/i.test(url);

export class CssFiles {
  /** Every file it has read, also with a mistake in it. */
  readonly sources = new Set<string>();
  private known = new Map<string, { css: string; sources: Map<string, number> }>();

  /** `asset` gives the URL of a font or an image that CSS uses. `warn` hears what is probably a mistake. */
  constructor(private root: string, private asset: (file: string) => string, private warn: (message: string) => void) {}

  /** The CSS of a file, for a page. Throws an error that names the file and line. */
  async read(file: string, recover = isInPackage(file)): Promise<string> {
    const known = this.known.get(file);
    if (known && [...known.sources].every(([source, time]) => changedAt(source) === time)) return known.css;
    const sources = new Map<string, number>();
    try {
      const { code, dependencies, warnings } = await bundleAsync({
        filename: file,
        targets: BROWSERS,
        analyzeDependencies: { preserveImports: true },
        // Nobody can correct a package. A rule in it that no browser knows is left out, with a warning.
        errorRecovery: recover,
        resolver: {
          read: (source) => {
            this.sources.add(source);
            sources.set(source, changedAt(source));
            return fs.readFileSync(source, 'utf8');
          },
          resolve: (name, from) => this.find(name, from),
        },
      });
      let css = code.toString().trim();
      for (const dependency of (dependencies || []) as { type: string; url: string; placeholder: string; loc: { filePath: string; start: { line: number } } }[]) {
        const url = dependency.type === 'url' ? this.urlOf(dependency.url, dependency.loc) : dependency.url;
        // The placeholder is the whole text between the quotes.
        css = css.replaceAll(`"${dependency.placeholder}"`, () => JSON.stringify(url));
      }
      for (const { message, loc } of warnings) this.warn(`${this.nameOf(loc.filename || file)}:${loc.line}: a CSS rule is left out: ${message}`);
      this.known.set(file, { css, sources });
      return css;
    } catch (error: any) {
      const at = error.fileName || file;
      if (!recover && isInPackage(at)) return this.read(file, true);
      throw new Error(`${this.nameOf(at)}:${error.loc ? `${error.loc.line}:${error.loc.column}:` : ''} the CSS is not valid: ${error.message}`);
    }
  }

  /** `@import './base.css'`, `@import 'base.css'` next to the file, or `@import 'a-package'`. */
  private find(name: string, from: string): string | { external: string } {
    if (/^(?:[a-z]+:)?\/\//i.test(name)) return { external: name };
    const file = path.resolve(path.dirname(from), name);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
    try {
      return Bun.resolveSync(name, path.dirname(from));
    } catch {
      throw new Error(`there is no ${name}`);
    }
  }

  private urlOf(url: string, { filePath, start }: { filePath: string; start: { line: number } }): string {
    if (isElsewhere(url)) return url;
    const [, name, rest] = /^([^?#]*)(.*)$/s.exec(url)!;
    let file = path.resolve(path.dirname(filePath), name!);
    try { file = fs.existsSync(file) ? file : path.resolve(path.dirname(filePath), decodeURIComponent(name!)); } catch { /* Not encoded. */ }
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return this.asset(file) + rest;
    this.warn(`${this.nameOf(filePath)}:${start.line}: there is no file ${name}`);
    return url;
  }

  private nameOf(file: string): string {
    const name = path.relative(this.root, file);
    return name.startsWith('..') ? file : name.split(path.sep).join('/');
  }
}

/** One stylesheet. A browser ignores an `@import` that has a rule before it, so those go first. */
export function joinCss(parts: string[]): string {
  const imports: string[] = [], rest: string[] = [];
  for (const part of parts) {
    const start = /^(?:(?:\s*@layer[^;{]+;)*\s*@import\s+(?:url\(\s*)?(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')[^;]*;)+/.exec(part)?.[0] ?? '';
    if (start) imports.push(start.trim());
    if (part.slice(start.length).trim()) rest.push(part.slice(start.length).trimStart());
  }
  return [...new Set(imports), ...new Set(rest)].map((css) => `${css}\n`).join('');
}
