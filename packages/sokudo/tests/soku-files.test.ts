/** Component files end in .soku. The older .pulse works next to it (docs/decisions/0021). */
import { afterAll, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { SokudoBundler } from '../src/bundler/index';
import { oldNames } from '../src/bundler/component-files';
import { startDev } from './helpers/dev';
import { writeFiles } from './helpers/fixture';

const counter = (name: string, inside = '') => `<script>\n  const [n, setN] = createSignal(0);\n</script>\n<style>button { color: red }</style>\n<div><button onClick={() => setN(n() + 1)}>${name} {n}</button>${inside}</div>`;
const files = {
  'tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
  'node_modules/kit/package.json': '{ "name": "kit", "version": "1.0.0", "exports": { "./*": "./*", "./badge": "./Badge.soku", "./like": "./Like.soku" } }',
  // A package can have both, for apps on an older version.
  'node_modules/kit/Badge.soku': '<i>kit</i>',
  'node_modules/kit/Badge.pulse': '<i>old kit</i>',
  'src/New.soku': counter('new', '<Old />').replace('<script>', "<script>\n  import Old from './Old.pulse';"),
  'src/Old.pulse': counter('old', '<Badge />').replace('<script>', "<script>\n  import Badge from 'kit/badge';"),
  'src/pages/index.soku': "<script>\n  import New from '@/New.soku';\n</script>\n<main><New /></main>",
  'src/pages/old.pulse': "<script>\n  import New from '../New.soku';\n</script>\n<main><New /></main>",
  // Its only button is in a component from the package, which is not imported by the name of its file.
  'node_modules/kit/Like.soku': counter('like'),
  'src/pages/like.soku': "<script>\n  import Like from 'kit/like';\n</script>\n<main><Like /></main>",
  'src/pages/blog/index.soku': '<main>blog</main>',
  'src/pages/blog/v0.21.soku': '<main>post</main>',
};

const roots: string[] = [];
const project = (more: Record<string, string> = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-soku-'));
  roots.push(root);
  writeFiles(root, { ...files, ...more });
  return root;
};
const config = (root: string) => createDefaultConfig({ root, srcDir: './src', outDir: './dist', publicDir: './public', pages: { dir: './src/pages' } });
const build = async (root: string) => {
  const { errors } = await new SokudoBundler(config(root)).build();
  return errors.map((error: any) => error.message);
};
const buttons = () => [...document.querySelectorAll('button')];

afterAll(() => roots.forEach((root) => fs.rmSync(root, { recursive: true, force: true })));

test('a build has the pages and components of both', async () => {
  const root = project(), dist = path.join(root, 'dist');
  expect(await build(root)).toEqual([]);
  const read = (name: string) => fs.readFileSync(path.join(dist, name), 'utf8').replace(/<!--.*?-->/g, '');
  expect(read('index.html')).toMatch(/new 0<\/button><div[^>]*><button[^>]*>old 0<\/button><i>kit<\/i>/);
  for (const [page, after] of [['index.html', ['new 1', 'old 1']], ['old/index.html', ['new 1', 'old 1']], ['like/index.html', ['like 1']]] as const) {
    document.body.innerHTML = `<div id="app">${/<div id="app">([^]*?<\/main>)/.exec(fs.readFileSync(path.join(dist, page), 'utf8'))![1]}</div>`;
    await import(path.join(dist, /<script type="module" src="([^"]+)"/.exec(read(page))![1]!));
    buttons().forEach((button) => button.click());
    expect(buttons().map((button) => button.textContent)).toEqual([...after]);
  }
  expect([read('blog/index.html').includes('blog'), read('blog/v0.21/index.html').includes('post')]).toEqual([true, true]);
});

test('sokudo dev has them too', async () => {
  const root = project({ 'src/pages/docs.pulse': '<main>hidden</main>', 'src/pages/docs/index.soku': '<main>shown</main>' }), dev = await startDev(config(root));
  try {
    for (const url of ['/', '/old']) {
      expect((await dev.open(url)).problems).toEqual([]);
      buttons().forEach((button) => button.click());
      expect(buttons().map((button) => button.textContent)).toEqual(['new 1', 'old 1']);
    }
    for (const [url, text] of [['/blog', 'blog'], ['/blog/', 'blog'], ['/blog/v0.21', 'post'], ['/docs', 'shown']]) expect(await dev.get(url!)).toContain(`<main>${text}</main>`);
    expect(dev.printed.join('\n')).toContain('src/pages/docs.pulse is not shown, because src/pages/docs/index.soku has the same address');
    for (const url of ['/none', '//', '/New']) expect([url, (await fetch(dev.base + url)).status]).toEqual([url, url === '//' ? 200 : 404]);

    const socket = new WebSocket(`${dev.base.replace('http', 'ws')}/__sokudo_hmr`), told: string[] = [];
    socket.onmessage = ({ data }) => { told.push(JSON.parse(String(data)).type); };
    await new Promise((resolve) => { socket.onopen = resolve; });
    fs.writeFileSync(path.join(root, 'src/pages/blog/index.soku'), '<main>saved</main>');
    for (let i = 0; i < 100 && !told.includes('full-reload'); i++) await Bun.sleep(20);
    socket.close();
    expect(told).toContain('full-reload');
    expect(await dev.get('/blog')).toContain('<main>saved</main>');

    // A page that gets the new name while it runs.
    fs.renameSync(path.join(root, 'src/pages/old.pulse'), path.join(root, 'src/pages/old.soku'));
    expect((await dev.open('/old')).problems).toEqual([]);
    expect(buttons().map((button) => button.textContent)).toEqual(['new 0', 'old 0']);
  } finally {
    dev.stop();
  }
});

test('one component with both endings stops, and says which files they are', async () => {
  const root = project({ 'src/Old.soku': '<b>copy</b>' });
  expect(await build(root)).toEqual([`Sokudo Error: Old.pulse and Old.soku are in the same folder. Keep one of them (${root}/src/Old.pulse)`]);
  const page = project({ 'src/pages/old.soku': '<b>copy</b>' });
  expect((await build(page)).join('\n')).toContain('are in the same folder. Keep one of them');
  const dev = await startDev(config(page));
  try { expect(await dev.get('/old')).toContain('old.soku and old.pulse are in the same folder'); } finally { dev.stop(); }
});

test('a linked package can have both endings, and a folder with settings cannot', async () => {
  const kit = { 'package.json': '{ "name": "ui-kit", "version": "1.0.0", "exports": { "./*": "./*" } }', 'Btn.soku': '<script>let n = 0;</script><button onClick={() => n++}>kit {n}</button>', 'Btn.pulse': counter('old kit') };
  const page = "<script>\n  import Btn from 'ui-kit/Btn.soku';\n</script>\n<main><Btn /></main>";
  // In the project, as where the root of a workspace is the app, and next to it.
  for (const [app, packages] of [['.', 'packages/ui-kit'], ['apps/web', 'packages/ui-kit']] as const) {
    const at = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-soku-')), root = path.join(at, app);
    roots.push(at);
    writeFiles(at, { 'package.json': '{ "name": "all" }', ...Object.fromEntries(Object.entries(kit).map(([name, text]) => [path.join(packages, name), text])) });
    writeFiles(root, { 'package.json': '{ "name": "web" }', 'src/pages/index.soku': page });
    fs.mkdirSync(path.join(root, 'node_modules'));
    fs.symlinkSync(path.join(at, packages), path.join(root, 'node_modules/ui-kit'));
    expect([app, await build(root)]).toEqual([app, []]);
    const html = fs.readFileSync(path.join(root, 'dist/index.html'), 'utf8');
    document.body.innerHTML = `<div id="app">${/<div id="app">([^]*?<\/main>)/.exec(html)![1]}</div>`;
    await import(path.join(root, 'dist', /<script type="module" src="([^"]+)"/.exec(html)![1]!));
    buttons()[0]!.click();
    await Bun.sleep(1);
    expect(buttons().map((button) => button.textContent)).toEqual(['kit 1']);
    const dev = await startDev(config(root));
    try { expect((await dev.open('/')).problems).toEqual([]); } finally { dev.stop(); }
  }
  const settings = project({ 'src/package.json': '{ "type": "module" }', 'src/Old.soku': '<b>copy</b>' });
  expect((await build(settings)).join()).toContain('Keep one of them');
});

test('an import of a file that is not there says so, and what it is called now', async () => {
  expect(await build(project({ 'src/pages/blog/index.soku': "<script>\n  import Gone from './Gone.soku';\n</script>\n<Gone />" }))).toEqual(['there is no ./Gone.soku (src/pages/blog/index.soku:2:21)']);
  const root = project();
  fs.renameSync(path.join(root, 'src/Old.pulse'), path.join(root, 'src/Old.soku'));
  expect(await build(root)).toEqual(['there is no ./Old.pulse, but there is Old.soku (src/New.soku:2:20)']);
});

test('a mistake that Bun finds has its place in the file', async () => {
  expect(await build(project({ 'src/Old.pulse': '<b>x</b>', 'src/New.soku': "<script>\n  import { a } from './a';\n</script>\n<p>{a}</p>", 'src/a.ts': 'export const b = 1;' }))).toEqual([expect.stringMatching(/src\/New\.soku:2:\d+\)$/)]);
});

