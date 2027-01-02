/** Files from public/ in the build, in preview and in development, and builds that must fail. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { SokudoBundler } from '../src/bundler/index';
import { createDefaultConfig } from '../src/bundler/types';
import { previewResponse } from '../src/cli/preview';
import { DevServer } from '../src/server/dev-server';
import { fileFor, publicFiles } from '../src/server/public-files';
import { ensureSSRDom } from '../src/server/ssr';
import { buildFixture, writeFiles, type Fixture } from './helpers/fixture';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 255, 128, 13, 10]);
let fx: Fixture;
const inDist = (name: string) => path.join(fx.dist, name);

beforeAll(async () => {
  fx = await buildFixture({
    'src/pages/index.soku': '<p>home</p>',
    'src/pages/blog/v0.9.soku': '<p>old</p>',
    'public/robots.txt': 'User-agent: *\n',
    'public/img/a b.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
    'public/.well-known/security.txt': 'Contact: x\n',
    'public/.env': 'SECRET=1\n',
    'public/index.html': 'not the page',
    'public/manifest.json': '{"name":"app"}',
    'src/secret.txt': 'no',
  });
  fs.writeFileSync(path.join(fx.root, 'public/logo.png'), PNG);
  await fx.rebuild();
});
afterAll(() => fx.cleanup());

describe('public/ in a build (#42)', () => {
  test('files are copied to the root of the output, byte for byte', () => {
    expect(fs.readFileSync(inDist('robots.txt'), 'utf8')).toBe('User-agent: *\n');
    expect(fs.readFileSync(inDist('logo.png')).equals(PNG)).toBe(true);
    expect(fs.existsSync(inDist('img/a b.svg'))).toBe(true);
    expect(fs.existsSync(inDist('.well-known/security.txt'))).toBe(true);
    expect(fs.existsSync(inDist('.env'))).toBe(false);
  });

  test('what the build writes itself wins, with a warning', async () => {
    const { warnings } = await fx.rebuild();
    expect(fx.html()).toContain('<p>home</p>');
    expect(JSON.parse(fs.readFileSync(inDist('manifest.json'), 'utf8')).pages).toHaveLength(2);
    expect(warnings.map((w: any) => w.message)).toEqual([
      'index.html was not copied: the build writes its own index.html. Rename yours.',
      'manifest.json was not copied: the build writes its own manifest.json. Rename yours, for example to site.webmanifest.',
    ]);
  });

  test('a file that leaves public/ leaves the output, also _headers', async () => {
    writeFiles(fx.root, { 'public/tmp/x.txt': 'x', 'public/_headers': '/*\n  X-A: b\n' });
    await fx.rebuild();
    expect([fs.existsSync(inDist('tmp/x.txt')), fs.existsSync(inDist('_headers'))]).toEqual([true, true]);
    fs.rmSync(path.join(fx.root, 'public/tmp'), { recursive: true });
    fs.rmSync(path.join(fx.root, 'public/_headers'));
    await fx.rebuild();
    expect([fs.existsSync(inDist('tmp')), fs.existsSync(inDist('_headers'))]).toEqual([false, false]);
  });

  test('no public/ is fine', () => expect(publicFiles(path.join(fx.root, 'nothing'))).toEqual([]));
});

test('a URL never names a file outside the folder, or a hidden one', () => {
  const dir = path.join(fx.root, 'public');
  expect(fileFor(dir, '/img/a%20b.svg')).toBe(path.join(dir, 'img/a b.svg'));
  expect(fileFor(dir, '/')).toBe(path.join(dir, 'index.html'));
  for (const url of ['/../src/secret.txt', '/..%2fsrc/secret.txt', '/%2e%2e/src/secret.txt', '/..%5csrc%5csecret.txt', '/.env', '/%2eenv', '/img', '/%', '/robots.txt%00']) {
    expect([url, fileFor(dir, url)]).toEqual([url, undefined]);
  }
});

describe('an error in a server render fails the build (#54)', () => {
  const files = {
    'src/pages/index.soku': '<p>new</p>',
    'src/pages/app.soku': '<script>\nconst [n, setN] = createSignal(0);\nconst size = window.nothing.size;\n</script>\n<button onClick={() => setN(n + 1)}>{n} {size}</button>',
    'src/pages/still.soku': '<p>{[].first.name}</p>',
    'dist/index.html': 'before',
  };
  const messages = (list: any[]) => list.map((e) => [e.file, e.message]).sort();
  let root = '';
  const build = async (files: Record<string, string>, ssrErrors?: 'warn') => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-fail-'));
    writeFiles(root, files);
    const result = await new SokudoBundler(createDefaultConfig({ root, build: { ssrErrors } })).build();
    const read = (page: string) => { try { return fs.readFileSync(path.join(root, 'dist', page), 'utf8'); } catch { return null; } };
    const pages = { index: read('index.html'), app: read('app/index.html') };
    fs.rmSync(root, { recursive: true });
    return { ...result, pages };
  };

  test('every page with an error is named, and no page is written', async () => {
    const { success, errors, pages } = await build(files);
    expect([success, pages]).toEqual([false, { index: 'before', app: null }]);
    expect(messages(errors)).toEqual([
      ['src/pages/app.soku', expect.stringMatching(/^server rendering failed: .*size.*\. If the page can only run in a browser, set build\.ssrErrors to 'warn'\.$/)],
      ['src/pages/still.soku', expect.stringMatching(/^server rendering failed: .*name'\)$/)],
    ]);
  });

  test("ssrErrors: 'warn' lets an interactive page through, not a static one", async () => {
    expect(messages((await build(files, 'warn')).errors)).toEqual([['src/pages/still.soku', expect.any(String)]]);
    const { 'src/pages/still.soku': _, ...good } = files;
    const { success, warnings, pages } = await build(good, 'warn');
    expect(success).toBe(true);
    expect(pages.app).toContain('<div id="app"></div>');
    expect(messages(warnings)).toEqual([['src/pages/app.soku', expect.stringContaining('The page is empty until its script runs.')]]);
  });

  test('a compile error on static pages is reported once, with its place', async () => {
    const page = `<script>import Bad from '../components/Bad.soku';</script><Bad />`;
    const { success, errors } = await build({ 'src/components/Bad.soku': '<p>\n  {a +}\n</p>', 'src/pages/index.soku': page, 'src/pages/two.soku': page });
    expect([success, errors.length]).toEqual([false, 1]);
    expect(errors[0].message).toContain('src/components/Bad.soku:2:');
  });
});

test('source maps are off unless asked for (#79)', () => {
  expect(createDefaultConfig().build.sourcemap).toBe(false);
  expect(createDefaultConfig({ build: { sourcemap: true } }).build.sourcemap).toBe(true);
});

describe('served', () => {
  // Servers need Bun's own Response and fetch, not those of the test DOM.
  beforeAll(async () => {
    if (GlobalRegistrator.isRegistered) await GlobalRegistrator.unregister();
    ensureSSRDom();
  });

  test('preview sends pages, assets and public files with the right headers (#48, #111)', async () => {
    writeFiles(fx.dist, { 'assets/page-index-abcd1234.js': 'let a', 'assets/page-index-abcd1234.js.br': 'br', 'assets/page-index-abcd1234.js.gz': 'gz' });
    const get = async (url: string, accept = '') => {
      const r = previewResponse(fx.dist, {}, new Request('http://localhost' + url, { headers: { 'accept-encoding': accept } }));
      return [r.status, r.headers.get('content-type')?.split(';')[0], r.headers.get('cache-control'), r.headers.get('vary'), r.headers.get('content-encoding'), (await r.text()).slice(0, 5)];
    };
    const forever = 'public, max-age=31536000, immutable';
    expect(await get('/assets/page-index-abcd1234.js', 'gzip, br')).toEqual([200, 'application/javascript', forever, 'Accept-Encoding', 'br', 'br']);
    expect(await get('/assets/page-index-abcd1234.js', 'gzip')).toEqual([200, 'application/javascript', forever, 'Accept-Encoding', 'gzip', 'gz']);
    expect(await get('/assets/page-index-abcd1234.js')).toEqual([200, 'application/javascript', forever, 'Accept-Encoding', null, 'let a']);
    // What a browser refuses is not sent, and of two the one it prefers (#307).
    for (const [accept, encoding] of [
      ['br;q=0, gzip;q=0', null], ['br;q=0.000, gzip', 'gzip'], ['gzip, br; q=0', 'gzip'], ['GZIP;Q=0, BR', 'br'], ['identity', null], ['*', 'br'], ['*;q=0', null], ['*;q=0, gzip', 'gzip'],
      ['br;q=0, *', 'gzip'], ['br;q=0.5, gzip;q=1.0', 'gzip'], ['br;q=0.5, gzip;q=0.5', 'br'], ['gzip, deflate, br, zstd', 'br'], ['brotli, x-br', null], ['gzip;q=x', null], [' , ', null],
    ] as const) expect([accept, (await get('/assets/page-index-abcd1234.js', accept))[4]]).toEqual([accept, encoding]);
    expect(await get('/robots.txt')).toEqual([200, 'text/plain', 'no-cache', null, null, 'User-']);
    for (const url of ['/', '/blog/v0.9', '/blog/v0.9/']) expect((await get(url)).slice(0, 3)).toEqual([200, 'text/html', 'no-cache']);
    for (const url of ['/nothing', '/.sokudo-files.json']) expect((await get(url))[0]).toBe(404);
  });

  test('development serves public/ at the root, after pages', async () => {
    const server = new DevServer(createDefaultConfig({ root: fx.root, devServer: { port: 0, hmr: false } }));
    await server.start();
    try {
      const get = async (url: string) => { const r = await fetch(`http://localhost:${server.port}${url}`); return [r.status, await r.text()] as const; };
      expect(await get('/robots.txt')).toEqual([200, 'User-agent: *\n']);
      expect((await get('/img/a%20b.svg'))[1]).toStartWith('<svg');
      expect((await get('/'))[1]).toContain('home');
      for (const url of ['/public/robots.txt', '/.env', '/nothing.txt']) expect([url, (await get(url))[0]]).toEqual([url, 404]);
    } finally {
      server.stop();
    }
  });
});
