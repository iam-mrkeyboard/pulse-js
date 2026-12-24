/** What the server render says in the terminal. Bun 1.4 and 1.5 fill in NODE_ENV differently (#153). */
import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { ComponentCompiler } from '../src/server/component-compiler';
import { SSRRenderer } from '../src/server/ssr';
import { buildFixture, type Fixture } from './helpers/fixture';

let fx: Fixture;
let built: string[];
const listen = async (run: () => Promise<unknown>) => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  try { await run(); return warn.mock.calls.map((call) => call.map(String).join(' ')); } finally { warn.mockRestore(); }
};

beforeAll(async () => {
  built = await listen(async () => {
    fx = await buildFixture({
      'src/components/Clock.pulse': `<script>
  const [n, setN] = createSignal(0);
  const id = setInterval(() => setN(n() + 1), 1000);
  onCleanup(() => clearInterval(id));
</script>
<b>{n}</b>`,
      'src/pages/clock.pulse': "<script>import Clock from '../components/Clock.pulse'; onCleanup(() => {});</script><main><Clock /></main>",
      'src/pages/twice.pulse': '<script>const [items] = createSignal([{ id: 1 }, { id: 1 }]);</script><ul><List each={items} key="id"><li>{item.id}</li></List></ul>',
      'src/pages/mode.pulse': '<script>const [n, setN] = createSignal(0);</script><p>{process.env.NODE_ENV}</p><button onClick={() => setN(n() + 1)}>{n}</button>',
    });
  });
});
afterAll(() => fx?.cleanup());

const render = (page: string, mode: 'development' | 'production') => {
  const ssr = new SSRRenderer(fx.config, new ComponentCompiler(fx.config), mode);
  return ssr.renderPageStrict(`${fx.root}/src/pages/${page}.pulse`);
};

test('onCleanup in a component is right, so the server says nothing about it', async () => {
  expect(built).toEqual([]);
  for (const mode of ['development', 'production'] as const) expect(await listen(() => render('clock', mode))).toEqual([]);
});

test('sokudo dev shows the development warnings of the server render, and a build does not', async () => {
  expect(await listen(() => render('twice', 'development'))).toEqual([expect.stringContaining('Duplicate key 1')]);
  expect(await listen(() => render('twice', 'production'))).toEqual([]);
});

test('a page sees the same NODE_ENV on the server and in the browser', async () => {
  expect(fx.app('mode')).toContain('<p>production</p>');
  expect((await render('mode', 'development')).html).toContain('<p>development</p>');
  expect(await fx.hydrate('mode')).toEqual({ errors: [], replaceWith: 0 });
  expect(document.querySelector('#app p')!.textContent).toBe('production');
});
