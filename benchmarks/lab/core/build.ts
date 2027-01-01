// The same apps built by two versions of Sokudo, compiler and runtime: this checkout ("new-*") and another git ref ("old-*").
//   bun core/build.ts [ref]   (default: master)
import fs from 'node:fs';
import { bundle } from '../bundle.ts';
const ref = process.argv[2] || 'master', dir = (p: string) => Bun.fileURLToPath(new URL(p, import.meta.url)), L = dir('..'), O = L + 'out', repo = dir('../../..');
await Bun.$`rm -rf ${O}/ref && mkdir -p ${O}/ref`;
await Bun.$`git -C ${repo} archive ${ref} packages/sokudo/src packages/sokudo/package.json examples/counter/src | tar -x -C ${O}/ref`;
await Bun.$`ln -s ${repo}packages/sokudo/node_modules ${O}/ref/packages/sokudo/node_modules`;
const sources = { old: O + '/ref/packages/sokudo/src/', new: repo + 'packages/sokudo/src/' };
/** The example as that version has it: one from before v0.21 does not know state in a `let`. */
const counterOf = (source: string) => ['soku', 'pulse'].map((ending) => source.replace('packages/sokudo/src/', `examples/counter/src/pages/counter.${ending}`)).find((file) => fs.existsSync(file))!;
const entries: Record<string, string> = {
  flat: `import C from '../src/cur.pulse'; import { batch } from 'sokudo/runtime'; import { start } from '../src/bench.js'; document.body.append(C()); start({ ...window.app, batch });`,
  nested: `import C from '../nested/Cur.pulse'; import { start } from '../nested/bench.js'; document.body.append(C()); start(window.app);`,
  counter: `import C from 'COUNTER'; document.body.append(C());`,
  page: `import C from 'COUNTER'; import { hydrate } from 'sokudo/runtime/hydration'; hydrate(C, document.getElementById('app'));`,
  hydrate: `import C from '../hydration/hcur.pulse'; import { build } from '../src/data.js'; window.__init = build(1000);
    const html = (() => { const h = document.createElement('div'); document.body.append(h); h.append(C()); const s = h.innerHTML; h.remove(); return s; })();
    window.setup = () => { document.body.innerHTML = html; }; window.go = () => { C({ _hydrationNode: document.body.firstElementChild }); };
    window.size = html.length;
    window.check = () => { app.select(window.__init[7].id); app.setRows(window.__init.slice(1)); return [document.querySelectorAll('.row').length, document.querySelectorAll('.danger').length]; };`,
};
const gz = (s: string) => Bun.gzipSync(new TextEncoder().encode(s), { level: 9 }).length;
for (const [name, source] of Object.entries(sources)) {
  for (const [app, code] of Object.entries(entries)) {
    await Bun.write(`${O}/${app}-entry.js`, code.replace('COUNTER', counterOf(source)));
    const js = await bundle(`${O}/${app}-entry.js`, { source });
    await Bun.write(`${O}/${name}-${app}.js`, js);
    await Bun.write(`${O}/${name}-${app}.html`, `<!doctype html><meta charset=utf-8><style>.table{display:none}</style><body><script src="${name}-${app}.js"></script>`);
    console.log(`${name}-${app}`.padEnd(14), 'raw', js.length, 'gzip', gz(js));
  }
  const core = await Bun.build({ entrypoints: [source + 'runtime/core.ts'], minify: true, target: 'browser', define: { 'process.env.NODE_ENV': '"production"' } });
  console.log(`${name} core`.padEnd(14), 'gzip', gz(await core.outputs[0].text()));
}
