/** `import './styles.css'` in a component: the CSS is in the page's stylesheet, in a build and in `sokudo dev` (#152). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { createDefaultConfig } from '../src/bundler/types';
import { SokudoBundler } from '../src/bundler/index';
import { joinCss } from '../src/server/css-files';
import { DevServer } from '../src/server/dev-server';
import { ensureSSRDom } from '../src/server/ssr';
import { writeFiles } from './helpers/fixture';

const files = {
  'package.json': '{ "name": "app", "type": "module" }',
  'node_modules/kit/package.json': '{ "name": "kit", "sideEffects": false, "exports": { "./css": "./kit.css", "./widget": "./widget.js" } }',
  'node_modules/kit/kit.css': '@font-face { font-family: Kit; src: url(./files/kit.woff2?v=1#x) format("woff2") }\n.kit { color: teal }',
  'node_modules/kit/files/kit.woff2': 'the font',
  'node_modules/kit/widget.js': "import './widget.css'; export const widget = 'widget';",
  'node_modules/kit/widget.css': '.widget { color: navy }',
  'node_modules/norm/package.json': '{ "name": "norm", "main": "norm.css" }',
  'node_modules/norm/norm.css': 'html { line-height: 1 }',
  'src/styles.css': "@import 'https://fonts.test/css?a=1;b=2';\n@import 'norm';\n@import './parts/base.css' print;\np { color: red; background: url(img/dot.png) }\ni { background: url(/abs.png) }\nu { mask: url(#here) }\n",
  'src/parts/base.css': 'q { background: url("../img/dot.png") }',
  'src/img/dot.png': 'the dot',
  'src/lib/theme.ts': "import '../theme.css'; export const theme: string = 'dark';",
  'src/theme.css': '.theme { color: gold }',
  'src/components/Card.pulse': "<script>\n  import '../card.css';\n</script>\n<b class=\"card\">card</b>\n<style>b { color: tan }</style>",
  'src/card.css': '.card { color: pink }',
  'src/pages/index.pulse': "<script>\n  import '../styles.css';\n  import 'kit/css';\n  import { widget } from 'kit/widget';\n  import { theme } from '../lib/theme';\n  import Card from '../components/Card.pulse';\n  const [n, setN] = createSignal(0);\n</script>\n<p>{widget} {theme}</p><Card /><button onClick={() => setN(n() + 1)}>{n}</button>\n<style>p { color: black }</style>",
  'src/pages/static.pulse': "<script>\n  import '../styles.css';\n</script>\n<p>static</p>",
  'src/empty.css': '',
  'src/pages/empty.pulse': "<script>\n  import '../empty.css';\n</script>\n<p>empty</p>",
  'src/pages/none.pulse': '<p>none</p>',
};

const roots: string[] = [];
const project = (more: Record<string, string> = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-css-'));
  roots.push(root);
  writeFiles(root, { ...files, ...more });
  return root;
};
const config = (root: string, more = {}) => createDefaultConfig({ root, srcDir: './src', outDir: './dist', publicDir: './public', pages: { dir: './src/pages' }, ...more });
/** Where each text is in the CSS. They have to be there, in this order. */
const inOrder = (css: string, texts: string[]) => {
  const at = texts.map((text) => css.replace(/\s+/g, '').indexOf(text.replace(/\s+/g, '')));
  expect(at.every((n) => n >= 0) || `${texts.filter((_, i) => at[i] < 0)} missing in ${css}`).toBe(true);
  expect(at).toEqual([...at].sort((a, b) => a - b));
};
const order = ['@import', 'line-height:1', '@media print', 'color:red', 'font-family:Kit', '.kit{', '.widget{', '.theme{', '.card{', 'color:tan'];

// The preload gives the tests a DOM whose fetch is not the real one. The server makes its own.
if (GlobalRegistrator.isRegistered) await GlobalRegistrator.unregister();
ensureSSRDom();
afterAll(() => roots.forEach((root) => fs.rmSync(root, { recursive: true, force: true })));

