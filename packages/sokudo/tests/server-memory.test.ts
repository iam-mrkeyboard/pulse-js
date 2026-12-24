/** A rendered page's code is let go, or a big build and a long `sokudo dev` run out of memory (#151). */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { heapStats } from 'bun:jsc';
import { ComponentCompiler } from '../src/server/component-compiler';
import { SSRRenderer } from '../src/server/ssr';
import { buildFixture, type Fixture } from './helpers/fixture';

let fx: Fixture;
beforeAll(async () => {
  fx = await buildFixture({
    'src/ids.ts': 'let id = 0;\nexport const nextId = () => ++id;',
    'src/pages/index.pulse': `<script>
  import { nextId } from '../ids.ts';
  const [n, setN] = createSignal(0);
  const id = nextId();
</script>
<main id={'m' + id}><List each={[1, 2, 3]} as="x"><b>{x}</b></List><button onClick={() => setN(n() + 1)}>{n}</button></main>`,
    'src/fails.ts': "throw new Error('at the start');\nexport const x = 1;",
    'src/later/broken.pulse': "<script>import { x } from '../fails.ts';</script><p>{x}</p>",
  });
});
afterAll(() => fx?.cleanup());

const kept = () => Object.keys(require.cache).filter((file) => file.includes(fx.root) && file.includes('.sokudo'));

test('rendering a page again and again keeps nothing', async () => {
  const ssr = new SSRRenderer(fx.config, new ComponentCompiler(fx.config));
  const render = async (times: number) => {
    for (let i = 0; i < times; i++) {
      // Fresh code each time, as in the browser: a counter in a module starts again.
      expect((await ssr.renderPageStrict(`${fx.root}/src/pages/index.pulse`)).html).toContain('<main id="m1">');
    }
    Bun.gc(true);
    return heapStats().objectCount;
  };
  const before = await render(15), after = await render(60);
  expect(kept()).toEqual([]);
  // It was about 600 objects for each render.
  expect((after - before) / 60).toBeLessThan(150);
}, 20_000);

test('nor does a page that fails, or several at a time', async () => {
  const ssr = new SSRRenderer(fx.config, new ComponentCompiler(fx.config));
  for (let i = 0; i < 2; i++) await expect(ssr.renderPageStrict(`${fx.root}/src/later/broken.pulse`)).rejects.toThrow('at the start');
  const pages = await Promise.all(Array.from({ length: 5 }, () => ssr.renderPageStrict(`${fx.root}/src/pages/index.pulse`)));
  expect(new Set(pages.map(({ html }) => html)).size).toBe(1);
  expect(kept()).toEqual([]);
});
