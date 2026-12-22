const R=import.meta.dir+'/../../packages/sokudo/src/';
const { ComponentCompiler } = await import(R+'server/component-compiler');
const { ScriptParser } = await import(R+'server/script-parser');
const { TemplateTransformer } = await import(R+'server/template-transformer');
const { createDefaultConfig } = await import(R+'bundler/types');
const c = new ComponentCompiler(createDefaultConfig({}), new ScriptParser(), new TemplateTransformer());
for (const n of ['cur','cursig']) { const f = import.meta.dir+'/src/'+n+'.pulse';
const out = await c.compile(f, await Bun.file(f).text());
await Bun.write(import.meta.dir+'/src/'+n+'.compiled.js', out);
}
