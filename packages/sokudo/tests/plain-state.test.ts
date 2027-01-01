/** A plain `let` is state, and a `const` made from it follows. Random scripts are in plain-state-fuzz. */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { buildFixture, $, tick, type Fixture } from './helpers/fixture';
import { ComponentCompiler } from '../src/server/component-compiler';
import { createDefaultConfig } from '../src/bundler/types';

const compile = (code: string) => new ComponentCompiler(createDefaultConfig({})).compile('src/components/A.pulse', code);

/** Script, template, and what <b> shows at first and after each of three clicks on the button. */
const CASES: Record<string, [script: string, template: string, shown: string]> = {
  // What a const reads, and through what.
  'a const follows': ['let n = 1; const double = n * 2, text = `${double}!`;', '<b>{text}</b><button onClick={() => n++}>+</button>', '2! 4! 6! 8!'],
  'through functions': ['let n = 0; function get() { return inner(); } const inner = () => n; const v = get();', '<b>{v}</b><button onClick={() => n++}>+</button>', '0 1 2 3'],
  'through a function in an object that another function gets': ["let n = 0; const run = (o) => 'v' + o.get(); const v = run({ get: () => n });", '<b>{v}</b><button onClick={() => n++}>+</button>', 'v0 v1 v2 v3'],
  'through a function that a function gives': ["let n = 0; function make() { return () => n; } const get = make(); const v = get() + '!';", '<b>{v}</b><button onClick={() => n++}>+</button>', '0! 1! 2! 3!'],
  'through a function that was stored later': ["let n = 0; let get = () => 'none'; function use() { get = () => 'n' + n; }", '<b>{get()}</b><button onClick={() => { use(); n++; }}>+</button>', 'none n1 n2 n3'],
  'through a function that only an effect calls': ["let n = 0, seen = ''; function get() { return n; } createEffect(() => { seen = 'e' + get(); });", '<b>{seen}</b><button onClick={() => n++}>+</button>', 'e0 e1 e2 e3'],
  'through a getter': ['let n = 0; const o = { get now() { return n; } }; const v = o.now;', '<b>{v}</b><button onClick={() => n++}>+</button>', '0 1 2 3'],
  'through a let that got a function later in the script': ['let n = 0, get = null; get = () => n; const v = get();', '<b>{v}</b><button onClick={() => n++}>+</button>', '0 1 2 3'],
  'through a function that a handler stores': ["let n = 0, get = () => 'none';", "<b>{get()}</b><button onClick={() => { if (!n) get = () => 'n' + n; n++; }}>+</button>", 'none n1 n2 n3'],
  'through a function of the script that a handler stores': ["let n = 0, get = () => 'none'; const read = () => 'n' + n;", '<b>{get()}</b><button onClick={() => { if (!n) get = read; n++; }}>+</button>', 'none n1 n2 n3'],
  'through a function of the script that another one stores': ["let n = 0, get = () => 'none'; const read = () => 'n' + n; function store() { if (!n) get = read; n++; }", '<b>{get()}</b><button onClick={store}>+</button>', 'none n1 n2 n3'],
  'what a function reads and changes only later': ["let n = 0; function make() { return { label: 'v' + n, up() { n++; } }; } const v = make();", '<b>{v.label}</b><button onClick={() => v.up()}>+</button>', 'v0 v1 v2 v3'],
  'through a function in a list that can be another list': ['let n = 0; const list = null ?? [], add = (get) => { list.push(get); }; add(() => n); const v = list[0]();', '<b>{v}</b><button onClick={() => n++}>+</button>', '0 1 2 3'],
  'through a function of your own that has the name of a global': ['let n = 0; function fetch() { return n; } const v = fetch();', '<b>{v}</b><button onClick={() => n++}>+</button>', '0 1 2 3'],
  'a const pattern': ["let user = { name: 'a' }; const { name, tags: [first = name] = [] } = user;", "<b>{name}{first}</b><button onClick={() => user = { name: user.name + 'b' }}>+</button>", 'aa abab abbabb abbbabbb'],
  // What must stay as it was made.
  'a const that counts stays': ['let next = 1, n = 0; const id = next++;', '<b>{id}/{next}</b><button onClick={() => next++}>+</button>', '1/2 1/3 1/4 1/5'],
  'also when a function counts': ['let next = 1; const make = () => next++; const id = make();', '<b>{id}/{next}</b><button onClick={() => make()}>+</button>', '1/2 1/3 1/4 1/5'],
  'consts are made in their order, also when nobody reads them': ["let n = 0, base = 1; const log = [], add = (x) => { log.push(x); return n + base; }; const a = add('a'), { length } = [add('b')], c = n + base; base = 5; log.push('|');",
    "<b>{log.slice(0, 3).join('')}{c}</b><button onClick={() => n++}>+</button>", 'ab|1 ab|6 ab|7 ab|8'],
  'an object whose functions read state is made once': ['let n = 0; const twice = (x) => x * 2, box = { seen: [], get: () => twice(n) };', '<b>{`${box.get()}/${box.seen.length}`}</b><button onClick={() => { box.seen.push(n); n++; }}>+</button>', '0/0 2/1 4/2 6/3'],
  'a let is a copy': ['let n = 1, copy = n;', '<b>{n}/{copy}</b><button onClick={() => { n++; }}>+</button>', '1/1 2/1 3/1 4/1'],
  // Ways to declare and to write.
  'a let pattern': ['let [a, { b = a }] = [1, {}];', '<b>{a}/{b}</b><button onClick={() => { a++; [a, b] = [b, a]; }}>+</button>', '1/1 1/2 2/2 2/3'],
  'a let pattern that counts': ['let [a, b = a++] = [1];', '<b>{a}/{b}</b><button onClick={() => { a++; b += 2; }}>+</button>', '2/1 3/3 4/5 5/7'],
  'a swap': ['let a = 1, b = 2;', '<b>{a}/{b}</b><button onClick={() => { [a, b] = [b, a]; }}>+</button>', '1/2 2/1 1/2 2/1'],
  'the old value of ++ is a number': ["let s = '5', old = 0;", '<b>{typeof old}{old}/{s}</b><button onClick={() => { old = s++; }}>+</button>', 'number0/5 number5/6 number6/7 number7/8'],
  'the last of several values counts': ["let s = 1, old = 0;", '<b>{old}/{s}</b><button onClick={() => { old = (s++, s++); }}>+</button>', '0/1 2/3 4/5 6/7'],
  'an assignment in an assignment': ['let a = 1, b = 0;', '<b>{a}/{b}</b><button onClick={() => { a += b = 2; }}>+</button>', '1/0 3/2 5/2 7/2'],
  'an assignment is a value': ['let a = 0, b = 0;', '<b>{a}/{b}</b><button onClick={() => { a = b = a + 2; }}>+</button>', '0/0 2/2 4/4 6/6'],
  'a function in a let': ["let say = () => 'a';", "<b>{say()}</b><button onClick={() => { const last = say(); say = () => last + 'b'; }}>+</button>", 'a ab abb abbb'],
  'new with a class in a let': ["class A { t = 'a'; } class B { t = 'b' + n; } let Kind = A, n = 0; const made = new Kind().t, kinds = { Kind };", "<b>{made}{new Kind().t}{new kinds.Kind().t}</b><button onClick={() => { n++; Kind = B; n = +new Kind().t[1]; }}>+</button>", 'aaa b1b1b1 b2b2b2 b3b3b3'],
  'a let without a value': ['let n;', '<b>{n === undefined ? "-" : n}</b><button onClick={() => { n = (n ?? 0) + 1; }}>+</button>', '- 1 2 3'],
  'a name that is declared again inside': ['let n = 0; const add = (n) => n + 1;', '<b>{n}{[7].map((n) => n)}</b><button onClick={() => { n = add(n); { let n = 5; n++; } }}>+</button>', '07 17 27 37'],
  // Effects.
  'an effect does not run again for what it changes itself': ["let n = 0, runs = 0, out = ''; createEffect(() => { runs++; out = `${n}:${runs}`; });", '<b>{out}</b><button onClick={() => n++}>+</button>', '0:1 1:2 2:3 3:4'],
  'also when it reads it': ['let n = 1, total = 0; createEffect(() => { total = total + n; });', '<b>{total}</b><button onClick={() => n++}>+</button>', '1 3 6 10'],
  'but it does when something else changes that': ["let last = 0, seen = ''; createEffect(() => { seen = 'e' + last; last = last * 2; }); function jump() { last += 3; }", '<b>{seen}</b><button onClick={jump}>+</button>', 'e0 e3 e9 e21'],
  'an effect does not follow what it only adds to': ['let n = 1, total = 0, runs = 0; createEffect(() => { total += n; runs++; });', '<b>{total}/{runs}</b><button onClick={() => { total = 0; runs = 10; }}>+</button>', '1/1 0/10 0/10 0/10'],
  'one event is one change': ["let a = 0, b = 0, seen = ''; createEffect(() => { seen += `${a}${b} `; });", '<b>{seen.trim().replaceAll(" ", ",")}</b><button onClick={() => { a++; b++; }}>+</button>', '00 00,11 00,11,22 00,11,22,33'],
  'also when the handler reads a const in between': ["let a = 0, b = 0, seen = ''; const sum = a + b; createEffect(() => { seen += `${a}${b} `; });", '<b>{seen.trim().replaceAll(" ", ",")}</b><button onClick={() => { a++; if (sum) b++; }}>+</button>', '00 00,11 00,11,22 00,11,22,33'],
  'a const is new at once in a handler': ["let n = 1, log = ''; const double = n * 2;", '<b>{double}{log}</b><button onClick={() => { n++; log += `,${double}`; }}>+</button>', '2 4,4 6,4,6 8,4,6,8'],
};

