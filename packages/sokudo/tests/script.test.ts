/** Component scripts and the names templates use, in pages that were built, rendered on the server and hydrated. */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { ComponentCompiler } from '../src/server/component-compiler';
import { createDefaultConfig } from '../src/bundler/types';
import { createSignal } from '../src/runtime/core';
import { buildFixture, $, tick, type Fixture } from './helpers/fixture';

let fx: Fixture;
const g = globalThis as any;
const text = (selector: string) => $(selector)!.textContent;
const texts = (selector: string) => [...document.querySelectorAll(selector)].map((el) => el.textContent);
const click = (selector: string) => $(selector)!.click();

const pages: Record<string, string> = {
  // #51, #80
  statements: `<script>
  import '../lib/side.js';
  import defaults, { shout as loud } from '../lib/util.js';
  import * as util from '../lib/util.js';
  const log = (globalThis.__log = []);
  const [n, setN] = createSignal(1);
  log.push('first');
  createEffect(() => { log.push('effect ' + n()); });
  if (n() === 1) { var fromIf = 'if'; log.push('if'); }
  for (const x of ['a', 'b']) log.push(x);
  const { a, list: [, second], ...rest } = { a: 'A', list: [1, 2], c: 3 };
  class Point { x = n; static of() { return new Point(); } }
  const [items, setItems] = createSignal([]);
  globalThis.__later.then(setItems);
  log.push('last');
</script>
<p id="names">{loud('hi')} {util.shout('yo')} {defaults.name} {fromIf} {a}{second}{rest.c} {Point.of().x}</p>
<ul><List each={items} as="item"><li>{item}</li></List></ul>
<button onClick={() => setN(n + 1)}>{n}</button>`,
  // #52, #37
  expressions: `<script>
  import data from '../lib/data.json';
  const [n, setN] = createSignal(1);
  const helper = () => 'H';
  function plural(count, word) { return count + ' ' + word + (count === 1 ? '' : 's'); }
  const label = 'const';
</script>
<p id="calls">{helper()}|{plural(n, 'item')}|{label}|{data.title}</p>
<p id="constants">{1 + 1}|{'hi'}|{false}|{null}|{undefined}|{[1, 2]}|{\`t\`}|{true ? 'yes' : 'no'}|{'<b> & "q"'}|{0}</p>
<p id="spaces">a{' '}<b>b</b>{'\\u00a0'}c</p>
<p id="globals">{Math.max(1, 2)} {JSON.stringify([1])} {typeof missing}</p>
<p id="comment">x{/* a } brace */}y</p>
<p id="braces">{"}"}{'{'}{\`\${'}'}\`}{/}/.source}</p>
<p id="runtime">{untrack(n)}</p>
<button onClick={() => setN(n + 1)}>+</button>`,
  // #16, #17, #107
  names: `<script>
  const [settings, setSettings] = createSignal({ theme: 'dark' });
  const [count, setCount] = createSignal(2);
  const [e, setE] = createSignal('signal e');
  const [item, setItem] = createSignal('outer');
  const isCount = createSelector(count);
  const double = createMemo(() => count * 2);
  const quadruple = createMemo(() => double + double());
  const show = (o) => JSON.stringify(o);
  const shorthand = () => show({ count, double });
  const shadow = (count) => { try { throw 'thrown' } catch (double) { return count + double; } };
  const value = (get) => get();
</script>
<p id="set">{settings.theme}</p>
<p id="shorthand">{show({ count })} {shorthand()}</p>
<p id="params">{[1, 2].map(count => count * 2).join()} {[{ count: 7 }].map(({ count }) => count).join()} {shadow(1)}</p>
<p id="modern">{count + 1_000} {settings?.theme ?? 'none'}</p>
<p id="selector">{isCount(2) ? 'two' : 'other'}</p>
<p id="memo">{double} {quadruple}</p>
<p id="accessor">{value(() => count)}</p>
<List each={['row']} as="item"><i id="row">{item}</i></List><b id="outer">{item}</b>
<button id="up" onClick={() => { const item = 1; setCount(count + item); setSettings({ theme: 'light' }); }}>+</button>
<button id="e" onClick={() => setItem(e)}>{e}</button>`,
  // #69
  props: `<script>
  import Save from '../components/Save.pulse';
  import Declared from '../components/Declared.pulse';
  import Card from '../components/Card.pulse';
  import Plain from '../components/Plain.pulse';
  const [name, setName] = createSignal('Save');
  const [kind, setKind] = createSignal(undefined);
  const [picked, setPicked] = createSignal('');
</script>
<Save label={name} variant={kind} user={{ name: name }} data-id="7" onPick={(id) => setPicked(id)} />
<Declared label={name} />
<Card title={name}><em>{name} inside</em></Card>
<Plain title={name} onPick={() => setPicked('plain')} />
<p id="picked">{picked}</p>
<button id="change" onClick={() => { setName('Send'); setKind('ghost'); }}>change</button>`,
};

