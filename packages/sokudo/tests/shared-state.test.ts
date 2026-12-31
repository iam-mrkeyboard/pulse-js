/** A file with only a <script> shares state between components (docs/decisions/0020). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildFixture, writeFiles, $, tick, type Fixture } from './helpers/fixture';
import { ComponentCompiler } from '../src/server/component-compiler';
import { createDefaultConfig } from '../src/bundler/types';

/** The script of the shared file, of the component that shows it and of the one with the button. */
interface Case { state: string; show: string; change: string; shown: string; more?: Record<string, string> }
/** `names` is what both components import. `show` and `change` can have a script before the markup. */
const one = (state: string, names: string, show: string, change: string, shown: string, more?: Record<string, string>): Case => {
  const part = (code: string, name: string) => {
    const at = code.indexOf('---'), script = at < 0 ? '' : code.slice(0, at), markup = at < 0 ? code : code.slice(at + 3);
    const used = names.split(', ').filter((one) => new RegExp(`\\b${one.split(' as ').at(-1)}\\b`).test(code));
    return `<script>${used.length ? `import { ${used.join(', ')} } from './state.soku'; ` : ''}${script}</script>${name === 'Show' ? `<b>${markup}</b>` : `<button onClick={${markup}}>+</button>`}`;
  };
  return { state, show: part(show, 'Show'), change: part(change, 'Change'), shown, more };
};