describe('what the page shows', () => {
  const names = Object.keys(CASES), page = (i: number) => `p${i}`;
  let fx: Fixture;
  beforeAll(async () => {
    fx = await buildFixture(Object.fromEntries(names.map((name, i) => {
      const [script, template] = CASES[name]!;
      return [`src/pages/${page(i)}.pulse`, `<script>${script}</script>\n<main>${template}</main>`];
    })));
  });
  afterAll(() => fx.cleanup());

  names.forEach((name, i) => test(name, async () => {
    const shown = CASES[name]![2].split(' ');
    const { errors } = await fx.hydrate(page(i));
    const seen = [$('b')!.textContent];
    // The page is new when the click returns.
    for (let click = 0; click < 3; click++) seen.push(($('button')!.click(), $('b')!.textContent));
    expect({ seen, errors }).toEqual({ seen: shown, errors: [] });
  }));
});

test('state with components, conditions, lists, form fields and later changes', async () => {
  const fx = await buildFixture({
    // A const from a prop follows too, and a let is a copy of it.
    'src/components/Row.pulse': `<script>const big = props.name.toUpperCase(); let first = props.name; const { name = 'none' } = props, small = name.toLowerCase();</script>
<i>{big}{first}{name}{small}</i>`,
    'src/pages/index.pulse': `<script>
  import Row from '../components/Row.pulse';
  let names = ['a', 'b'], text = 'x', on = false, late = 0, draft = '';
  const last = names.at(-1);
  setTimeout(() => { late++; late++; });
  async function wait() { late = 10; await null; late++; await null; late++; }
</script>
<main>
  <Row name={last} />
  <ul><List each={names} as="name" key={name}><li onClick={() => names = names.filter((other) => other !== name)}>{name}{index}{text}</li></List></ul>
  <input bind:value={text} /><input type="checkbox" bind:checked={on} />
  <p if={on}>on {text}</p><p else>off</p>
  <output>{late}</output>
  <button onClick={() => { draft += 'c'; names = [...names, draft]; }}>+</button><button onClick={wait}>wait</button>
</main>`,
  });
  try {
    expect((await fx.hydrate()).errors).toEqual([]);
    const shown = () => ['i', 'ul', 'p', 'output'].map((sel) => $(sel)!.textContent).join(' ');
    expect(shown()).toBe('Bbbb a0xb1x off 0');
    await tick();
    expect(shown()).toBe('Bbbb a0xb1x off 2');
    $('button')!.click();
    expect(shown()).toBe('Cbcc a0xb1xc2x off 2');
    $('li')!.click();
    expect(shown()).toBe('Cbcc b0xc1x off 2');
    ($('input') as HTMLInputElement).value = 'y';
    $('input')!.dispatchEvent(new Event('input', { bubbles: true }));
    $('[type=checkbox]')!.click();
    await tick(); // bind: has a listener of its own. The page follows right after it.
    expect(shown()).toBe('Cbcc b0yc1y on y 2');
    $('button:last-of-type')!.click();
    expect($('output')!.textContent).toBe('10');
    await tick();
    expect($('output')!.textContent).toBe('12');
  } finally {
    fx.cleanup();
  }
});

