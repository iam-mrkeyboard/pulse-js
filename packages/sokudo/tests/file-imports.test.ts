/** Images, texts and data that code imports: the same in a build and in `sokudo dev` (#193, #194). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as acorn from 'acorn';
import { walk } from 'estree-walker';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { createDefaultConfig } from '../src/bundler/types';
import { SokudoBundler } from '../src/bundler/index';
import { previewResponse } from '../src/cli/preview';
import { DevServer } from '../src/server/dev-server';
import { ensureSSRDom } from '../src/server/ssr';
import { writeFiles } from './helpers/fixture';

/** Large enough to be compressed, and not valid as text. */
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(3000, 0xff)]), SVG = '<svg xmlns="http://www.w3.org/2000/svg"/>\n';

const files = {
  'package.json': '{ "name": "app", "type": "module" }',
  'tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
  'node_modules/icons/package.json': '{ "name": "icons", "type": "module", "main": "index.js" }',
  'node_modules/icons/index.js': "import star from './star.svg'; export { star };",
  'node_modules/icons/star.svg': SVG.replace('/>', '><!-- star --></svg>'),
  'node_modules/icons/moon.svg': SVG.replace('/>', '><!-- moon --></svg>'),
  'src/icon.svg': SVG,
  'src/text.svg': SVG,
  'src/later.txt': SVG,
  'src/data/readme.txt': 'a "text"\n',
  'src/data/site.toml': 'title = "toml"\nclass = "a word of JavaScript"\n[author]\nname = "Ana"\n',
  'src/data/nav.yaml': 'first: 1\n"with-dash": 2\n',
  'src/data/list.json': '[1, 2, 3]',
  'src/data/site.json': '{ "title": "json", "default": "a key" }',
  'src/data/text.json': '{ "title": "json", "default": "a key" }',
  'src/data/notes.jsonc': '{ /* a comment */ "n": 1, }',
  'src/data/private.txt': 'nobody imports this',
  'src/data/model.glb': 'any other file',
  'src/lib/words.js': "import { batch } from 'sokudo/runtime'; export const words = ['code'];",
  'src/lib/data.ts': `import site, { title, author } from '../data/site.toml';
import nav, { first } from '@/data/nav.yaml';
import * as all from '../data/site.json';
import list from '../data/list.json' with { type: 'json' };
import notes from '../data/notes.jsonc';
import model from '../data/model.glb';
import source from './words.js' with { type: 'text' };
import raw from '../data/text.json' with { "type": "text" };
import { star } from 'icons';
import version, { name as pkg } from 'icons/package.json' with { type: 'json' };
import moon from 'icons/moon.svg' with { type: 'text' };
const sample = "import a from './a.svg' with { type: 'text' }";
export { title as again } from '../data/site.toml';
export const text: string = [site.title, title, author.name, site.class, first, nav['with-dash'], all.title, all.default.title, list.join('+'), notes.n, source, raw.length, version.name + pkg, moon.length, sample].join('|');
export const urls: string[] = [model, star];`,
  'src/components/Empty.pulse': '',
  'src/components/Blank.pulse': '\n  \n',
  'src/components/Logo.pulse': "<script>\n  import logo from '../img/logo.png';\n</script>\n<img src={logo} alt=\"logo\" />",
  'src/pages/index.pulse': `<script>
  import icon from '../icon.svg';
  import markup from '../text.svg' with { type: 'text' };
  import readme from '../data/readme.txt';
  import { text, urls } from '../lib/data';
  import Logo from '../components/Logo.pulse';
  import Empty from '../components/Empty.pulse';
  import Blank from '../components/Blank.pulse';
  const [n, setN] = createSignal(0);
  const [late, setLate] = createSignal('');
  const load = () => import('../later.txt').then((m) => setLate(m.default));
</script>
<main><Logo /><Empty /><Blank /><img src={icon} alt="icon" /><img src={urls[0]} alt="" /><img src={urls[1]} alt="" /><pre>{markup}</pre><p>{readme}</p><p>{text}</p><button onClick={() => setN(n() + 1)}>{n}</button><button onClick={load}>{late}</button></main>`,
  'src/pages/blog/post.pulse': "<script>\n  import Logo from '../../components/Logo.pulse';\n  import photo from '../../img/photo.png';\n</script>\n<main><Logo /><img src={photo} alt=\"\" /></main>",
};
const TEXT = "toml|toml|Ana|a word of JavaScript|1|2|json|json|1+2+3|1|import { batch } from 'sokudo/runtime'; export const words = ['code'];|39|iconsicons|60|import a from './a.svg' with { type: 'text' }";