beforeAll(async () => {
  g.__later = new Promise((resolve) => { g.__arrive = () => resolve(['one', 'two']); });
  fx = await buildFixture({
    ...Object.fromEntries(Object.entries(pages).map(([name, code]) => [`src/pages/${name}.pulse`, code])),
    'src/lib/side.js': `(globalThis.__side ||= []).push('side');`,
    'src/lib/util.js': `export const shout = (s) => s.toUpperCase();\nexport default { name: 'default' };`,
    'src/lib/data.json': `{ "title": "json" }`,
    'src/components/Save.pulse': `<script>
  const { label, variant = 'primary', tags = [], title = label + '!', user: { name: first }, onPick, ...rest } = props;
  const [n, setN] = createSignal(0);
  let same = 0, last;
  createEffect(() => { same += last === tags ? 1 : 0; last = tags; variant; globalThis.__sameTags = same; });
</script>
<button id="save" class={\`btn \${variant}\`} title={title} data-id={rest['data-id']} onClick={() => { setN(n + 1); onPick('id ' + n); }}>{label} {first} {n} {tags.length}</button>`,
    'src/components/Declared.pulse': `const props = { label: { type: String, required: true }, size: { type: Number, default: 3 } };
<b id="declared">{label} {size}</b>`,
    'src/components/Card.pulse': `<script>const { title, children } = props;</script><section id="card"><h2>{title}</h2>{children}</section>`,
    'src/components/Plain.pulse': `<a id="plain" class={title.toLowerCase()} onClick={() => onPick(1)}>{title + '?'}</a>`,
  });
});
afterAll(() => {
  document.body.innerHTML = '';
  fx?.cleanup();
});

test('every statement runs, in the order of the file (#51, #80)', async () => {
  document.body.innerHTML = fx.app('statements');
  expect(text('#names')).toBe('HI YO default if A23 1');
  g.__side = [];
  const { errors, replaceWith } = await fx.hydrate('statements');
  expect({ errors, replaceWith }).toEqual({ errors: [], replaceWith: 0 });
  expect(g.__log).toEqual(['first', 'effect 1', 'if', 'a', 'b', 'last']);
  expect(g.__side).toEqual(['side']);
  click('button');
  expect(g.__log.at(-1)).toBe('effect 2');
  expect(texts('li')).toEqual([]);
  g.__arrive();
  await tick();
  expect(texts('li')).toEqual(['one', 'two']);
});

test('a template can use everything the script declares, and any expression (#52, #37)', async () => {
  const check = (n: number) => {
    expect(text('#calls')).toBe(`H|${n} item${n === 1 ? '' : 's'}|const|json`);
    expect(text('#constants')).toBe('2|hi||||1,2|t|yes|<b> & "q"|0');
    expect(text('#spaces')).toBe('a b\u00a0c');
    expect(text('#globals')).toBe('2 [1] undefined');
    expect(text('#comment')).toBe('xy');
    expect(text('#braces')).toBe('}{}}');
    expect(text('#runtime')).toBe('1');
  };
  document.body.innerHTML = fx.app('expressions');
  check(1);
  expect(await fx.hydrate('expressions')).toEqual({ errors: [], replaceWith: 0 });
  check(1);
  click('button');
  check(2);
});