test('an object shows its own text, also one that cannot be a number', async () => {
  // As `Temporal` dates do, and as money often does.
  const fx = await buildFixture({ 'src/pages/index.soku': `<script>
  const day = { text: 'may', toString() { return this.text; }, valueOf() { throw new TypeError('use compare'); } };
  const price = { n: 5, toString() { return '$' + this.n; }, valueOf() { return this.n; } };
  let on = true; const rows = [{ price, day }];
</script>
<main><p title={day}>{day}</p><p title={price}>{price}</p><ul><List each={rows} as="row"><li title={row.price}>{row.price} {row.day}</li></List></ul><p if={on}>{price} {day}</p>
<textarea>{price} in {day}</textarea><button onClick={() => { price.n++; day.text = 'june'; on = true; }}>+</button></main>` });
  try {
    expect((await fx.hydrate()).errors).toEqual([]);
    const shown = () => [...document.querySelectorAll('p, li, textarea')].map((el) => `${el.getAttribute('title') ?? ''}:${el.textContent}`).join(' | ');
    expect(shown()).toBe('may:may | $5:$5 | $5:$5 may | :$5 may | :$5 in may');
    $('button')!.click();
    expect(shown()).toBe('june:june | $6:$6 | $6:$6 june | :$6 june | :$6 in june');
  } finally {
    fx.cleanup();
  }
});

