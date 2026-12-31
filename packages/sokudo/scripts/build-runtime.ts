/**
 * Emit browser ESM runtime files to dist/runtime, for code that imports `sokudo/runtime`
 * without the compiler. They are built together, so they share one reactive core: with a
 * copy in each file, List would not see a signal made by core.js.
 */
import path from 'node:path';

const root = path.resolve(import.meta.dir, '..');
const src = path.join(root, 'src/runtime');

export const entries = ['core', 'dom', 'hydration', 'primitives/list', 'primitives/show', 'primitives/when'];

export async function buildRuntime(outdir: string) {
  return Bun.build({
    entrypoints: entries.map((name) => path.join(src, `${name}.ts`)),
    root: src,
    outdir,
    target: 'browser',
    format: 'esm',
    minify: true,
    splitting: true,
    naming: { entry: '[dir]/[name].js', chunk: 'chunk-[hash].js' },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
}

if (import.meta.main) {
  const result = await buildRuntime(path.join(root, 'dist/runtime'));
  if (!result.success) {
    console.error(result.logs);
    process.exit(1);
  }
  for (const output of result.outputs) console.log(`runtime: ${path.relative(root, output.path)}`);
}
