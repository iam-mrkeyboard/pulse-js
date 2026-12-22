import { compile } from 'svelte/compiler'; import babel from '@babel/core'; import path from 'node:path'; import { gzipSync } from 'node:zlib';
const D=import.meta.dir, RT=Bun.fileURLToPath(new URL('./../../packages/sokudo/src/runtime/',import.meta.url));
await Bun.$`mkdir -p ${D}/out`;
for (const v of ['vanilla','cur','cursig','p1','p2','p3','p3sig','solid','svelte']) {
  const r = await Bun.build({ entrypoints:[`${D}/src/v-${v}.${v==='solid'?'jsx':'js'}`], target:'browser', minify:true, format:'iife', conditions:['browser','production'], define:{'process.env.NODE_ENV':'"production"'}, plugins:[{name:'x',setup(b){
    b.onResolve({filter:/^sokudo\/runtime/},a=>({path: a.path.endsWith('/dom')?RT+'dom.ts':a.path.endsWith('/list')?RT+'primitives/list.ts': v==='p2'?D+'/src/core2.js':RT+'core.ts'}));
    if(v==='p2') b.onResolve({filter:/core\.js$/},()=>({path:D+'/src/core2.js'}));
    b.onLoad({filter:/\.svelte$/},async a=>({contents:compile(await Bun.file(a.path).text(),{generate:'client',dev:false,filename:a.path}).js.code,loader:'js'}));
    b.onLoad({filter:/\.jsx$/},async a=>({contents:(await babel.transformAsync(await Bun.file(a.path).text(),{presets:[['babel-preset-solid',{}]],filename:a.path,configFile:false}))!.code!,loader:'js'}));
  }}]});
  if(!r.success) throw new AggregateError(r.logs);
  const js=await r.outputs[0].text(); await Bun.write(`${D}/out/${v}.js`,js);
  await Bun.write(`${D}/out/${v}.html`,`<!doctype html><meta charset=utf-8><style>.table{display:none}.row{display:flex}.c1{width:80px}.c2{width:300px}.danger{background:#fdd}</style><body><script src="${v}.js"></script>`);
  console.log(v, js.length, gzipSync(js,{level:9}).length);
}
