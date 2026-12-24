/** Two page files with one address: docs.pulse and docs/index.pulse (#158). */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { buildFixture, type Fixture } from './helpers/fixture';

let fx: Fixture;
beforeAll(async () => {
  const button = (name: string) => `<script>const [n, setN] = createSignal(0);</script><button onClick={() => setN(n() + 1)}>${name} {n}</button>`;
  fx = await buildFixture({
    'src/pages/index.pulse': '<h1>Home</h1>',
    'src/pages/docs.pulse': button('file'), 'src/pages/docs/index.pulse': button('folder'),
    'src/pages/a/b.pulse': '<h1>file</h1>', 'src/pages/a/b/index.pulse': '<h1>folder</h1>', 'src/pages/a/index.pulse': '<h1>a</h1>',
    'src/pages/About.pulse': '<h1>About</h1>',
  });
});
afterAll(() => fx?.cleanup());

test('a warning names both files and the one that is built', () => {
  expect(fx.result.warnings.sort((x: any, y: any) => x.file.localeCompare(y.file))).toEqual([
    { file: 'src/pages/a/b.pulse', message: 'this page is not built, because src/pages/a/b/index.pulse has the same address, /a/b. Rename one of them.' },
    { file: 'src/pages/docs.pulse', message: 'this page is not built, because src/pages/docs/index.pulse has the same address, /docs. Rename one of them.' },
  ]);
});

test('the page of the folder is built, as in sokudo dev, and listed once', async () => {
  expect(fx.app('docs')).toContain('folder');
  expect(fx.app('a/b')).toContain('folder');
  const manifest = JSON.parse(await Bun.file(`${fx.dist}/manifest.json`).text());
  expect(manifest.pages.map(({ path }: { path: string }) => path).sort()).toEqual(['/', '/About', '/a', '/a/b', '/docs']);
  // No script of a page that nobody can open.
  expect(manifest.scripts.filter(({ path }: { path: string }) => path.includes('page-'))).toHaveLength(1);
  expect(await fx.hydrate('docs')).toEqual({ errors: [], replaceWith: 0 });
});
