/**
 * Size of the whole client runtime: every module and export in one bundle.
 *
 *   bun benchmarks/runtime-size.ts [<git tag or commit> <its runtime folder>]
 */
import path from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';

const root = path.join(import.meta.dir, '..');
const [ref, folder = 'packages/sokudo/src/runtime'] = Bun.argv.slice(2);
const modules = ['core', 'dom', 'hydration', 'primitives/list', 'primitives/show', 'primitives/when'];
const read = (file: string) => (ref ? Bun.$`git show ${`${ref}:${folder}/${file}`}`.cwd(root).text() : Bun.file(path.join(root, folder, file)).text());

const { outputs } = await Bun.build({
  entrypoints: ['runtime:all'],
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    name: 'runtime',
    setup(build) {
      build.onResolve({ filter: /^runtime:all$/ }, () => ({ path: 'all', namespace: 'runtime' }));
      build.onResolve({ filter: /^\./, namespace: 'runtime' }, (args) => ({ path: path.posix.join(path.posix.dirname(args.importer), args.path).replace(/\.js$/, ''), namespace: 'runtime' }));
      build.onLoad({ filter: /.*/, namespace: 'runtime' }, async (args) => (args.path === 'all'
        ? { contents: modules.map((name) => `export * from './${name}.js';`).join('\n'), loader: 'ts' }
        : { contents: await read(`${args.path}.ts`), loader: 'ts' }));
    },
  }],
});
const code = Buffer.from(await outputs[0].arrayBuffer());
console.log(`${ref ?? 'working tree'}: ${code.length} B minified, ${gzipSync(code, { level: 9 }).length} B gzip, ${brotliCompressSync(code).length} B brotli (Bun ${Bun.version})`);