test('null, undefined and false show nothing, also after an object', async () => {
  const fx = await buildFixture({ 'src/pages/index.soku': `<script>
  const values = [null, { toString: () => 'one' }, null, 0, undefined, '', false, 'end']; let at = 0, value = values[0];
</script>
<main><p>{value}</p><b>{value}-{at}</b><button onClick={() => { value = values[++at]; }}>+</button></main>` });
  try {
    expect((await fx.hydrate()).errors).toEqual([]);
    const shown = [$('main')!.textContent];
    for (let i = 1; i < 8; i++) { $('button')!.click(); shown.push($('main')!.textContent); }
    expect(shown).toEqual(['-0+', 'oneone-1+', '-2+', '00-3+', '-4+', '-5+', '-6+', 'endend-7+']);
  } finally {
    fx.cleanup();
  }
});

test('an event on a text or on the document itself finds its handlers, and elements without one are no mistake', async () => {
  const fx = await buildFixture({ 'src/pages/index.soku': `<script>
  let log = '';
</script>
<main onScroll={() => { log += ' scroll'; }} onClick={() => { log += ' main'; }}><p><i>text</i></p><b>{log}</b></main>` });
  const warn = spyOn(console, 'warn').mockImplementation(() => {}), failed: unknown[] = [], onError = (event: any) => failed.push(event.error);
  try {
    expect((await fx.hydrate()).errors).toEqual([]);
    window.addEventListener('error', onError);
    $('i')!.firstChild!.dispatchEvent(new Event('click', { bubbles: true }));
    expect($('b')!.textContent).toBe(' main');
    document.dispatchEvent(new Event('scroll'));
    $('main')!.dispatchEvent(new Event('scroll'));
    expect($('b')!.textContent).toBe(' main scroll');
    expect(failed).toEqual([]);
    expect(warn.mock.calls).toEqual([]);
  } finally {
    window.removeEventListener('error', onError);
    warn.mockRestore();
    fx.cleanup();
  }
});