const CASES: Record<string, Case> = {
  // What another file can do with a name.
  'a let, changed by another component': one('export let n = 1;', 'n', '{n}', '() => n++', '1 2 3 4'),
  'assigned': one("export let name = '';", 'name', '{name}', "() => { name = name + 'a'; }", '- a aa aaa'),
  'added to': one("export let name = '';", 'name', '{name}', "() => { name += 'a'; }", '- a aa aaa'),
  'filled when it is empty': one('export let n = null;', 'n', '{n === null ? "none" : n}', '() => { n ??= 5; }', 'none 5 5 5'),
  'the value of ++': one('export let n = 1, last = 0;', 'n, last', '{n}{last}', '() => { last = n++; }', '10 21 32 43'),
  'in a pattern': one('export let a = 1, b = 2;', 'a, b', '{a}{b}', '() => { [a, b] = [b, a + 1]; }', '12 22 23 33'),
  'another name': one('export let n = 1;', 'n as count', '{count}', '() => count++', '1 2 3 4'),
  'a name that is given after as': one('let n = 1; export { n as count };', 'count', '{count}', '() => count++', '1 2 3 4'),
  'one variable under two names': one('let n = 1; export { n, n as count };', 'n, count', '{n}{count}', '() => { n++; count++; }', '11 33 55 77'),
  'a variable in a function with the same name': one('export let n = 1;', 'n', '{[5, 6].map((n) => n).join("")}{n}', '() => { const n = 9; }', '561 561 561 561'),
  'only the names that are used': one('export let n = 1; export let other = 2;', 'n', '{n}', '() => n++', '1 2 3 4'),
  'from a pattern': one('export let { a, b: [c] } = { a: 1, b: [2] };', 'a, c', '{a}{c}', '() => { a++; c++; }', '12 23 34 45'),
  'without a first value': one('export let user;', 'user', '{user ? user.name : "none"}', '() => { user = { name: (user?.name ?? "") + "a" }; }', 'none a aa aaa'),

  // Functions and consts of the shared file.
  'a function that changes it': one('export let n = 1; export function up() { n++; }', 'n, up', '{n}', 'up', '1 2 3 4'),
  'a function that gets something': one('export let n = 1; export const add = (by) => { n += by; };', 'n, add', '{n}', '() => add(2)', '1 3 5 7'),
  'a function that reads it': one("let n = 1; export const label = () => `n${n}`; export const up = () => { n++; };", 'label, up', '{label()}', 'up', 'n1 n2 n3 n4'),
  'a const from such a function': one("let n = 1; export const label = () => `n${n}`; export const up = () => { n++; };", 'label, up', 'const text = label() + "!"; ---{text}', 'up', 'n1! n2! n3! n4!'),
  'a function that is passed on': one("let n = 1; export const label = (x) => x + n; export const up = () => { n++; };", 'label, up', '{[1, 2].map(label).join("")}', 'up', '23 34 45 56'),
  'a const that follows it': one('export let n = 1; export const double = n * 2;', 'n, double', '{double}', '() => n++', '2 4 6 8'),
  'a const that another file makes from it': one('export let n = 1;', 'n', 'const double = n * 2, more = double + 1; ---{double}{more}', '() => n++', '23 45 67 89'),
  'a const that only the shared file uses': one('export let n = 1; const double = n * 2; export const text = `${double}!`;', 'n, text', '{text}', '() => n++', '2! 4! 6! 8!'),
  'a const that never changes': one("export const LIMIT = 3, NAME = 'x', LOW = -1; export let n = 1;", 'LIMIT, NAME, LOW, n', '{LIMIT}{NAME}{LOW}{n < LIMIT ? "ok" : "full"}', '() => n++', '3x-1ok 3x-1ok 3x-1full 3x-1full'),
  'a const that is the opposite of it': one('export let open = false; export const closed = !open;', 'open, closed', '{closed ? "closed" : "open"}', '() => { open = !open; }', 'closed open closed open'),
  'a const from a pattern with a value for when it is empty': one("export let n = 1; export const [a = n] = '';", 'n, a', '{a}', '() => n++', '1 2 3 4'),
  'a const from a pattern that follows it': one('export let user = { name: "a", age: 1 }; export const { name, age } = user;', 'user, name, age', '{name}{age}', '() => { user = { name: user.name + "b", age: user.age + 1 }; }', 'a1 ab2 abb3 abbb4'),
  'a const that holds a function': one('export let n = 1; const make = (by) => (x) => x * by + n; export const by2 = make(2);', 'n, by2', '{by2(1)}', '() => n++', '3 4 5 6'),
  'a class': one('export class Todo { done = 0; toggle() { this.done++; } } export let todo = new Todo();', 'Todo, todo', '{todo.done}{todo instanceof Todo ? "yes" : "no"}', '() => { if (todo.done) todo = new Todo(); else todo.toggle(); }', '0yes 1yes 0yes 1yes'),
  'a class with a number of its own': one('export class Todo { static made = 0; }', 'Todo', '{Todo.made}', '() => { Todo.made++; }', '0 1 2 3'),
  'one const under two names': one('const n = { is: 1 }; export { n, n as other };', 'n, other', '{n.is}{other.is}', '() => { n.is++; other.is++; }', '11 33 55 77'),
  'a function with the name of a global': one('const Number = (n) => ({ n }); export const box = Number(1);', 'box', '{box.n}', '() => { box.n++; }', '1 2 3 4'),
  'an imported function with the name of a global': one("import { Number } from './make.js'; export const box = Number(1);", 'box', '{box.n}', '() => { box.n++; }', '1 2 3 4', { 'make.js': 'export const Number = (n) => ({ n });' }),
  'a value from an await in a function': one('export let n = 1; export async function load() { n++; await null; n++; }', 'n, load', '{n > 1 ? "more" : "one"}', 'load', 'one more more more'),

  // Inside objects.
  'something in an object': one('export let user = { name: "a" };', 'user', '{user.name}', '() => { user.name += "b"; }', 'a ab abb abbb'),
  'a number that another component makes an object of': one("export let v = 1; export const name = v.name ?? 'none';", 'v, name', '{name}', '() => { if (v === 1) v = { name: "a" }; else v.name += "b"; }', 'none a ab abb'),
  'a const object': one('export const settings = { size: 1 };', 'settings', '{settings.size}', '() => settings.size++', '1 2 3 4'),
  'a list that another component adds to': one('export let items = [];', 'items', '{items.length}', '() => items.push(1)', '0 1 2 3'),
  'by a function of the shared file': one('export const items = []; export const add = (item) => { items.push(item); };', 'items, add', '{items.length}', '() => add(1)', '0 1 2 3'),
  'a const that follows what is in it': one('export const items = []; export const total = items.reduce((sum, n) => sum + n, 0);', 'items, total', '{total}', '() => items.push(2)', '0 2 4 6'),
  'an object that comes from a function': one('const user = { name: "a" }; export const current = () => user;', 'current', '{current().name}', '() => { current().name += "b"; }', 'a ab abb abbb'),
  'a function that changes what it gets': one('export const items = [{ n: 1 }]; export const up = (item) => { item.n++; };', 'items, up', '{items[0].n}', '() => up(items[0])', '1 2 3 4'),
  'a function that fails halfway': one('export const items = []; export const add = () => { items.push(1); throw new Error("full"); };', 'items, add', '{items.length}', '() => { try { add(); } catch {} }', '0 1 2 3'),
  'code in an ordinary file that fails halfway': one('import { half } from "./half.js"; export const items = []; export const add = () => { half(items); };', 'items, add', '{items.length}', '() => { try { add(); } catch {} }', '0 1 2 3', { 'half.js': 'export const half = (list) => { list.push(1); throw new Error("full"); };' }),
  'a const after a change, in the same event': one('export const items = []; export const count = items.length; export const log = [];', 'items, count, log', '{log.join("")}', '() => { items.push(1); log.push(count); }', '- 1 12 123'),
  'a copy that the page changes': one('export let n = 1; export const make = (n) => ({ n });', 'n, make', 'const copy = make(n); ---<i onClick={() => copy.n += 10}>{copy.n}</i>', '() => { document.querySelector("i").click(); if (document.querySelector("i").textContent === "31") n++; }', '1 11 21 2'),
  'a copy of an object that the page changes': one('export let user = { name: "a" }; export const copyOf = (user) => ({ ...user });', 'user, copyOf', 'const copy = copyOf(user); ---<i onClick={() => { copy.name += "x"; }}>{copy.name}</i>{user.name}', '() => { document.querySelector("i").click(); }', 'aa axa axxa axxxa'),

  // In the template.
  'a list': one('export let items = [{ id: 1 }];', 'items', '<List each={items} as="item" key={item.id}><i>{item.id}</i></List>', '() => items.push({ id: items.length + 1 })', '1 12 123 1234'),
  'a list with another item': one('export let items = [1, 2];', 'items', '<List each={items} as="item"><i>{item}</i></List>', '() => { items = [items.length + items[0], ...items]; }', '12 312 6312 106312'),
  'if': one('export let open = false;', 'open', '<i if={open}>yes</i><i else>no</i>', '() => { open = !open; }', 'no yes no yes'),
  'an attribute': one('export let open = false;', 'open', '<i title={open ? "yes" : "no"}>{document.querySelector("i[title=yes]") ? 1 : 0}</i>{open ? 1 : 0}', '() => { open = !open; }', '00 01 00 01'),
  'a prop': one('export let n = 1;', 'n', "import Child from './Child.soku'; ---<Child n={n} />", '() => n++', '1:2 2:4 3:6 4:8', { 'Child.soku': '<script>const double = props.n * 2;</script><i>{props.n}:{double}</i>' }),
  'an object as a prop': one('export let user = { name: "a" };', 'user', "import Child from './Child.soku'; ---<Child user={user} />", '() => { user.name += "b"; }', 'a ab abb abbb', { 'Child.soku': '<i>{props.user.name}</i>' }),
  'names of props without a script of its own': { state: 'export let n = 1; export const up = () => n++;', show: "<script>import Child from './Child.soku';</script><b><Child title=\"x\" /></b>", change: "<script>import { up } from './state.soku';</script><button onClick={up}>+</button>", shown: 'x1 x2 x3 x4', more: { 'Child.soku': "<script>import { n } from './state.soku';</script><i>{title}{n}</i>" } },
  'a component with the name of what it imports': { state: 'export let user = 1;', show: "<script>import User from './user.soku';</script><b><User /></b>", change: "<script>import { user } from './state.soku';</script><button onClick={() => user++}>+</button>", shown: '1 2 3 4', more: { 'user.soku': "<script>import { user } from './state.soku';</script><i>{user}</i>" } },

  // when.
  'when in another file': one("export let n = 1;", 'n', "let log = ''; when(n, (now) => { log += now; }); ---{log}", '() => n++', '- 2 23 234'),
  'when in the shared file': one("export let n = 1; export let log = ''; when(n, (now) => { log += now; });", 'n, log', '{log}', '() => n++', '- 2 23 234'),
  'when for something in an object': one("export const items = []; export let log = ''; when(items, (now) => { log += now.length; });", 'items, log', '{log}', '() => items.push(1)', '- 1 12 123'),

  // More files.
  'a shared file that uses another one': one("import { n } from './other.soku'; export const double = n * 2; export const up = () => { n++; };", 'double, up', '{double}', 'up', '2 4 6 8', { 'other.soku': '<script>export let n = 1;</script>' }),
  'two that use each other': one("import { b, upB } from './other.soku'; export let a = 1; export const sum = a + b; export const up = () => { a++; upB(); };", 'sum, up', '{sum}', 'up', '11 22 33 44', { 'other.soku': "<script>import { a } from './state.soku'; export let b = 10; export const upB = () => { b = a * 10; };</script>" }),
  'an ordinary file that gets it': one("import { sum } from './sum.js'; export const items = [1]; export const total = sum(items);", 'items, total', '{total}', '() => items.push(1)', '1 2 3 4', { 'sum.js': 'export const sum = (list) => list.reduce((a, b) => a + b, 0);' }),
  'an effect in the shared file': one('export let n = 1, double = 0; createEffect(() => { double = n * 2; });', 'n, double', '{double}', '() => n++', '2 4 6 8'),
};