describe('a build', () => {
  for (const minify of [true, false]) {
    test(`has imported CSS in the page's stylesheet, ${minify ? '' : 'not '}minified`, async () => {
      const root = project(), result = await new SokudoBundler(config(root, { build: { minify } })).build();
      expect(result.errors).toEqual([]);
      const read = (name: string) => fs.readFileSync(path.join(root, 'dist', name), 'utf8');
      const sheets = (html: string) => [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]!);
      const [home, still, none] = ['index.html', 'static/index.html', 'none/index.html'].map((name) => sheets(read(name)));
      expect([home!.length, still!.length, none!.length]).toEqual([1, 1, 0]);
      const css = read(home![0]!);
      inOrder(css, order);
      expect(css.trimStart()).toMatch(/^@import/);
      expect(css).toMatch(/a=1;b=2/);
      expect(css).toContain('/abs.png');
      expect(css).toContain('#here');
      expect(read(still![0]!)).toContain('red');
      expect(read(still![0]!)).not.toContain('teal');
      // The font and the image are there too, each once.
      const urls = [...css.matchAll(/url\(["']?(\/assets\/[^"')]+)/g)].map((m) => m[1]!);
      expect(urls.find((url) => url.includes('kit'))).toMatch(/^\/assets\/kit-[0-9a-f]{8}\.woff2\?v=1#x$/);
      expect(new Set(urls.filter((url) => url.includes('dot'))).size).toBe(1);
      for (const url of urls) expect(read(url.replace(/[?#].*/, ''))).toMatch(/^the (font|dot)$/);
      const record = JSON.parse(read('.sokudo-files.json')).files;
      for (const url of [home![0]!, still![0]!, ...urls]) expect(record).toContain(url.slice(1).replace(/[?#].*/, ''));
      // No CSS in a script, and none is written that no page uses.
      expect(fs.readdirSync(path.join(root, 'dist/assets')).filter((name) => name.endsWith('.css')).sort()).toEqual([home![0]!, still![0]!].map((url) => path.basename(url)).sort());
      expect(read('static/index.html')).not.toContain('<script');
    });
  }

  test('a mistake in a CSS file names the file and line, and nothing is written', async () => {
    for (const [name, css, problem] of [['styles.css', 'p { color: red }\n.a:: { color: red }\n', /src\/styles\.css:2:/], ['styles.css', "@import './nope.css';", /src\/styles\.css:1:.*nope\.css/]] as const) {
      const root = project({ [`src/${name}`]: css }), result = await new SokudoBundler(config(root)).build();
      expect(result.success).toBe(false);
      expect(result.errors.map((e: any) => e.message).join('\n')).toMatch(problem);
      expect(fs.existsSync(path.join(root, 'dist/index.html'))).toBe(false);
    }
  });

  test('a rule in a package that no browser knows is left out, also when a CSS file imports it', async () => {
    const root = project({ 'node_modules/norm/norm.css': 'html { line-height: 1; *zoom: 1 }\nmain { display: block }' }), warned: string[] = [], { warn } = console;
    console.warn = (...args) => { warned.push(args.join(' ')); };
    const result = await new SokudoBundler(config(root)).build().finally(() => { console.warn = warn; });
    expect(result.errors).toEqual([]);
    const name = fs.readdirSync(path.join(root, 'dist/assets')).find((file) => /^page-static-.*\.css$/.test(file))!;
    inOrder(fs.readFileSync(path.join(root, 'dist/assets', name), 'utf8'), ['@import', 'main{display:block}', 'color:red']);
    expect(warned.join('\n')).toContain('node_modules/norm/norm.css:1');
  });

  test('an import from the web comes first, with the layers before it', () => {
    const css = joinCss(['a{b:c}', '@layer x, y;\n@import "https://a.test/a;b.css" layer(x);\np{q:r}', '@layer z;\ni{j:k}', 'a{b:c}']);
    expect(css).toBe('@layer x, y;\n@import "https://a.test/a;b.css" layer(x);\na{b:c}\np{q:r}\n@layer z;\ni{j:k}\n');
  });

  test('names from a CSS module are refused with advice', async () => {
    const root = project({ 'src/pages/index.pulse': "<script>\n  import s from '../a.module.css';\n</script>\n<p class={s.a}>x</p>", 'src/a.module.css': '.a { color: red }' });
    const result = await new SokudoBundler(config(root)).build();
    expect(result.errors.map((e: any) => e.message).join('\n')).toMatch(/a\.module\.css.*<style>/);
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
  const sheet = async (page: string) => (await get(page)).match(/<link rel="stylesheet" href="([^"]+)">/)?.[1];

  test('a page has the same CSS as in a build, with its files', async () => {
    const css = await get((await sheet('/'))!);
    inOrder(css, order);
    const url = css.match(/url\(["']?([^"')]*kit\.woff2)\?v=1#x/)![1]!;
    expect(await get(url)).toBe('the font');
    expect((await fetch(base + url.replace(/[^/]+$/, 'other.woff2'))).status).toBe(404);
    expect(await get((await sheet('/static'))!)).toContain('red');
    expect(await sheet('/none')).toBeUndefined();
    expect(await get('/none')).not.toContain('undefined');
  });

  test('the modules of the page do not ask for CSS', async () => {
    await get('/');
    for (const url of ['/__modules/src/pages/index.pulse', '/__modules/src/lib/theme.ts', '/__modules/src/components/Card.pulse']) {
      const response = await fetch(base + url), code = await response.text();
      expect([url, response.status, /\.css|kit\/css/.test(code)]).toEqual([url, 200, false]);
    }
  });

  test('saving a CSS file changes the stylesheet, also of a page that is open', async () => {
    const open = (await sheet('/'))!;
    fs.writeFileSync(path.join(root, 'src/parts/base.css'), 'q { color: purple }');
    fs.writeFileSync(path.join(root, 'src/theme.css'), '.theme { color: olive }');
    const css = await get(open);
    expect(css).toContain('purple');
    expect(css).toContain('olive');
    expect(css).not.toContain('gold');
    // The first rule in an empty file shows too.
    const empty = (await sheet('/empty'))!;
    fs.writeFileSync(path.join(root, 'src/empty.css'), 'p { color: teal }');
    expect(await get(empty)).toContain('teal');
    // While it has a mistake, the page keeps its styles, and the terminal says what is wrong.
    fs.writeFileSync(path.join(root, 'src/theme.css'), '.theme { color: olive }\n}');
    expect(await get(open)).toContain('olive');
    expect(printed.join('\n')).toContain('src/theme.css:2:');
  });
});
