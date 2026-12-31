/** Shared state in `sokudo dev`, from a package and by an alias: every component gets the same file (docs/decisions/0020). */
import { beforeAll, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { createDefaultConfig } from '../src/bundler/types';
import { DevServer } from '../src/server/dev-server';
import { ensureSSRDom } from '../src/server/ssr';
import { buildFixture, writeFiles, $ } from './helpers/fixture';

/** The files of an app with a package that shares state, an alias, and a second file under another name. */
const APP = {
  'package.json': '{ "name": "app", "type": "module" }',
  'tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'] } } }),
  'node_modules/kit/package.json': '{ "name": "kit", "version": "1.0.0", "type": "module" }',
  'node_modules/kit/theme.soku': '<script>export let theme = "light"; export function toggle() { theme = theme === "light" ? "dark" : "light"; }</script>',
  'node_modules/kit/ShowTheme.soku': "<script>import { theme } from './theme.soku';</script><i>{theme}</i>",
  'src/state/cart.soku': '<script>export const items = []; export const count = items.length; export function add(item) { items.push(item); }</script>',
  'src/Count.soku': "<script>import { count } from './state/cart.soku';</script><em>{count}</em>",
  'src/pages/index.soku': "<script>import { theme, toggle } from 'kit/theme.soku'; import ShowTheme from 'kit/ShowTheme.soku'; import Count from '../Count.soku'; import { items, add } from '@/state/cart.soku';</script>\n<main><b>{theme}{items.length}</b><ShowTheme /><Count /><button onClick={() => { toggle(); add(1); }}>x</button></main>",
};
const shownIn = (el: ParentNode) => ['b', 'i', 'em'].map((tag) => el.querySelector(tag)!.textContent).join();

beforeAll(async () => {
  // The dev server gives a Response of Bun, and not one of the DOM in tests.
  if (GlobalRegistrator.isRegistered) await GlobalRegistrator.unregister();
  ensureSSRDom();
});

test('state from a package, and by an alias, is the same everywhere', async () => {
  const fx = await buildFixture(APP);
  try {
    const { errors } = await fx.hydrate();
    expect(shownIn(document)).toBe('light0,light,0');
    $('button')!.click();
    expect({ shown: shownIn(document), errors }).toEqual({ shown: 'dark1,dark,1', errors: [] });
  } finally {
    fx.cleanup();
  }
});

test('state in a folder or a package that is a link is there once', async () => {
  const fx = await buildFixture(APP);
  try {
    fs.mkdirSync(path.join(fx.root, 'packages'));
    for (const link of ['node_modules/kit', 'src/state']) {
      fs.renameSync(path.join(fx.root, link), path.join(fx.root, 'packages', path.basename(link)));
      fs.symlinkSync(`../packages/${path.basename(link)}`, path.join(fx.root, link));
    }
    // One component imports it through the link, and the page from where it is.
    writeFiles(fx.root, { 'src/pages/index.soku': APP['src/pages/index.soku'].replace('@/state', '../../packages/state') });
    await fx.rebuild();
    await fx.hydrate();
    $('button')!.click();
    expect(shownIn(document)).toBe('dark1,dark,1');
  } finally {
    fx.cleanup();
  }
});

test('the dev server gives every component the same file', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-shared-dev-'));
  writeFiles(root, APP);
  const dev = new DevServer(createDefaultConfig({ root, srcDir: './src', pages: { dir: './src/pages' }, devServer: { port: 0, hmr: false } })), { log, error } = console;
  console.log = console.error = () => {};
  try {
    await dev.start();
    const get = async (url: string) => (await fetch(new URL(url, `http://localhost:${dev.port}`))).text();
    const html = await get('/');
    const holder = document.createElement('div');
    holder.innerHTML = html.match(/<div id="app">([^]*?)<\/main>/)![1]!;
    expect(shownIn(holder)).toBe('light0,light,0');
    const urls = (code: string, name: string) => [...code.matchAll(/from\s*['"]([^'"]+)['"]/g)].map(([, url]) => url!).filter((url) => url.includes(name));
    const pageCode = await get('/__modules/src/pages/index.soku'), count = await get('/__modules/src/Count.soku');
    const cart = urls(pageCode, 'cart.soku');
    expect(cart).toEqual(['/__modules/src/state/cart.soku']);
    expect(urls(count, 'cart.soku')).toEqual(cart);
    expect(await get(cart[0]!)).toContain('export { ');
    // What the importer makes of a name depends on the other file, also when only that one changes.
    fs.writeFileSync(path.join(root, 'src/state/cart.soku'), '<script>export const items = []; export function count() { return items.length; } export function add(item) { items.push(item); }</script>');
    expect(await get('/__modules/src/Count.soku')).toContain('count is a function. To show its result, write {count()}');
  } finally {
    Object.assign(console, { log, error });
    dev.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
