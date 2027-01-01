/** `<script lang="ts">`: the types go, and every other character stays where it was. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { withoutTypes } from '../src/bundler/compiler/typescript';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { $, buildFixture, tick, type Fixture } from './helpers/fixture';

const compile = (source: string, file = '/app/src/Card.soku') => new ComponentCompiler(createDefaultConfig()).compile(file, source);
const options = { minifyWhitespace: true, deadCodeElimination: false } as const;
const js = new Bun.Transpiler({ loader: 'js', ...options }), ts = new Bun.Transpiler({ loader: 'ts', trimUnusedImports: true, ...options });
const tidy = (code: string) => code.replace(/;+/g, ';').replace(/\{;/g, '{').replace(/;\}/g, '}').replace(/^;/, '');
/** The same code as Bun makes of it, with every line as long as before. */
const check = (code: string) => {
  const plain = withoutTypes(code).code;
  expect(plain.split('\n').map((line) => line.length)).toEqual(code.split('\n').map((line) => line.length));
  expect(tidy(js.transformSync(plain))).toBe(tidy(ts.transformSync(code)));
};

describe('types become spaces', () => {
  test.each([
    'let a: number = 1, b!: string, c: { d: 1 } | null = null; use(a, b, c);',
    'interface A { x: 1 }\ntype B<T> = T | A;\ndeclare const x: number;\ndeclare global { interface Window { a: 1 } }\nx;',
    'const f = <T,>(x: T, y?: number, ...z: T[]): T => x!;',
    'const f = async <const T extends string>({ a, b }: { a: T; b: 2 }, [c]: T[] = []): Promise<T> => a;',
    'function f(this: Window, a: number) { return a; } function g(this: Window) { return this; }',
    'function f(a: string): void;\nfunction f(a: any) { return a; }',
    'const f = (x: string | null): asserts x is string => { if (!x) throw 1; };',
    'const v = (x as unknown as string[])[0]!.length satisfies number;',
    'a?.b!.c; a!.b = 1; a!++; (a as any) = 1; (a as B).c!();',
    'f<number>(1); new Map<string, Set<number>>(); tag<A>`x`; const g = f<string>;',
    'a < b; c > (d); a < b || c > d;',
    'try { a(); } catch (e: unknown) { b(e as Error); }',
    'for (const x of y as number[]) z(x!); for (let i = a as number; i < 3; i++);',
    'const as = 1, type = 2, of = as + type, is = { type, as }; declare(is);',
    'type = 1\ndeclare\nlet abstract = 2\nabstract',
    'const a = { b(this: A, c?: number): void {}, get d(): number { return 1; }, async *e<T>(): any {} };',
    'interface A { b<const T>(c: T): void; new (): A; readonly [key: string]: any }',
    'const a = (b /* ) */) as C /* d */; class D { e /* ! */ ?: 1 = 1; f // ?\n ?(): void; } function f(g /* ? */ ?: 1, /* , */ h?: 2) {} function i(this: A /* , */, j: 1) {}',
    'class A extends B { [b]?: 1 = 1; [(c)]!: 2; [d[0]]?(): void; "e"?: 3; static readonly f = 1; static override async g() {} }',
    'class A<T> implements B<T> {} const c = class<T> implements B<T> {}; const d = class implements B {}; class E extends F<G>/* H */implements I {}',
    'const a = b! / 2 / c!; const d = (b as number) / 2 /* / */;',
  ])('%s', check);

  test('classes', () => check(`abstract class A<T> extends B<T> implements C<T>, D {
  private readonly x?: number = 1; declare y: string; static #z!: number; [key: string]: any; get v(): T { return 1 as any; }
  constructor(a?: string) { super(); } abstract m(): void; abstract n: number; protected override o?(): void; public static async *p(): any {}
}
const E = class implements F { q = 1 }; class G extends (H as any) implements I {}; export abstract class J {}`));

  test('a line without a semicolon does not join the next one', () => {
    for (const code of ['const a = 1\ntype X = 1\n(a)', 'const a = b as any\n(c)', 'const a = b as any\n[c].d()', 'a = b satisfies C\n`x`', 'const a = () => b as any\n(c)', 'const a = b as C // why\n(d)', 'const a = f<T>\n[1].b', 'export default a as any\n(b)',
      'class A { a = b as any\n["c"] = 1\n }', 'class A { a = 1\n private ["b"] = 2\n }', 'class A { a = 1\n public *b() {}\n }', 'class A { get: T\n a() {}\n static: T\n b() {} }',
      'function f() { return a as any\n(b) }', 'let a: T\n(b)\nlet c!: T\n[d] = e', 'if (a) b = c as D\nelse e()', 'a!\n(b)']) check(code);
  });

  test('a function whose types take several lines', () => {
    for (const code of ['const f = (a: number): {\n  b: number\n} => ({ b: a });', 'const f = (): Promise<\n  A\n> => a;', 'const f = (a: number, /* :) */): A |\n  B => a;', 'const f = async <\n  T,\n>(x: T) => x;', 'const f = () => { return <\n T,\n>(x: T): {\n a: T } => x; };']) check(code);
  });

  /** TypeScript only reads `(b): c =>` as a function with a type here when another `:` follows. */
  test('a name in parentheses between ? and :', () => {
    // Plain JavaScript stays as it is. Bun 1.4 cannot read all of these as TypeScript.
    for (const code of ['x = a ? (b) : c => d;', 'x = a ? (b, c) : d => 1;', 'x = a ? ((b)) : c => d ? (e) : f => g;', 'f(a ? /* ( */ (b) : c => { d; }, 1);', 'x = a ? (b) : (c) => d;', 'x = a ? ({ b }) : c => d;']) expect(withoutTypes(code).code).toBe(code);
    for (const code of ['x = a ? (b): C => d : e;', 'x = a ? (b: T) => c : d => e;', 'x = (b): T => c;', 'x = a ? [(b): T => c] : d;', 'x = a ? () : T => c : d;']) check(code);
  });

  test('imports and exports of types', () => {
    for (const code of ['import A, { B, type C, D } from "a"; import type E from "e"; import * as F from "f"; B; let x: A = D as F.G;', 'import "a"; import {} from "b"; import { C } from "c"; let x: C;', 'import A, * as B from "a"; A; let x: B.C;', 'import A, * as B from "a"; B; let x: A;', 'import A, { B } from "a"; A; let x: B;', 'import { A } from "a"; class B { A = 1; C() { return this.A; } } let x: A;',
      'import { A } from "a"; class B implements A { b = { A: 1 }; } B;', 'export type { A } from "a"; export type * from "b"; export * from "c"; export { type D, E } from "d"; export const f: number = 1; export type G = 1; export interface H {}', 'const a = 1; export { a, type B }; type B = 1;', 'interface A {} export { A } from "a";', 'import { type A, B } from "a"; B((A) => A);']) check(code);
    // Bun leaves these in, and then there is nothing with that name.
    expect(withoutTypes('interface A { b: 1 } const c = 1; export { A, c };').code).toBe('                     const c = 1; export {    c };'.replace(/^ /, ';'));
    expect(withoutTypes('interface A { b: 1 } const A = 1; export { A };').code).toEndWith('const A = 1; export { A };');
  });

  /** All of it is TypeScript that people wrote, with and without semicolons. */
  test('the source files of this package', () => {
    const files = [...new Bun.Glob('{src,tests,scripts}/**/*.ts').scanSync(path.join(import.meta.dir, '..'))], refused: string[] = [];
    for (const file of files) {
      const code = fs.readFileSync(path.join(import.meta.dir, '..', file), 'utf8');
      for (const text of [code, code.replace(/;[ \t]*(?=\n)/g, '')]) try {
        check(text);
      } catch (error: any) {
        if (error.pos === undefined || !/is more than a type|are for fields/.test(error.message)) throw Object.assign(error, { message: `${file}: ${error.message}` });
        refused.push(file);
      }
    }
    expect(files.length).toBeGreaterThan(150);
    expect(new Set(refused).size).toBeLessThan(files.length / 10);
  }, 30_000);
});

