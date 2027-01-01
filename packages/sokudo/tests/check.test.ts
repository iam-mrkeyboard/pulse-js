/**
 * `sokudo check`. `fixtures/typed` is an app with every form of the syntax and no mistakes. Each mistake
 * is made in a copy of it, and must be reported where it is.
 */
import { afterAll, describe, expect, spyOn, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import manifest from '../package.json';
import { checkedFile } from '../src/check/component';
import { answer } from '../src/check/mapper';
import { HTMLParser } from '../src/bundler/compiler/html-parser';
import { parseTypeScript } from '../src/bundler/compiler/typescript';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { writeFiles } from './helpers/fixture';

const app = path.join(import.meta.dir, 'fixtures/typed'), sokudo = path.join(import.meta.dir, '..');
const tsrs = path.dirname(Bun.resolveSync('tsrs/package.json', import.meta.dir));
const folders: string[] = [];
afterAll(() => folders.forEach((folder) => fs.rmSync(folder, { recursive: true, force: true })));

const STRICTEST = {
  strict: true, noUnusedLocals: true, noUnusedParameters: true, noImplicitReturns: true, noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true,
  noPropertyAccessFromIndexSignature: true, allowUnreachableCode: false,
};

/** A project that has this package and tsrs installed. `mapper` is the program that reads components. */
function project(compilerOptions: object = {}, mapper = path.join(sokudo, 'src/check/mapper.ts')): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-check-')));
  folders.push(root);
  const { contentMapper } = manifest.typescript;
  writeFiles(root, {
    'node_modules/sokudo/package.json': JSON.stringify({ ...manifest, typescript: { contentMapper: { ...contentMapper, exec: [process.execPath, mapper] } } }),
    ...Object.fromEntries(['files', 'soku', 'pulse'].map((name) => [`node_modules/sokudo/${name}.d.ts`, fs.readFileSync(path.join(sokudo, `${name}.d.ts`), 'utf8')])),
    'node_modules/sokudo/dist/runtime/primitives/list.d.ts': 'export declare function List(props: object): Element;',
    'node_modules/sokudo/dist/runtime/primitives/show.d.ts': 'export declare function Show(props: object): Element;',
    'tsconfig.json': JSON.stringify({
      compilerOptions: { target: 'esnext', module: 'esnext', moduleResolution: 'bundler', noEmit: true, types: ['sokudo/files'], ...compilerOptions },
      include: ['src'],
      contentMappers: [{ package: 'sokudo' }],
    }),
  });
  fs.symlinkSync(tsrs, path.join(root, 'node_modules/tsrs'));
  return root;
}

interface Problem { file: string; line: number; column: number; message: string }
async function check(root: string): Promise<Problem[]> {
  const child = Bun.spawn([process.execPath, path.join(tsrs, 'bin/tsrs'), '-p', root, '--pretty', 'false', '--runExternalCode'], { cwd: root, stdout: 'pipe' });
  const out = await new Response(child.stdout).text();
  const problems = [...out.matchAll(/^(\S+?)\((\d+),(\d+)\): error \w+: (.*)$/gm)].map(([, file, line, column, message]) => ({ file: file!, line: +line!, column: +column!, message: message! }));
  // Anything else, such as a mapper that does not start, has no place.
  expect(out.split('\n').filter((line) => /^error/.test(line))).toEqual([]);
  return problems;
}