test('when another row is selected, only that one and the one before run again', async () => {
  const fx = await buildFixture({
    'src/components/Row.soku': '<script>const text = props.active ? "on" : "off";</script><i>{text}</i>',
    // Each row says when something in it reads its number.
    'src/row.js': 'export const row = (n) => ({ n, get id() { globalThis.ran?.push(n); return n; } });',
    'src/pages/index.soku': `<script>
  import Row from '../components/Row.soku';
  import { row } from '../row.js';
  let selected = 1, at = 0, picked = null;
  const rows = [row(1), row(2), row(3), row(4)], tabs = ['a', 'b', 'c'].map((name) => ({ name }));
</script>
<main>
  <ul><List each={rows} as="row"><li class={row.id === selected ? 'on' : ''} onClick={() => { selected = row.n; }}>{row.n}</li></List></ul>
  <ol><List each={rows} as="row"><li><b if={selected === row.id}>{row.n}</b><Row active={row.id === selected} /></li></List></ol>
  <nav><List each={tabs} as="tab"><a class={{ now: index === at, other: tab !== picked }} onClick={() => { at = index; picked = tab; }}>{tab.name}</a></List></nav>
  <p if={selected === 4}>four</p>
</main>`,
  });
  const ran: number[] = (globalThis as any).ran = [];
  try {
    expect((await fx.hydrate()).errors).toEqual([]);
    const shown = () => [...document.querySelectorAll('li.on, ol li, a.now, a:not(.other), p')].map((el) => el.textContent).join(' ');
    const click = (sel: string) => { ran.length = 0; $(sel)!.click(); return [...new Set(ran)].sort().join(' '); };
    expect(shown()).toBe('1 1on off off off a');
    expect(click('ul li:nth-child(3)')).toBe('1 3');
    expect(shown()).toBe('3 off off 3on off a');
    expect(click('ul li:nth-child(4)')).toBe('3 4');
    expect(shown()).toBe('4 off off off 4on a four');
    expect(click('ul li:nth-child(4)')).toBe('');
    expect(click('a:nth-child(2)')).toBe('');
    expect(shown()).toBe('4 off off off 4on b four');
  } finally {
    delete (globalThis as any).ran;
    fx.cleanup();
  }
});

test('the HTML has what the script changed after it was shown', async () => {
  const error = spyOn(console, 'error').mockImplementation(() => {});
  const fx = await buildFixture({
    'src/components/Tell.pulse': '<script>props.onStart();</script><i>told</i>',
    'src/components/Say.pulse': '<b>{props.text}</b>',
    'src/pages/index.pulse': `<script>import Tell from '../components/Tell.pulse'; import Say from '../components/Say.pulse'; let told = 'no'; const loud = told + '!'; function start() { told = 'yes'; queueMicrotask(() => { throw new Error('later'); }); queueMicrotask(() => { told += '!'; }); }</script>
<Say text={told} /><Say text={loud} /><Tell onStart={start} />`,
  });
  try {
    expect(fx.app()).toContain('<b>yes!</b><b>yes!!</b><i>told</i>');
    expect(error.mock.calls.map(String)).toEqual(['Error: later']);
  } finally {
    error.mockRestore();
    fx.cleanup();
  }
});

test('it works with objects for class and style, hidden parts, fields, and in .soku files', async () => {
  const fx = await buildFixture({
    'src/Box.soku': `<script>
  let open = true, size = 1, name = 'Ana', runs = 0;
  const wide = size > 2, look = { width: size + 'px', color: wide ? 'red' : null };
  createEffect(() => { runs++; props.onSize(size); });
</script>
<p class="box" class={{ wide, [name]: open }} style="gap: 1px" style={look}>{size}</p>
<section if={open}><input bind:value={name} /><i>{name}/{size}</i><button id="in" onClick={() => size++}>in</button></section>
<em else>closed {name}</em>
<button id="toggle" onClick={() => open = !open}>toggle</button><button id="grow" onClick={() => { size++; size++; }}>grow</button>`,
    'src/pages/index.soku': "<script>\n  import Box from '../Box.soku';\n  let last = 0, times = 0;\n</script>\n<main><Box onSize={(size) => { last = size; times++; }} /><b>{last}:{times}</b></main>",
  });
  const box = () => $('p.box') as HTMLElement, look = () => [box().className.replace(/ ?p[sd]-\S+/g, ''), box().style.cssText.replaceAll(' ', ''), box().textContent, $('b')!.textContent];
  try {
    expect((await fx.hydrate()).errors).toEqual([]);
    expect(look()).toEqual(['Ana box', 'width:1px;', '1', '1:1']);
    // Two changes in one click are one for an effect and for the parent.
    $('#grow')!.click();
    expect([...look(), $('i')!.textContent]).toEqual(['wide Ana box', 'width:3px;color:red;', '3', '3:2', 'Ana/3']);
    const input = $('input') as HTMLInputElement;
    input.value = 'Bo';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await tick(); // As above: `bind:` has a listener of its own.
    expect([look()[0], $('i')!.textContent]).toEqual(['wide Bo box', 'Bo/3']);
    // A hidden part is made again, with the newest state.
    $('#toggle')!.click();
    expect([look()[0], $('section'), $('em')!.textContent]).toEqual(['wide box', null, 'closed Bo']);
    $('#grow')!.click();
    $('#toggle')!.click();
    expect([$('input') === input, $<HTMLInputElement>('input')!.value, $('i')!.textContent, $('em')]).toEqual([false, 'Bo', 'Bo/5', null]);
    $('#in')!.click();
    expect(look()).toEqual(['wide Bo box', 'width:6px;color:red;', '6', '6:4']);
  } finally {
    fx.cleanup();
  }
});

