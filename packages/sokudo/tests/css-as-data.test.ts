/** CSS that is imported as text or as a file is data, and not in the page's stylesheet (#223). */
import { afterAll, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { SokudoBundler } from '../src/bundler/index';
import { startDev } from './helpers/dev';
import { writeFiles } from './helpers/fixture';

const RAW = '.raw { color: red; /* "a" `b` ${c} \\d é */ }\n';
const files = {
  'tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
  'node_modules/theme/package.json': '{ "name": "theme", "version": "1.0.0" }',
  'node_modules/theme/theme.css': '.theme { gap: 1px }',
  'src/raw.css': RAW,
  'src/sheet.css': '.sheet { color: blue }',
  // Both a stylesheet and data, in an order that is not that of the page.
  'src/both.css': '.both { top: 1px }',
  'src/lib/data.ts': `import '../both.css';
import type { Nothing } from './nothing';
import both from '../both.css' with { type: 'text' };
import raw from '@/raw.css' with { "type": "text" };
import theme from 'theme/theme.css' with { type: 'text' };
const sample: string = "import a from '../sheet.css' with { type: 'text' }";
export { default as again } from '../raw.css' with { type: 'text' };
export const all: string = [both, raw, theme, sample.length].join('|');`,
  'src/pages/index.pulse': `<script>
  import { all, again } from '../lib/data';
  import url from '../raw.css' with { type: 'file' };
  import raw from '../raw.css' with { type: 'text' };
  import '../sheet.css';
  const [late, setLate] = createSignal('');
  const load = () => import('../raw.css', { with: { type: 'text' } }).then((m) => setLate(m.default));
</script>
<main><pre>{raw}</pre><pre>{all}</pre><pre>{again}</pre><a href={url}>css</a><button onClick={load}>{late}</button></main>`,
  'src/pages/plain.pulse': "<script>import css from '../raw.css' with { type: 'text' };</script>\n<pre>{css}</pre>",
};
const ALL = `.both { top: 1px }|${RAW}|.theme { gap: 1px }|50`;

const roots: string[] = [];
const project = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-css-data-'));
  roots.push(root);
  writeFiles(root, files);
  return root;
};
const config = (root: string, more = {}) => createDefaultConfig({ root, srcDir: './src', outDir: './dist', publicDir: './public', pages: { dir: './src/pages' }, ...more });
const shown = () => [...document.querySelectorAll('pre, button')].map((el) => el.textContent);
const show = (html: string) => { document.body.innerHTML = `<div id="app">${/<div id="app">([^]*?<\/main>)/.exec(html)![1]}</div>`; };

afterAll(() => roots.forEach((root) => fs.rmSync(root, { recursive: true, force: true })));

for (const minify of [true, false]) test(`a build${minify ? '' : ' that is not minified'} has its text, and only the stylesheets in the page's CSS`, async () => {
  const root = project(), dist = path.join(root, 'dist'), read = (name: string) => fs.readFileSync(path.join(dist, name), 'utf8');
  const result = await new SokudoBundler(config(root, { build: { minify } })).build();
  expect(result.errors).toEqual([]);
  const html = read('index.html');
  show(html);
  expect(shown()).toEqual([RAW, ALL, RAW, '']);
  const url = document.querySelector('a')!.getAttribute('href')!;
  expect(url).toMatch(/^\/assets\/raw-[a-z0-9]{8}\.css$/);
  expect(read(url)).toBe(RAW);
  const css = read(/<link rel="stylesheet" href="([^"]+)"/.exec(html)![1]!);
  expect([css.includes('.sheet'), css.includes('.both'), css.includes('.raw'), css.includes('.theme')]).toEqual([true, true, false, false]);
  expect(read('plain/index.html')).not.toContain('rel="stylesheet"');

  const script = /<script type="module" src="([^"]+)"/.exec(html)![1]!;
  await import(path.join(dist, script));
  document.querySelector('button')!.click();
  await Bun.sleep(20);
  expect([shown(), document.querySelector('a')!.getAttribute('href')]).toEqual([[RAW, ALL, RAW, RAW], url]);
  // As Bun does for other files, a script that is not minified names it from the folder where the build runs.
  const names = fs.readdirSync(path.join(dist, 'assets')).filter((name) => name.endsWith('.js')).flatMap((name) => read(`assets/${name}`).match(/css-(?:text|file):\S/g) ?? []);
  expect([names.length > 0, names.some((name) => name.endsWith('/'))]).toEqual([!minify, false]);
});

test('sokudo dev has the same, and loads the page again when the text changes', async () => {
  const root = project(), dev = await startDev(config(root)), status = async (url: string) => (await fetch(dev.base + url)).status;
  try {
    // A browser can read the file only when a script asks for it.
    expect(await status('/__modules/src/raw.css?type=text')).toBe(404);
    const { html, problems } = await dev.open('/');
    expect(problems).toEqual([]);
    const url = document.querySelector('a')!.getAttribute('href')!;
    expect([shown(), html.includes(`href="${url}"`), await dev.get(url)]).toEqual([[RAW, ALL, RAW, ''], true, RAW]);
    document.querySelector('button')!.click();
    await Bun.sleep(20);
    expect(shown()[3]).toBe(RAW);
    const css = await dev.get(/<link rel="stylesheet" href="([^"]+)"/.exec(html)![1]!);
    expect([css.includes('.sheet'), css.includes('.both'), css.includes('.raw'), css.includes('.theme')]).toEqual([true, true, false, false]);
    expect([await status('/__modules/src/raw.css?type=text'), await status('/__modules/src/sheet.css?type=text')]).toEqual([200, 404]);

    // A script has nothing to do with a stylesheet, also when it asks for the text of the same file.
    expect((await dev.get('/__modules/src/lib/data.ts')).match(/both\.css[^"]*/g)).toEqual(['both.css?type=text']);

    // The page without a stylesheet has none here either.
    expect(await dev.get('/plain')).not.toContain('page.css');

    const told: string[] = [], socket = new WebSocket(`${dev.base.replace('http', 'ws')}/__sokudo_hmr`);
    socket.onmessage = ({ data }) => { const { type } = JSON.parse(String(data)); if (/css|reload/.test(type)) told.push(type); };
    await new Promise((resolve) => { socket.onopen = resolve; });
    for (const [file, type] of [['raw', 'full-reload'], ['sheet', 'css-update'], ['both', 'full-reload']]) {
      told.length = 0;
      fs.writeFileSync(path.join(root, `src/${file}.css`), '.new { top: 2px }');
      for (let i = 0; i < 100 && !told.length; i++) await Bun.sleep(20);
      expect([file, told[0]]).toEqual([file, type]);
    }
    socket.close();
    show(await dev.get('/'));
    expect(shown()[0]).toBe('.new { top: 2px }');
    expect(dev.printed.filter((line) => line.includes('✗'))).toEqual([]);
  } finally {
    dev.stop();
  }
});