describe('an app without mistakes has no errors', () => {
  test('in the build', async () => {
    const compiler = new ComponentCompiler(createDefaultConfig());
    for (const file of new Bun.Glob('**/*.{soku,pulse}').scanSync(app)) expect(await compiler.compile(path.join(app, file), fs.readFileSync(path.join(app, file), 'utf8'))).toBeString();
  });

  test('in the strictest mode, and neither in the code that we add', async () => {
    const folder = project();
    writeFiles(folder, { 'mapper.ts': `import { answer, listen } from ${JSON.stringify(path.join(sokudo, 'src/check/mapper.ts'))};
await listen((method, params) => { const { diagnosticDirectives, ...rest } = (answer(method, params) ?? {}) as any; return rest; });` });
    const root = project(STRICTEST, path.join(folder, 'mapper.ts'));
    fs.cpSync(app, path.join(root, 'src'), { recursive: true });
    expect(await check(root)).toEqual([]);
  }, 30_000);

  test("without strict, with an alias in tsconfig.json, and with Bun's types", async () => {
    const root = project({ strict: false, paths: { '@/*': ['./src/*'] }, types: ['bun', 'sokudo/files', 'sokudo/soku', 'sokudo/pulse'], skipLibCheck: true });
    fs.mkdirSync(path.join(root, 'node_modules/@types'));
    fs.symlinkSync(path.dirname(Bun.resolveSync('@types/bun/package.json', import.meta.dir)), path.join(root, 'node_modules/@types/bun'));
    fs.cpSync(app, path.join(root, 'src'), { recursive: true });
    writeFiles(root, { 'src/alias.soku': `<script lang="ts">import Card from '@/components/Card.pulse'; import { user } from '@/state/state.soku'; user = { id: 1, name: 'a' };</script><Card label={user.name} />` });
    expect(await check(root)).toEqual([]);
  }, 30_000);
});

