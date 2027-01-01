// Shared bundling for the lab folders: compiles components with the real compiler, plus Solid and Svelte.
import { compile } from 'svelte/compiler'; import babel from '@babel/core';
const L=import.meta.dir, SOKUDO=Bun.fileURLToPath(new URL('../../packages/sokudo/src/',import.meta.url));
/** The compiler in `src`, a copy of packages/sokudo/src (default: this checkout), as a production build uses it. */
export async function compiler(src = SOKUDO) {
  const { ComponentCompiler } = await import(src+'server/component-compiler'); const { TemplateTransformer } = await import(src+'server/template-transformer'); const { createDefaultConfig } = await import(src+'bundler/types');
  // Before v0.19 the compiler took a ScriptParser first.
  const old = await import(src+'server/script-parser').catch(() => null);
  return new ComponentCompiler(createDefaultConfig({}), ...(old ? [new old.ScriptParser()] : []), new TemplateTransformer({ extractStyles: true }));
}
export async function bundle(entry: string, o: { target?: 'browser'|'bun', format?: 'iife'|'esm', ssr?: boolean, hydratable?: boolean, source?: string } = {}) {
  const source = o.source || SOKUDO, RT = source + 'runtime/';
  const c = await compiler(source);
  const r = await Bun.build({ entrypoints:[entry], target:o.target||'browser', minify:!o.ssr, format:o.format||'iife', conditions:o.ssr?['node','production']:['browser','production'], define:{'process.env.NODE_ENV':'"production"'}, plugins:[{name:'lab',setup(b){
    b.onResolve({filter:/^sokudo\/runtime/},a=>({path:RT+(a.path.endsWith('/dom')?'dom.ts':a.path.endsWith('/list')?'primitives/list.ts':a.path.endsWith('/show')?'primitives/show.ts':a.path.endsWith('/hydration')?'hydration.ts':'core.ts')}));
    b.onLoad({filter:/\.(?:soku|pulse)$/},async a=>({contents:await c.compile(a.path,await Bun.file(a.path).text()),loader:'js'}));
    b.onLoad({filter:/\.svelte$/},async a=>({contents:compile(await Bun.file(a.path).text(),{generate:o.ssr?'server':'client',dev:false,filename:a.path}).js.code,loader:'js'}));
    b.onLoad({filter:/\.jsx$/},async a=>({contents:(await babel.transformAsync(await Bun.file(a.path).text(),{presets:[['babel-preset-solid',{generate:o.ssr?'ssr':'dom',hydratable:!!o.hydratable}]],filename:a.path,configFile:false}))!.code!,loader:'js'}));
  }}]});
  if(!r.success) throw new AggregateError(r.logs);
  return r.outputs[0].text();
}
export async function pages(dir: string, prefix: string, variants: Record<string,string>) {
  for (const v in variants) { const js=await bundle(`${L}/${dir}/${variants[v]}`); await Bun.write(`${L}/out/${prefix}-${v}.js`,js);
    await Bun.write(`${L}/out/${prefix}-${v}.html`,`<!doctype html><meta charset=utf-8><style>.table{display:none}</style><body><script src="${prefix}-${v}.js"></script>`);
    console.log(prefix+'-'+v,'raw',js.length,'gzip',Bun.gzipSync(new TextEncoder().encode(js),{level:9}).length); }
}
