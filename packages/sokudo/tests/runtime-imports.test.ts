/** `import { createSignal } from 'sokudo'` in a page, and in what it imports, gives the runtime (#195). */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import * as all from '../src/index';
import { startDev, type Dev } from './helpers/dev';
import { buildFixture, type Fixture } from './helpers/fixture';

const files = {
  'package.json': '{ "name": "app", "type": "module" }',
  // The installed package, which cannot run in a browser.
  'node_modules/sokudo/package.json': '{ "name": "sokudo", "type": "module", "exports": "./index.js" }',
  'node_modules/sokudo/index.js': "import 'node:vm'; throw new Error('this is not for a browser');",
  'node_modules/kit/package.json': '{ "name": "kit", "type": "module", "main": "index.js" }',
  'node_modules/kit/index.js': "import { createMemo } from 'sokudo'; export const twice = (get) => createMemo(() => get() * 2);",
  'src/state.ts': "import { createSignal } from 'sokudo';\nimport { createSignal as same } from 'sokudo/runtime/core';\nexport const [count, setCount] = createSignal<number>(1);\nexport const one: boolean = createSignal === same;",
  // The names it imports are the same as without an import, so a signal is still read by its name.
  'src/components/Own.pulse': "<script>\n  import { createSignal, createEffect as effect, batch } from 'sokudo';\n  const [n, setN] = createSignal(0);\n  const [seen, setSeen] = createSignal('');\n  effect(() => { setSeen('n' + n()); });\n</script>\n<b>{n} {seen}</b><button onClick={() => batch(() => { setN(n() + 1); setN(n() + 1); })}>own</button>",
  'src/pages/index.pulse': "<script>\n  import { count, setCount, one } from '../state';\n  import { twice } from 'kit';\n  import Own from '../components/Own.pulse';\n  const double = twice(count);\n  const sample = \"import { createSignal } from 'sokudo'\";\n</script>\n<main><i>{count()} {double()} {String(one)}</i><code>{sample}</code><button onClick={() => setCount(count() + 1)}>shared</button><Own /></main>",
};

let fx: Fixture, dev: Dev;
beforeAll(async () => {
  fx = await buildFixture(files);
  dev = await startDev(createDefaultConfig({ root: fx.root }));
});
afterAll(() => { dev?.stop(); fx?.cleanup(); });

const text = (selector: string) => document.querySelector(selector)!.textContent;
/** What the page shows, before and after a click on each button. */
const use = () => {
  const show = () => [text('i'), text('b'), text('code')];
  const before = show();
  document.querySelectorAll('button').forEach((button) => button.click());
  return [before, show()];
};
const expected = [['1 2 true', '0 n0', "import { createSignal } from 'sokudo'"], ['2 4 true', '2 n2', "import { createSignal } from 'sokudo'"]];

test('in a build, without the parts that need Bun', async () => {
  expect((await fx.hydrate()).errors).toEqual([]);
  expect(use()).toEqual(expected);
  const code = fs.readdirSync(path.join(fx.dist, 'assets')).filter((name) => name.endsWith('.js')).map((name) => fs.readFileSync(path.join(fx.dist, 'assets', name), 'utf8')).join('\n');
  expect(code).not.toMatch(/happy-dom|Bun\.serve|DevServer/);
  // Not used, so not sent.
  expect(code).not.toContain('renderToString');
});

test('in sokudo dev', async () => {
  const { problems } = await dev.open('/');
  expect(problems).toEqual([]);
  expect(use()).toEqual(expected);
});

test('the same names in the package itself', () => {
  for (const name of ['batch', 'createEffect', 'createMemo', 'createRoot', 'createSelector', 'createSignal', 'onCleanup', 'untrack', 'List', 'Show', 'hydrate', 'renderToString']) expect([name, typeof (all as any)[name]]).toEqual([name, 'function']);
});

test('what needs Bun is refused by name', async () => {
  const problem = await buildFixture({ ...files, 'src/state.ts': "import { DevServer } from 'sokudo';\nexport const [count, setCount, one] = [() => 1, () => DevServer, 1];" }).then(() => '', (error) => error.message);
  expect(problem).toMatch(/DevServer/);
  expect(problem).not.toContain('Node.js builtin');
});
