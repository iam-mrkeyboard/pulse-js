/**
 * Packages that code imports by name, for `sokudo dev`. A browser cannot find `import 'react'`, so
 * the import gets a URL, and the package is bundled for it.
 *
 * All packages are bundled together, and what they share is a file of its own. Bundled one by one,
 * `react-dom` would bring its own copy of `react`, with its own state.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as acorn from 'acorn';
import type { ComponentCompiler } from './component-compiler';
import { isType, saying } from './file-imports';
import { applyEdits, type Edit } from './scope';
import { sokudoPlugin } from './sokudo-plugin';
import type { Assets } from './ssr';

const URL_START = '/__sokudo/npm/';
/** The name under which a bundle exports everything of its package. */
const WHOLE = '_$whole';

/** An import in a module: where it is, and which names it asks for. */
interface Import {
  name: string;
  at: { start: number; end: number };
  /** What it says after the name: `with { type: 'json' }`. */
  type?: { is: string; start: number; end: number };
  asks: string[];
  edit(url: string): Edit[];
  without(): Edit;
}

interface Entry {
  /** The path without its folder, such as `react.1x2y.js`. */
  file: string;
  name: string;
  folder: string;
  /** See `isNodeModule`. */
  node: boolean;
  /** What the import says it is. */
  type?: string;
  asks: Set<string>;
}

interface Bundle {
  /** The code of each URL. */
  files: Map<string, string>;
  /** The URL of each entry, by its key. */
  urls: Map<string, string>;
  /** The files it was made from, and when they last changed. */
  sources: Map<string, number>;
}

const keyOf = (name: string, target: string, node: boolean, type = '') => `${name}\n${target}\n${node}\n${type}`;
const changedAt = (file: string) => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;

export class Packages {
  private entries = new Map<string, Entry>();
  private bundle: Bundle = { files: new Map(), urls: new Map(), sources: new Map() };
  /** The last bundles, for pages that are still loading. */
  private recent: Bundle[] = [];
  private isOld = false;
  private building?: Promise<void>;

  /** `report` hears why a package cannot be bundled. */
  constructor(private compiler: ComponentCompiler, private assets: Assets, private report: (name: string, problem: string) => void) {}

  /** The code behind a URL. */
  serve(pathname: string): string | undefined {
    return this.recent.find(({ files }) => files.has(pathname))?.files.get(pathname);
  }

  /** Call this before a page loads: a package can have been installed, updated or edited. */
  refresh(): void {
    if (this.building || ![...this.bundle.sources].some(([file, time]) => changedAt(file) !== time)) return;
    // Their files can be somewhere else now, so they are looked up again.
    const known = [...this.entries.values()];
    this.entries.clear();
    for (const entry of known) {
      const target = resolve(entry.name, entry.folder);
      if (target) this.entries.set(keyOf(entry.name, target, entry.node, entry.type), entry);
    }
    this.isOld = true;
  }

  /** Remember the packages that `code` imports, which is the code of `file`. */
  add(code: string, file: string): void {
    for (const { key, entry, asks } of this.found(code, file)) {
      const known = this.entries.get(key);
      if (!known) this.entries.set(key, entry);
      const all = (known ?? entry).asks;
      if (known && asks.every((ask) => all.has(ask))) continue;
      asks.forEach((ask) => all.add(ask));
      this.isOld = true;
    }
  }

  /** `code` with URLs instead of the names of packages. `others` are the URLs of files in the project. */
  async rewrite(code: string, file: string, others: Map<string, string>): Promise<string> {
    this.add(code, file);
    while (this.isOld || this.building) await (this.building ??= this.build().finally(() => { this.building = undefined; }));
    const edits = this.found(code, file).flatMap(({ key, edit }) => {
      const url = this.bundle.urls.get(key);
      return url ? edit(url) : [];
    });
    for (const { name, at, type, without } of importsIn(code)) {
      const url = others.get(name);
      // A browser knows few types, and every file is JavaScript here.
      if (type) edits.push({ start: type.start, end: type.end, text: '' });
      if (url) edits.push({ ...at, text: JSON.stringify(type ? `${url}?type=${type.is}` : url) });
      // CSS is in the page's stylesheet.
      else if (name.endsWith('.css') || (isPackage(name, path.dirname(file)) && resolve(name, path.dirname(file))?.endsWith('.css'))) edits.push(without());
    }
    return edits.length ? applyEdits(code, edits) : code;
  }

  private found(code: string, file: string) {
    const folder = path.dirname(file), node = isNodeModule(file);
    return importsIn(code).flatMap((found) => {
      const target = isPackage(found.name, folder) ? resolve(found.name, folder) : undefined;
      if (!target || target.endsWith('.css')) return [];
      const type = found.type?.is, key = keyOf(found.name, target, node, type), id = Bun.hash(key).toString(36);
      const entry: Entry = { file: `${found.name.replace(/[^\w.-]+/g, '_')}.${id}.js`, name: found.name, folder, node, type, asks: new Set() };
      return [{ key, entry, asks: found.asks, edit: found.edit }];
    });
  }

