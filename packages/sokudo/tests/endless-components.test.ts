/** Components that render each other without end stop the build, and are named (#197). Those that end are fine. */
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { SokudoBundler } from '../src/bundler/index';
import { startDev } from './helpers/dev';
import { buildFixture, writeFiles } from './helpers/fixture';

const page = (names: string, markup: string) => `<script>\n${names.split(' ').map((name) => `  import ${name} from '../${name}.pulse';`).join('\n')}\n</script>\n<main>${markup}</main>`;
const part = (names: string, markup: string) => `<script>\n${names.split(' ').map((name) => `  import ${name} from './${name}.pulse';`).join('\n')}\n</script>\n${markup}`;
const failure = (files: Record<string, string>) => buildFixture(files).then(({ cleanup }) => { cleanup(); return ''; }, (error) => JSON.parse(error.message.replace('build failed: ', '')) as { file: string; message: string }[]);
const advice = 'without end. Put the inner one in a <Show> or <List> that is empty at some point';

test('the build stops, and names the files', async () => {
  // Two in each: a full tree of them would have 2^500 components, and never finish.
  expect(await failure({ 'src/A.pulse': part('B', '<div><B /></div>'), 'src/B.pulse': part('A', '<div><A /><A /></div>'), 'src/pages/index.pulse': page('A', '<A />') }))
    .toEqual([{ file: 'src/pages/index.pulse', message: `src/B.pulse → src/A.pulse → src/B.pulse: these components render each other ${advice}` }]);
  expect(await failure({ 'src/A.pulse': part('A', '<A />'), 'src/pages/index.pulse': page('A', '<A />') }))
    .toEqual([{ file: 'src/pages/index.pulse', message: `src/A.pulse → src/A.pulse: this component renders itself ${advice}` }]);
  expect(await failure({ 'src/A.pulse': part('B', '<B><i>in</i></B>'), 'src/B.pulse': part('A', '<p>{children}<A /></p>'), 'src/pages/index.pulse': page('A', '<A />') }))
    .toMatchObject([{ message: expect.stringContaining('src/A.pulse → src/B.pulse') }]);
}, 30_000);

test('it says so for each page, writes none, and a page after it is not affected', async () => {
  const fx = await buildFixture({ 'src/pages/index.pulse': '<p>old</p>' });
  writeFiles(fx.root, { 'src/A.pulse': part('A', '<A />'), 'src/pages/index.pulse': '<p>new</p>', 'src/pages/a.pulse': page('A', '<A />'), 'src/pages/b.pulse': page('A', '<b><A /></b>') });
  const result = await new SokudoBundler(createDefaultConfig({ root: fx.root, build: { ssrErrors: 'warn' } })).build();
  // The reason is the same, so it is told once.
  expect([result.success, result.errors.length, fx.html().includes('old')]).toEqual([false, 1, true]);
  fs.rmSync(path.join(fx.root, 'src/pages/a.pulse'));
  fs.rmSync(path.join(fx.root, 'src/pages/b.pulse'));
  expect((await fx.rebuild()).success).toBe(true);
  expect(fx.html()).toContain('<p>new</p>');
  fx.cleanup();
}, 30_000);

test('a component that renders itself and ends works, 200 levels deep too', async () => {
  const tree = "<li>{node.name}<Show when={node.replies}><ul><List each={node.replies} as=\"reply\"><Tree node={reply} /></List></ul></Show></li>";
  const fx = await buildFixture({
    'src/Tree.pulse': part('Tree', tree),
    'src/pages/index.pulse': `<script>\n  import Tree from '../Tree.pulse';\n  let node = { name: 'last' };\n  for (let i = 200; i; i--) node = { name: 'n' + i, replies: [node, { name: 'x' + i }] };\n</script>\n<ul><Tree node={node} /></ul>`,
  });
  const text = fx.app().replace(/<[^>]*>/g, ' ').trim().split(/\s+/);
  expect([text.length, text.slice(0, 3), text.includes('last')]).toEqual([401, ['n1', 'n2', 'n3'], true]);
  fx.cleanup();
});

test('many components beside each other are not inside each other', async () => {
  const fx = await buildFixture({ 'src/A.pulse': '<i>{props.n}</i>', 'src/pages/index.pulse': "<script>\n  import A from '../A.pulse';\n  const list = Array.from({ length: 1200 }, (_, i) => i);\n</script>\n<p><List each={list} as=\"x\"><A n={x} /></List></p>" });
  expect(fx.app().match(/<i>/g)).toHaveLength(1200);
  fx.cleanup();
});

test('text that looks like the export of a component stays as it is', async () => {
  const fx = await buildFixture({ 'src/pages/index.pulse': '<pre is:raw>\nexport default function x(props) {\n}\nexport default x;\n</pre>' });
  expect(fx.html()).toContain('export default function x(props) {\n}\nexport default x;\n</pre>');
  fx.cleanup();
});

test('sokudo dev shows it as an error', async () => {
  const fx = await buildFixture({ 'src/pages/index.pulse': '<p>fine</p>' });
  writeFiles(fx.root, { 'src/A.pulse': part('A', '<A />'), 'src/pages/a.pulse': page('A', '<A />') });
  const dev = await startDev(createDefaultConfig({ root: fx.root }));
  try {
    const response = await fetch(`${dev.base}/a`), html = await response.text();
    expect([response.status, html.includes('src/A.pulse → src/A.pulse: this component renders itself without end')]).toEqual([500, true]);
    expect(dev.printed.join('\n')).toContain('src/A.pulse → src/A.pulse');
    expect(await dev.get('/')).toContain('<p>fine</p>');
  } finally {
    dev.stop();
    fx.cleanup();
  }
});