const I = 'pages/index.soku', A = 'pages/all.soku', S = 'pages/signals.soku', C = 'components/Card.pulse', T = 'components/Tag.pulse';
const X = 'state/session.soku', STATE = 'state/state.soku';
/** What is right, what is written instead, and what the error points at. */
const mistakes: [file: string, right: string, wrong: string, pointsAt: string, message?: string][] = [
  // The script.
  [I, 'homes.filter((home) => home.saved)', 'homes.filter((home) => home.savd)', 'savd'],
  [I, "mode === 'grid';", "mode === 'gird';", 'mode ==='],
  [I, 'picked.title : ', 'picked.titel : ', 'titel', "Did you mean 'title'?"],
  [I, 'search(text.trim(), signal)', 'search(text.trim(), text)', 'text);'],
  [I, 'count += now.id', 'count += now.title', 'count +='],
  [I, 'picked = home;', 'picked = home.id;', 'picked = home.id'],
  [I, 'saved = homes', 'saved: string = homes', 'saved: string'],
  [I, 'agreed = false', 'agreed = 0', 'agreed} />'],
  [I, 'search, type Home', 'serch, type Home', 'serch'],
  [A, 'when([text, age], ([t, n]) => { document.title = t.trim()', 'when([text, age], ([t, n]) => { document.title = n.trim()', 'trim() + n'],
  [A, "when(mode, (now) => { mode = now === 'list'", "when(mode, (now) => { mode = now === 'lst'", "now === 'lst'"],
  [A, "const title = picked ? picked.name : 'none'", 'const title = picked.name', 'picked.name', 'possibly'],
  [A, 'user = { id: 1, name: text };', 'user = { id: 1 };', 'user = { id: 1 }'],
  [A, "filter.text = '';", 'filter.text = 1;', 'filter.text = 1'],
  [A, 'const wrong: string = 1;', "const wrong: string = '1';", '// @ts-expect-error', 'Unused'],
  [A, "from '../components/Nothing.soku'", "from '../components/Nothin.soku'", "'../components/Nothin.soku'", 'Cannot find module'],
  [A, 'login, logout, three', 'login, logout, four', 'four', 'no exported member'],
  [A, 'logo.trim()', 'logo.trm()', 'trm'],
  [A, "from '../logo.png'", "from '../state/state.soku'", 'logo', 'no default export'],
  [A, 'let only!: Only;', 'let only: Only;', 'only.a', 'before being assigned'],
  [A, 'late.length', 'late.lenght', 'lenght', "type 'string'"],
  // Only state that a component file shares can be assigned to.
  [A, 'await Promise.resolve(); age = 1;', 'await Promise.resolve(); users = [];', 'users = []', 'import'],
  [A, 'await Promise.resolve(); age = 1;', 'await Promise.resolve(); Plain = null;', 'Plain = null', 'import'],
  [A, 'await Promise.resolve(); age = 1;', 'await Promise.resolve(); look = 1;', 'look = 1'],
  // Shared state, and a .ts file that uses components.
  [X, 'user.name :', 'user.nam :', 'nam :'],
  [X, 'age: 1 }', "age: '1' }", "age: '1'"],
  [STATE, 'user = next;', 'user = next.name;', 'user = next.name'],
  [STATE, "user?.name ?? 'nobody'", "user.name ?? 'nobody'", 'user.name', 'possibly'],
  ['types.ts', 'id: text.length', 'id: text', 'id: text'],
  ['main.ts', '{ label: "a" }', '{ lable: "a" }', 'lable'],
  ['main.ts', 'user?.name', 'user.name', 'user.name', 'possibly'],
  // Text and attributes.
  [I, '{title.length}', '{title.lenght}', 'lenght'],
  [I, 'visits}', 'visits.x}', 'x}'],
  [I, '{hello.length}', '{hello.lengt}', 'lengt'],
  [A, '(list as User[])[0]!.name', '(list as User[])[0].name', '(list as', 'possibly'],
  [A, '{text /* after */}', '{txt /* after */}', 'txt'],
  [A, "{['a', 'b'].map((x) => x.trim())}", "{['a', 'b'].map((x) => x.trm())}", 'trm'],
  [C, 'label.toUpperCase', 'label.toUperCase', 'toUperCase'],
  [C, 'size * 2', 'label * 2', 'label * 2'],
  [C, 'wide.toFixed', 'wide.toFixd', 'toFixd'],
  [A, 'title="{title}" onclick', 'title="{titel}" onclick', '<p title', "Did you mean 'title'?"],
  // Conditions.
  [I, 'homes.length === 0', 'homes.size === 0', 'size'],
  [I, '{user.name} {user.age', '{user.nme} {user.age', 'nme'],
  [I, '<p else>nobody', '<p else>{user.name}', 'user.name}</p>\n<button', 'possibly'],
  [I, 'picked.saved = false', 'picked.saved = 1', 'picked.saved = 1'],
  [A, '<p else>{error ?? \'\'} {String(user)}', '<p else>{user.name}', 'user.name}</p>\n  <p if={picked //', 'possibly'],
  [A, 'onClick={() => login(user)}', 'onClick={() => login(picked)}', 'picked)}'],
  [A, 'found.user.name = mode', 'found.user.id = mode', 'found.user.id = mode'],
  [A, '<p if={one.address} onClick', '<p onClick', 'one.address.city} <i', 'possibly'],
  [A, '(): string => text', '(): string => age', 'age}>x', "not assignable to type 'string'"],
  [A, 'fallback={`${title}!`}', 'fallback={`${titel}!`}', 'titel'],
  // Lists.
  [I, 'key={home.id}', 'key={home.key}', 'key}'],
  [I, '{home.owner?.name', '{home.owner.name', 'home.owner.name', 'possibly'],
  [A, '<List each={big} as="picked">', '<List each={age} as="picked">', 'age}'],
  [A, 'as="one" key="id"', 'as="one" key=" ide "', 'ide "'],
  [A, '{one.address.city} <i', '{one.address.town} <i', 'town'],
  [A, 'one.address.city = first', 'one.address.city = index', 'one.address.city = index'],
  [A, 'store.items.set(pair[0], pair[1])', 'store.items.set(pair[1], pair[1])', 'pair[1], pair'],
  // Events.
  [I, 'event.target.value.length', 'event.target.valu.length', 'valu.'],
  [I, "e.key === 'Enter'", 'e.kye === 1', 'kye'],
  [I, 'e.currentTarget.value;', 'e.currentTarget.checked;', 'query = e'],
  [I, 'enter(user.name)', 'enter(user.age)', 'user.age)'],
  [I, 'save(home)}', 'save(home.id)}', 'home.id)'],
  [I, "'list' : 'grid'}", "'lst' : 'grid'}", 'mode = mode'],
  [I, 'onClick={count++}', 'onClick={coun++}', 'coun++', "Did you mean 'count'?"],
  [A, 'event.detail.text; }', 'event.detial.text; }', 'detial'],
  [A, 'e.currentTarget.duration', 'e.currentTarget.durations', 'durations'],
  [A, 'e.currentTarget.getBBox()', 'e.currentTarget.getBox()', 'getBox'],
  [A, 'onClick={click}', 'onClick={pick}', 'pick}>x'],
  [A, 'onClick={(click)}', 'onClick={(pick)}', 'pick)}>y'],
  [A, 'pick(row)', 'pick(row.id)', 'row.id'],
  [A, 'onClick={handlers.click}', 'onClick={handlers.clik}', 'clik'],
  [A, 'event.target.value} />', 'event.target.valeu} />', 'valeu'],
  [A, '() => { text = this.value; }', '() => { text = this.valeu; }', 'valeu'],
  [A, "login({ id: 1, name: 'a' });}", 'login({ id: 1 });}', '{ id: 1 }'],
  [A, 'onClick={(picked) => picked.type}', 'onClick={(picked) => picked.name}', 'name}>t'],
  // In a function of its own, `this` is not the element.
  [A, 'function (event) { return event.button; }', 'function (event) { this.blur(); return event.button; }', 'blur'],
  [A, 'function click(e: MouseEvent)', 'function click(this: HTMLElement, e: MouseEvent)', 'click}>x'],
  // Form fields.
  [I, 'bind:value={query}', 'bind:value={count}', 'count} onInput'],
  [A, 'type="number" bind:value={age}', 'type="number" bind:value={text}', 'text} onChange'],
  [A, 'bind:checked={agreed}', 'bind:checked={age}', 'age} checked'],
  [A, '<textarea bind:value={text}>', '<textarea bind:value={mode}>', 'mode}></textarea>'],
  // Components.
  [I, 'label={home.title}', 'label={home.id}', 'label='],
  [I, 'size={home.id}', 'sise={home.id}', 'sise', "'sise' does not exist"],
  [I, 'count = id}', 'count = id.x}', 'x}'],
  [I, '<Tag text="hello" />', '<Tag />', 'Tag />'],
  [I, '<Tag text="hello" />', '<Tag text />', 'text />'],
  [C, 'onPick?.(size)', 'onPick(size)', 'onPick(size)'],
  [T, 'text.trim', 'text.trm', 'trm'],
  [T, '{text.trim()}', '{txt}', 'txt', "Did you mean 'text'?"],
  [A, 'kind="a">inside', 'kind="c">inside', 'kind="c"'],
  [A, '<Imported label={title}>', '<Imported>', 'Imported>'],
  [A, '<Inline label="b" size={age} />', '<Inline label="b" size="3" />', 'size="3"'],
  [A, '<Inline label="b" size={age} />', '<Inline label="b" big />', 'big />'],
  [A, '<Quiet>', '<Quiet a="1">', 'a="1"'],
  [A, '<Framed>text</Framed>', '<Framed> </Framed>', 'Framed> <'],
  [A, "size: Size = 's'", "size: string = 's'", 'size={size}'],
  [A, '<WithType size={size}', '<WithType size="xl"', 'size="xl"'],
  [A, 'aria-label="x" render', 'aria-label={3} render', 'aria-label={3}'],
  [A, 't + picked.name}', 't + picked.nam}', 'nam}'],
  [A, '<Generic items={list}', '<Generic items={age}', 'items={age}'],
  [A, '<Generic items={list} show={(one) => one.name}', '<Generic items={list} show={(one) => one.nme}', 'nme'],
  [A, 'show={(one) => one.name} />', 'show={(one) => one.id} />', 'one.id'],
  [A, 'onPick={(id, event) => { age = id;', 'onPick={(id, event) => { text = id;', 'text = id'],
  [A, '<More label="a" if={picked}', '<Mor label="a" if={picked}', 'Mor label', "Did you mean 'More'?"],
  ['components/Imported.soku', '{label.length}', '{lable.length}', 'lable'],
  ['components/Imported.soku', 'class={kind}', 'class={kind.length}', 'kind.length', 'possibly'],
  ['components/Imported.soku', 'class={kind}', 'class={knd} title={knd}', 'knd} title'],
  ['components/Loose.soku', 'title={title}', 'title={title} onClick={titel = 1}', 'titel = 1', 'Cannot find name'],
  ['pages/kit.soku', 'rows={3}', 'rows="3"', 'rows="3"'],
  ['components/Small.soku', 'Size().small', 'Size().smal', 'smal}'],
  ['components/Inline.soku', 'size * 2', 'label * 2', 'label * 2'],
  ['components/More.soku', 'onPick?.(1, event)', 'onPick(1, event)', 'onPick(1'],
  ['components/WithType.soku', '{render(one)}', '{render(1)}', '1)}'],
  ['components/Generic.soku', '{show(one)}', '{show()}', 'show()'],
  // A component with createSignal. The template reads these without a call too.
  [S, '{double + 1}', '{double.length}', 'length'],
  [S, '{double() + 1}', '{double().length}', 'length'],
  [S, '...user, name: user.name + count', '...user, name: count', 'name: count'],
  [S, 'setCount(count + 1)', 'setCount(count + text)', 'count + text'],
  [S, 'setCount(count + 1);', 'count = 1;', 'count = 1', 'constant'],
  [S, '{user.name}</b>', '{user.nme}</b>', 'nme'],
  [S, '<b if={user}', '<b', 'user.name + count', 'possibly'],
];

