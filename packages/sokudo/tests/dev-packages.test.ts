/** Packages imported by name, in `sokudo dev`: the browser gets them by URL, and each only once (#118). */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { DevServer } from '../src/server/dev-server';
import { createDefaultConfig } from '../src/bundler/types';
import { writeFiles } from './helpers/fixture';

const pkg = (name: string, files: Record<string, string>, more: object = { type: 'module', main: 'index.js' }) => ({
  [`node_modules/${name}/package.json`]: JSON.stringify({ name, version: '1.0.0', ...more }),
  ...Object.fromEntries(Object.entries(files).map(([file, code]) => [`node_modules/${name}/${file}`, code])),
});
const page = (script: string) => `<script>\n${script}\n  const [n, setN] = createSignal(0);\n</script>\n<button onClick={() => setN(n() + 1)}>{n}</button>\n`;

const files = {
  'tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'] } } }),
  'package.json': JSON.stringify({ name: 'app', type: 'module' }),
  ...pkg('tiny', { 'index.js': "export const tiny = () => 'tiny'; export default 'tiny default';" }),
  ...pkg('store', { 'index.js': 'export const list = [];' }),
  ...pkg('uses-store-a', { 'index.js': "import { list } from 'store'; export const addA = () => list.push('a');" }),
  ...pkg('uses-store-b', { 'index.js': "import { list } from 'store'; export const addB = () => list.push('b');", 'deep.js': "import { list } from 'store'; export const addDeep = () => list.push('deep');" }),
  ...pkg('old', { 'index.js': "const s = require('old-dep'); exports.useOld = () => 'old ' + s; exports.other = 1; exports.mode = process.env.NODE_ENV;" }, { main: 'index.js' }),
  ...pkg('old-dep', { 'index.js': "module.exports = 'dep';" }, { main: 'index.js' }),
  ...pkg('@scope/two', { 'sub.js': "export const where = 'node';", 'sub.browser.js': "export const where = 'browser';" }, { type: 'module', exports: { './sub': { browser: './sub.browser.js', default: './sub.js' } } }),
  ...pkg('later', { 'index.js': "export const later = 'later';" }),
  ...pkg('broken', { 'index.js': "import './missing.js'; export const broken = 1;" }),
  ...pkg('data', { 'data.json': '{ "a": 1, "b": [2] }', 'effect.js': 'globalThis.effects = (globalThis.effects ?? 0) + 1;', 'index.js': "export class Thing { v = 1 }; export function f() { return 'f'; } export let live = 0; export const up = () => { live++; }; export { f as 'a-b' };" }),
  ...pkg('es-flag', { 'index.js': "Object.defineProperty(exports, '__esModule', { value: true }); exports.default = 'inner'; exports.named = 'named';" }, { main: 'index.js' }),
  ...pkg('fn', { 'index.js': "module.exports = () => 'called'; module.exports.extra = 'extra';" }, { main: 'index.js' }),
  ...pkg('uses-old-tiny', { 'index.js': "import { tiny } from 'tiny'; export const nested = tiny();", 'node_modules/tiny/package.json': '{"name":"tiny","version":"0.1.0","type":"module","main":"index.js"}', 'node_modules/tiny/index.js': "export const tiny = () => 'tiny 0.1';" }),
  ...pkg('kit', { 'Badge.pulse': '<script>\n  const [n, setN] = createSignal(1);\n</script>\n<b onClick={() => setN(n() + 1)}>{n}</b>' }),
  // Every way to import and export, for the dev server and for a build.
  'src/lib/forms.js': `import def from 'fn';
import def2, { extra as e2 } from 'fn';
import { default as def3 } from 'fn';
import * as fnAll from 'fn';
import flag, { named } from 'es-flag';
import flag2, * as flagAll from 'es-flag';
import json, { b as jb } from 'data/data.json';
import 'data/effect.js';
import'data/effect.js';
import { Thing, f as $f, 'a-b' as ab, live, up } from 'data';
import {
  // a comment with from 'fn'
  tiny,
} from 'tiny';
import { nested } from 'uses-old-tiny';
export { f, f as g, default as h } from './reexport.js';
export { named as default } from 'es-flag';
export * as ns from 'data';
export { live as counter, up } from 'data';
const before = live; up(); up();
const dyn = await import('fn'), dyn2 = await import(\`tiny\`).catch(() => 'template'), { named: dyn3 } = await import("es-flag");
const mod = 'data'; const text = \`import x from 'fn' \${mod}\`, re = /import 'fn'/.source;
export const out = [def(), def2(), def3(), e2, typeof fnAll.default, fnAll.extra, flag, flag2, named, flagAll.named, typeof flagAll.default, json.a, jb, globalThis.effects, new Thing().v, $f(), ab(), before, live, tiny(), nested, typeof dyn.default, dyn.default(), dyn3, text, re];
`,
  // Bun reads files of a package without "type": "module" in another way.
  'src/plain/package.json': '{ "name": "plain" }',
  'src/plain/forms.js': "import flag from 'es-flag'; import fn from 'fn'; import * as all from 'es-flag'; export const out = [flag, fn(), all.named, all.default];",
  'src/lib/reexport.js': "export { f } from 'data'; export { default } from 'tiny'; export * from 'es-flag';",
  'src/pages/kit.pulse': page("  import Badge from 'kit/Badge.pulse';").replace('</button>', '</button><Badge />'),
  'src/pages/forms.pulse': page("  import { ns } from '../lib/forms.js';\n  import { out } from '../plain/forms.js';\n  const t = typeof ns + out;"),
  'src/lib/alias.js': "export const same = {}; export const aliased = 'alias';",
  'src/lib/all.ts': `import d, { tiny } from 'tiny';
import * as whole from 'tiny';
import { addA } from 'uses-store-a';
import { addB } from "uses-store-b";
import { addDeep } from 'uses-store-b/deep.js';
import { list } from 'store';
import { useOld, mode } from 'old';
import old, * as oldWhole from 'old';
import { where } from '@scope/two/sub';
import { aliased, same } from '@/lib/alias';
import { same as byPath } from './alias';
import { same as byName } from './alias.js';
export { tiny as again } from 'tiny';
export * from 'store';
export * as spaced from 'tiny';
addA(); addB(); addDeep();
const text: string = "import x from 'tiny'";
export const all = { d, tiny: tiny(), whole: [whole.default, whole.tiny()], list, useOld: useOld(), mode, old: old.other, oldWhole: oldWhole.other, where, aliased, text, oneFile: same === byPath && same === byName };
export const later = () => import('later').then((m) => m.later);
`,
  'src/pages/index.pulse': page("  import { all } from '../lib/all.ts';\n  import { tiny } from 'tiny';\n  const t = tiny();"),
  'src/pages/plain.pulse': page(''),
};