test('constants are part of the markup and cost no code (#37)', async () => {
  const code = await new ComponentCompiler(createDefaultConfig({})).compile('A.pulse', `<p>a {1 + 1}{' b'} &amp; {'<'}</p>`);
  expect(code).toContain('<p>a 2 b &amp; &lt;</p>');
  expect(code).not.toContain('_$effect');
});

test('names mean what they mean in JavaScript (#16, #17, #107)', async () => {
  const check = (count: number, theme: string) => {
    expect(text('#set')).toBe(theme);
    expect(text('#shorthand')).toBe(`{"count":${count}} {"count":${count},"double":${count * 2}}`);
    expect(text('#params')).toBe('2,4 7 1thrown');
    expect(text('#modern')).toBe(`${count + 1000} ${theme}`);
    expect(text('#selector')).toBe(count === 2 ? 'two' : 'other');
    expect(text('#memo')).toBe(`${count * 2} ${count * 4}`);
    expect(text('#accessor')).toBe(String(count));
    expect(text('#row')).toBe('row');
  };
  document.body.innerHTML = fx.app('names');
  check(2, 'dark');
  expect(await fx.hydrate('names')).toEqual({ errors: [], replaceWith: 0 });
  check(2, 'dark');
  click('#up');
  check(3, 'light');
  expect(text('#outer')).toBe('outer');
  click('#e');
  expect(text('#outer')).toBe('signal e');
});

test('destructured props stay live, with defaults (#69)', async () => {
  const save = () => { const el = $('#save')!; return [el.className, el.title, el.dataset.id, el.textContent]; };
  document.body.innerHTML = fx.app('props');
  expect(save()).toEqual([expect.stringMatching(/^btn primary/), 'Save!', '7', 'Save Save 0 0']);
  expect(await fx.hydrate('props')).toEqual({ errors: [], replaceWith: 0 });
  expect([text('#declared'), text('#card'), text('#plain'), $('#plain')!.className]).toEqual(['Save 3', 'SaveSave inside', 'Save?', expect.stringMatching(/^save/)]);
  click('#change');
  expect(save()).toEqual([expect.stringMatching(/^btn ghost/), 'Send!', '7', 'Send Send 0 0']);
  expect(g.__sameTags).toBe(1); // A default array is made once.
  expect([text('#declared'), text('#card'), text('#plain'), $('#plain')!.className]).toEqual(['Send 3', 'SendSend inside', 'Send?', expect.stringMatching(/^send/)]);
  click('#save');
  expect([text('#save'), text('#picked')]).toEqual(['Send Send 1 0', 'id 1']);
  click('#plain');
  expect(text('#picked')).toBe('plain');
});