describe('a mistake is reported where it is', () => {
  let result: Promise<{ root: string; problems: Problem[] }> | undefined;
  // One run for all. Each has a folder with the changed file, and takes the others from the app in `src/app`.
  const checked = () => (result ??= (async () => {
    const root = project({ strict: true, noUncheckedIndexedAccess: true, rootDirs: ['src/app', ...mistakes.map((_, i) => `src/${i}`)] });
    fs.cpSync(app, path.join(root, 'src/app'), { recursive: true });
    mistakes.forEach(([file, right, wrong], i) => {
      const text = fs.readFileSync(path.join(app, file), 'utf8');
      if (text.split(right).length !== 2) throw new Error(`${right} is not once in ${file}`);
      writeFiles(root, { [`src/${i}/${file}`]: text.replace(right, () => wrong) });
    });
    const problems = await check(root);
    expect(problems.filter(({ file }) => file.startsWith('src/app/'))).toEqual([]);
    return { root, problems };
  })());

  test.each(mistakes.map((mistake, i) => [mistake[0], mistake[2], i] as const))('%s: %s', async (file, _, i) => {
    const [, , , pointsAt, message = ''] = mistakes[i]!, { root, problems } = await checked(), name = `src/${i}/${file}`;
    const lines = fs.readFileSync(path.join(root, name), 'utf8').split('\n');
    const found = problems.filter((problem) => problem.file === name).map(({ line, column, message: text }) => ({ text, at: lines.slice(line - 1).join('\n').slice(column - 1) }));
    expect(found.map(({ at, text }) => at.startsWith(pointsAt) && text.includes(message))).toContain(true);
    // A wrong import is wrong at each use. Apart from that, one mistake is one error, or two where it leaves something unused.
    expect(found.length).toBeLessThanOrEqual(3);
  }, 60_000);

  test('once, also when our code repeats it', async () => {
    const root = project({ strict: true });
    writeFiles(root, {
      'src/a.soku': '<script lang="ts">\nlet a: { b: number } | null = null;\n</script>\n<p if={a.b}><b onClick={() => { a = null; }}>x</b></p><p else onClick={() => a}>{a}</p>',
      'src/b.soku': '<script lang="ts">\nconst { a }: Missing = props;\n</script>\n<b>{a}</b>',
      'src/c.soku': '\n\n  <D a="1" />\n  <List each={[{ id: 1 }]} key="ide">x</List>\n<script lang="ts">\nimport D from "./d.soku";\n</script>',
      'src/d.soku': '<script lang="ts">\ninterface Props { a: number }\n</script>\n<b>{a}</b>',
      // Code before the first tag and a <script> are one script.
      'src/e.soku': 'let b = 1;\n<script lang="ts">let c: string = b;</script><p>{c}</p>',
    });
    expect((await check(root)).map(({ file, line, column }) => [file, line, column])).toEqual([['src/a.soku', 4, 8], ['src/b.soku', 2, 14], ['src/c.soku', 3, 6], ['src/c.soku', 4, 33], ['src/e.soku', 2, 23]]);
  }, 30_000);

  test('a component without lang="ts" is not checked', async () => {
    const root = project();
    writeFiles(root, { 'src/a.soku': `<script>import { b } from './b.soku'; let a = 1; a = 'text'; b = 2;</script><p title={a.nothing.here}>{b.nothing.here}</p>`, 'src/b.soku': '<script>export let b = 1; export function more() {} export class Box {} const x = 1; export { x as y, more as again };</script>',
      'src/c.ts': `import A from './a.soku';\nimport { b, more, Box, y, again } from './b.soku';\nA({ any: 1 }); b.x; more(1).x; new Box(1).x; y.x; again(1);`,
      // It has no names to share, so it is a component.
      'src/d.soku': '<script>export const x = 1;</script><p>{x}</p>', 'src/e.ts': `import D from './d.soku';\nD({});`, 'src/f.ts': `import { no } from './b.soku';\nno;` });
    expect((await check(root)).map(({ file, message }) => [file, message])).toEqual([['src/f.ts', `Module '"./b.soku"' has no exported member 'no'.`]]);
  }, 30_000);
});

