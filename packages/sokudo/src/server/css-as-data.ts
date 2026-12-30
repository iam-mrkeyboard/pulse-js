/**
 * CSS that code imports as text or as a file: `import css from './x.css' with { type: 'text' }`.
 * It is not part of the page's stylesheet, unless something else imports it as one.
 */
import path from 'node:path';
import type { BunPlugin, Loader } from 'bun';
import { toJavaScript } from './file-imports';
import { importsIn, resolve } from './imports';

export const isData = (type: unknown): type is 'text' | 'file' => type === 'text' || type === 'file';

// In a build it is a module of its own, because the same file can be a stylesheet too.
export const isDataName = (name: string) => /^css-(?:text|file):/.test(name);
/** The file that a module in a build was made of. */
export const fileOf = (name: string) => (isDataName(name) ? name.slice('css-text:'.length).replace(/\?text$/, '') : name);

/** `made` has the code of files that are not on the disk as Bun reads them. */
export function cssAsData(made: (file: string) => string | undefined): BunPlugin {
  return {
    name: 'css-as-data',
    setup(build) {
      const typeOf = typesByTurn(made);
      build.onResolve({ filter: /\.css$/ }, async (args) => {
        // Bun 1.4 does not tell what an import says.
        const type = 'with' in args ? (args.with as { type?: string }).type : await typeOf(args as { importer: string; path: string; kind: string });
        const file = isData(type) && resolve(args.path, args.resolveDir);
        // Seen from here, as Bun names files in the code of a build that is not minified.
        // Bun 1.4 takes two modules with one path for the same, whatever their namespace is.
        return file ? { path: path.relative(process.cwd(), file) + (type === 'text' ? '?text' : ''), namespace: `css-${type}` } : undefined;
      });
      for (const loader of ['text', 'file'] satisfies Loader[]) {
        build.onLoad({ filter: /./, namespace: `css-${loader}` }, async (args) => ({ contents: await Bun.file(path.resolve(fileOf(`css-${loader}:${args.path}`))).bytes(), loader }));
      }
    },
  };
}

/**
 * What an import says, read from the code around it. Bun asks for the imports of a file in their order, and those in
 * import() after the others. Bun 1.4.0 can read a file twice, and then it asks for all of them again.
 */
function typesByTurn(made: (file: string) => string | undefined) {
  const files = new Map<string, Promise<ReturnType<typeof importsIn>>>(), turns = new Map<string, number>();
  const read = async (file: string) => {
    const code = made(file) ?? await Bun.file(file).text();
    return /\bwith\b/.test(code) ? importsIn(/\.[mc]?ts$/.test(file) ? toJavaScript(code) : code) : [];
  };
  return async ({ importer, path: name, kind }: { importer: string; path: string; kind: string }) => {
    const key = `${importer}\n${name}\n${kind}`, turn = turns.get(key) ?? 0;
    turns.set(key, turn + 1);
    if (!files.has(importer)) files.set(importer, read(importer).catch(() => []));
    const late = kind === 'dynamic-import', same = (await files.get(importer)!).filter((found) => found.name === name && found.late === late);
    return same[turn % same.length]?.type?.is;
  };
}