const roots: string[] = [];
const project = (more: Record<string, string> = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-files-'));
  roots.push(root);
  writeFiles(root, { ...files, ...more });
  fs.mkdirSync(path.join(root, 'src/img'));
  fs.writeFileSync(path.join(root, 'src/img/logo.png'), PNG);
  fs.writeFileSync(path.join(root, 'src/img/photo.png'), Buffer.concat([PNG, PNG]));
  return root;
};
const config = (root: string, more = {}) => createDefaultConfig({ root, srcDir: './src', outDir: './dist', publicDir: './public', pages: { dir: './src/pages' }, ...more });
const images = (html: string) => [...html.matchAll(/<img[^>]* src="([^"]+)"/g)].map((m) => m[1]!);
const bytes = async (response: Response) => Buffer.from(await response.arrayBuffer());

// The preload gives the tests a DOM whose fetch is not the real one. The server makes its own.
if (GlobalRegistrator.isRegistered) await GlobalRegistrator.unregister();
ensureSSRDom();
afterAll(() => roots.forEach((root) => fs.rmSync(root, { recursive: true, force: true })));

/** Run the page's script on what the server sent. */
async function clicks(html: string, script: string) {
  const { error, warn } = console, problems: string[] = [];
  document.body.innerHTML = `<div id="app">${/<div id="app">([^]*?<\/main>)/.exec(html)![1]}</div>`;
  console.error = console.warn = (...args) => { problems.push(args.join(' ')); };
  try { await import(script); } finally { Object.assign(console, { error, warn }); }
  const [count, load] = document.querySelectorAll('button');
  count!.click();
  load!.click();
  await Bun.sleep(20);
  return { problems, images: images(document.body.innerHTML), text: document.querySelector('p + p')!.textContent, count: count!.textContent, late: load!.textContent };
}

