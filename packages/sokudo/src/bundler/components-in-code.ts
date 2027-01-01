/**
 * The components that a page gets through a file of code, such as an index.ts with
 * `export { default as Counter } from './Counter.soku'`. The page needs a script when one of them does.
 *
 * Names are followed, so a page that takes only `Footer` from that file does not get the script of `Counter`.
 * Where that is not possible, as in `export const all = { Counter }`, everything that the code of that file uses counts:
 * a page with JavaScript that it does not need works, and one without JavaScript that it needs does not.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as acorn from 'acorn';
import { walk } from 'estree-walker';
import { resolveFile } from '../server/packages';
import { isComponentFile } from './component-files';

/** What an import asks for. `*` is everything. */
export interface Wanted { source: string; name: string }

interface CodeFile {
  /** What comes straight from another file, by the name it has here. */
  passed: Map<string, Wanted>;
  /** What the file makes itself. */
  made: Set<string>;
  /** `export * from './more'` */
  stars: Wanted[];
  /** What its own code uses, and does not only pass on. */
  used: Wanted[];
}

const CODE = /\.[cm]?([jt]sx?)$/;
/** The folder of a package: `…/node_modules/kit` or `…/node_modules/@me/kit`. */
const PACKAGE = /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/;

export class ComponentsInCode {
  private files = new Map<string, CodeFile>();
  private packages = new Map<string, boolean>();

  constructor(private root: string) {}

  /** The components behind an import in `from`. */
  find(from: string, wanted: Wanted, found = new Set<string>(), seen = new Set<string>()): Set<string> {
    const file = resolveFile(wanted.source, path.dirname(from), this.root), key = `${wanted.name} ${file}`;
    if (!file || seen.has(key)) return found;
    seen.add(key);
    if (isComponentFile(file)) return found.add(file);
    if (!CODE.test(file) || !this.canHave(file)) return found;

    const { passed, made, stars, used } = this.read(file), follow = (next: Wanted) => this.find(file, next, found, seen), { name } = wanted;
    if (name === '*') [...passed.values(), ...stars, ...used].forEach(follow);
    else if (passed.has(name)) follow(passed.get(name)!);
    else if (made.has(name)) used.forEach(follow);
    else stars.forEach(({ source }) => follow({ source, name }));
    return found;
  }

  /** Most packages have no components, and some are very large. */
  private canHave(file: string): boolean {
    const folder = PACKAGE.exec(file)?.[0];
    if (!folder) return true;
    let has = this.packages.get(folder);
    if (has === undefined) this.packages.set(folder, has = !new Bun.Glob('**/*.{soku,pulse}').scanSync(folder).next().done);
    return has;
  }

  private read(file: string): CodeFile {
    const known = this.files.get(file);
    if (known) return known;
    const code: CodeFile = { passed: new Map(), made: new Set(), stars: [], used: [] };
    this.files.set(file, code);
    let ast: any;
    try {
      const loader = CODE.exec(file)![1] as 'ts';
      ast = acorn.parse(new Bun.Transpiler({ loader }).transformSync(fs.readFileSync(file, 'utf8')), { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true });
    } catch {
      return code; // Rendering the page says what is wrong with it.
    }
    const textOf = (node: any): string => node.name ?? node.value, local = new Map<string, Wanted>();
    for (const node of ast.body) {
      if (node.type === 'ImportDeclaration') for (const { type, imported, local: { name } } of node.specifiers) {
        local.set(name, { source: node.source.value, name: type === 'ImportSpecifier' ? textOf(imported) : type === 'ImportDefaultSpecifier' ? 'default' : '*' });
      }
    }
    const names = new Set<string>();
    for (const node of ast.body) walk(node, { enter(part: any) {
      if (/^(ImportDeclaration|ExportSpecifier)$/.test(part.type) || (part.type === 'ExportDefaultDeclaration' && part.declaration.type === 'Identifier')) this.skip();
      else if (part.type === 'Identifier') names.add(part.name);
      else if (part.type === 'ImportExpression' && typeof part.source.value === 'string') code.used.push({ source: part.source.value, name: '*' });
    } });
    for (const [name, wanted] of local) if (names.has(name)) code.used.push(wanted);
    const give = (name: string, wanted?: Wanted) => { if (wanted) code.passed.set(name, wanted); else code.made.add(name); };
    for (const node of ast.body) {
      if (node.type === 'ExportAllDeclaration') {
        const all = { source: node.source.value, name: '*' };
        if (node.exported) give(textOf(node.exported), all);
        else code.stars.push(all);
      } else if (node.type === 'ExportDefaultDeclaration') give('default', local.get(node.declaration.name));
      else if (node.type === 'ExportNamedDeclaration') {
        for (const { local: from, exported } of node.specifiers) give(textOf(exported), node.source ? { source: node.source.value, name: textOf(from) } : local.get(from.name));
        // Each name in `export const { a, b: [c] } = …`.
        for (const { id } of node.declaration ? node.declaration.declarations ?? [node.declaration] : []) walk(id, { enter(part: any) { if (part.type === 'Identifier') give(part.name); } });
      }
    }
    return code;
  }
}
