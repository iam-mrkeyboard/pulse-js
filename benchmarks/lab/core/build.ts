// Same compiled apps, two runtimes: this checkout ("new-*") and another git ref ("old-*").
//   bun core/build.ts [ref]   (default: master; run compile.ts and hydration/build.ts first)
import { bundle } from '../bundle.ts';
const ref = process.argv[2] || 'master', dir = (p: string) => Bun.fileURLToPath(new URL(p, import.meta.url)), L = dir('..'), O = L + 'out', repo = dir('../../..');
await Bun.$`rm -rf ${O}/ref && mkdir -p ${O}/ref`;
await Bun.$`git -C ${repo} archive ${ref} packages/sokudo/src/runtime | tar -x -C ${O}/ref`;
const runtimes = { old: O + '/ref/packages/sokudo/src/runtime/', new: repo + 'packages/sokudo/src/runtime/' };
await Bun.write(O + '/counter-entry.js', `import C from '${repo}examples/counter/src/pages/counter.pulse'; document.body.append(C());`);
const gz = (s: string) => Bun.gzipSync(new TextEncoder().encode(s), { level: 9 }).length;
for (const [name, runtime] of Object.entries(runtimes)) {
  for (const [app, entry] of Object.entries({ flat: L + 'src/v-cur.js', nested: L + 'nested/v-cur.js', counter: O + '/counter-entry.js', hydrate: L + 'hydration/e-cur.js' })) {
    const js = await bundle(entry, { runtime });
    await Bun.write(`${O}/${name}-${app}.js`, js);
    await Bun.write(`${O}/${name}-${app}.html`, `<!doctype html><meta charset=utf-8><style>.table{display:none}</style><body><script src="${name}-${app}.js"></script>`);
    console.log(`${name}-${app}`.padEnd(14), 'raw', js.length, 'gzip', gz(js));
  }
  const core = await Bun.build({ entrypoints: [runtime + 'core.ts'], minify: true, target: 'browser', define: { 'process.env.NODE_ENV': '"production"' } });
  console.log(`${name} core`.padEnd(14), 'gzip', gz(await core.outputs[0].text()));
}