describe('what the page shows', () => {
  const names = Object.keys(CASES);
  let fx: Fixture;
  beforeAll(async () => {
    fx = await buildFixture(Object.fromEntries(names.flatMap((name, i) => {
      const { state, show, change, more = {} } = CASES[name]!, folder = `src/parts/c${i}`;
      return [
        [`${folder}/state.soku`, `<script>\n${state}\n</script>\n`], [`${folder}/Show.soku`, show], [`${folder}/Change.soku`, change],
        ...Object.entries(more).map(([file, code]) => [`${folder}/${file}`, code]),
        [`src/pages/c${i}.soku`, `<script>import Show from '../parts/c${i}/Show.soku'; import Change from '../parts/c${i}/Change.soku';</script>\n<main><Show /><Change /></main>`],
      ];
    })));
  }, 30_000);
  afterAll(() => fx?.cleanup());
  names.forEach((name, i) => test(name, async () => {
    const expected = CASES[name]!.shown.split(' ').map((text) => (text === '-' ? '' : text));
    const holder = document.createElement('div');
    holder.innerHTML = fx.app(`c${i}`);
    const { errors } = await fx.hydrate(`c${i}`), { error } = console;
    console.error = (...parts: unknown[]) => { errors.push(parts.map(String).join(' ')); };
    await tick();
    const seen = [$('b')!.textContent];
    for (let click = 0; click < 3; click++) seen.push(($('button')!.click(), $('b')!.textContent));
    console.error = error;
    expect({ server: holder.querySelector('b')!.textContent, seen, errors }).toEqual({ server: expected[0]!, seen: expected, errors: [] });
  }));
});

