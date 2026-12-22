/** Compiles every docs component once in a fresh process, one after another: `bun parser/compile.ts [times]` */
import path from 'node:path';
const src = path.join(import.meta.dir, '../../../packages/sokudo/src'), docs = path.join(import.meta.dir, '../../../apps/docs/src');
const { ComponentCompiler } = await import(`${src}/server/component-compiler`);
const { TemplateTransformer } = await import(`${src}/server/template-transformer`);
const { createDefaultConfig } = await import(`${src}/bundler/types`);
const files = await Promise.all([...new Bun.Glob('**/*.pulse').scanSync(docs)].sort().map(async (f) => [path.join(docs, f), await Bun.file(path.join(docs, f)).text()]));
const all: number[] = [];
for (let i = 0; i < Number(Bun.argv[2] ?? 1); i++) {
  const compiler = new ComponentCompiler(createDefaultConfig({}), new TemplateTransformer({ extractStyles: true })), start = performance.now();
  for (const [file, code] of files) await compiler.compile(file, code);
  all.push(performance.now() - start);
}
console.log(JSON.stringify({ files: files.length, first: Math.round(all[0]), warm: Math.round(all.slice(-5).sort((a, b) => a - b)[2] ?? all[0]) }));
