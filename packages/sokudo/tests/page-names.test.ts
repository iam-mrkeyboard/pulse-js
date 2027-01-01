/** Page files with a space, an accent or another alphabet in their name (#203), and names that look the same as a script's name. */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { SokudoBundler } from '../src/bundler/index';
import { previewResponse } from '../src/cli/preview';
import { startDev, type Dev } from './helpers/dev';
import { buildFixture, type Fixture } from './helpers/fixture';

/** Several of them become the same name when only letters, digits and _ are kept. */
const NAMES = ['about us', 'café', '日本', '中国', '100%', 'c#', 'what?', 'a+b', 'a&b', 'blog/post', 'blog_post', 'blog/été/le 1er', 'index'];
const page = (name: string) => `<script>\n  const [n, setN] = createSignal(0);\n</script>\n<main><h1>page ${name}</h1><button onClick={() => setN(n() + 1)}>{n}</button></main>\n<style>h1 { color: red }</style>`;
const url = (name: string) => (name === 'index' ? '/' : `/${name.split('/').map(encodeURIComponent).join('/')}`);

let fx: Fixture, dev: Dev;
beforeAll(async () => {
  fx = await buildFixture({ ...Object.fromEntries(NAMES.map((name) => [`src/pages/${name}.pulse`, page(name)])), 'secret.pulse': 'secret', 'src/pages/.draft.pulse': 'draft', 'public/a file é.txt': 'public', 'public/50%.txt': 'percent' });
  dev = await startDev(createDefaultConfig({ root: fx.root }));
});
afterAll(() => { dev?.stop(); fx?.cleanup(); });

const works = () => {
  document.querySelector('button')!.click();
  return `${document.querySelector('h1')!.textContent}: ${document.querySelector('button')!.textContent}`;
};

test('a build has each, with its own script', async () => {
  for (const name of NAMES) {
    const sent = previewResponse(fx.dist, {}, new Request(`http://localhost${url(name)}`));
    expect([name, sent.status, await sent.text()]).toEqual([name, 200, fx.html(name)]);
    expect([name, (await fx.hydrate(name)).errors, works()]).toEqual([name, [], `page ${name}: 1`]);
  }
  const scripts = NAMES.map((name) => /<script type="module" src="([^"]+)"/.exec(fx.html(name))![1]);
  expect(new Set(scripts).size).toBe(NAMES.length);
  // A name that no other page has stays as short as it is.
  expect(scripts[0]).toMatch(/^\/assets\/page-about_us-[a-z0-9]{8}\.js$/);
});

test('sokudo dev has each', async () => {
  for (const name of NAMES) {
    const { problems } = await dev.open(url(name));
    expect([name, problems, works()]).toEqual([name, [], `page ${name}: 1`]);
    const { status, headers } = await fetch(dev.base + url(name));
    expect([status, headers.get('x-sokudo-page')]).toEqual([200, encodeURIComponent(`${path.basename(name)}.pulse`)]);
    expect((await dev.get(`${url(name)}`)).includes('page.css')).toBe(true);
  }
  expect(await dev.get(`/${encodeURIComponent('a file é.txt')}`)).toBe('public');
  expect(await dev.get('/50%25.txt')).toBe('percent');
}, 30_000);

test('an address outside the pages, a hidden page or a malformed address gives 404', async () => {
  for (const address of ['/%2e%2e%2f%2e%2e%2fsecret', '/..%5c..%5csecret', '/blog%2f..%2f..%2f..%2fsecret', '/.draft', '/%2edraft', '/caf%C3', '/%', '/%00', '/nope']) {
    const response = await fetch(dev.base + address);
    expect([address, response.status, (await response.text()).includes('secret</')]).toEqual([address, 404, false]);
  }
});

test('without a folder for the pages, the build and the dev server say so', async () => {
  const root = path.join(fx.root, 'other');
  fs.mkdirSync(root);
  const problem = 'There is no folder app/pages, where the pages belong. For another place, set pages.dir in sokudo.config.ts.';
  const result = await new SokudoBundler(createDefaultConfig({ root, srcDir: 'app' })).build();
  expect([result.success, result.errors.map((error) => error.message)]).toEqual([false, [problem]]);
  const empty = await startDev(createDefaultConfig({ root, srcDir: 'app' }));
  empty.stop();
  expect(empty.printed.join('\n')).toContain(problem);
});