/** Compile the files of a project, which stay on the disk while `run` works. */
async function inProject<T>(files: Record<string, string>, run: (compile: (file: string) => Promise<string>, root: string) => Promise<T>): Promise<T> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-shared-')), compiler = new ComponentCompiler(createDefaultConfig({ root }));
  writeFiles(root, files);
  try {
    return await run((file) => compiler.compile(path.join(root, file), fs.readFileSync(path.join(root, file), 'utf8')), root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
/** The message, with the place in the project. */
const problem = (promise: Promise<unknown>) => promise.then(() => 'no error', (error) => String(error.message).replace(/\(\/\S*?\/src\//, '(src/'));

describe('mistakes', () => {
  const STATE = '<script>\nexport const clear = () => {};\nexport let user = null;\nexport const name = user?.name;\nexport function logout() { user = null; }\nexport class Todo {}\nexport const MAX = 5;\n</script>';
  const FILES = { 'src/state.soku': STATE, 'src/Card.soku': '<script>export let size = 1;</script><p>{size}</p>', 'src/index.js': "export { user } from './state.soku';", 'src/broken.soku': '<script>export let a = ;</script>', 'src/bad.soku': '<script>export default 1;</script>' };
  const importing = (script: string, template = '<p>x</p>') => inProject({ ...FILES, 'src/A.soku': `<script>\n${script}\n</script>${template}` }, (compile) => problem(compile('src/A.soku')));
  const sharing = (script: string, rest = '') => inProject({ 'src/other.soku': '<script>export let other = 1;</script>', 'src/A.soku': `<script>\n${script}\n</script>${rest}` }, (compile) => problem(compile('src/A.soku')));

  test('in an import', async () => {
    expect(await importing("import { usr } from './state.soku';")).toContain('state.soku does not export usr. It exports clear, user, name, logout, Todo, MAX (src/A.soku:2:10)');
    expect(await importing("import state from './state.soku';")).toContain("state.soku shares state and is not a component. Import the names that you need: import { clear, user, name } from './state.soku' (src/A.soku:2:8)");
    expect(await importing("import * as state from './state.soku';")).toContain('Import the names that you need: import { clear, user, name }');
    expect(await importing("import state, { user } from './state.soku';")).toContain('state.soku shares state and is not a component');
    expect(await importing("import { size } from './Card.soku';")).toContain('Card.soku is a component, so size cannot be imported from it. Move it to a .soku file with only a <script>, and export it there (src/A.soku:2:10)');
    expect(await importing("import Card, { size } from './Card.soku';")).toContain('Card.soku is a component, so size');
  });

  test('in what is done with a name', async () => {
    const all = "import { user, name, logout, Todo, MAX } from './state.soku'; const change = () => { ";
    expect(await importing(`${all} name = 'x'; };`)).toContain('name is a const, so it cannot be assigned. For a value that can change, use let (src/A.soku:2:');
    expect(await importing(all + '};', '<input bind:value={name}>')).toContain('bind:value on <input>');
    expect(await importing(all + '};', '<p>{logout}</p>')).toContain('logout is a function. To show its result, write {logout()}');
    expect(await importing("import { clear } from './state.soku';", '<p>{clear}</p>')).toContain('clear is a function. To show its result, write {clear()}');
    expect(await importing(`${all} }; when(logout, () => {});`)).toContain('logout is a function. Write when(logout(), …)');
    expect(await importing("import { user } from './state.soku'; const [n, setN] = createSignal(0);")).toContain('user comes from a file that shares state. A component that uses it declares its own state with let, and not with createSignal: let count = 0. A const that is made from it follows it (src/A.soku:2:');
    expect(await importing("import { MAX } from './state.soku'; const [n, setN] = createSignal(0);")).toBe('no error');
  });

  test('in a file that shares state', async () => {
    expect(await sharing('export default { a: 1 };')).toContain('a file that shares state has no default. Write export before each name that other files need: export let user = null (src/A.soku:2:1)');
    expect(await sharing("export { other } from './other.soku';")).toContain('a file that shares state gives only its own names');
    expect(await sharing("export * from './other.soku';")).toContain('a file that shares state gives only its own names');
    expect(await sharing("import { other } from './other.soku'; export { other };")).toContain('other comes from another file. Import it from there where it is needed');
    expect(await sharing('export { nothing };')).toContain("Export 'nothing' is not defined (src/A.soku:2:10)");
    expect(await sharing('let a = 1; export { a as default };')).toContain('write a name after as');
    expect(await sharing('export var a = 1;')).toContain('declare a with let, and not with var, so that others follow it');
    expect(await sharing('if (true) { var a = 1; } export { a };')).toContain('declare a with let, and not with var');
    expect(await sharing('export const [a, setA] = createSignal(1);')).toContain('a file that shares state declares its own state with let, and not with createSignal');
    expect(await sharing('export const a = await fetch("/a");')).toContain('await works only in an async function here');
    for (const script of ['export const a = props.a;', 'export const { a } = props;', "const props = { a: { default: 1 } }; export let b = 1;"]) expect(await sharing(script)).toContain('props is what a parent gives to a component, and this file is not a component');
    expect(await sharing('export let a = 1;', '<style>p { color: red }</style>')).toContain('there is nothing to style here. Move the <style> to a component');
    expect(await sharing('export let a = 1;', '\n<!-- The state of the page. -->\n')).toBe('no error');
  });

  test('a component still cannot export with a list, and a page is not a file with state', async () => {
    expect(await sharing('let a = 1; export { a };', '<p>{a}</p>')).toContain("a component's script cannot export. Move what other files need to a .soku file with only a <script>");
    expect(await inProject({ 'src/pages/state.soku': '<script>export let a = 1;</script>' }, (compile) => problem(compile('src/pages/state.soku')))).toContain('this file shares state, so it is not a page. Move it out of ./src/pages, or add what the page shows');
  });

  test('of another file are shown there', async () => {
    expect(await importing("import { a } from './broken.soku';")).toBe('no error');
    expect(await importing("import { a } from './bad.soku';")).toBe('no error');
    expect(await importing("import { a } from './gone.soku';")).toBe('no error');
  });

  test('bind:value on what a .js file gives says where state belongs', async () => {
    expect(await inProject({ 'src/i18n.js': '', 'src/A.soku': "<script>import { lang, setLang } from './i18n.js';</script><input bind:value={lang}>" }, (compile) => problem(compile('src/A.soku'))))
      .toContain('bind:value on <input>: {lang} is imported, and only state that a .soku file shares can be changed from here: export let lang = …. For anything else, set value={…}');
  });
});

describe('code that is not in a .soku file', () => {
  const STATE = '<script>export let user = 1; export const logout = () => { user = 0; };</script>';
  const build = async (files: Record<string, string>) => {
    const result = await buildFixture({ 'src/state.soku': STATE, ...files }).then((fx) => { fx.cleanup(); return 'no error'; }, (error) => String(error.message));
    return result.replaceAll('\\"', '"');
  };
  test('cannot import it', async () => {
    const message = 'api.js cannot import from state.soku, because a page only follows state in .soku files. Put this code in a .soku file too, in a <script>';
    const page = "<script>import { api } from '../api.js'; let n = 1;</script><p onClick={() => n++}>{n}{api}</p>";
    for (const code of ["import { logout } from './state.soku'; export const api = logout;", "import * as state from './state.soku'; export const api = state;", "export { user as api } from './state.soku';", "export const api = import('./state.soku');"]) {
      const said = await build({ 'src/api.js': code, 'src/pages/index.soku': page });
      expect(said).toContain(code.includes('import(') ? 'state.soku shares state, so it cannot be loaded later' : message);
      expect(said.match(/\([^()]*api\.js:\d+:\d+\)/g)).toHaveLength(1);
    }
  });
  test('and it cannot be a page', async () => {
    expect(await build({ 'src/pages/state.soku': STATE })).toContain('this file shares state, so it is not a page');
  });
  test('and a component cannot load it later', async () => {
    expect(await build({ 'src/pages/index.soku': "<script>let n = 1; const load = async () => { n = (await import('../state.soku')).user; };</script><p onClick={load}>{n}</p>" }))
      .toContain("state.soku shares state, so it cannot be loaded later. Import it at the top of the script: import { user } from '../state.soku'");
  });
});

describe('on the server', () => {
  const page = (script: string, markup: string) => `<script>${script}</script>\n<main>${markup}</main>`;

  test('each page starts with its own state', async () => {
    const show = (n: number) => page("import { list, add } from '../state.soku'; add(); add();", `<b>${n}:{list.length}</b>`);
    const fx = await buildFixture({ 'src/state.soku': '<script>export let list = []; export const add = () => list.push(1);</script>', 'src/pages/index.soku': show(1), 'src/pages/a.soku': show(2), 'src/pages/b.soku': show(3) });
    try {
      for (const name of ['index', 'a', 'b']) expect(fx.app(name)).toContain('2<');
      for (const name of ['index', 'a', 'b']) expect(fx.app(name).match(/<b>.*<\/b>/)![0].replace(/<.*?>/g, '')).toMatch(/^[123]:2$/);
    } finally {
      fx.cleanup();
    }
  });

  test('timers, requests, effects and when do what they do in a component', async () => {
    const g = globalThis as any;
    g.sharedLog = [];
    const fx = await buildFixture({
      'src/state.soku': `<script>
        export let n = 1, seen = 0;
        export const isServer = globalThis.__SOKUDO_SSR__ === true;
        setInterval(() => sharedLog.push('interval'), 1);
        setTimeout(() => sharedLog.push('timeout'));
        fetch('http://localhost:1/none').then(() => {}, () => sharedLog.push('request'));
        queueMicrotask(() => { n = 5; });
        when(n, () => sharedLog.push('when'));
        createEffect(() => { seen = n; });
      </script>`,
      'src/pages/index.soku': page("import { n, seen, isServer } from '../state.soku'; n++;", '<b>{n}:{seen}:{isServer ? 1 : 0}</b>'),
    });
    try {
      const text = fx.app().match(/<b>.*<\/b>/)![0].replace(/<.*?>/g, '');
      await Bun.sleep(10);
      expect({ text, log: g.sharedLog }).toEqual({ text: '6:6:1', log: [] });
    } finally {
      delete g.sharedLog;
      fx.cleanup();
    }
  });

  test('timers work again after a file that fails', async () => {
    const before = [setTimeout, fetch, queueMicrotask];
    const failed = await buildFixture({ 'src/state.soku': "<script>export let n = 1; throw new Error('no state');</script>", 'src/pages/index.soku': page("import { n } from '../state.soku';", '{n}') }).then(() => '', (error) => error.message);
    expect(failed).toContain('no state');
    expect([setTimeout, fetch, queueMicrotask]).toEqual(before);
    expect((globalThis as any).__SOKUDO_SSR__).toBeFalsy();
  });

  test('a page that nobody can change gets no script', async () => {
    const files = { 'src/state.soku': '<script>export let user = { name: "a" }; export function rename() { user.name = "b"; }</script>' };
    const fx = await buildFixture({
      ...files,
      'src/ticks.soku': '<script>export let ticks = 0; setInterval(() => ticks++, 1000);</script>',
      'src/pages/index.soku': page("import { user } from '../state.soku';", '<b>{user.name}</b>'),
      'src/pages/live.soku': page("import { rename, user } from '../state.soku';", '<b onClick={rename}>{user.name}</b>'),
      'src/pages/ticks.soku': page("import { ticks } from '../ticks.soku';", '<b>{ticks}</b>'),
    });
    try {
      expect(fx.html()).not.toContain('<script type="module"');
      expect(fx.app()).toContain('a');
      for (const name of ['live', 'ticks']) expect(fx.html(name)).toContain('<script type="module"');
    } finally {
      fx.cleanup();
    }
  });
});

test('a page follows what a timer and a promise of the shared file change', async () => {
  const fx = await buildFixture({
    'src/state.soku': '<script>export let n = 1; export const user = { name: "a" }; setTimeout(() => { user.name = "b"; }, 5); Promise.resolve().then(() => { n = 2; });</script>',
    'src/pages/index.soku': "<script>import { n, user } from '../state.soku';</script><b>{n}{user.name}</b>",
  });
  try {
    const { errors } = await fx.hydrate();
    for (let i = 0; i < 200 && $('b')!.textContent !== '2b'; i++) await Bun.sleep(5);
    expect({ text: $('b')!.textContent, errors }).toEqual({ text: '2b', errors: [] });
  } finally {
    fx.cleanup();
  }
});

test('a field writes to it, also inside an object, and other components follow', async () => {
  const fx = await buildFixture({
    'src/state.soku': '<script>export let name = "a", form = { size: 1, isOn: false }; export const label = `${name}/${form.size}/${form.isOn}`;</script>',
    'src/Field.soku': "<script>import { name as text } from './state.soku';</script><input bind:value={text}>",
    'src/pages/index.soku': "<script>import Field from '../Field.soku'; import { label, form } from '../state.soku';</script><Field /><b>{label}</b><i onClick={() => { form.size++; form.isOn = true; }}>x</i>",
  });
  try {
    const { errors } = await fx.hydrate(), input = $('input') as HTMLInputElement;
    expect(input.value).toBe('a');
    input.value = 'abc';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await tick(); // bind: has a listener of its own. The page follows right after it.
    expect($('b')!.textContent).toBe('abc/1/false');
    $('i')!.click();
    expect({ text: $('b')!.textContent, errors }).toEqual({ text: 'abc/2/true', errors: [] });
  } finally {
    fx.cleanup();
  }
});

test('an import without names runs a file that shares state, and says when it does nothing', async () => {
  const messages: string[] = [], { warn } = console;
  console.warn = (message: string) => { messages.push(message); };
  try {
    const fx = await buildFixture({
      'src/state.soku': '<script>export let n = 1, saved = 0;</script>',
      'src/save.soku': "<script>import { n, saved } from './state.soku'; when(n, () => { saved = n; }); export {};</script>",
      'src/Lonely.soku': '<script>console.log("never");</script>',
      'src/pages/index.soku': "<script>import { n, saved } from '../state.soku'; import '../save.soku'; import '../Lonely.soku';</script><b onClick={() => n++}>{n}{saved}</b>",
    });
    try {
      await fx.hydrate();
      $('b')!.click();
      expect($('b')!.textContent).toBe('22');
      expect(messages.join()).toContain('this does not run the script of Lonely.soku, which is a component: that runs where it is used as a tag. To run it once for the page, write export {} in it');
      expect(messages.join()).not.toContain('save.soku');
    } finally {
      fx.cleanup();
    }
  } finally {
    console.warn = warn;
  }
});

test('reads of numbers and text are not checked for changes inside them', async () => {
  const state = '<script>export let n = 1, user = { name: "a" }; export const double = n * 2, name = user.name.trim(), LIMIT = 5, first = user.name; export const up = () => { n++; };</script>';
  const code = await inProject({ 'src/state.soku': state, 'src/A.soku': "<script>import { n, double, name, first, LIMIT, up } from './state.soku'; const more = double + LIMIT;</script><p onClick={up}>{n}{double}{name}{first}{more}</p>" }, (compile) => compile('src/A.soku'));
  // Another file can put an object in a `let`. What `user.name` holds is not known either.
  for (const read of ['n()', 'first()']) expect(code).toContain(`_$in(${read})`);
  for (const read of ['double()', 'LIMIT', 'more()']) expect(code).not.toContain(`_$in(${read}`);
  expect(code).not.toContain('_$touch(');
});

test('what a file shares is not a component', async () => {
  const code = await inProject({ 'src/state.soku': '<script>export let Page = null;</script>', 'src/A.soku': "<script>import { Page } from './state.soku';</script><p>{Page ? 1 : 0}</p><Page />" }, (compile) => compile('src/A.soku'));
  expect(code).not.toContain('_$component(');
});