describe('a file that cannot be read', () => {
  const problem = (source: string) => {
    const { problem: found } = checkedFile(source);
    return found && [source.slice(found.at, found.at + 8), found.message];
  };
  test('the error has its place', () => {
    expect(problem('<script lang="ts">\nlet a: = 1;\n</script>')).toEqual(['= 1;\n</s', 'the script is not valid TypeScript: Unexpected token']);
    expect(problem('<script lang="ts">enum A { B }</script>')![1]).toContain('an enum is more than a type');
    expect(problem('<script lang="ts">let a = 1;</script>\n<p>{a as}</p>')).toEqual(['}</p>', 'cannot compile template expression {a as}: Unexpected token']);
    expect(problem('<script lang="ts">let a = 1;</script>\n<p>{a +}</p>')![1]).toContain('cannot compile template expression {a +}');
    expect(problem('<script lang="ts">let a = 1;</script>\n<p title="{a +}">x</p>')![0]).toBe('<p title');
    expect(problem('<script lang="ts">let a = 1;</script>\n<b><p else>x</p></b>')![0]).toBe('<p else>');
    expect(problem('<script lang="ts">let a = 1;</script>\n<b>')![0]).toBe('<b>');
  });
  test('each beginning of a file has an answer, because an editor asks while one is written', () => {
    for (const file of ['pages/index.soku', 'pages/kit.soku', 'components/Imported.soku', 'state/session.soku']) {
      const text = fs.readFileSync(path.join(app, file), 'utf8');
      for (let end = 0; end < text.length; end++) {
        const { diagnostics: [found], text: code } = answer('transform', { content: text.slice(0, end) }) as any;
        expect(code).toBeString();
        if (!found) continue;
        expect(found.start).toBeGreaterThanOrEqual(0);
        expect(found.start + found.length).toBeLessThanOrEqual(end);
      }
    }
  }, 30_000);
  test('a mistake of our own is an error in that file, and does not stop the others', () => {
    const walk = spyOn(HTMLParser.prototype, 'parse').mockImplementation(() => { throw new TypeError('x is undefined'); });
    try {
      expect(checkedFile('<script lang="ts">let a = 1;</script><p>{a}</p>').problem).toEqual({ message: 'sokudo check cannot read this file: x is undefined', at: 0 });
    } finally {
      walk.mockRestore();
    }
  });
  test('without lang="ts", the build says it', () => {
    expect(problem('<script>let a: = 1;</script><b>')).toBeUndefined();
  });
});