let root = '', dev: DevServer, base = '', printed: string[] = [];
const saved = { log: console.log, error: console.error };

beforeAll(async () => {
  if (GlobalRegistrator.isRegistered) await GlobalRegistrator.unregister();
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-dev-packages-'));
  writeFiles(root, files);
  console.log = console.error = (...args) => { printed.push(Bun.stripANSI(args.join(' '))); };
  const { ensureSSRDom } = await import('../src/server/ssr');
  ensureSSRDom();
  const port = 40000 + Math.floor(Math.random() * 20000);
  dev = new DevServer(createDefaultConfig({ root, srcDir: './src', pages: { dir: './src/pages' }, devServer: { port, hmr: false } }));
  await dev.start();
  base = `http://localhost:${port}`;
});
afterAll(() => {
  dev?.stop();
  Object.assign(console, saved);
  fs.rmSync(root, { recursive: true, force: true });
});

/** Load a module and all it imports as a browser does: by URL only, and each URL once. */
async function load(start: string) {
  const scan = new Bun.Transpiler({ loader: 'js' }), found = new Map<string, string>();
  const dir = fs.mkdtempSync(path.join(root, 'browser-'));
  const nameOf = (url: string) => path.join(dir, `${Bun.hash(url).toString(36)}.mjs`);
  const visit = async (url: string) => {
    if (found.has(url)) return;
    found.set(url, '');
    const response = await fetch(base + url);
    let code = await response.text();
    if (!response.ok || !/javascript/.test(response.headers.get('content-type') ?? '')) throw new Error(`${url} gave ${response.status}`);
    for (const { path: name } of scan.scanImports(code)) {
      if (!/^\.{0,2}\//.test(name)) throw new Error(`Failed to resolve module specifier "${name}" in ${url}`);
      const target = new URL(name, base + url), next = target.pathname + target.search;
      await visit(next);
      code = code.replaceAll(new RegExp(`(["'])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`, 'g'), JSON.stringify(nameOf(next)));
    }
    found.set(url, code);
  };
  await visit(start);
  for (const [url, code] of found) fs.writeFileSync(nameOf(url), code);
  return { urls: [...found.keys()], codes: found, run: () => import(nameOf(start)) };
}
const open = async (name: string) => (await fetch(base + name)).text();

test('every import of a page is a URL that works', async () => {
  expect(await open('/')).toContain('<button');
  const { urls } = await load('/__sokudo/hydrate.js?page=src%2Fpages%2Findex.pulse');
  expect(urls.some((url) => url.startsWith('/__modules/src/lib/all.ts'))).toBe(true);
});

test('packages give the values they give in a build', async () => {
  await open('/');
  const loaded = await load('/__modules/src/lib/all.ts'), module = await loaded.run();
  expect(module.all).toEqual({
    d: 'tiny default', tiny: 'tiny', whole: ['tiny default', 'tiny'],
    // One copy of `store` for two packages, a file in one of them, and the app.
    list: ['a', 'b', 'deep'],
    // CommonJS: a name, the default, and all of it.
    useOld: 'old dep', mode: 'development', old: 1, oldWhole: 1,
    where: 'browser', aliased: 'alias', text: "import x from 'tiny'", oneFile: true,
  });
  expect(module.again()).toBe('tiny');
  expect(module.spaced.default).toBe('tiny default');
  expect(module.list).toBe(module.all.list);
  expect(await module.later()).toBe('later');
});

test('every form of import and export gives what a build gives', async () => {
  await open('/forms');
  const g = globalThis as any, plain = (module: any) => JSON.parse(JSON.stringify({ ...module, ns: Object.keys(module.ns).sort(), f: module.f(), g: module.g(), up: 0, keys: Object.keys(module).sort() }));
  g.effects = 0;
  const dev = plain(await (await load('/__modules/src/lib/forms.js')).run());
  const built = await Bun.build({ entrypoints: [path.join(root, 'src/lib/forms.js')], target: 'browser', format: 'esm', outdir: path.join(root, 'built') });
  g.effects = 0;
  expect(dev).toEqual(plain(await import(built.outputs[0]!.path)));
  const plainDev = await (await load('/__modules/src/plain/forms.js')).run();
  const plainBuilt = await Bun.build({ entrypoints: [path.join(root, 'src/plain/forms.js')], target: 'browser', format: 'esm', outdir: path.join(root, 'built-plain') });
  expect(plainDev.out).toEqual((await import(plainBuilt.outputs[0]!.path)).out);
  expect(dev.out.slice(0, 3)).toEqual(['called', 'called', 'called']);
  expect(dev.out).toContain('tiny 0.1');
});

test('a package with components uses the runtime of the page', async () => {
  expect(await open('/kit')).toMatch(/<b[^>]*>.*1.*<\/b>/);
  const { urls, codes } = await load('/__sokudo/hydrate.js?page=src%2Fpages%2Fkit.pulse');
  const packages = urls.filter((url) => url.startsWith('/__sokudo/npm/')).map((url) => codes.get(url)!).join('\n');
  expect(packages).toContain('Badge');
  // With a runtime of its own, its signals would not know the ones of the page.
  expect(packages).not.toMatch(/function (createSignal|createEffect)\b/);
  expect(urls).toContain('/runtime/core.js');
});

test('pages that load at the same time all get their packages', async () => {
  fs.appendFileSync(path.join(root, 'node_modules/store/index.js'), '\n// changed');
  const names = ['index', 'kit', 'forms'];
  await Promise.all([...names, ...names, ...names].map(async (name) => {
    await open(name === 'index' ? '/' : `/${name}`);
    await load(`/__sokudo/hydrate.js?page=src%2Fpages%2F${name}.pulse`);
  }));
});

test('a package that changes is sent again, and one that does not keeps its URL', async () => {
  await open('/');
  const packages = async () => (await load('/__modules/src/lib/all.ts')).urls.filter((url) => !url.startsWith('/__modules/')).sort();
  const before = await packages();
  await open('/');
  expect(await packages()).toEqual(before);
  fs.writeFileSync(path.join(root, 'node_modules/tiny/index.js'), "export const tiny = () => 'new'; export default 'new default';");
  await open('/');
  expect(await packages()).not.toEqual(before);
  expect((await (await load('/__modules/src/lib/all.ts')).run()).all.tiny).toBe('new');
});

test('a page imports a package that no page did before', async () => {
  await open('/plain');
  writeFiles(root, { 'src/pages/plain.pulse': page("  import { later } from 'later';\n  const l = later;"), ...pkg('fresh', { 'index.js': 'export const fresh = 1;' }) });
  await open('/plain');
  await load('/__sokudo/hydrate.js?page=src%2Fpages%2Fplain.pulse');
  writeFiles(root, { 'src/pages/plain.pulse': page("  import { fresh } from 'fresh';\n  const l = fresh;") });
  await open('/plain');
  await load('/__sokudo/hydrate.js?page=src%2Fpages%2Fplain.pulse');
});

test('a package that cannot be bundled breaks only the page that uses it, and the terminal says why', async () => {
  writeFiles(root, { 'src/pages/bad.pulse': page("  import { broken } from 'broken';\n  const b = broken;") });
  printed = [];
  await open('/bad');
  expect(printed.join('\n')).toContain('missing.js');
  const bad = await load('/__sokudo/hydrate.js?page=src%2Fpages%2Fbad.pulse');
  expect([...bad.codes.values()].join('\n')).toMatch(/throw new Error\(.*broken/);
  await open('/');
  expect((await (await load('/__modules/src/lib/all.ts')).run()).all.useOld).toBe('old dep');
});

test('only packages that the app imports can be asked for', async () => {
  for (const url of ['/__sokudo/npm/x/tiny.js', '/__sokudo/npm/../../package.json', '/__modules/node_modules/tiny/index.js']) expect((await fetch(base + url)).status).toBe(404);
});
