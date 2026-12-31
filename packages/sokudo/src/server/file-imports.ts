/**
 * Imports of files that are not code, for `sokudo dev`: an image, a text or data. In a build, Bun
 * does this while it bundles. Here Bun makes a module of each, so the browser gets the same.
 */
import path from 'node:path';
import * as acorn from 'acorn';
import { isComponentFile } from '../bundler/component-files';
import type { Assets } from './ssr';

/** Whether a file is code. Everything else can be private, so it is sent only when code imports it. */
export const isCode = (file: string) => isComponentFile(file) || /\.[mc]?[jt]s$/.test(file);

/** What an import can say a file is. Bun has more, such as `macro`, which runs code while it bundles. */
export const isType = (type: unknown): type is string => /^(?:text|jsonc?|json5|toml|yaml|file)$/.test(String(type));

/** What an import says, as code: ` with { type: "text" }`. */
export const saying = (type?: string) => (type ? ` with { type: ${JSON.stringify(type)} }` : '');

/** Make JavaScript of TypeScript. Bun leaves out what an import says the file is, so that goes along in the name. */
export function toJavaScript(code: string): string {
  const transpiler = new Bun.Transpiler({ loader: 'ts', define: { 'process.env.NODE_ENV': '"development"' } });
  const marked = code.replace(/((["'])[^"'\n]+)\2\s*with\s*\{\s*(["']?)type\3\s*:\s*(["'])(\w+)\4\s*,?\s*\}/g, '$1_$$with_$5$2');
  return transpiler.transformSync(marked).replace(/_\$with_(\w+)(["'])/g, '$2 with { type: $2$1$2 }');
}

/** The module Bun makes of a file. `type` is what the import says: `with { type: 'text' }`. */
export async function fileModule(file: string, type: string | undefined, assets: Assets): Promise<string> {
  const entry = `${file}.js`;
  const { outputs } = await Bun.build({
    entrypoints: [entry],
    files: { [entry]: `import file from ${JSON.stringify(`./${path.basename(file)}`)}${saying(type)};\nexport default file;` },
    target: 'browser',
    format: 'esm',
    publicPath: assets.folder,
    // Without comments that say where the file is on this computer.
    minify: { whitespace: true },
  }).catch((error) => { throw error instanceof AggregateError && error.errors.length ? error.errors[0] : error; });
  for (const output of outputs) if (output.kind === 'asset') assets.add(path.basename(output.path), output);
  return withNames(await outputs.find((output) => output.kind === 'entry-point')!.text());
}

/** Data can be imported by name too: `import { title } from './site.toml'`. */
function withNames(code: string): string {
  const { body } = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' }) as any;
  const data = body[0]?.declarations?.[0];
  if (data?.init?.type !== 'ObjectExpression') return code;
  const names: string[] = data.init.properties.map(({ key }: any) => JSON.stringify(key.name ?? String(key.value))).filter((name: string) => name !== '"default"');
  return names.length ? `${code}\nconst { ${names.map((name, i) => `${name}: _$${i}`).join(', ')} } = ${data.id.name};\nexport { ${names.map((name, i) => `_$${i} as ${name}`).join(', ')} };` : code;
}