describe('errors say what is wrong and where', () => {
  const compile = (code: string, file = 'src/components/A.pulse') => new ComponentCompiler(createDefaultConfig({})).compile(file, code);
  const cases: [name: string, code: string, message: string, place: string][] = [
    ['a { that is never closed (#47)', '<div>\n  <p>{"a\\"b"</p>\n</div>', 'this { is never closed: {"a\\"b"</p>', '2:6'],
    ['one with more markup after it', '<p>{count</p>\n<b>{1}</b>', 'this { is never closed: {count</p>', '1:4'],
    ['one in an attribute', '<p title={a</p>', 'this { is never closed: {a</p>', '1:10'],
    ['text that is not JavaScript', "<p>a {it's} b</p>", "cannot compile template expression {it's}: Unterminated string constant", '1:6'],
    ['empty braces', '<p>use {} here</p>', "{} has no expression in it. For the characters themselves, write {'{}'}", '1:8'],
    ['half an expression', '<script>\nconst a = 1;\n</script>\n\n<p>\n  {a +}\n</p>', 'cannot compile template expression {a +}: Unexpected token', '6:7'],
    ['a script with a syntax error', '<p>x</p>\n<script>\n  const a = ;\n</script>', 'the script is not valid JavaScript: Unexpected token', '3:13'],
    ['setup code without a script tag', '// header\nconst a = 1;\nexport default a;\n\n<p>{a}</p>', "a component's script cannot export", '3:1'],
    ['a name nothing declares', '<script>const a = 1;</script>\n<p>{a}{b.c}</p>', '{b.c} uses b, which the script does not declare. For a prop, write props.b, and for a global, window.b.', '2:8'],
    ['assigning to a signal', '<script>\n  const [n, setN] = createSignal(1);\n  const up = () => { n = 2; };\n</script><p>{n}</p>', 'n is a signal. Change it with setN(…)', '3:22'],
    ['the same in a handler', '<script>const [n, setN] = createSignal(1);</script>\n<p onClick={() => n++}>{n}</p>', 'n is a signal. Change it with setN(…)', '2:19'],
    ['the same in a quoted handler', '<script>const [n, setN] = createSignal(1);</script>\n<i></i>\n<p onclick="n = 2">{n}</p>', 'n is a signal. Change it with setN(…)', '3:1'],
    ['assigning to a prop', '<script>\nconst { a } = props;\nfunction f() { a = 1; }</script><p>{a}</p>', 'a is a prop, so it cannot be assigned', '3:16'],
    ['await at the top', '<script>\nconst a = await fetch("/a");</script><p>{a}</p>', 'await works only in an async function here', '2:11'],
    ['a function from another framework', '<script>\nonMount(() => {});</script><p>x</p>', 'onMount does not exist', '2:1'],
    ['a function that is not called', '<script>const f = () => 1;</script><p>{f}</p>', 'f is a function. To show its result, write {f()}', '1:40'],
    ['an element that is never closed', '<div>\n  <b>x\n</div>', '<b> is never closed, and </div> comes after it', '2:3'],
    ['one at the end', '<div>\n  <section>x</section>', '<div> is never closed', '1:1'],
    ['a closing tag too many', '<p>a</p>\n</div>', '</div> closes nothing', '2:1'],
    ['a quote that is never closed', '<a href="/x>x</a>', 'the " that starts the value of href has no partner', '1:9'],
    ['a tag that is never closed', '<p>a</p><p class', 'the tag <p has no >', '1:9'],
    ['spread props', '<p {...props}>a</p>', 'an expression in <p> needs a name: name={…}', '1:4'],
    ['raw content that is never closed', '<p>a</p><pre is:raw>{', '<pre> is never closed', '1:9'],
    ['a value in plain text', '<script>const kind = 1;</script><p class="a {kind}">x</p>', 'class="a {kind}" on <p> is plain text. For a value in it, write class={`a ${kind}`}', '1:33'],
  ];
  for (const [name, code, message, place] of cases) {
    test(name, async () => {
      const error: any = await compile(code).then(() => null, (e) => e);
      expect(error?.message).toContain(`Sokudo Error: ${message}`);
      expect(error.message).toEndWith(`(src/components/A.pulse:${place})`);
      expect(error.location).toEqual({ line: +place.split(':')[0], column: +place.split(':')[1] });
    });
  }

  test('a page has no parent, so a name it does not declare is not a prop', async () => {
    expect(await compile('<p>{title}</p>')).toContain('props.title');
    await expect(compile('<p>{title}</p>', 'src/pages/a.pulse')).rejects.toThrow('{title} uses title, which the script does not declare');
  });

  test('a handler can use what another script on the page declares', async () => {
    expect(await compile(`<script>const a = 1;</script><p onClick={() => gtag('event', a)}>{a}</p>`)).toContain("gtag('event', a)");
  });

  test('a plain variable next to signals that the page shows and an event changes gets a warning', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    const compiler = new ComponentCompiler(createDefaultConfig({}));
    const code = `<script>
let n = 0, total = 0, unseen = 0, quoted = 0;
const [old] = createSignal(0);
const state = { on: false };
[1, 2].forEach((x) => { total += x; });
function count() { n++; unseen++; }
const up = () => count();
</script>
<p onClick={() => state.on = true}>{n}{state.on}{total}{quoted}</p>
<b onClick={up} onInput="quoted++">+</b>`;
    await compiler.compile('src/components/A.pulse', code);
    await compiler.compile('src/components/A.pulse', code); // For the browser. Said once.
    const messages = warn.mock.calls.map(String);
    warn.mockRestore();
    expect(messages).toEqual([
      expect.stringMatching(/^⚠ state changes here, but it is not a signal, so the page keeps showing the first value\. .*\(src\/components\/A\.pulse:9:19\)$/),
      expect.stringMatching(/^⚠ quoted changes here, .*\(src\/components\/A\.pulse:10:1\)$/),
      expect.stringMatching(/^⚠ n changes here, .*\(src\/components\/A\.pulse:6:20\)$/),
    ]);
  });
});