test('what makes code of its own is refused, with what to write', () => {
  for (const [code, pos, advice] of [
    ['let a; enum B { C }', 7, 'const object'], ['const enum B { C }', 0, 'const object'], ['export namespace A { export const b = 1; }', 7, 'a file of its own'], ['class A { constructor(private a: string) {} }', 22, 'in the constructor'],
    ['import a = require("a");', 0, 'import … from'], ['export = a;', 0, 'export default'], ['const a = <string>b;', 10, 'value as Type'], ['class A { @b c() {} }', 10, 'decorators'],
  ] as const) expect(() => withoutTypes(code)).toThrow(expect.objectContaining({ pos, message: expect.stringContaining(advice) }));
});

describe('in a component', () => {
  /** Without what is made from the text of the file: the names of events and of scoped styles. */
  const same = (code: string) => tidy(js.transformSync(code)).replace(/\b[0-9a-z]{6,8}(?=:\d|")/g, '#').replace(/\bs-[0-9a-z]{6,8}\b/g, 's-#').replace(/t:"[^"]*"/, 't');

  test('types in the script and in the template', async () => {
    const typed = await compile(`<script lang="ts">
  interface Props { title?: string; onPick(item: Item): void }
  type Item = { id: number; name: string };
  const { title = 'none', onPick }: Props = props;
  let items: Item[] = [], picked: Item | null = null, query!: string;
  const first = items[0]!.name as string;
  const pick = (item: Item): void => { picked = item; items.push(item as any); onPick?.(item!); };
</script>
<p title={(picked as Item | null)?.name}>{first!}{title}{items.length satisfies number}{items.length! / 2}{pick as unknown ? (first) : x => x}</p>
<input bind:value={query!} />
<List each={items as Item[]} as="item" by={(item: Item) => item.id}><b class={{ on: picked! === item }}>{item.name!}</b></List>
<button onClick={(event: MouseEvent) => pick(items[event.detail]!)}>+</button><a onClick={return pick(items[0] as Item);}>1</a>`);
    const plain = await compile(`<script>
  const { title = 'none', onPick } = props;
  let items = [], picked = null, query;
  const first = items[0].name;
  const pick = (item) => { picked = item; items.push(item); onPick?.(item); };
</script>
<p title={(picked)?.name}>{first}{title}{items.length}{items.length / 2}{pick ? (first) : x => x}</p>
<input bind:value={query} />
<List each={items} as="item" by={(item) => item.id}><b class={{ on: picked === item }}>{item.name}</b></List>
<button onClick={(event) => pick(items[event.detail])}>+</button><a onClick={return pick(items[0]);}>1</a>`);
    expect(plain).toContain('_$touch(');
    expect(same(typed)).toBe(same(plain));
  });

  test('an import of a type goes, and one that only the template uses stays', async () => {
    const code = await compile(`<script lang="ts">
  import { User, load, type Role } from './users';
  import Row from './Row.soku';
  import { format, Size } from './format';
  import type { Other } from './other';
  let user: User = load();
</script>
<h1>User</h1><Row name={format(user as User)} size={1 as Size} />`);
    expect(code).toMatch(/import \{\s*load,?\s*\} from '.\/users'/);
    expect(code).toMatch(/import Row from/);
    expect(code).toMatch(/import \{\s*format,?\s*\} from '.\/format'/);
    expect(code).not.toContain('./other');
  });

  test('a "/" in braces is read in the right way, and a wrong script without types does not ask for TypeScript', async () => {
    expect(await compile('<script>let a = 1;</script><p>{!/}/.test(a)}{a / 2} / {a}</p>')).toContain('!/}/.test(a)');
    expect(await compile('<script lang="ts">let a: number | null = 1;</script><p>{a! / 2}</p><p>{a! / 3}{!/}/.test(a!)}</p>')).toMatch(/a\s+\/ 2[^]*a\s+\/ 3[^]*!\/\}\/\.test\(a\s*\)/);
    const error = await compile('<script>let a = ;</script><p>{a}</p>').catch((e) => e.message);
    expect(error).toContain('not valid JavaScript');
    expect(error).not.toContain('TypeScript');
  });

  test('text that looks like TypeScript stays as it was written', async () => {
    expect(await compile('<script lang="ts">let a: number = 1;</script><pre is:raw>const b = c as D; { e as F }</pre><p>a as b</p>')).toMatch(/\{ e as F \}[^]*a as b/);
  });

  test('each way to say that it is TypeScript', async () => {
    for (const attributes of ['lang="ts"', "lang='ts'", 'lang=ts', 'lang="typescript"', 'type="ts"', 'type="text/typescript"', 'type="module" lang="ts"', 'LANG="TS"']) expect(await compile(`<script ${attributes}>let a: number = 1;</script><p>{a as any}</p>`)).toContain('= 1');
    for (const attributes of ['', 'lang="js"', 'data-lang="ts"', 'type="module"']) expect(compile(`<script ${attributes}>let a: number = 1;</script><p>{a}</p>`)).rejects.toThrow('This is TypeScript: put it in <script lang="ts">');
  });

  test('errors name the line and the column in the file', async () => {
    for (const [source, place, message] of [
      ['<script lang="ts">\n  let a: number = ;\n</script>\n<p>x</p>', '2:19', 'not valid TypeScript'],
      ['<script lang="ts">\n  enum A { B }\n</script>\n<p>x</p>', '2:3', 'const object'],
      ['<script lang="ts">\n  let a: number = 1;\n</script>\n<p>{a as}</p>', '4:9', 'cannot compile template expression {a as}'],
      ['<script lang="ts">\n  const [n, setN] = createSignal(1);\n</script>\n<p onClick={<T,>(x: T) => { n = 2; }}>x</p>', '4:29', 'n is a signal'],
      ['<script lang="ts">\n  let a: number = 1;\n</script>\n<p>\n{<any>a}</p>', '5:2', 'value as Type'],
      ['<script lang="ts">\n  interface A {\n    b: 1\n  }\n  let a: A = b c;\n</script>\n<p>x</p>', '5:16', 'not valid TypeScript'],
    ] as const) await expect(compile(source)).rejects.toThrow(new RegExp(`${place}[^]*${message.replace(/[{}]/g, '\\$&')}|${message.replace(/[{}]/g, '\\$&')}[^]*${place}`));
  });

  /** So `lang="ts"` can be added to any component. */
  test('the components of this repository compile to the same code with and without it', async () => {
    const root = path.join(import.meta.dir, '../../..'), files = ['apps', 'examples', 'packages/create-sokudo'].flatMap((folder) => [...new Bun.Glob('**/*.{pulse,soku}').scanSync(path.join(root, folder))].map((file) => path.join(root, folder, file))).filter((file) => !/node_modules|\/dist\//.test(file));
    let count = 0;
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8');
      if (!/<script>/.test(source)) continue;
      count++;
      expect([file, same(await compile(source.replace('<script>', '<script lang="ts">'), file))]).toEqual([file, same(await compile(source, file))]);
    }
    expect(count).toBeGreaterThan(20);
  }, 30_000);
});

describe('a page in TypeScript', () => {
  let fx: Fixture;
  beforeAll(async () => {
    fx = await buildFixture({
      'src/types.ts': 'export interface Item { id: number; name: string }\nexport type Filter = "all" | "long";\nexport const isLong = (item: Item): boolean => item.name.length > 3;',
      'src/list.soku': "<script lang=\"ts\">import type { Item } from './types';\nexport interface List { items: Item[]; title: string }\nexport let count: number = 0;\nexport const list: List = { items: [{ id: 1, name: 'Ali' }], title: 'People' };\nexport function add(name: string): void { list.items.push({ id: list.items.length + 1, name } satisfies Item); count++; }</script>",
      'src/Row.soku': "<script lang=\"ts\">import { Item } from './types';\ninterface Props { item: Item; onPick?: (item: Item) => void }\nconst { item, onPick }: Props = props;</script>\n<li onClick={() => onPick?.(item!)}>{(item as Item).name}</li>",
      'src/pages/index.soku': `<script lang="ts">
import Row from '../Row.soku';
import { list, count, add, List as People } from '../list.soku';
import { isLong, Filter, type Item } from '../types';
let filter: Filter = 'all', picked: Item | undefined, text!: string;
text = 'Zuri';
const shown = (list as People).items.filter((item: Item) => filter === 'all' || isLong(item)), half = shown.length! / 2;
</script>
<main><h1>{list.title!}: {count as number}</h1><p>{picked?.name ?? 'nobody'} {half}</p><input bind:value={text!} />
<ul><List each={shown as Item[]} as="item" by={(item: Item) => item.id}><Row item={item!} onPick={(item: Item) => { picked = item; }} /></List></ul>
<button id="add" onClick={(event: MouseEvent): void => { add(text as string); }}>add</button><button id="long" onClick={() => { filter = filter === 'all' ? 'long' : 'all' as Filter; }}>long</button></main>`,
    });
  }, 30_000);
  afterAll(() => fx?.cleanup());

  test('renders on the server, and follows clicks', async () => {
    const { errors } = await fx.hydrate('index'), text = () => [$('h1')!.textContent, $('p')!.textContent, $('ul')!.textContent].join('|');
    expect(text()).toBe('People: 0|nobody 0.5|Ali');
    $('#add')!.click();
    await tick();
    expect(text()).toBe('People: 1|nobody 1|AliZuri');
    document.querySelectorAll('li')[1]!.click();
    await tick();
    expect(text()).toBe('People: 1|Zuri 1|AliZuri');
    $('#long')!.click();
    await tick();
    expect(text()).toBe('People: 1|Zuri 0.5|Zuri');
    expect(errors).toEqual([]);
  });
});