test('the parser gives the place of each attribute', () => {
  const text = '\n  <a b = " c" d f={g} h=i>', [a] = new HTMLParser().parse(`${text}</a>`).children!;
  expect([...a!.places!].map(([name, [at, value]]) => [name, text.slice(at, at + 1), text.slice(value).replace(/[">].*/, '')])).toEqual([['b', 'b', ' c'], ['d', 'd', 'd f={g} h=i'], ['f', 'f', '{g} h=i'], ['h', 'h', 'i']]);
});

test('a comment stays with what it is about', () => {
  const { code } = checkedFile('<script lang="ts">let a: string | null = null;\n/** About b. */\nconst b = a;</script>');
  expect(code).toContain('/** About b. */\nconst b = a;');
});

test('each copied part is the same text in the file, in order', () => {
  const files = [...new Bun.Glob('**/*.{soku,pulse}').scanSync(path.join(sokudo, '../..'))].filter((file) => !/node_modules|dist\//.test(file)).map((file) => fs.readFileSync(path.join(sokudo, '../..', file), 'utf8'));
  expect(files.length).toBeGreaterThan(50);
  // Values in quotes, the script in the middle of a file, and names that are not written where they are used.
  files.push('<List each="{list}" as="{one}" key="{one.id}"><b title="{one.a &amp;&amp; 1}" onclick="{() => one.b}">{one.b}</b></List><script>let list = [], text = "";</script><input bind:value="text"><p>{text}</p>\n',
    '<Card a-b=1 a b="&lt;" /><Card\tlabel = "x"/>{label}<script>import Card from "./Card.soku";</script>\n',
    'import { a } from "./a.js";\nlet b = 1;\n<script>let c = a + b;</script><p>{c}</p>\n', '<script>export default function () {}</script><b>x</b>\n');
  for (const text of files) {
    const source = text.replace('<script>', '<script lang="ts">').replaceAll('\n', text.length % 2 ? '\r\n' : '\n'), { code, segments, problem } = checkedFile(source);
    expect(problem).toBeUndefined();
    parseTypeScript(code);
    let last = 0;
    for (const [start, length, from, fromLength, kind] of segments) {
      expect(start).toBeGreaterThanOrEqual(last);
      expect(length).toBeGreaterThan(0);
      last = start + length;
      expect(from + fromLength).toBeLessThanOrEqual(source.length);
      if (kind === 0) expect(code.slice(start, last)).toBe(source.slice(from, from + fromLength));
    }
    expect(last).toBeLessThanOrEqual(code.length);
  }
});

test('messages can arrive in any pieces', async () => {
  const mapper = Bun.spawn([process.execPath, path.join(sokudo, 'src/check/mapper.ts')], { stdin: 'pipe', stdout: 'pipe' });
  const message = (id: number, method: string, params: object) => { const text = JSON.stringify({ jsonrpc: '2.0', id, method, params }); return `Content-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`; };
  const answers: any[] = [];
  let rest = Buffer.alloc(0);
  /** Reads answers until there are `count`. */
  const reader = mapper.stdout.getReader(), read = async (count: number) => {
    while (answers.length < count) {
      const start = rest.indexOf('\r\n\r\n') + 4, length = Number(/^Content-Length: (\d+)\r/.exec(rest.toString())?.[1]);
      if (start > 3 && rest.length >= start + length) {
        answers.push(JSON.parse(rest.toString('utf8', start, start + length)));
        rest = rest.subarray(start + length);
        continue;
      }
      const { value, done } = await reader.read();
      if (done) throw new Error(`it stopped after ${answers.length} answers`);
      rest = Buffer.concat([rest, value]);
    }
  };
  // It has started when it answers.
  mapper.stdin.write(message(1, 'initialize', {}));
  await mapper.stdin.flush();
  await read(1);
  const bytes = Buffer.from(message(2, 'openProject', {}) + message(3, 'transform', { content: '<script lang="ts">let é = "日本";</script>' }) + message(4, 'transform', {}) + message(5, 'closeProject', {}));
  for (let at = 0; at < bytes.length; at += 97) {
    mapper.stdin.write(bytes.subarray(at, at + 97));
    await mapper.stdin.flush();
    await Bun.sleep(5);
  }
  await read(5);
  mapper.stdin.end();
  expect(await mapper.exited).toBe(0);
  expect(answers.map(({ id }) => id)).toEqual([1, 2, 3, 4, 5]);
  expect(answers[0].result).toEqual({ positionEncoding: 'utf-16', diagnosticSource: 'sokudo' });
  expect(answers[2].result.text).toContain('let é = "日本";');
  // One file that fails does not stop the others.
  expect(answers[3].error.message).toBeString();
  expect(answers[4].result).toBeNull();
}, 30_000);

describe('sokudo check', () => {
  const run = async (root: string, env = {}) => {
    const child = Bun.spawn([process.execPath, path.join(sokudo, 'src/cli/index.ts'), 'check'], { cwd: root, stdout: 'pipe', stderr: 'pipe', env: { ...process.env, NO_COLOR: '1', ...env } });
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    return { out: out.replace(/\(\d+(\.\d+)? m?s\)/, '(time)'), err: err.trim(), code };
  };
  const typed = '<script lang="ts">let a = 1;</script><b>{a.toFixed()}</b>';

  test('says what it checked', async () => {
    const root = project();
    writeFiles(root, { 'sokudo.config.ts': 'export default {};', 'src/a.soku': typed, 'src/b.pulse': typed, 'src/c.soku': '<b>c</b>' });
    const right = await run(root);
    expect(right).toMatchObject({ code: 0, err: '' });
    expect(right.out).toContain('✓ No type errors in 2 components (time)\n    1 component has no <script lang="ts">, and is not checked');
    fs.rmSync(path.join(root, 'src/c.soku'));
    expect((await run(root)).out).not.toContain('not checked');
    writeFiles(root, { 'src/a.soku': typed.replace('toFixed', 'toFixd') });
    const wrong = await run(root);
    expect(wrong).toMatchObject({ code: 1, err: '' });
    expect(wrong.out).toContain("src/a.soku(1,44): error TS2551: Property 'toFixd' does not exist on type 'number'. Did you mean 'toFixed'?");
    expect(wrong.out).toContain('✗ There are errors (time)');
  }, 30_000);

  test('says what is missing', async () => {
    const root = project(), settings = path.join(root, 'tsconfig.json');
    writeFiles(root, { 'sokudo.config.ts': 'export default {};', 'src/a.soku': typed });
    const none = { out: '', code: 1, err: 'TypeScript finds no components. Add "contentMappers": [{ "package": "sokudo" }] to tsconfig.json, next to "compilerOptions", and check that "include" has their folder.' };
    fs.writeFileSync(settings, '{ "include": ["src"] }');
    expect(await run(root)).toEqual(none);
    writeFiles(root, { 'src/main.ts': 'export {};' });
    expect(await run(root)).toEqual(none);
    // Another problem in the settings has its own message.
    fs.writeFileSync(settings, '{ "extends": "./no.json", "include": ["src"] }');
    const broken = await run(root);
    expect(broken.code).toBe(1);
    expect(broken.out).toContain('no.json');
    fs.rmSync(settings);
    expect((await run(root)).err).toBe('sokudo check needs a tsconfig.json, with "contentMappers": [{ "package": "sokudo" }]');
    fs.unlinkSync(path.join(root, 'node_modules/tsrs'));
    expect((await run(root)).err).toBe('sokudo check needs tsrs, the TypeScript checker in Rust. Add it with: bun add -d tsrs');
  }, 30_000);

  test('finds tsrs in a folder above it, and the Bun that runs it', async () => {
    const root = project(), name = path.basename(process.execPath), file = path.join(root, 'node_modules/sokudo/package.json');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(JSON.stringify(process.execPath), JSON.stringify(name)));
    writeFiles(root, { 'packages/app/sokudo.config.ts': 'export default {};', 'packages/app/src/a.soku': typed, 'packages/app/tsconfig.json': '{ "extends": "../../tsconfig.json", "include": ["src"] }' });
    expect(await run(path.join(root, 'packages/app'), { PATH: root })).toMatchObject({ code: 0, err: '' });
  }, 30_000);

  test('the package names the program that is built', () => {
    const { exec, extensions } = manifest.typescript.contentMapper;
    expect(extensions).toEqual(['.soku', '.pulse']);
    const source = exec[1]!.replace(/^dist/, './src').replace(/js$/, 'ts');
    expect(manifest.scripts['build:lib']).toContain(` ${source} `);
    expect(fs.existsSync(path.join(sokudo, source))).toBe(true);
  });
});
