/** What the JavaScript of a page contains, and how much of it there may be. */
import { expect, test } from 'bun:test';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { IN_BROWSER, runtimeDir, sokudoPlugin } from '../src/server/sokudo-plugin';

/** Bundle this code as the build does for a page. */
async function bundle(code: string, page = '') {
  const entry = path.join(import.meta.dir, 'page-size-entry.js');
  const result = await Bun.build({
    entrypoints: [entry],
    files: { [entry]: code, ...(page && { [path.join(import.meta.dir, 'Page.pulse')]: page }) },
    target: 'browser',
    format: 'esm',
    external: ['store'],
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"', ...IN_BROWSER },
    plugins: [{
      name: 'pages in memory',
      setup(build) {
        if (page) build.onLoad({ filter: /Page\.pulse$/ }, async (args) => ({ contents: await new ComponentCompiler(createDefaultConfig()).compile(args.path, page), loader: 'js' }));
      },
    }, sokudoPlugin(new ComponentCompiler(createDefaultConfig()))],
  });
  const js = await result.outputs[0].text();
  return { js, gzip: Bun.gzipSync(js, { level: 9 }).length };
}

const hydrate = (page: string) => `import { hydrate } from 'sokudo/runtime/hydration';\nimport Page from ${JSON.stringify(page)};\nhydrate(Page, document.getElementById('app'));`;
const inPage = (page: string) => bundle(hydrate('./Page.pulse'), page);

// When one of these fails, find out what was added and to which pages. Raise a limit only when that is worth it.
test('size: the counter page and the whole runtime stay small', async () => {
  const counter = await bundle(hydrate(path.resolve(import.meta.dir, '../../../examples/counter/src/pages/counter.soku')));
  expect(counter.gzip).toBeLessThan(2_950);
  // What a page with plain state may load more than the same with signals.
  const plain = await inPage('<script>let count = 0; const doubled = count * 2;</script><main><p>Count: {count}</p><p>Doubled: {doubled}</p><button onClick={() => count--}>-</button><button onClick={() => count++}>+</button></main>');
  const signals = await inPage('<script>const [count, setCount] = createSignal(0); const doubled = createMemo(() => count() * 2);</script><main><p>Count: {count}</p><p>Doubled: {doubled}</p><button onClick={() => setCount(count() - 1)}>-</button><button onClick={() => setCount(count() + 1)}>+</button></main>');
  expect(plain.gzip - signals.gzip).toBeLessThan(75);
  const files = ['core', 'dom', 'hydration', 'primitives/list', 'primitives/show', 'primitives/when'];
  const runtime = await bundle(files.map((file) => `export * from ${JSON.stringify(path.join(runtimeDir(), `${file}.ts`))};`).join('\n'));
  expect(runtime.gzip).toBeLessThan(7_600); // What decision 0020 allows for all of the new syntax.
});

/** Text that only this part of the runtime has. */
const LIST = 'list-error', SHOW = 'if or <Show>', RANGES = 'previousSibling;', EVENTS = 'data-on-', FIELDS = 'MutationObserver';

/** In code that finds what changed inside objects. */
const INSIDE = 'unhandledrejection';

test('what is only for the server is not in a page', async () => {
  const { js } = await inPage('<script>let list = [1], open = true; when(open, () => { list.push(2); });</script><main><List each={list} as="n" key={n}><p>{n}</p></List><b if={open}>x</b><button onClick={() => open = !open}>+</button></main>');
  expect(js).toContain('data-p-key');
  expect(js).not.toContain('__SOKUDO_SSR__');
});