  private async build(): Promise<void> {
    this.isOld = false;
    const entries = [...this.entries.entries()].map(([key, entry]) => ({ ...entry, key, asks: [...entry.asks] })), failed = new Map<string, string>();
    let result = await this.run(entries);
    if (typeof result === 'string') {
      // One package must not stop the others, so find out which it is.
      for (const entry of entries) {
        const alone = await this.run([entry]);
        if (typeof alone !== 'string') continue;
        failed.set(entry.key, alone);
        this.report(entry.name, alone);
      }
      const rest = entries.filter(({ key }) => !failed.has(key));
      const again = failed.size && rest.length ? await this.run(rest) : result;
      if (typeof again === 'string' && rest.length) for (const { key, name } of rest) { failed.set(key, again); this.report(name, again); }
      result = again;
    }

    const outputs = new Map(typeof result === 'string' ? [] : result.outputs);
    for (const { key, file, name, asks } of entries) if (failed.has(key)) outputs.set(file, failure(name, asks, failed.get(key)!));
    // The same packages keep their URL, so a browser loads them once.
    const hash = new Bun.CryptoHasher('sha256');
    for (const [file, code] of [...outputs].sort(([a], [b]) => (a < b ? -1 : 1))) hash.update(`${file}\n${code}\n`);
    const start = `${URL_START}${hash.digest('hex').slice(0, 12)}/`;
    const next: Bundle = {
      files: new Map([...outputs].map(([file, code]) => [start + file, code])),
      urls: new Map(entries.map(({ key, file }) => [key, start + file])),
      sources: typeof result === 'string' ? new Map() : result.sources,
    };
    this.bundle = next;
    this.recent = [next, ...this.recent].slice(0, 5);
  }

  /** The bundled files, or why it did not work. */
  private async run(entries: (Omit<Entry, 'asks'> & { asks: string[] })[]): Promise<{ outputs: [string, string][]; sources: Map<string, number> } | string> {
    if (!entries.length) return { outputs: [], sources: new Map() };
    // An entry stands in the folder of the file that imports the package, and finds the same one.
    const files = Object.fromEntries(entries.map((entry) => [path.join(entry.folder, entry.node ? entry.file.replace(/js$/, 'mjs') : entry.file), entryCode(entry)]));
    try {
      const result = await Bun.build({
        entrypoints: Object.keys(files),
        files,
        target: 'browser',
        format: 'esm',
        splitting: true,
        metafile: true,
        define: { 'process.env.NODE_ENV': '"development"' },
        naming: { entry: '[name].[ext]', chunk: 'shared-[hash].[ext]' },
        publicPath: this.assets.folder,
        plugins: [oneRuntime, sokudoPlugin(this.compiler)],
      });
      if (!result.success) return result.logs.map((log) => log.message).join('\n');
      const outputs: [string, string][] = [];
      for (const output of result.outputs) {
        const name = path.basename(output.path);
        if (output.kind === 'asset') this.assets.add(name, output);
        // Code is not in the folder of the images: it finds the other files next to it.
        else outputs.push([name, rewriteRuntimeImports((await output.text()).replaceAll(`"${this.assets.folder}shared-`, '"./shared-'))]);
      }
      const sources = Object.keys(result.metafile!.inputs).map((name) => path.resolve(name)).filter((file) => !(file in files) && fs.existsSync(file));
      return { outputs, sources: new Map(sources.map((file) => [file, changedAt(file)])) };
    } catch (error: any) {
      return (error instanceof AggregateError && error.errors.length ? error.errors : [error]).map((e: any) => e.message).join('\n');
    }
  }
}

/** A package made with Sokudo uses the runtime of the page, by the URL that `rewriteRuntimeImports` gives. */
const oneRuntime: Bun.BunPlugin = {
  name: 'one-runtime',
  setup(build) {
    build.onResolve({ filter: /^sokudo\/runtime(\/(?:dom|list|show|hydration))?$/ }, ({ path: name }) => ({ path: name, external: true }));
  },
};

const RUNTIME_URLS: Record<string, string> = {
  '': '/runtime/core.js',
  '/dom': '/runtime/dom.js',
  '/list': '/runtime/primitives/list.js',
  '/show': '/runtime/primitives/show.js',
  '/hydration': '/runtime/hydration.js',
};

/**
 * Point `sokudo/runtime*` imports of a compiled module at the dev server's /runtime/ URLs.
 */
