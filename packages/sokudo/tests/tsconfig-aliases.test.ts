/** Aliases from tsconfig.json, `@/components/Pill.pulse`, are the same file in a build as in `sokudo dev` (#166). */
import { afterAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { createDefaultConfig } from '../src/bundler/types';
import { SokudoBundler } from '../src/bundler/index';
import { DevServer } from '../src/server/dev-server';
import { ensureSSRDom } from '../src/server/ssr';
import { writeFiles } from './helpers/fixture';

const files = {
  'package.json': '{ "name": "app", "type": "module" }',
  'tsconfig.base.json': '{ "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"], "~card": ["src/components/Card.pulse"] } } }',
  // Comments are allowed here, and so is a comma at the end.
  'tsconfig.json': '{\n  // shared\n  "extends": "./tsconfig.base.json",\n}',
  'node_modules/@kit/ui/package.json': '{ "name": "@kit/ui", "exports": { "./Badge.pulse": "./src/Badge.pulse" } }',
  'node_modules/@kit/ui/src/Badge.pulse': '<i>badge</i>\n<style>i { color: teal }</style>',
  'src/site.css': 'p { color: navy }',
  'src/util.ts': 'export const double = (n: number): number => n * 2;',
  'src/components/Pill.pulse': '<b>{props.text}</b>\n<style>b { color: red }</style>',
  'src/components/Counter.pulse': '<script>\n  const [n, setN] = createSignal(1);\n</script>\n<button onClick={() => setN(n() + 1)}>{n}</button>',
  'src/components/Card.pulse': "<script>\n  import Counter from '@/components/Counter.pulse';\n</script>\n<div><Counter /></div>",
  'src/pages/index.pulse': "<script>\n  import Pill from '@/components/Pill.pulse';\n  import { double } from '@/util.ts';\n  import { double as same } from '@/util';\n  const [n, setN] = createSignal(1);\n</script>\n<p><Pill text={'d=' + double(n()) + same(n())} /></p><button onClick={() => setN(n() + 1)}>+</button>",
  'src/pages/static.pulse': "<script>\n  import Pill from '@/components/Pill.pulse';\n  import ByPath from '../components/Pill.pulse';\n  import Badge from '@kit/ui/Badge.pulse';\n  import '@/site.css';\n</script>\n<p><Pill text=\"one\" /><ByPath text=\"two\" /><Badge /></p>",
  // Nothing in the page itself needs a script. A component two aliases away does.
  'src/pages/deep.pulse': "<script>\n  import Card from '~card';\n</script>\n<Card />",
};

// The preload gives the tests a DOM whose fetch is not the real one. The server makes its own.
if (GlobalRegistrator.isRegistered) await GlobalRegistrator.unregister();
ensureSSRDom();

const roots: string[] = [];
afterAll(() => roots.forEach((root) => fs.rmSync(root, { recursive: true, force: true })));
function project(more: Record<string, string>, link: boolean) {
  let root = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-alias-'));
  roots.push(root);
  writeFiles(root, { ...files, ...more });
  if (link) {
    fs.symlinkSync(root, `${root}-link`);
    roots.push(root = `${root}-link`);
  }
  return root;
}
const config = (root: string, more = {}) => createDefaultConfig({ root, srcDir: './src', outDir: './dist', publicDir: './public', pages: { dir: './src/pages' }, ...more });
async function build(more: Record<string, string> = {}, link = false) {
  const root = project(more, link), result = await new SokudoBundler(config(root)).build();
  const read = (name: string) => fs.readFileSync(path.join(root, 'dist', name), 'utf8');
  return { result, read, css: (html: string) => read(/href="\/([^"]+\.css)"/.exec(html)![1]!) };
}
const plain = (html: string) => html.replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('aliases in a build', () => {
  for (const link of [false, true]) {
    test(`components and files are found${link ? ', also when the project is behind a link' : ''}`, async () => {
      const { result, read, css } = await build({}, link);
      expect(result.errors).toEqual([]);
      const [home, still, deep] = ['index.html', 'static/index.html', 'deep/index.html'].map(read);
      expect(plain(home!)).toContain('d=22');
      expect(css(home!)).toContain('red');
      // One component by two names is one component, with its CSS once.
      expect(plain(still!)).toMatch(/one\s+two\s+badge/);
      expect(css(still!).match(/red/g)).toHaveLength(1);
      expect(css(still!)).toContain('teal');
      expect(css(still!)).toContain('navy');
      expect(still).not.toContain('<script');
      expect(home).toContain('<script');
      expect(deep).toContain('<script');
    });
  }

  test('a component that is not there is named, with the file that imports it', async () => {
    for (const name of ['@/components/Nope.pulse', './Nope.pulse', '@kit/nope/Nope.pulse']) {
      const { result } = await build({ 'src/pages/index.pulse': `<script>\n  import Nope from '${name}';\n</script>\n<Nope />` });
      expect(result.success).toBe(false);
      const said = result.errors.map((e: any) => `${e.file}: ${e.message}`).join('\n');
      expect(said).toContain('src/pages/index.pulse');
      expect(said).toContain(name);
    }
  });
});

describe('aliases in sokudo dev', () => {
  for (const link of [false, true]) {
    test(`the browser gets a URL for each${link ? ', also when the project is behind a link' : ''}`, async () => {
      const port = 40000 + Math.floor(Math.random() * 20000), { log } = console;
      console.log = () => {};
      const dev = new DevServer(config(project({}, link), { devServer: { port, hmr: false } }));
      try {
        await dev.start();
        const get = async (url: string) => (await fetch(`http://localhost:${port}${url}`)).text();
        expect(plain(await get('/'))).toContain('d=22');
        const code = await get('/__modules/src/pages/index.pulse');
        expect(code).not.toContain('@/');
        for (const url of ['/__modules/src/components/Pill.pulse', '/__modules/src/util.ts']) {
          expect(code).toContain(JSON.stringify(url));
          expect((await fetch(`http://localhost:${port}${url}`)).status).toBe(200);
        }
      } finally {
        dev.stop();
        console.log = log;
      }
    });
  }
});