test('only a page where something can change inside an object pays for that', async () => {
  const has = async (script: string, template: string) => (await inPage(`<script>${script}</script><main>${template}</main>`)).js.includes(INSIDE);
  expect(await has('let n = 0; const twice = n * 2;', '{n}{twice}<button onClick={() => { n++; if (n > 9) n = 0; }}>+</button>')).toBe(false);
  expect(await has("let text = '', on = false;", '<input bind:value={text} /><p if={on}>{text.length}</p><button onClick={(e) => { e.preventDefault(); on = !on; }}>+</button>')).toBe(false);
  expect(await has("let name = ''; async function load() { const answer = await fetch('/name'); name = await answer.text(); }", '<p title={name}>{name.trim()}</p><button onClick={load}>+</button>')).toBe(false);
  expect(await has('let list = [];', '{list.length}<button onClick={() => { list = [...list, 1]; }}>+</button>')).toBe(false);
  expect(await has('let list = [];', '{list.length}<button onClick={() => { list.push(1); }}>+</button>')).toBe(true);
  // What another file gives, unless it can be a promise.
  const more = '<button onClick={() => { n++; }}>+</button>';
  expect(await has("import { format, load } from 'store'; let n = 0; const label = format(n), user = load(n);", `{label}{user.name}${more}`)).toBe(false);
  expect(await has("import { format } from 'store'; let n = 0;", `{[1, n].map(format).join()}${more}`)).toBe(false);
  expect(await has("import { load } from 'store'; let n = 0; const ready = load(n);", `{n}${more}`)).toBe(true);
});

test('only a page with code that can change an object listens for errors', async () => {
  const listens = async (handler: string, script = '') => (await inPage(`<script>import { list, add } from 'store'; ${script}</script><main>{list.length}<button onClick={${handler}}>+</button></main>`)).js.includes('unhandledrejection');
  expect(await listens('() => {}')).toBe(false);
  expect(await listens('add')).toBe(true);
  expect(await listens('() => { list.push(1); }')).toBe(true);
});

test('a page gets only the parts it uses', async () => {
  const parts = async (page: string) => { const { js } = await inPage(page); return [LIST, SHOW, EVENTS, FIELDS].filter((part) => js.includes(part)); };
  const signal = '<script>const [n, setN] = createSignal([1]); setTimeout(() => setN([2]), 9);</script>';
  expect(await parts(`${signal}<p>{n}</p>`)).toEqual([]);
  expect(await parts(`${signal}<p onClick={() => setN([3])}>{n}</p>`)).toEqual([EVENTS]);
  expect(await parts(`${signal}<List each={n} as="x"><p>{x}</p></List>`)).toEqual([LIST]);
  expect(await parts(`${signal}<div><Show when={n}>yes</Show></div>`)).toEqual([SHOW]);
  expect(await parts(`<script>const [s, setS] = createSignal('');</script><input bind:value={s}>`)).toEqual([FIELDS]);
});

test('a page without `when` does not get it', async () => {
  const page = (script: string) => inPage(`<script>let n = 1; ${script}</script><b onClick={() => n++}>{n}</b>`);
  expect([(await page('')).js, (await page('when(n, () => {});')).js].map((js) => js.includes('AbortController'))).toEqual([false, true]);
});

test('a page listens only for the events in its markup', async () => {
  const { js } = await inPage('<script>const [n, setN] = createSignal(0);</script><div><a onClick={() => setN(1)}>{n}</a><input onFocus={() => setN(2)} onInput={() => setN(3)}></div>');
  expect(js).toMatch(/\(\["click","focus","input"\]\)/);
  for (const other of ['submit', 'keydown', 'mouseenter', 'blur']) expect(js).not.toContain(other);
});

test('the search through ranges comes with the first handler that may need it', async () => {
  const one = await inPage('<script>const [n, setN] = createSignal(0);</script><p onClick={() => setN(1)}>{n}</p>');
  const several = await inPage('<script>const [n, setN] = createSignal(0);</script><p onClick={() => setN(1)}>{n}</p><p>two</p>');
  expect([one, several].map(({ js }) => js.includes(RANGES))).toEqual([false, true]);
});

test('messages for developers are not in production, errors are', async () => {
  const { js } = await inPage('<script>const [n, setN] = createSignal([1]);</script><List each={n} key="id"><Show when={1}><p onClick={() => setN([])}>x</p></Show></List>');
  expect(js).toContain('[Sokudo] Error in');
  expect(js.match(/console\.\w+/g)).toEqual(['console.error']);
});