test('names that end in .pulse give one warning, in a build and in sokudo dev', async () => {
  const advice = 'in .pulse, which stops working in the release after v0.21. Change it to .soku with: bunx sokudo convert', message = `this name ends ${advice}`;
  const warnings = async (root: string) => (await new SokudoBundler(config(root)).build()).warnings;
  // Old.pulse and pages/old.pulse, and not Badge.pulse of the package.
  const root = project();
  expect(await warnings(root)).toEqual([{ file: 'src/Old.pulse', message: `this name and 1 more end ${advice}` }]);
  const dev = await startDev(config(root));
  try { expect(dev.printed.filter((line) => line.includes('.pulse'))).toEqual([expect.stringMatching(/⚠ src\/Old\.pulse +this name and 1 more end in \.pulse, which stops working/)]); } finally { dev.stop(); }

  // A file that no page uses, a component outside src, and pages in a folder of their own.
  const only = (more: Record<string, string>) => { const at = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-soku-')); roots.push(at); writeFiles(at, more); return at; };
  const page = '<main>page</main>';
  expect(await warnings(only({ 'src/pages/index.soku': page, 'src/Unused.pulse': '<b>x</b>' }))).toEqual([{ file: 'src/Unused.pulse', message }]);
  expect(await warnings(only({ 'shared/Card.pulse': '<b>x</b>', 'src/pages/index.soku': "<script>\n  import Card from '../../shared/Card.pulse';\n</script>\n<main><Card /></main>" }))).toEqual([{ file: 'shared/Card.pulse', message }]);
  const elsewhere = only({ 'pages/index.pulse': page });
  expect(await oldNames({ ...config(elsewhere), pages: { dir: './pages' } })).toEqual({ file: 'pages/index.pulse', message });

  // With the new names, and with an old copy in a package, there is nothing to say.
  const done = only({ 'src/pages/index.soku': page, 'src/node_modules/kit/Badge.pulse': '<i>x</i>' });
  expect(await warnings(done)).toEqual([]);
});