test('a failed build names the reason, not "Bundle failed"', async () => {
  const build = buildFixture({ 'src/pages/index.pulse': '<script>const [n, setN] = createSignal(1);</script><p>{n +}</p>' });
  await expect(build).rejects.toThrow(/cannot compile template expression \{n \+\}/);
});

test('the server does not wait for timers or requests a script starts', async () => {
  const seen: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = ((url: string) => { seen.push(url); return Promise.reject(new Error('no server')); }) as any;
  const page = await buildFixture({ 'src/pages/index.pulse': `<script>
  const [n, setN] = createSignal(1);
  const timer = setInterval(() => { globalThis.__ticks = (globalThis.__ticks || 0) + 1; }, 1);
  fetch('/api/posts').then((r) => r.json()).then(setN);
  async function load() { const r = await fetch('/api/more'); setN(await r.json()); }
  load();
</script><p>{n}</p>` });
  try {
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(page.app()).toContain('>1</p>');
    expect([seen, g.__ticks]).toEqual([[], undefined]);
  } finally {
    globalThis.fetch = real;
    page.cleanup();
  }
});

test('a page can have the name of a keyword, or of something it imports', async () => {
  const page = await buildFixture({
    'src/pages/new.pulse': `<p>new</p>`,
    'src/pages/format.pulse': `<script>import { format } from '../lib/format.js';</script><p>{format('x')}</p>`,
    'src/lib/format.js': `export const format = (s) => '[' + s + ']';`,
  });
  expect([page.result.warnings, page.app('new').includes('<p>new</p>'), page.app('format').includes('[x]')]).toEqual([[], true, true]);
  page.cleanup();
});

test('a script that runs imported code ships it to the browser', async () => {
  const page = await buildFixture({
    'src/lib/track.js': `export const track = (s) => s;`,
    'src/pages/import.pulse': `<script>import '../lib/track.js';</script><p>a</p>`,
    'src/pages/call.pulse': `<script>import { track } from '../lib/track.js'; track('view');</script><p>a</p>`,
    'src/pages/data.pulse': `<script>import { track } from '../lib/track.js'; const a = track('data'); const list = [2, 1]; list.sort();</script><p>{a}{list}</p>`,
  });
  expect(['import', 'call', 'data'].map((name) => page.html(name).includes('<script'))).toEqual([true, true, false]);
  page.cleanup();
});

test('a setter calls a function it gets, so a signal holds one by returning it (#32)', () => {
  const [handler, setHandler] = createSignal<(() => string) | null>(null);
  const callback = () => 'hello';
  setHandler(() => callback);
  expect(handler()).toBe(callback);
});