describe('a build', () => {
  for (const minify of [true, false]) test(`${minify ? '' : 'not '}minified, has the files, and pages in any folder find them`, async () => {
    const root = project({ 'public/assets/photo-20241212.jpg': 'the name only looks like a hash' });
    const result = await new SokudoBundler(config(root, { build: { minify } })).build();
    expect(result.errors).toEqual([]);
    const dist = path.join(root, 'dist'), read = (name: string) => fs.readFileSync(path.join(dist, name), 'utf8'), home = read('index.html');
    const [logo, icon, model, star] = images(home);
    for (const [url, name] of [[logo, 'logo.png'], [icon, 'icon.svg'], [model, 'model.glb'], [star, 'star.svg']]) {
      expect(url).toMatch(new RegExp(`^/assets/${name!.replace('.', '-[a-z0-9]{8}\\.')}$`));
    }
    // The page without a script has no other way to get it.
    const [same, photo] = images(read('blog/post/index.html'));
    expect(same).toBe(logo!);
    expect(fs.readFileSync(path.join(dist, photo!)).length).toBe(PNG.length * 2);
    expect(fs.readFileSync(path.join(dist, logo!))).toEqual(PNG);
    expect(read(icon!)).toBe(SVG);
    // Read as text, compressed copies of an image would be broken.
    expect(fs.readdirSync(path.join(dist, 'assets')).filter((name) => /^(logo|icon|model|star)/.test(name)).sort()).toEqual([icon, logo, model, star].map((url) => path.basename(url!)).sort());
    expect(home).toContain(`<pre>${SVG.replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</pre>`);
    expect(home).toContain(`<p>${TEXT}</p>`);
    const { files: record } = JSON.parse(read('.sokudo-files.json')), { scripts } = JSON.parse(read('manifest.json'));
    expect(record).toContain(logo!.slice(1));
    expect(scripts.every((script: any) => script.path.endsWith('.js'))).toBe(true);

    expect(await clicks(home, path.join(dist, /<script type="module" src="([^"]+)"/.exec(home)![1]!))).toEqual({ problems: [], images: [logo!, icon!, model!, star!], text: TEXT, count: '1', late: SVG });

    const send = (url: string) => previewResponse(dist, {}, new Request(`http://localhost${url}`), ['assets/photo-20241212.jpg']);
    expect(send(logo!).headers.get('cache-control')).toContain('immutable');
    expect(send('/assets/photo-20241212.jpg').headers.get('cache-control')).toBe('no-cache');
    expect(await bytes(send(logo!))).toEqual(PNG);

    // The next build removes what no page uses any more.
    fs.writeFileSync(path.join(root, 'src/components/Logo.pulse'), '<b>logo</b>');
    expect((await new SokudoBundler(config(root, { build: { minify } })).build()).errors).toEqual([]);
    expect([logo!, icon!].map((url) => fs.existsSync(path.join(dist, url)))).toEqual([false, true]);
  });
});

describe('sokudo dev', () => {
  let root = '', dev: DevServer, base = '';
  const saved = { log: console.log, error: console.error }, printed: string[] = [];
  beforeAll(async () => {
    root = project();
    console.log = console.error = (...args) => { printed.push(Bun.stripANSI(args.join(' '))); };
    const port = 40000 + Math.floor(Math.random() * 20000);
    dev = new DevServer(config(root, { devServer: { port, hmr: true } }));
    await dev.start();
    base = `http://localhost:${port}`;
  });
  afterAll(() => { dev?.stop(); Object.assign(console, saved); });
  const get = async (url: string) => (await fetch(base + url)).text();

  /** Save the page's script and all it imports, as a browser loads them. Returns the file to run. */
  async function save(entry: string): Promise<{ file: string; failed: string[] }> {
    const folder = fs.mkdtempSync(path.join(root, 'browser-')), files = new Map<string, string>(), failed: string[] = [];
    const visit = async (url: string): Promise<string> => {
      const known = files.get(url);
      if (known) return known;
      const file = path.join(folder, `${files.size}.mjs`);
      files.set(url, file);
      const response = await fetch(new URL(url, base));
      if (!response.ok || !response.headers.get('content-type')?.includes('javascript')) failed.push(`${url} ${response.status}`);
      let code = await response.text();
      for (const { path: name } of new Bun.Transpiler({ loader: 'js' }).scanImports(code)) {
        const next = await visit(new URL(name, new URL(url, base)).href.replace(base, ''));
        code = code.replaceAll(new RegExp(`(["'])${RegExp.escape(name)}\\1`, 'g'), JSON.stringify(next));
      }
      // Chrome refuses a module with a type it does not know, or JavaScript that says it is JSON.
      walk(acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' }) as any, { enter(node: any) { if (node.attributes?.length || (node.type === 'ImportExpression' && node.options)) failed.push(`${url} has a type`); } });
      fs.writeFileSync(file, code);
      return file;
    };
    return { file: await visit(entry), failed };
  }

  test('the browser gets every file that a build accepts, with the same result', async () => {
    const home = await get('/'), [logo, icon, model, star] = images(home);
    expect(home).toContain(`<p>${TEXT}</p>`);
    for (const url of [logo, icon, model, star]) expect(url).toMatch(/^\/__sokudo\/asset\/\w+-[a-z0-9]{8}\.\w+$/);
    const image = await fetch(base + logo);
    expect([image.headers.get('content-type'), await bytes(image)]).toEqual(['image/png', PNG]);
    expect((await fetch(base + icon)).headers.get('content-type')).toContain('image/svg+xml');
    const { file, failed } = await save(/<script type="module" src="(\/__sokudo\/hydrate[^"]+)"/.exec(home)![1]!);
    expect(failed).toEqual([]);
    expect(await clicks(home, file)).toEqual({ problems: [], images: [logo!, icon!, model!, star!], text: TEXT, count: '1', late: SVG });
    expect(printed.filter((line) => line.includes('✗'))).toEqual([]);
  });

  test('a type in a lazy import goes along too', async () => {
    fs.writeFileSync(path.join(root, 'src/pages/lazy.pulse'), "<script>\n  const load = () => import('../text.svg', { with: { type: 'text' } });\n</script>\n<button onClick={load}>x</button>");
    const code = await get('/__modules/src/pages/lazy.pulse');
    expect(code).toContain('import("/__modules/src/text.svg?type=text")');
    expect(await get('/__modules/src/text.svg?type=text')).toContain('<svg');
    // One file of a package, as an image and as text. Bun 1.4 gives the first of the two for both.
    if (!Bun.semver.satisfies(Bun.version, '>=1.5.0')) return;
    fs.writeFileSync(path.join(root, 'src/pages/both.pulse'), "<script>\n  import url from 'icons/star.svg';\n  import text from 'icons/star.svg' with { type: 'text' };\n</script>\n<p title={url}>{text}</p>");
    const urls = [...(await get('/__modules/src/pages/both.pulse')).matchAll(/from "(\/__sokudo\/npm\/[^"]+)"/g)].map((m) => m[1]!);
    const [url, text] = await Promise.all(urls.map(async (url) => (await import((await save(url)).file)).default));
    expect(url).toContain('/__sokudo/asset/star-');
    expect(text).toContain('<!-- star -->');
  });

  test('a changed file is new when the page loads again', async () => {
    const [, icon] = images(await get('/')), changed = SVG.replace('/>', '><!-- new --></svg>');
    fs.writeFileSync(path.join(root, 'src/icon.svg'), changed);
    fs.writeFileSync(path.join(root, 'src/data/readme.txt'), 'another text');
    // Also when the browser asks for it before the server renders a page with it.
    expect(await get(/"(\/__sokudo\/asset\/[^"]+)"/.exec(await get('/__modules/src/icon.svg'))![1]!)).toBe(changed);
    const home = await get('/');
    expect(images(home)[1]).not.toBe(icon);
    expect(await get(images(home)[1]!)).toBe(changed);
    expect(home).toContain('another text');
    expect(await get('/__modules/src/data/readme.txt')).toContain('another text');
    await Bun.sleep(300);
    expect(printed.filter((line) => /readme\.txt|icon\.svg/.test(line)).map((line) => /changed, the page reloads/.test(line))).toEqual([true, true]);
  });

  test('a file that no code imports stays private, and so does the path of the project', async () => {
    await get('/__modules/src/lib/data.ts');
    for (const url of ['/__modules/src/data/private.txt', '/__modules/src/data/private.txt?type=text', '/__modules/package.json?type=text', '/__modules/src/components/Logo.pulse/../../data/private.txt']) expect([url, (await fetch(base + url)).status]).toEqual([url, 404]);
    expect((await fetch(`${base}/__modules/src/data/site.toml`)).status).toBe(200);
    expect(await get('/__modules/src/data/site.toml')).not.toContain(path.basename(root));
  });

  test('only types of a file are taken from a URL, and not one that runs it', async () => {
    fs.writeFileSync(path.join(root, 'src/lib/run.js'), 'globalThis.ran = true; export default () => 1;');
    fs.writeFileSync(path.join(root, 'src/pages/run.pulse'), "<script>\n  import run from '../lib/run.js';\n</script>\n<p>{typeof run}</p>");
    await get('/__modules/src/pages/run.pulse');
    expect(await get('/__modules/src/lib/run.js?type=macro')).toContain('globalThis.ran');
  });
});
