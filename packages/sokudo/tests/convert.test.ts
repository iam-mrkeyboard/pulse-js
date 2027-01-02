/** `sokudo convert`: what each form of the old syntax becomes, and what the command does with a project. Random components are in convert-fuzz. */
import { afterAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { convertComponent } from '../src/convert/component';
import { planProject } from '../src/convert/project';
import { ComponentCompiler } from '../src/server/component-compiler';
import { writeFiles } from './helpers/fixture';

const compiler = new ComponentCompiler(createDefaultConfig({}));
const convert = (source: string) => convertComponent(source, (code) => compiler.namesThatFollow('src/pages/a.pulse', code));
const START = 'const [n, setN] = createSignal(0), [text, setText] = createSignal(\'\'), [list, setList] = createSignal([]);', AFTER = "let n = 0, text = '', list = [];";

/** A script after `START`, and what it becomes. */
const SCRIPTS: Record<string, [before: string, after: string]> = {
  'a signal without a value': ['const [a, setA] = createSignal(); setA(1);', 'let a; a = 1;'],
  'a signal that nothing sets': ['const [a] = createSignal(n());', 'let a = n;'],
  'values over several lines keep their comments': ['const [a, setA] = createSignal([\n  1, // one\n]);', 'let a = [\n  1, // one\n];'],
  'an object needs no parentheses': ['const all = createMemo(() => ({ n: n(), text }));', 'const all = { n: n, text };'],
  'a memo with only a return': ['const a = createMemo(() => { return n() + 1; });', 'const a = n + 1;'],
  'a memo with more in it stays a function': ['const a = createMemo(() => { const b = n(); return b * 2; });', 'const a = (() => { const b = n; return b * 2; })();'],
  'a memo of a signal, and of a function': ['const a = createMemo(text), go = createMemo(count); function count() { return n(); }', 'const a = text, go = count(); function count() { return n; }'],
  'a comment in a memo stays': ['const a = createMemo(() => /* twice */ n() * 2);', 'const a = (() => /* twice */ n * 2)();'],
  'a const that was read once stays as it was': ["const first = n(), { length } = text(); const size = 4, go = () => { setN(2); setText('b'); };", "let first = n, { length } = text; const size = 4, go = () => { n = 2; text = 'b'; };"],
  'and when nothing changes what it reads, it stays a const': ['const first = n();', 'const first = n;'],
  'also when a function reads it': ['const first = count(); function count() { return n(); } const go = () => setN(2);', 'let first = count(); function count() { return n; } const go = () => n = 2;'],
  'one more and one less': ['const go = () => setN(n() + 1); const back = () => setN((c) => c - 1);', 'const go = () => n++; const back = () => n--;'],
  'more than one': ['const go = (by) => setN((c) => c + by); const half = () => setN(n() / 2);', 'const go = (by) => n += by; const half = () => n /= 2;'],
  'the old value in other places': ['const go = () => setN((c) => (c + 1) % 3);', 'const go = () => n = (n + 1) % 3;'],
  'the old value in a function that runs at once': ['const go = () => setList((l) => l.map((x) => x + l.length));', 'const go = () => list = list.map((x) => x + list.length);'],
  'and in one that can run later': ['const go = () => setList((l) => keep(() => l)); const keep = (f) => f();', 'const go = () => list = ((l) => keep(() => l))(list); const keep = (f) => f();'],
  'a new object from the old one': ['const [user, setUser] = createSignal({}); const go = () => setUser((user) => ({ ...user, n: 1 }));', 'let user = {}; const go = () => user = { ...user, n: 1 };'],
  'a name that stands for a property too': ['const go = () => setList((l) => [{ l }]);', 'const go = () => list = [{ l: list }];'],
  'an updater with more in it': ['const go = () => setList((l) => { l.pop(); return [...l]; });', 'const go = () => list = ((l) => { l.pop(); return [...l]; })(list);'],
  'a function of the script as the updater': ['const twice = (x) => x * 2; const go = () => setN(twice);', 'const twice = (x) => x * 2; const go = () => n = twice(n);'],
  'a setter that gets what another function gets': ['const change = (next) => setList(next); change([]); const by = (next) => setN((old) => next(old)); by((x) => x + 1);', 'const change = (next) => list = next; change([]); const by = (next) => n = next(n); by((x) => x + 1);'],
  'setters in an expression': ['function go(a) { a && setN(1); a ? setN(2) : setText(`b`); const b = [setN(3)]; }', 'function go(a) { a && (n = 1); a ? (n = 2) : (text = `b`); const b = [n = 3]; }'],
  'a setter without a value': ['const go = () => setText();', 'const go = () => text = undefined;'],
  'a setter that other code gets': ["fetch('/a').then((r) => r.json()).then(setList);", "fetch('/a').then((r) => r.json()).then((value) => { list = value; });"],
  'an effect gives nothing': ['createEffect(() => setN(list().length));', 'always(() => { n = list.length; });'],
  'untrack of a signal': ['createEffect(() => { console.log(untrack(n), untrack(() => text())); });', 'always(() => { console.log(untrack(() => n), untrack(() => text)); });'],
  'a selector': ['const isOn = createSelector(n); const a = (x) => isOn(x) || !isOn(x.id) || (isOn(x ? 1 : 2) + 1);', 'const a = (x) => x === n || x.id !== n || (((x ? 1 : 2) === n) + 1);'],
  'a selector of something in a signal': ['const isOn = createSelector(() => list()[0]?.id);\nconst a = { isOn };', 'const a = { isOn: (key) => key === list[0]?.id };'],
  'batch in a function': ['function go() {\n  batch(() => {\n    setN(1);\n\n    setText("a");\n  });\n}', 'function go() {\n  n = 1;\n\n  text = "a";\n}'],
  'batch as a function': ['const go = () => batch(() => {\n  setN(1);\n}); const back = () => batch(() => setN(0));', 'const go = () => {\n  n = 1;\n}; const back = () => { n = 0; };'],
  'batch with names of its own': ['function go() { batch(() => { const a = 1; setN(a); }); }', 'function go() { batch(() => { const a = 1; n = a; }); }'],
  'another variable with the same name': ['function go(n) { return n + 1; }', 'function go(n) { return n + 1; }'],
  'text that starts as a number is not counted': ["const [a, setA] = createSignal('1'); const go = () => setA((c) => c + 1);", "let a = '1'; const go = () => a += 1;"],
  'a name without a call is the value too': ['const go = () => setN(n + 2);', 'const go = () => n += 2;'],
  'a memo with something after its return': ['const a = createMemo(() => { return twice(n()); function twice(x) { return x * 2; } });', 'const a = (() => { return twice(n); function twice(x) { return x * 2; } })();'],
  'a memo of this file and another one': ["import { far } from './far.js'; const a = createMemo(() => far() + n()); const go = () => setN(2);", "import { far } from './far.js'; const a = far() + n; const go = () => n = 2;"],
  'an updater that changes its parameter': ['const go = () => setN((c) => (c += 1));', 'const go = () => n = ((c) => (c += 1))(n);'],
  'an updater with the name of the state in it': ['const go = () => setN((c) => list().reduce((n, x) => n + x, c)), by = () => setN((c) => [1].map((n) => n + c)[0]);', 'const go = () => n = list.reduce((n, x) => n + x, n), by = () => n = ((c) => [1].map((n) => n + c)[0])(n);'],
  'a parameter with the name of a function': ['const twice = (x) => x * 2; const go = (twice) => setN(twice);', 'const twice = (x) => x * 2; const go = (twice) => n = twice;'],
  'a selector of a condition': ['const isOn = createSelector(() => n() ? 1 : 2); const a = () => isOn(3);', 'const a = () => 3 === (n ? 1 : 2);'],
  'a selector of something that is called key': ['const [key, setKey] = createSignal(1);\nconst isOn = createSelector(key);\nconst a = { isOn };', 'let key = 1;\nconst a = { isOn: (value) => value === key };'],
  'batch with a comment before its function': ['function go() { batch(/* both */ () => { setN(1); }); }', 'function go() { batch(/* both */ () => { n = 1; }); }'],
  'batch after an if': ["function go() { if (n()) batch(() => { setN(1); setText('a'); }); }", "function go() { if (n) batch(() => { n = 1; text = 'a'; }); }"],
  'batch that can end early': ['function go() { batch(() => { if (n()) return; setN(1); }); setText(text()); }', 'function go() { batch(() => { if (n) return; n = 1; }); text = text; }'],
  'batch with text in backticks on one line': ['function go() {\n  batch(() => {\n    setText(`a`);\n    setN(1);\n  });\n}', 'function go() {\n  text = `a`;\n  n = 1;\n}'],
  'batch with text over several lines': ['function go() {\n  batch(() => {\n    setText(`a\n      b`);\n  });\n}', 'function go() {\n  text = `a\n      b`;\n}'],
  'text is not counted': ["const [a, setA] = createSignal(0); const go = () => setA(a() + 1), put = (e) => setA(e.target.value);", 'let a = 0; const go = () => a += 1, put = (e) => a = e.target.value;'],
};

describe('a script', () => {
  test.each(Object.entries(SCRIPTS))('%s', async (_name, [before, after]) => {
    const code = `<script>\n${AFTER}\n${after}\n</script>\n<p>{n}{text}{list}</p>`;
    expect(convert(`<script>\n${START}\n${before}\n</script>\n<p>{n}{text}{list}</p>`)).toEqual({ code, remarks: [], kept: undefined });
    // It compiles, and there is nothing left to convert.
    expect(await compiler.compile('src/pages/a.pulse', code)).not.toMatch(/createSignal|usesSignals/);
    expect(convert(code)).toEqual({ code, remarks: [], kept: undefined });
  });

  test('createEffect becomes always', () => {
    const script = (code: string) => convert(`<script>${code}</script><p>x</p>`).code.slice(8, -17);
    for (const [before, after] of [
      ['const [n] = createSignal(0); createEffect(() => { log(n()); });', 'let n = 0; always(() => { log(n); });'],
      // Also in a component without signals, and under another name.
      ['createEffect(() => { go(); });', 'always(() => { go(); });'],
      ["import { createEffect } from 'sokudo/runtime'; createEffect(go);", "import { always } from 'sokudo/runtime'; always(go);"],
      ["import { createEffect as run } from 'sokudo'; run(go);", "import { always as run } from 'sokudo'; run(go);"],
      ['give({ createEffect });', 'give({ createEffect: always });'],
      // Where the name means something else, nothing changes.
      ['const always = 1; createEffect(() => { log(always); });', null],
      ['function go(always) { createEffect(() => { log(always); }); }', null],
      ["import { createEffect } from './mine.js'; createEffect(go);", null],
      ['const createEffect = (f) => f(); createEffect(go);', null],
      ['function go(createEffect) { createEffect(1); }', null],
    ] as const) expect(script(before)).toBe(after ?? before);
  });

  test('imports that nothing uses any more go', () => {
    const imports = (names: string, rest = '') => convert(`<script>\n  import { ${names} } from 'sokudo/runtime';\n  const [a, setA] = createSignal(1);${rest}\n</script>\n<p>{a}</p>`).code.split('\n').slice(1, -3);
    expect(imports('createSignal')).toEqual([]);
    expect(imports('createSignal, createEffect', '\n  createEffect(() => a());')).toEqual(["  import { always } from 'sokudo/runtime';", '  let a = 1;']);
    expect(imports('batch, createEffect, createSignal', '\n  createEffect(() => a());')).toEqual(["  import { always } from 'sokudo/runtime';", '  let a = 1;']);
    expect(convert("<script>import * as all from 'sokudo/runtime'; const [a] = createSignal(1);</script><p>{a}</p>").code).toBe("<script>import * as all from 'sokudo/runtime'; let a = 1;</script><p>{a}</p>");
    expect(imports('createSignal, batch', '\n  const go = () => { batch(() => { let b = 1; setA(b); }); };')).toEqual(["  import { batch } from 'sokudo/runtime';", '  let a = 1;']);
  });

  test('another name for createSignal, and a function of the script with its name', () => {
    expect(convert(`<script>import { createSignal as state } from 'sokudo'; const [a, setA] = state(1);</script><p>{a}</p>`).code).toBe('<script>let a = 1;</script><p>{a}</p>');
    const own = '<script>const createSignal = () => [1, 2]; const [a, setA] = createSignal(1);</script><p>{a}</p>';
    expect(convert(own)).toEqual({ code: own, remarks: [], kept: undefined });
  });

  test('types become types of the variables', () => {
    expect(convert(`<script lang="ts">\n  const [a, setA] = createSignal<string | null>(null);\n  const b = createMemo<number>(() => (a() as string).length);\n  const c = () => setA((x) => x!.trim());\n</script>\n<p>{(a() as string)}{b}</p>`).code)
      .toBe(`<script lang="ts">\n  let a: string | null = null;\n  const b: number = (a as string).length;\n  const c = () => a = a!.trim();\n</script>\n<p>{(a as string)}{b}</p>`);
  });
});

describe('a template', () => {
  const template = (markup: string, script = START) => {
    const { code, remarks, kept } = convert(`<script>${script}</script>\n${markup}`);
    return [code.slice(code.indexOf('</script>') + 10), ...remarks.map(({ message, line }) => `${line}: ${message}`), ...(kept ? [`kept ${kept.line}: ${kept.message}`] : [])];
  };

  test('reads, handlers and fields', () => {
    expect(template('<p title={text()} class={n() > 1 ? "a" : "b"}>{n} {n()} {list().length}</p>')).toEqual(['<p title={text} class={n > 1 ? "a" : "b"}>{n} {n} {list.length}</p>']);
    expect(template('<b onClick={() => setN(n() + 1)} onInput={setText} onclick="setN(1), setText(\'a\')">x</b>')).toEqual(['<b onClick={() => n++} onInput={(value) => { text = value; }} onclick="n = 1, text = \'a\'">x</b>']);
    expect(template('<input bind:value={n} /><b onClick={() => setN(n() + 1)}>x</b>')).toEqual(['<input bind:value={n} /><b onClick={() => n += 1}>x</b>']);
    expect(template('<List each={list()} as="n" key={n.id}><b onClick={() => setText(n.id)}>{n} {index}</b></List>')).toEqual(['<List each={list} as="n" key={n.id}><b onClick={() => text = n.id}>{n} {index}</b></List>']);
    expect(template('<pre is:raw>{n()} setN(1)</pre>')).toEqual(['<pre is:raw>{n()} setN(1)</pre>']);
  });

  test('a row that has the name of something in the script', () => {
    const script = `${START} const isOn = createSelector(n), index = createSelector(n);`;
    expect(template('<List each={list()} as="isOn" key={isOn}><b title={index}>{isOn}</b></List><i>{isOn(1)}</i>', script)).toEqual(['<List each={list} as="isOn" key={isOn}><b title={index}>{isOn}</b></List><i>{1 === n}</i>']);
  });

  test('a List of the project, and an else', () => {
    expect(template('<List as={text()}><b>{text()}</b></List>', `import List from './List.pulse'; ${START}`)).toEqual(['<List as={text}><b>{text}</b></List>']);
    expect(template('<p if={n()}>a</p><p else>{text()}</p>')).toEqual(['<p if={n}>a</p><p else>{text}</p>']);
  });

  test('a handler does not give a function that it stores, because the page would call it', () => {
    expect(template('<b onClick={() => setN(() => setText)}>x</b>')[0]).toBe('<b onClick={() => { n = (value) => { text = value; }; }}>x</b>');
  });

  const again = (hidden: string) => `what this if hides starts again when it shows, where <Show> kept it. To keep it, put it in an element with hidden={${hidden}} instead`;
  test('<Show> with one element is an if on that', () => {
    expect(template('<Show when={n() > 1}><p class="a">{n()}</p></Show>')).toEqual(['<p if={n > 1} class="a">{n}</p>']);
    expect(template('<div>\n  <Show when={n}>\n    <section>\n      <Show when={text}>\n        <Card\n          a="1" />\n      </Show>\n    </section>\n  </Show>\n</div>', 'import Card from "./Card.pulse";' + START))
      .toEqual(['<div>\n  <section if={n}>\n    <Card if={text}\n      a="1" />\n  </section>\n</div>', `3: ${again('!n')}`, `4: ${again('!text')}`]);
    // Text and markup have nothing to lose.
    for (const [inside, test, hidden] of [['<input />', 'n() > 1', '!(n > 1)'], ['<p><my-chart /></p>', 'text()', '!text'], ['<details>a</details>', 'n()', '!n'], ['<p contenteditable>a</p>', 'n()', '!n']] as const) expect(template(`<Show when={${test}}>${inside}</Show>`)[1]).toBe(`2: ${again(hidden)}`);
    expect(template('<Show when={n()}><ul><List each={[1]}><li>{n()}</li></List></ul></Show>')).toHaveLength(1);
    expect(template('<Show when={list().length}><List each={list()} as="a"><i>{a}</i></List></Show>')).toEqual(['<List if={list.length} each={list} as="a"><i>{a}</i></List>']);
  });

  test('the lines in it move, and not where spaces can be seen', () => {
    expect(template('<Show when={n}>\n  <div>\n    <pre>\n      a</pre>\n  </div>\n</Show>')).toEqual(['<div if={n}>\n    <pre>\n      a</pre>\n  </div>']);
    expect(template('<Show when={n}>\n  <div>\n    <b title={`a`}>{`b`}</b>\n  </div>\n</Show>')).toEqual(['<div if={n}>\n  <b title={`a`}>{`b`}</b>\n</div>']);
    expect(template('<Show when={n}>\n  <div>\n    {`a\n    b`}\n  </div>\n</Show>')).toEqual(['<div if={n}>\n    {`a\n    b`}\n  </div>']);
    // One backtick is not the start of text, so it is not known where text is.
    expect(template('<Show when={n}>\n  <div>\n    ` {`a\n    b`}</div>\n</Show>')).toEqual(['<div if={n}>\n    ` {`a\n    b`}</div>']);
  });

  test('what a fallback shows comes after it', () => {
    expect(template(`<Show when={n} fallback="a\\b 'c' &quot;d&quot;"><p>a</p></Show>`)).toEqual([`<p if={n}>a</p>{!n && 'a\\\\b \\'c\\' "d"'}`]);
    expect(template('<Show when={text()} fallback="It\'s &amp; out"><p>a</p></Show>')).toEqual(['<p if={text}>a</p>{!text && "It\'s & out"}']);
    expect(template('<Show when={isOn(1)} fallback={n() ? 1 : 2}><p>a</p></Show>', `${START} const isOn = createSelector(n);`)).toEqual(['<p if={1 === n}>a</p>{!(1 === n) && (n ? 1 : 2)}']);
  });

  test('a <Show> that cannot be an if stays, and the command says why', () => {
    const why = (markup: string, script?: string) => { const [code, ...rest] = template(markup, script); return [code === markup.replaceAll('()', ''), ...rest]; };
    expect(why('<Show when={n()}>text</Show>')).toEqual([true, '2: this <Show> stays as it is, because it has more than one element in it, or text. Put them in one element, with if={…} on that. <Show> still works in v0.21']);
    expect(why('\n<Show when={n}><p>a</p><p>b</p></Show>')[1]).toStartWith('3: this <Show> stays as it is, because it has more than one element');
    expect(why('<Show when={n}><!-- why --><p>a</p></Show>')[1]).toContain('there is a comment in it');
    expect(why('<Show when={n}><p if={text}>a</p></Show>')[1]).toContain('has a condition of its own');
    // A component of the project.
    expect(why('<Show when={n}><p>a</p></Show>', `import Show from './Show.pulse'; ${START}`)).toEqual([true]);
  });

  test('only the <Show> changes in a component without signals', () => {
    expect(convert('<script>let a = 1;</script><Show when={a}><p>{a}</p></Show>').code).toBe('<script>let a = 1;</script><p if={a}>{a}</p>');
    expect(convert('<Show when={props.a}><p>{a}</p></Show>').code).toBe('<p if={props.a}>{a}</p>');
  });
});

describe('what cannot be converted stays as it was', () => {
  /** What is in the way, after `START`. */
  const REASONS: Record<string, [script: string, why: string]> = {
    'both parts in one variable': ['const a = createSignal(1);', 'a is both parts of a signal. Write const [value, setValue] = createSignal(…) first'],
    'a signal in a function': ['const row = () => { const [a, setA] = createSignal(1); return a; };', 'createSignal is called in a function here. State is a let at the top of a script, or something in an object: the page follows both'],
    'its own way to compare': ['const [a, setA] = createSignal(1, { equals: false });', 'createSignal takes only the first value'],
    'a selector that compares in its own way': ['const isOn = createSelector(n, (a, b) => a > b);', 'this createSelector compares in its own way. Write a function that compares'],
    'a memo that uses its old value': ['const a = createMemo((old) => old + n());', 'this createMemo uses the value it had before. Keep that in a let, and change it where the rest changes'],
    'another variable with the name of the state': ['const go = (n) => setN(n);', 'n is another variable here, so this cannot change the state with that name. Give one of them another name'],
    'the same for a selector': ['const isOn = createSelector(n); const go = (n) => isOn(n);', 'n is another variable here, so this cannot change the state with that name. Give one of them another name'],
    'the same where other code gets the setter': ['const go = (n) => ({ setN });', 'n is another variable here, so this cannot change the state with that name. Give one of them another name'],
    'and where it gets the selector': ['const isOn = createSelector(n); const go = (n) => ({ isOn });', 'n is another variable here, so this cannot change the state with that name. Give one of them another name'],
    'a signal that is replaced': ['let [a, setA] = createSignal(1); a = 2;', 'a is assigned here, and it is a signal'],
    'state next to something else': ['const [a, setA] = createSignal(1), b = createMemo(() => a());', 'this declares state together with something else. Write a statement for each'],
    'a function that reaches a setter through another one': ['const change = (by, next) => setList(next); change(1, (l) => [...l, 1]); change(2, []);', 'next is a function in some calls, and setList called that with the old value. Write setList((old) => next(old)), and give it a function in all of them'],
    'a comment in the middle': ['const go = () => setN(/* why */ 1);', 'there is a comment in the middle of this. Put it on a line of its own'],
    'a memo of signals in another file': ["import { far } from './far.js'; const a = createMemo(() => far());", 'a reads far from another file, and a const does not follow signals there. Move that state to a .soku file that shares it'],
  };
  test.each(Object.entries(REASONS))('%s', (_name, [script, message]) => {
    const source = `<script>\n${START}\n${script}\n</script>\n<p>{n()}</p>`;
    expect(convert(source)).toEqual({ code: source, remarks: [], kept: { message, line: 3 } });
  });

  test('a handler of a row that has the name of the state', () => {
    const source = '<script>\nconst [index, setIndex] = createSignal(0), [list] = createSignal([]);\n</script>\n<List each={list()} as="a">\n<b onClick={() => setIndex(1)}>{index()}</b></List>';
    expect(convert(source).kept).toEqual({ message: 'index is another variable here, so this cannot change the state with that name. Give one of them another name', line: 5 });
  });

  test('then there is nothing else to say about it', () => {
    const source = `<script>\n${START}\nconst show = () => { setN(1); field.focus(); };\nconst go = (n) => setN(n);\n</script>\n<p>{n()}</p>`;
    expect(convert(source)).toMatchObject({ code: source, remarks: [], kept: { line: 4 } });
  });

  test('a handler in quotes with character references', () => {
    const source = `<script>${START}</script>\n<b onclick="setText(&quot;a&quot;)">x</b>`;
    expect(convert(source)).toEqual({ code: source, remarks: [], kept: { message: 'this is in quotes and has character references such as &quot;. Write it in braces: onClick={…}', line: 2 } });
  });

  test('its <Show> can still change', () => {
    const { code, kept } = convert('<script>const a = createSignal(1);</script>\n<Show when={a[0]()}><p>a</p></Show>');
    expect([code, kept?.line]).toEqual(['<script>const a = createSignal(1);</script>\n<p if={a[0]()}>a</p>', 1]);
  });
});

test('what works in another way now is said, with the line in the new file', () => {
  const { remarks } = convert(`<script>
  const [open, setOpen] = createSignal(
    false
  );
  const [n, setN] = createSignal(0);
  createEffect(() => { if (n() > 3) setN(0); });
  function show() {
    setOpen(true);
    document.querySelector('input').focus();
    setTimeout(() => field.select());
  }
  function add() { setN(n() + 1); console.log(n()); }
</script>
<Field onPick={setOpen} n={n} /><input if={open} />`);
  expect(remarks).toEqual([
    { line: 7, message: 'the page changes when this function ends, and not at each change, so focus finds it as it was before. To use it after the change, write when(…, () => { … }) in the script' },
    { line: 10, message: 'an effect sets n too, and effects run when this function has ended, not in the middle of it. So this is n as it was before the effect' },
    { line: 12, message: 'other code gets setOpen here. If that calls it with a function, such as setOpen((open) => …), it has to give the new value itself now' },
  ]);
});

test('and nothing is said about what works as before', () => {
  const remarks = (script: string) => convert(`<script>\n${START}\n${script}\n</script>\n<p>{n}{text}{list}</p>`).remarks.map(({ message }) => message.split(',')[0]);
  expect(remarks('const go = () => { field.focus(); setN(1); };')).toEqual([]);
  expect(remarks('const go = () => { setN(1); setTimeout(() => field.focus()); };')).toEqual([]);
  expect(remarks('createEffect(() => { setN(1); console.log(n()); });')).toEqual([]);
  // Once for each place, and not for each change before it.
  expect(remarks('const go = () => { setN(1); setText("a"); field.focus(); };')).toEqual(['the page changes when this function ends']);
});

test('a setter in an object keeps its name there', () => {
  const { code, remarks } = convert('<script>const [value, setValue] = createSignal(1); const all = { setValue };</script><p>{value}</p>');
  expect([code, remarks.length]).toEqual(['<script>let value = 1; const all = { setValue: (next) => { value = next; } };</script><p>{value}</p>', 1]);
});

describe('a project', () => {
  const folders: string[] = [];
  afterAll(() => folders.forEach((folder) => fs.rmSync(folder, { recursive: true, force: true })));
  const project = (files: Record<string, string>) => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-convert-')));
    folders.push(root);
    writeFiles(root, files);
    return root;
  };
  const read = (root: string) => Object.fromEntries([...new Bun.Glob('**/*').scanSync({ cwd: root, dot: true })].filter((name) => !name.startsWith('.git/')).sort().map((name) => [name, fs.readFileSync(path.join(root, name), 'utf8')]));
  const git = (root: string, ...args: string[]) => Bun.spawnSync(['git', '-c', 'user.name=a', '-c', 'user.email=a@example.com', ...args], { cwd: root });
  const commit = (root: string) => { git(root, 'init', '-q'); git(root, 'add', '-A'); git(root, 'commit', '-qm', 'a'); };
  const run = (root: string, ...args: string[]) => {
    const { stdout, stderr, exitCode } = Bun.spawnSync([process.execPath, path.join(import.meta.dir, '../src/cli/index.ts'), 'convert', ...args], { cwd: root, env: { ...process.env, NO_COLOR: '1', GIT_CEILING_DIRECTORIES: os.tmpdir() } });
    return { text: stdout.toString().trim(), error: stderr.toString().trim(), exitCode };
  };
  const COUNTER = '<script>\n  const [n, setN] = createSignal(0);\n</script>\n<b onClick={() => setN(n() + 1)}>{n}</b>\n';
  const FILES = {
    'src/Counter.pulse': COUNTER,
    'src/pages/index.pulse': "<script>\n  import Counter from '../Counter.pulse';\n  import Alias from '@/Counter.pulse';\n  import Theirs from 'theirs/Button.pulse';\n</script>\n<Counter /><Alias /><Theirs />\n<p>Edit src/pages/index.pulse</p>\n",
    'src/load.ts': "export const load = () => import('./Counter.pulse');\nexport const names = ['theirs/Button.pulse', './Gone.pulse'];\n",
    'node_modules/theirs/package.json': '{ "name": "theirs" }',
    'node_modules/theirs/Button.pulse': COUNTER,
    'tsconfig.json': '{ "compilerOptions": { "types": ["bun", "sokudo/pulse"], "paths": { "@/*": ["./src/*"] } } }',
    'README.md': 'Pages are `src/pages/*.pulse`, at https://example.com/pulse.\n',
    'dist/old.pulse': COUNTER,
    '.gitignore': '.pulse\ncopies/\n',
    'copies/Counter.pulse': COUNTER,
  };

  test('names of files and imports of them change, and packages do not', () => {
    const root = project(FILES);
    commit(root);
    const { text, error, exitCode } = run(root);
    expect([error, exitCode]).toEqual(['', 0]);
    expect(text).toContain('✓ Changed 2 components and 2 other files');
    expect(text).toContain(`These say .pulse:
  README.md:1 Pages are \`src/pages/*.pulse\`, at https://example.com/pulse.
  src/load.ts:2 export const names = ['theirs/Button.pulse', './Gone.pulse'];
  src/pages/index.soku:7 <p>Edit src/pages/index.pulse</p>\n\n`);
    const files = read(root), { 'src/Counter.pulse': _counter, 'src/pages/index.pulse': page, ...same } = FILES;
    expect(files).toEqual({
      ...same,
      'src/Counter.soku': '<script>\n  let n = 0;\n</script>\n<b onClick={() => n++}>{n}</b>\n',
      'src/pages/index.soku': page.replace('../Counter.pulse', '../Counter.soku').replace('@/Counter.pulse', '@/Counter.soku'),
      'src/load.ts': FILES['src/load.ts'].replace('./Counter.pulse', './Counter.soku'),
      'tsconfig.json': FILES['tsconfig.json'].replace('sokudo/pulse', 'sokudo/soku'),
    });
    // A second time there is nothing left to do.
    expect(run(root).text).toContain('✓ There is nothing to convert');
  });

  test('nothing is written when git could not bring it back', () => {
    const root = project(FILES);
    expect(run(root)).toMatchObject({ exitCode: 1, error: 'This would change 5 files, and this folder is not in git, so there is no way back. Make a copy of it, and then run sokudo convert --force.' });
    commit(root);
    fs.appendFileSync(path.join(root, 'src/Counter.pulse'), '<!-- new -->\n');
    fs.appendFileSync(path.join(root, 'README.md'), 'This file does not change.\n');
    const before = read(root);
    expect(run(root)).toMatchObject({ exitCode: 1, error: 'src/Counter.pulse has changes that are not in git yet. Commit them first, or run sokudo convert --force.' });
    expect(run(root, '--dry-run').text).toContain('This would change 2 components and 2 other files');
    expect(read(root)).toEqual(before);
    fs.writeFileSync(path.join(root, 'src/Left.pulse'), '<script>\n  const a = createSignal(1);\n</script>\n<p>{a[0]}</p>\n');
    // Nothing was written, so a file is named as it still is.
    expect(run(root, '--dry-run').text).toMatch(/src\/Left\.pulse:2 a is both parts of a signal\.[^]*src\/pages\/index\.pulse:7 <p>Edit/);
    expect(run(root, '--force').text).toContain('src/Left.soku:2 a is both parts of a signal.');
    expect(read(root)['src/Counter.soku']).toEndWith('<!-- new -->\n');
  });

  test('a file whose new name is taken keeps its name, and one that cannot be read stays as it is', () => {
    const root = project({ 'src/A.pulse': COUNTER, 'src/A.soku': '<p>a</p>', 'src/B.pulse': '<script>const = 1;</script><p>b</p>', 'src/C.pulse': '<script>import A from "./A.pulse";</script><A />' });
    const { changes } = planProject(createDefaultConfig({ root })), names = changes.map(({ from, to, kept }) => [path.relative(root, from), path.relative(root, to), kept?.message.split(' (')[0]]);
    expect(names).toEqual([
      ['src/A.pulse', 'src/A.pulse', 'A.soku is in the same folder, so this file keeps its name. Delete one of them'],
      ['src/B.pulse', 'src/B.soku', expect.stringMatching(/^this file cannot be read: /)],
      ['src/C.pulse', 'src/C.soku', undefined],
    ]);
    expect(changes[1]!.after).toBe(changes[1]!.before);
    expect(changes[2]!.after).toBe(changes[2]!.before);
  });
});
