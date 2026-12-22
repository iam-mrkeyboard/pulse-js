import { compile } from 'svelte/compiler'; import babel from '@babel/core';
const D=import.meta.dir, R=Bun.fileURLToPath(new URL('../../../packages/sokudo/src/',import.meta.url)), RT=R+'runtime/';
const { ComponentCompiler } = await import(R+'server/component-compiler'); const { ScriptParser } = await import(R+'server/script-parser'); const { TemplateTransformer } = await import(R+'server/template-transformer'); const { createDefaultConfig } = await import(R+'bundler/types');
for (const n of ['Cur','Badge']) await Bun.write(`${D}/${n}.js`, (await new ComponentCompiler(createDefaultConfig({}), new ScriptParser(), new TemplateTransformer()).compile(`${D}/${n}.pulse`, await Bun.file(`${D}/${n}.pulse`).text())));
for (const v of ['cur','sig','block','solid','svelte']) {
  const r = await Bun.build({ entrypoints:[`${D}/v-${v}.${v==='solid'?'jsx':'js'}`], target:'browser', minify:true, format:'iife', conditions:['browser','production'], define:{'process.env.NODE_ENV':'"production"'}, plugins:[{name:'x',setup(b){
    b.onResolve({filter:/^sokudo\/runtime/},a=>({path:RT+(a.path.endsWith('/dom')?'dom.ts':a.path.endsWith('/list')?'primitives/list.ts':a.path.endsWith('/show')?'primitives/show.ts':'core.ts')}));
    b.onResolve({filter:/\.pulse$/},a=>({path:D+'/'+a.path.replace('./','').replace('.pulse','.js')}));
    b.onLoad({filter:/\.svelte$/},async a=>({contents:compile(await Bun.file(a.path).text(),{generate:'client',dev:false,filename:a.path}).js.code,loader:'js'}));
    b.onLoad({filter:/\.jsx$/},async a=>({contents:(await babel.transformAsync(await Bun.file(a.path).text(),{presets:[['babel-preset-solid',{}]],filename:a.path,configFile:false}))!.code!,loader:'js'}));
  }}]});
  if(!r.success) throw new AggregateError(r.logs);
  const js=await r.outputs[0].text(); await Bun.write(`${D}/../out/n-${v}.js`,js);
  await Bun.write(`${D}/../out/n-${v}.html`,`<!doctype html><meta charset=utf-8><style>.table{display:none}</style><body><script src="n-${v}.js"></script>`);
  console.log(v,'raw',js.length,'gzip',Bun.gzipSync(new TextEncoder().encode(js),{level:9}).length);
}
