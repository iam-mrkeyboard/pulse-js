/** A component that a page gets through an index.ts works as one that it imports itself (#185). */
import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { ComponentsInCode } from '../src/bundler/components-in-code';
import { buildFixture, tick, type Fixture } from './helpers/fixture';

const counter = (name: string) => `<script>\n  let n = 0;\n</script>\n<button onClick={() => n++}>${name} {n}</button>`;
const page = (code: string, markup: string) => `<script>\n  ${code}\n</script>\n<main>${markup}</main>`;
const files = {
  'tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
  'src/ui/Counter.soku': counter('a'),
  'src/ui/Other.soku': counter('b'),
  'src/ui/Footer.soku': '<footer>c</footer>',
  'src/ui/Uses.soku': page("import { Counter, Uses as Self, Footer } from './index';\n  const { deep = 0 } = props;", '<Counter /><Footer /><Self if={deep > 0} deep={deep - 1} />'),
  'src/ui/index.ts': `
    import Other from './Other.soku';
    import type { Nothing } from './types';
    export { default as Counter } from './Counter.soku';
    export { default as Footer } from './Footer.soku';
    export { default as Uses } from './Uses.soku';
    export { Other, Other as Second };
    export * from './more';
    export * as all from './group.js';
    export const size: number = 3;
    export default Other;`,
  'src/ui/more.ts': "export { default as Deep } from './Counter.soku';\nexport { default as StillFooter } from './Footer.soku';",
  'src/ui/group.js': "export { default as Counter } from './Counter.soku';",
  'src/ui/made.ts': "import Counter from './Counter.soku';\nimport { Footer } from './index';\nconst list = [Counter];\nexport const { first, rest: [second] } = { first: list[0], rest: [Footer] };\nexport function pick() { return list[0]; }\nexport default { Counter };",
  'src/ui/passes.mjs': "import * as group from './group.js';\nexport { group };",
  'src/ui/late.ts': "export const load = () => import('./Counter.soku');",
  'src/ui/plain.ts': "import { size } from './index';\nexport const double = size * 2;",
  'src/ui/renames.cts': "export { Deep as Renamed } from './more';\nexport type Size = number;",
  'src/ui/circle.ts': "export * from './circle2';\nexport { default as Footer } from './Footer.soku';",
  'src/ui/circle2.ts': "export * from './circle';",
  'node_modules/kit/package.json': '{ "name": "kit", "version": "1.0.0", "type": "module", "exports": { ".": "./index.js" } }',
  'node_modules/kit/index.js': "export { default as Badge } from './Badge.soku';\nexport { default as Line } from './Line.soku';",
  'node_modules/kit/Badge.soku': counter('kit'),
  'node_modules/kit/Line.soku': '<hr />',
  'node_modules/@me/tools/package.json': '{ "name": "@me/tools", "version": "1.0.0", "type": "module", "main": "index.js" }',
  'node_modules/@me/more/Line.soku': '<hr />',
  'node_modules/@me/tools/index.js': "export { chunk } from './chunk.js';",
  'node_modules/@me/tools/chunk.js': 'export const chunk = (list) => [list];',
};
/** By page: what it has, and what its buttons show after a click. Without buttons, it has no JavaScript. */
const pages: Record<string, [code: string, markup: string, after: string[]]> = {
  name: ["import { Counter } from '../ui/index.ts';", '<Counter />', ['a 1']],
  folder: ["import { Second } from '../ui';", '<Second />', ['b 1']],
  alias: ["import Any from '@/ui';", '<Any />', ['b 1']],
  star: ["import { Deep } from '../ui';", '<Deep />', ['a 1']],
  inside: ["import { Uses } from '../ui';", '<Uses deep={1} />', ['a 1', 'a 1']],
  made: ["import { first as First } from '../ui/made';", '<First />', ['a 1']],
  kit: ["import { Badge } from 'kit';", '<Badge />', ['kit 1']],
  footer: ["import { Footer } from '../ui';", '<Footer />', []],
  starfooter: ["import { StillFooter } from '../ui';", '<StillFooter />', []],
  value: ["import { size } from '../ui/index';", '<p>{size}</p>', []],
  kitline: ["import { Line } from 'kit';", '<Line />', []],
  tools: ["import { chunk } from '@me/tools';", '<p>{chunk([1]).length}</p>', []],
};

let fx: Fixture;
beforeAll(async () => { fx = await buildFixture({ ...files, ...Object.fromEntries(Object.entries(pages).map(([name, [code, markup]]) => [`src/pages/${name}.soku`, page(code, markup)])) }); }, 30_000);
afterAll(() => fx?.cleanup());

test('its buttons work, and a page without one has no JavaScript', async () => {
  const shown: Record<string, string[] | string> = {};
  for (const name of Object.keys(pages)) {
    if (!fx.html(name).includes('<script')) { shown[name] = []; continue; }
    expect((await fx.hydrate(name)).errors).toEqual([]);
    const buttons = [...document.querySelectorAll('button')];
    buttons.forEach((button) => button.click());
    await tick();
    shown[name] = buttons.length ? buttons.map((button) => button.textContent!) : 'JavaScript that it does not need';
  }
  expect(shown).toEqual(Object.fromEntries(Object.entries(pages).map(([name, [, , after]]) => [name, after])));
});

test('finds what it can, and stops in a circle', () => {
  const root = fx.root, code = new ComponentsInCode(root);
  const find = (source: string, name: string) => [...code.find(path.join(root, 'src/pages/name.soku'), { source, name })].map((file) => path.relative(root, file)).sort();
  const [counter, footer, other, uses] = ['Counter', 'Footer', 'Other', 'Uses'].map((name) => `src/ui/${name}.soku`) as [string, string, string, string];
  // Only the code of made.ts itself knows which of them it is.
  for (const name of ['first', 'second', 'pick', 'default']) expect([name, find('../ui/made', name)]).toEqual([name, [counter, footer]]);
  expect(find('../ui', '*')).toEqual([counter, footer, other, uses]);
  expect(find('../ui', 'all')).toEqual([counter]);
  expect(find('../ui/passes.mjs', 'group')).toEqual([counter]);
  expect(find('../ui/late', 'load')).toEqual([counter]);
  expect(find('../ui/plain', 'double')).toEqual([]);
  expect(find('../ui/circle', 'Footer')).toEqual([footer]);
  expect(find('../ui/circle2', '*')).toEqual([footer]);
  expect(find('../ui/made', '*')).toEqual([counter, footer]);
  expect(find('../ui/renames.cts', 'Renamed')).toEqual([counter]);
  for (const [source, name] of [['../ui', 'Gone'], ['../ui/circle', 'Gone'], ['../ui/gone', 'a'], ['gone', 'a'], ['../ui/types', 'Nothing']] as const) expect(find(source, name)).toEqual([]);
});

test('reads a file once, and no package that has no components', () => {
  const code = new ComponentsInCode(fx.root), from = path.join(fx.root, 'src/pages/name.soku'), reads = spyOn(fs, 'readFileSync');
  try {
    for (const source of ['../ui', '../ui', 'kit', '@me/tools']) code.find(from, { source, name: 'Counter' });
    const names = reads.mock.calls.map(([file]) => path.relative(fx.root, String(file))).filter((file) => /^(src|node_modules)\/.*\.[jt]s$/.test(file));
    expect(names.sort()).toEqual(['node_modules/kit/index.js', 'src/ui/index.ts']);
  } finally {
    reads.mockRestore();
  }
});