test('the default of a prop, read in a handler, does not end the event either', async () => {
  const fx = await buildFixture({
    'src/Child.pulse': `<script>
  const { label = ['n', props.n].join('') } = props;
  let told = '';
</script>
<button onClick={() => { props.onAdd(); told = label; props.onAdd(); }}>{told}</button>`,
    'src/pages/index.pulse': `<script>
  import Child from '../Child.pulse';
  let n = 0, seen = '';
  createEffect(() => { seen += n; });
</script>
<main><Child n={n} onAdd={() => n++} /><b>{seen}</b></main>`,
  });
  try {
    expect((await fx.hydrate()).errors).toEqual([]);
    $('button')!.click();
    expect([$('button')!.textContent, $('b')!.textContent]).toEqual(['n1', '02']);
  } finally {
    fx.cleanup();
  }
});

describe('what becomes state', () => {
  const declared = async (script: string, template: string) => {
    const code = await compile(`<script>${script}</script>${template}`);
    return { state: [...code.matchAll(/, _\$set_(\w+)\]/g)].map((m) => m[1]), follows: [...code.matchAll(/(\w+) = _\$(?:const|made)/g)].map((m) => m[1]).filter((name) => !name!.startsWith('_')) };
  };

  test('only a let that changes later, and that something other than a handler reads', async () => {
    expect(await declared(`let shown = 0, never = 1, start = 2, drag = 3, timer; start++;
      const text = 'a', double = never * 2, label = shown + text;
      createEffect(() => { clearTimeout(timer); timer = setTimeout(() => {}, shown); });
      function go() { shown++; drag++; }
      function reset() { return () => { shown = 0; }; }
      const clear = reset(), tools = { get: () => shown };`,
    '<b>{shown}{never}{start}{text}{double}{label}</b><button onClick={() => { go(); if (drag > 5) drag = 0; }}>+</button>')).toEqual({ state: ['shown'], follows: ['label'] });
  });

  test('++ keeps the old value only where somebody uses it', async () => {
    const steps = (handler: string) => compile(`<script>let a = 0, b = 0;</script><p onClick={${handler}}>{a}{b}</p>`);
    for (const handler of ['() => a++', '() => { a++; for (b++; b < 3; b++, a++); a++, b--; }', '() => { b = ++a; }']) expect(await steps(handler)).not.toContain('_$old');
    for (const handler of ['() => { b = a++; }', '() => { b = (a++, a++); }', '() => { while (a++ < 3); }']) expect(await steps(handler)).toContain('let _$old;');
  });

  test('state that is only compared with a part of a row, or with a text or number', async () => {
    const reads = async (expression: string, state = 'let selected = 1') => {
      const code = await compile(`<script>${state}, other = 2; const list = [], make = (x) => x;</script><List each={list} as="row"><i title={${expression}} onClick={() => { ${state.startsWith('let selected') ? 'selected = 5;' : 'n++;'} other = 6; }}>x</i></List>`);
      return [...new Set(code.match(/(?<!_\$set_)\bselected\([^()]*\)/g))].join(' ');
    };
    for (const [expression, read] of Object.entries({
      'row.id === selected': 'selected(row.id)', 'selected !== row.user.id ? 1 : 2': 'selected(row.user.id)', 'row === selected && "on"': 'selected(row)', 'index === selected': 'selected(index)',
      "selected === 'a' ? 1 : selected === 2": "selected('a') selected(2)", '`${row.id === selected} ${selected}`': 'selected(row.id) selected()',
      // `==` also counts "1" as 1. The others are not read, or not for this alone.
      'row.id == selected': 'selected()', 'row[0] === selected': 'selected()', 'make(row) === selected': 'selected()', 'other === selected': 'selected()', 'row.id === selected + 1': 'selected()',
      'row.ids.some((id) => id === selected)': 'selected()', 'row.all.some((row) => row.id === selected)': 'selected()', 'list === selected': 'selected()',
    })) expect(`${expression}: ${await reads(expression)}`).toBe(`${expression}: ${read}`);
    // Only a `let` knows who compares it with what.
    expect(await reads('row.id === selected', 'const [selected, setSelected] = createSignal(1); let n = 1')).toBe('selected()');
    expect(await reads('row.id === selected', 'let n = 1; const selected = n + 1; n++; let last = 1')).toBe('selected()');
  });

  test('a const that starts something is made once', async () => {
    expect(await declared(`let n = 0;
      const timer = setTimeout(() => {}, n), other = window.setInterval(() => {}, n), answer = fetch('/' + n), chart = new Chart(n);
      const date = new Date(n), size = new Intl.NumberFormat(n);`,
    '<b>{date}{size}{chart}{answer}</b><button onClick={() => n++}>+</button>')).toEqual({ state: ['n'], follows: ['date', 'size'] });
  });

  test('an object does not follow what only its functions read', async () => {
    expect(await declared('let n = 0; const twice = (x) => x * 2, box = { get: () => twice(n) }, now = { value: twice(n) };', '<b>{box.get()}{now.value}</b><button onClick={() => n++}>+</button>'))
      .toEqual({ state: ['n'], follows: ['now'] });
  });

  test('a let that a component gets or a child changes', async () => {
    expect((await declared("import Card from './Card.pulse'; let a = 0, b = 0, c = 0;", '<Card a={a} onAdd={() => b++} /><button onClick={() => { a++; c++; }}>{b}</button>')).state).toEqual(['a', 'b']);
  });

  test('a component that calls createSignal, createMemo or createSelector works as before', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    for (const old of ['const [n, setN] = createSignal(1); const start = n();', 'let n = 1; const start = n, double = createMemo(() => start);', 'let n = 1; const start = n, isOne = createSelector(() => start);',
      "import { createSignal as signal } from 'sokudo/runtime'; let n = 1; const [m, setM] = signal(1); const start = m();"]) {
      const code = await compile(`<script>${old} let x = start;</script><p onClick={() => { x++; }}>{x}{start}</p>`);
      expect(code).toContain(old.replace(/^import.*?; /, ''));
      expect(code).not.toContain('_$state');
    }
    const messages = warn.mock.calls.map(String);
    warn.mockRestore();
    expect(messages).toHaveLength(4);
    expect(messages[0]).toContain('x changes here, but it is not a signal, so the page keeps showing the first value. Use const [x, setX] = createSignal(…), or write the whole component without createSignal');
    // A name of the component's own is not one of ours.
    expect(await compile('<script>let n = 1; const createSignal = () => n; createSignal();</script><p onClick={() => { n++; }}>{n}</p>')).toContain('_$state(1)');
  });
});

describe('what cannot work says so', () => {
  test('assigning to a const', async () => {
    for (const [script, template] of [
      ['let n = 1; const double = n * 2; function set() { double = 3; }', '<p onClick={() => n++}>{double}</p>'],
      ['let n = 1; const double = n * 2;', '<p onClick={() => { n++; double++; }}>{double}</p>'],
    ]) await expect(compile(`<script>${script}</script>${template}`)).rejects.toThrow('double is a const, so it cannot be assigned. For a value that can change, use let');
  });

  test('a var gets a warning, and a change inside an object does not need one', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    await compile('<script>var n = 0; const o = { on: false };</script><p onClick={() => { n++; o.on = true; }}>{n}{o.on}</p>');
    const messages = warn.mock.calls.map(String);
    warn.mockRestore();
    expect(messages).toEqual([
      expect.stringContaining('n changes here, but it is declared with var, so the page keeps showing the first value. Use let'),
    ]);
  });
});