export function rewriteRuntimeImports(code: string): string {
  return code.replace(
    /(\bfrom\s*|\bimport\s*\(?\s*)(['"])sokudo\/runtime(\/(?:dom|list|show|hydration))?\2/g,
    (m, lead: string, q: string, sub: string | undefined) => {
      const url = RUNTIME_URLS[sub || ''];
      return url ? `${lead}${q}${url}${q}` : m;
    },
  );
}

/** Export just what is asked for: the names a CommonJS package has are not known before it runs. */
function entryCode({ name, type, asks }: { name: string; type?: string; asks: string[] }): string {
  const from = JSON.stringify(name) + saying(type), names = asks.filter((ask) => ask !== '*' && ask !== WHOLE);
  return [
    `import ${from};`,
    names.length ? `export { ${names.join(', ')} } from ${from};` : '',
    asks.includes('*') ? `export * from ${from};` : '',
    asks.includes(WHOLE) ? `import * as ${WHOLE} from ${from};\nexport { ${WHOLE} };` : '',
  ].join('\n');
}

/** A module that says in the browser's console why a package is missing. */
function failure(name: string, asks: string[], problem: string): string {
  const names = asks.filter((ask) => ask !== '*');
  return `${names.length ? `let _;\nexport { ${names.map((ask) => `_ as ${ask}`).join(', ')} };\n` : ''}throw new Error(${JSON.stringify(`Sokudo cannot load the package ${name}: ${problem}`)});\n`;
}

/**
 * Whether Bun reads a file as Node does. Then the default of a CommonJS package is all it exports,
 * also when the package has an export called `default`.
 */
function isNodeModule(file: string): boolean {
  if (/\.m[jt]s$/.test(file)) return true;
  if (/\.c[jt]s$/.test(file)) return false;
  for (let at = path.dirname(file); ; at = path.dirname(at)) {
    try {
      return JSON.parse(fs.readFileSync(path.join(at, 'package.json'), 'utf8')).type === 'module';
    } catch { /* Not here, so look in the folder above. */ }
    if (at === path.dirname(at)) return false;
  }
}

/** Whether a name is a package, or built into Bun. `./file` is not, and neither is an alias in tsconfig.json. */
export function isPackage(name: string, folder: string): boolean {
  if (/^(?:[./#]|[a-z]+:\/\/|data:|sokudo\/runtime(?:\/|$))/.test(name)) return false;
  const own = name.split('/').slice(0, name.startsWith('@') ? 2 : 1).join('/');
  for (let at = folder; ; at = path.dirname(at)) {
    if (fs.existsSync(path.join(at, 'node_modules', own))) return true;
    if (at === path.dirname(at)) break;
  }
  const target = resolve(name, folder);
  return target !== undefined && !path.isAbsolute(target);
}

export function resolve(name: string, folder: string): string | undefined {
  try {
    return Bun.resolveSync(name, folder);
  } catch {
    return undefined;
  }
}

/** A file that is not imported by a path: by an alias in tsconfig.json, or from a package. */
export function resolveFile(name: string, folder: string, root: string): string | undefined {
  const found = resolve(name, folder), realRoot = fs.realpathSync(root);
  // The resolver gives the real path, and the project can be behind a link.
  return found?.startsWith(realRoot + path.sep) ? path.join(root, path.relative(realRoot, found)) : found;
}

/** The imports in JavaScript, and how to change each. */
function importsIn(code: string): Import[] {
  let ast: any;
  try {
    ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true });
  } catch {
    return []; // The browser says what is wrong with it.
  }
  const found: Import[] = [];
  const nameOf = (node: any) => (node.type === 'Literal' ? node.raw : node.name) as string;
  const visit = (node: any): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (node.source?.type === 'Literal' && typeof node.source.value === 'string') {
      const { source } = node, name = source.value, at = { start: source.start, end: source.end };
      // `with { type: 'text' }`, and in import(): `{ with: { type: 'text' } }`.
      const said = node.type === 'ImportExpression' ? node.options?.properties?.[0]?.value?.properties : node.attributes;
      const is = said?.find(({ key }: any) => (key.name ?? key.value) === 'type')?.value.value;
      const type = isType(is) ? { is, start: source.end, end: node.type === 'ImportExpression' ? node.options.end : code.indexOf('}', said.at(-1).end) + 1 } : undefined;
      const without = () => ({ start: node.start, end: node.end, text: node.type === 'ImportExpression' ? 'Promise.resolve({})' : '' });
      const replace = (text: string) => ({ ...at, text });
      if (node.type === 'ImportExpression') {
        found.push({ name, at, type, without, asks: [WHOLE], edit: (url) => [replace(JSON.stringify(url)), { start: node.end, end: node.end, text: `.then((m) => m.${WHOLE})` }] });
      } else if (node.type === 'ExportAllDeclaration') {
        found.push({ name, at, type, without, asks: [node.exported ? WHOLE : '*'], edit: (url) => [replace(JSON.stringify(url)), ...(node.exported ? [{ start: node.start, end: source.start, text: `export { ${WHOLE} as ${nameOf(node.exported)} } from ` }] : [])] });
      } else {
        const asks = node.specifiers.map((s: any) => (s.type === 'ImportNamespaceSpecifier' ? WHOLE : s.type === 'ImportDefaultSpecifier' ? 'default' : nameOf(s.imported ?? s.local)));
        const whole = node.specifiers.some((s: any) => s.type === 'ImportNamespaceSpecifier');
        const list = () => node.specifiers.map((s: any, i: number) => `${asks[i]} as ${s.local.name}`).join(', ');
        found.push({ name, at, type, without, asks, edit: (url) => [replace(JSON.stringify(url)), ...(whole ? [{ start: node.start, end: source.start, text: `import { ${list()} } from ` }] : [])] });
      }
    }
    for (const key in node) if (key !== 'type') visit(node[key]);
  };
  visit(ast.body);
  return found;
}
