/** `when(value, …)` runs after a change, and only when the value is really different (docs/decisions/0020). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { buildFixture, $, tick, type Fixture, until } from './helpers/fixture';
import { ComponentCompiler } from '../src/server/component-compiler';
import { createDefaultConfig } from '../src/bundler/types';

const compile = (source: string) => new ComponentCompiler(createDefaultConfig({ root: '/app' })).compile('/app/src/components/A.soku', source);

const FILES = {
  'src/lib/store.js': `export const store = { items: [], found: '', async search(text) { await null; this.found = text + '!'; }, get size() { return this.items.length; } };
export const add = () => { store.items.push(1); };
export const stopped = (value, signal) => { store.found = value + String(signal.aborted); };
export const note = (value) => { store.found = 'n' + value; };
`,
  'src/components/Child.soku': '<script>let runs = 0; when(props.item.n, () => runs++);</script><i>{runs}</i>',
  'src/components/Row.soku': '<script>when(props.item.n, (n) => { props.log.push(n); props.onRun(); });</script><i>{props.item.n}</i>',
  'src/components/Part.soku': '<script>when(props.n, (n, signal) => { props.log.push(`+${n}`); signal.addEventListener("abort", () => props.log.push(`-${n}`)); });</script><i>{props.n}</i>',
};
const store = "import { store, add, stopped, note } from '../lib/store.js';";
const use = (...names: string[]) => names.map((name) => `import ${name} from '../components/${name}.soku';`).join(' ');

/** Script, template, and what <b> shows at first and after each of three clicks on the button. */
const CASES: Record<string, [script: string, template: string, shown: string]> = {
  // When it runs.
  'a let': ["let n = 1, log = ''; when(n, (now) => { log += now; });", '<b>{n}:{log}</b><button onClick={() => n++}>+</button>', '1: 2:2 3:23 4:234'],
  'not for the same value': ["let n = 1, runs = 0; when(n, () => runs++);", '<b>{n}{runs}</b><button onClick={() => { n = 1; }}>+</button>', '10 10 10 10'],
  'not for a change that is undone in the same event': ['let n = 1, runs = 0; when(n, () => runs++);', '<b>{n}{runs}</b><button onClick={() => { n = 5; n = 1; }}>+</button>', '10 10 10 10'],
  'once for one event': ['let n = 1, runs = 0; when(n, () => runs++);', '<b>{n}{runs}</b><button onClick={() => { n++; n++; }}>+</button>', '10 31 52 73'],
  'NaN is the same as NaN': ['let n = NaN, runs = 0; when(n, () => runs++);', '<b>{runs}</b><button onClick={() => { n = n + 1; }}>+</button>', '0 0 0 0'],
  'a number that becomes NaN': ['let n = 1, runs = 0; when(n, () => runs++);', '<b>{runs}</b><button onClick={() => { n = NaN; }}>+</button>', '0 1 1 1'],
  'an expression': ['let n = 0, runs = 0; when(n > 1, () => runs++);', '<b>{n}{runs}</b><button onClick={() => n++}>+</button>', '00 10 21 31'],
  'several values': ["let a = 1, b = 1, log = ''; when([a, b], ([x, y]) => { log += `${x}${y},`; });", '<b>{log}</b><button onClick={() => { if (a > b) b = a; else a++; }}>+</button>', '- 21, 21,22, 21,22,32,'],
  'a const': ["let n = 0, runs = 0; const half = Math.floor(n / 2); when(half, () => runs++);", '<b>{n}{runs}</b><button onClick={() => n++}>+</button>', '00 10 21 31'],
  'a function of the script': ['let n = 0, runs = 0; const isBig = () => n > 1; when(isBig(), () => runs++);', '<b>{n}{runs}</b><button onClick={() => n++}>+</button>', '00 10 21 31'],
  'a function of the script as what to do': ["let n = 1, log = ''; const save = (now) => { log += now; }; when(n, save);", '<b>{log}</b><button onClick={() => n++}>+</button>', '- 2 23 234'],
  'a value that nothing else shows': ['let n = 1, runs = 0; when(n, () => runs++);', '<b>{runs}</b><button onClick={() => n++}>+</button>', '0 1 2 3'],
  'a text that turns into an object and back': ["let v = 'a', runs = 0; when(v, () => runs++);", '<b>{runs}</b><button onClick={() => { v = v === "a" ? { v } : "a"; }}>+</button>', '0 1 2 3'],

  // Inside objects.
  'a list that grows': ['let list = [], runs = 0; when(list, () => runs++);', '<b>{list.length}{runs}</b><button onClick={() => list.push(1)}>+</button>', '00 11 22 33'],
  'something deep in it': ['let user = { a: { list: [{ n: 1 }] } }, runs = 0; when(user, () => runs++);', '<b>{runs}</b><button onClick={() => { user.a.list[0].n++; }}>+</button>', '0 1 2 3'],
  'not for another object': ['let list = [], other = [], runs = 0; when(list, () => runs++);', '<b>{runs}{other.length}</b><button onClick={() => other.push(1)}>+</button>', '00 01 02 03'],
  'not for a new object with the same in it': ['let user = { name: "a", tags: [1] }, runs = 0; when(user, () => runs++);', '<b>{runs}</b><button onClick={() => { user = { name: "a", tags: [1] }; }}>+</button>', '0 0 0 0'],
  'an item that is gone, and its place is empty': ['let list = [1, 2, 3], runs = 0; when(list, () => runs++);', '<b>{runs}</b><button onClick={() => { delete list[runs]; }}>+</button>', '0 1 2 3'],
  'another order of a list': ['let list = [1, 2], runs = 0; when(list, () => runs++);', '<b>{runs}</b><button onClick={() => list.reverse()}>+</button>', '0 1 2 3'],
  'a name that comes, with the same number of names': ['let o = { a: 1 }, runs = 0; when(o, () => runs++);', '<b>{runs}</b><button onClick={() => { if (o.a) { delete o.a; o.b = 1; } else { delete o.b; o.a = 1; } }}>+</button>', '0 1 2 3'],
  'a Map': ['const map = new Map([["a", { n: 1 }]]); let runs = 0; when(map, () => runs++);', '<b>{runs}</b><button onClick={() => { map.get("a").n++; }}>+</button>', '0 1 2 3'],
  'a Set': ['const set = new Set(); let runs = 0; when(set, () => runs++);', '<b>{runs}</b><button onClick={() => set.add(1)}>+</button>', '0 1 1 1'],
  'a Date': ['const day = new Date(0); let runs = 0; when(day, () => runs++);', '<b>{runs}</b><button onClick={() => day.setDate(day.getDate() + 1)}>+</button>', '0 1 2 3'],
  'an array and an object are not the same': ['let v = [], runs = 0; when(v, () => runs++);', '<b>{runs}</b><button onClick={() => { v = Array.isArray(v) ? {} : []; }}>+</button>', '0 1 2 3'],
  'an object of a class': ['class Todo { done = false; } const todo = new Todo(); let runs = 0; when(todo, () => runs++);', '<b>{runs}</b><button onClick={() => { todo.done = !todo.done; }}>+</button>', '0 1 2 3'],
  'another object of a class': ['class Todo { done = false; } let todo = new Todo(), runs = 0; when(todo, () => runs++);', '<b>{runs}</b><button onClick={() => { todo = new Todo(); }}>+</button>', '0 1 2 3'],
  'another function': ['let fn = () => 1, runs = 0; when([fn], () => runs++);', '<b>{runs}</b><button onClick={() => { fn = () => 1; }}>+</button>', '0 1 2 3'],
  'objects that point at each other': ['const a = { n: 1 }, b = { a }; a.b = b; let runs = 0; when(a, () => runs++);', '<b>{runs}</b><button onClick={() => { a.b.a.n++; }}>+</button>', '0 1 2 3'],
  'an object that points at itself, and then a number there': ['const a = {}; a.me = a; let runs = 0; when(a, () => runs++);', '<b>{runs}</b><button onClick={() => { a.me = a.me === a ? 0 : a; }}>+</button>', '0 1 2 3'],
  'an object without a prototype': ['const make = (n) => Object.assign(Object.create(null), { n }); let o = make(1), k = 0, runs = 0; when(o, () => runs++);', '<b>{runs}{k}</b><button onClick={() => { o = make(++k > 2 ? 2 : 1); }}>+</button>', '00 01 02 13'],
  'an element is only itself': ['let runs = 0; const item = { n: 1, el: document.body }; when(item, () => runs++);', '<b>{runs}</b><button onClick={() => { document.body.stamp = Math.random(); item.n++; item.n--; }}>+</button>', '0 0 0 0'],
  'an item of a list': ['let list = [{ n: 1 }, { n: 1 }], runs = 0; const first = list[0]; when(first, () => runs++);', '<b>{runs}</b><button onClick={() => { list[1].n++; if (list[1].n > 2) list[0].n++; }}>+</button>', '0 0 1 2'],

  // What it does.
  'it changes a let': ["let n = 1, double = 2; when(n, () => { double = n * 2; });", '<b>{n}{double}</b><button onClick={() => n++}>+</button>', '12 24 36 48'],
  'it changes an object': ['let n = 1; const log = []; when(n, (now) => log.push(now));', '<b>{log.join("")}</b><button onClick={() => n++}>+</button>', '- 2 23 234'],
  'what it reads is not followed': ['let n = 1, k = 0, runs = 0; when(n, () => { runs += 1 + k * 0; });', '<b>{runs}{k}</b><button onClick={() => k++}>+</button>', '00 01 02 03'],
  'it does not run for what it changes itself': ["let n = 1, runs = 0; when(n, () => { n++; runs++; });", '<b>{n}{runs}</b><button onClick={() => n++}>+</button>', '10 31 52 73'],
  'the same inside an object': ['let list = [2], runs = 0; when(list, () => { list.sort(); runs++; });', '<b>{list.join("")}{runs}</b><button onClick={() => list.push(1)}>+</button>', '20 121 1122 11123'],
  'one starts another': ['let a = 1, b = 1, c = 1; when(b, () => { c = b * 2; }); when(a, () => { b = a * 2; });', '<b>{a}{b}{c}</b><button onClick={() => a++}>+</button>', '111 248 3612 4816'],
  'in the order they are written': ["let a = 1, b = 1, log = ''; when(b, () => { log += 'b'; }); when(a, () => { log += 'a'; });", '<b>{log}</b><button onClick={() => { a++; b++; }}>+</button>', '- ba baba bababa'],
  'null in it': ['let user = { name: null }, runs = 0; when(user, () => runs++);', '<b>{runs}</b><button onClick={() => { user.name = user.name ? null : "a"; }}>+</button>', '0 1 2 3'],
  'a list that is longer, with nothing more in it': ['let list = [], runs = 0; when(list, () => runs++);', '<b>{runs}</b><button onClick={() => { list.length++; }}>+</button>', '0 1 2 3'],
  'the same values, in another object': ['let list = [[1], 2], runs = 0; when(list, () => runs++);', '<b>{runs}</b><button onClick={() => { list = list.length === 2 ? [[1, 2]] : [[1], 2]; }}>+</button>', '0 1 2 3'],
  'another one of two objects with the same in them': ['const a = { n: 1 }, b = { n: 1 }; let list = [a, b, a], runs = 0; when(list, () => runs++);', '<b>{runs}</b><button onClick={() => { list = [a, b, list[2] === a ? b : a]; }}>+</button>', '0 1 2 3'],
  'one object in two places, and then one for each': ['const tags = [1]; let list = [{ tags }, { tags }], runs = 0; when(list, () => runs++);', '<b>{runs}</b><button onClick={() => { list[0].tags = [1]; }}>+</button>', '0 1 1 1'],
  'each sees what the one before it changed': ["let a = 1, b = 1, log = ''; when(a, () => { b = 10 * a; }); when([a, b], ([x, y]) => { log += `${x}-${y} `; });", '<b>{log.trim().replaceAll(" ", ",")}</b><button onClick={() => a++}>+</button>', '- 2-20 2-20,3-30 2-20,3-30,4-40'],
  'the page is already new': ["let n = 1, seen = ''; let box; when(n, () => { seen = document.querySelector('i').textContent; });", '<b>{seen}</b><i>{n}</i><p if={n > 1}>x</p><button onClick={() => n++}>+</button>', '- 2 3 4'],
  'an element that comes with what another one changed': ["let n = 1, open = false, seen = ''; when(n, () => { open = !open; }); when([n, open], () => { seen += document.querySelector('em') ? 'yes' : 'no'; });", '<b>{seen}</b><em if={open}>x</em><button onClick={() => n++}>+</button>', '- yes yesno yesnoyes'],
  'an element that comes with the change': ["let open = false, seen = ''; when(open, () => { seen = document.querySelector('em') ? 'yes' : 'no'; });", '<b>{seen}</b><em if={open}>x</em><button onClick={() => { open = !open; }}>+</button>', '- yes no yes'],
  'the page also has what an effect changed': ["let n = 1, twice = 2, seen = ''; createEffect(() => { twice = n * 2; }); when(n, () => { seen = document.querySelector('i').textContent; });", '<b>{seen}</b><i>{twice}</i><button onClick={() => n++}>+</button>', '- 4 6 8'],
  'a change that an effect undoes': ['let n = 1, k = 0, runs = 0; createEffect(() => { if (n === 5) n = 1; }); when(n, () => runs++);', '<b>{n}{runs}{k}</b><button onClick={() => { n = 5; k++; }}>+</button>', '100 101 102 103'],
  'a when in a when': ["let a = 1, b = 1, k = 0, log = ''; when(a, (x) => { when(b, (y) => { log += `${x}${y},`; }); });", '<b>{log}</b><button onClick={() => { k++; if (k !== 2) a++; if (k !== 1) b++; }}>+</button>', '- - 22, 22,'],
  'a when in a function': ['let a = 1, runs = 0; const start = () => { when(a, () => runs++); }; start();', '<b>{runs}</b><button onClick={() => a++}>+</button>', '0 1 2 3'],
  'an effect follows what it changes': ["let n = 1, seen = ''; const log = []; createEffect(() => { seen = log.join(''); }); when(n, (now) => { log.push(now); });", '<b>{seen}</b><button onClick={() => n++}>+</button>', '- 2 23 234'],

  // Other files and components.
  'a store': [`${store} let first = store.items.length, runs = 0; when(store.items, () => runs++);`, '<b>{store.items.length - first}{runs}</b><button onClick={() => add()}>+</button>', '00 11 22 33'],
  'a getter of a store': [`${store} let first = store.size, log = ''; when(store.size, (now) => { log += now - first; });`, '<b>{log}</b><button onClick={add}>+</button>', '- 1 12 123'],
  'a function of another file as what to do': [`${store} let n = 1; store.found = ''; when(n, note);`, '<b>{store.found}</b><button onClick={() => n++}>+</button>', '- n2 n3 n4'],
  'the signal for a function of another file': [`${store} let n = 1; store.found = ''; when(n, stopped);`, '<b>{store.found}</b><button onClick={() => n++}>+</button>', '- 2false 3false 4false'],
  'a prop': [`${use('Child')} let item = { n: 1 };`, '<b><Child item={item} /></b><button onClick={() => { item.n++; }}>+</button>', '0 1 2 3'],
  'many at the same time': [`${use('Row')} let runs = 0, seen = 0; const log = [], list = Array.from({ length: 150 }, () => ({ n: 1 })); createEffect(() => { seen = log.length; });`, '<b>{runs}:{log.length}:{seen}</b><List each={list} as="x"><Row item={x} log={log} onRun={() => { runs++; }} /></List><button onClick={() => { list.forEach((x) => { x.n++; }); }}>+</button>', '0:0:0 150:150:150 300:300:300 450:450:450'],
  'with signals': ["const [n, setN] = createSignal(1), [log, setLog] = createSignal(''); when(n(), (now) => setLog(log() + now));", '<b>{log}</b><button onClick={() => setN(n() + 1)}>+</button>', '- 2 23 234'],
  'a signal by its name': ["const [n, setN] = createSignal(1), [log, setLog] = createSignal(''); when(n, (now) => setLog(log() + now));", '<b>{log}</b><button onClick={() => setN(n() + 1)}>+</button>', '- 2 23 234'],
  'imported by name': ["import { when as after } from 'sokudo'; let n = 1, runs = 0; after(n, () => runs++);", '<b>{runs}</b><button onClick={() => n++}>+</button>', '0 1 2 3'],
  'a variable that is called when': ['let when = 1;', '<b>{when}</b><button onClick={() => when++}>+</button>', '1 2 3 4'],

  // Stopping.
  'the signal stops at the next change': ["let n = 1; const log = []; when(n, (now, signal) => { log.push(now); signal.addEventListener('abort', () => log.push('x')); });", '<b>{log.join("")}</b><button onClick={() => n++}>+</button>', '- 2 2x3 2x3x4'],
  'and not when the value is the same': ['let n = 1, k = 0; const log = []; when(n, (now, signal) => { log.push(now); signal.onabort = () => log.push("x"); });', '<b>{log.join("")}{k}</b><button onClick={() => { if (k++) { n = 5; n = 2; } else n = 2; }}>+</button>', '0 21 22 23'],
  'and when its component goes': [`${use('Part')} let list = [{ n: 1 }]; const log = [];`, '<b>{log.join("")}</b><List each={list} as="x"><Part n={x.n} log={log} /></List><button onClick={() => { if (list[0]?.n > 1) list.pop(); else if (list[0]) list[0].n++; }}>+</button>', '- +2 +2-2 +2-2'],
  'in a hidden part of a <Show> it waits': [`${use('Part')} let n = 1; const log = [];`, '<b>{log.join("")}</b><Show when={n % 2 === 1}><Part n={n} log={log} /></Show><button onClick={() => n++}>+</button>', '- - +3 +3'],
  'an if that hides it ends it, and it starts again with the next part': [`${use('Part')} let n = 1; const log = [];`, '<b>{log.join("")}</b><Part if={n !== 2} n={n} log={log} /><button onClick={() => n++}>+</button>', '- - - +4'],
  'a component that goes with the same change': [`${use('Part')} let n = 1, isOn = true; const log = []; createEffect(() => { if (n > 1) isOn = false; });`, '<b>{log.length}{isOn ? 1 : 0}</b><List each={isOn ? [n] : []} as="x"><Part n={x} log={log} /></List><button onClick={() => n++}>+</button>', '01 00 00 00'],
  'onCleanup in it': ["let n = 1; const log = []; when(n, (now) => { log.push(now); onCleanup(() => log.push('x')); });", '<b>{log.join("")}</b><button onClick={() => n++}>+</button>', '- 2 2x3 2x3x4'],
};

describe('what the page shows', () => {
  const names = Object.keys(CASES);
  let fx: Fixture;
  beforeAll(async () => {
    fx = await buildFixture({ ...FILES, ...Object.fromEntries(names.map((name, i) => [`src/pages/w${i}.soku`, `<script>${CASES[name]![0]}</script>\n<main>${CASES[name]![1]}</main>`])) });
  }, 30_000);
  afterAll(() => fx.cleanup());
  names.forEach((name, i) => test(name, async () => {
    const { errors } = await fx.hydrate(`w${i}`), { error } = console;
    console.error = (...parts: unknown[]) => { errors.push(parts.map(String).join(' ')); };
    await tick();
    const seen = [$('b')!.textContent];
    // Everything has run when the click returns.
    for (let click = 0; click < 3; click++) seen.push(($('button')!.click(), $('b')!.textContent));
    console.error = error;
    expect({ seen, errors }).toEqual({ seen: CASES[name]![2].split(' ').map((text) => (text === '-' ? '' : text)), errors: [] });
  }));
});

/** What <b> shows at first and some time after each of three clicks, and the errors. */
const LATER: Record<string, [script: string, template: string, shown: string, errors?: string[]]> = {
  'what comes after an await': ["let n = 1, text = ''; when(n, async (now) => { await null; text += now; });", '<b>{text}</b><button onClick={() => n++}>+</button>', '- 2 23 234'],
  'an old answer that comes last': ["let q = 1, found = 0; const ask = (x) => new Promise((done) => setTimeout(() => done(x * 10), x % 2 ? 1 : 6)); when(q, async (x, signal) => { const answer = await ask(x); if (!signal.aborted) found = answer; });", '<b>{found}</b><button onClick={() => { q++; setTimeout(() => { q++; }); }}>+</button>', '0 30 50 70'],
  'a store that searches, from when': [`${store} let q = 1; store.found = ''; when(q, (x) => store.search(x));`, '<b>{store.found}</b><button onClick={() => q++}>+</button>', '- 2! 3! 4!'],
  'a timer': ['let n = 1, saved = 0; when(n, () => { const timer = setTimeout(() => saved++, 2); onCleanup(() => clearTimeout(timer)); });', '<b>{n}{saved}</b><button onClick={() => { n++; setTimeout(() => n++); }}>+</button>', '10 31 52 73'],
  'an error': ["let n = 1, k = 0; when(n, () => { k++; throw new Error('no'); });", '<b>{n}{k}</b><button onClick={() => n++}>+</button>', '10 21 32 43', ['no', 'no', 'no']],
  'a promise that fails': ["let n = 1; when(n, async () => { await null; throw new Error('no'); });", '<b>{n}</b><button onClick={() => n++}>+</button>', '1 2 3 4', ['no', 'no', 'no']],
  'work that was stopped has not failed': ["let n = 1; when(n, (now, signal) => new Promise((done, fail) => { signal.onabort = () => fail(signal.reason); }));", '<b>{n}</b><button onClick={() => n++}>+</button>', '1 2 3 4', []],
  'an error in what it watches': ['let user = { name: "a" }, runs = 0; when(user.name, () => runs++);', '<b>{runs}{user ? 1 : 0}</b><button onClick={() => { user = user ? null : { name: "b" }; }}>+</button>', '01 00 11 10', ['null', 'null']],
  'an error, and then the value from before it': ["let on = false; when(on, () => { throw new Error('no'); });", '<b>{on ? 1 : 0}</b><button onClick={() => { on = !on; }}>+</button>', '0 1 0 1', ['no', 'no', 'no']],
  'an effect that changes what it watches, and does not read what it changes': ['let isDone = false; const a = [], b = [], c = []; createEffect(() => { b.push(a.length); }); when(b, () => { c.push(1); });', '<b>{a.length}{b.length > 1 && c.length > 0 ? 1 : 0}</b><button onClick={() => a.push(1)}>+</button>', '00 11 21 31'],
  'it removes what it watches': ['let user = { name: "a" }, n = 1, runs = 0; when(user.name, () => { user = null; }); when(n, () => runs++);', '<b>{user ? 1 : 0}{runs}</b><button onClick={() => { setTimeout(() => { n++; user = user && { name: "b" }; }); }}>+</button>', '10 01 02 03', ['null', 'null']],
  'an error does not reach the code that made the change': ['const [user, setUser] = createSignal({ name: "a" }), [k, setK] = createSignal(0); when(user().name, () => { setUser(null); });', '<b>{k}</b><button onClick={() => { setUser({ name: "b" }); setK(k() + 1); }}>+</button>', '0 1 2 3', Array(6).fill('null')],
  'another one after an error': ["let n = 1, runs = 0; when(n, () => { throw new Error('no'); }); when(n, () => runs++);", '<b>{runs}</b><button onClick={() => n++}>+</button>', '0 1 2 3', ['no', 'no', 'no']],
  'two that change each other forever': ['let a = 1, b = 1, k = 0; when(a, () => { b++; }); when(b, () => { a++; });', '<b>{k}</b><button onClick={() => { if (!k++) a++; }}>+</button>', '0 1 2 3', ['Endless loop']],
};

describe('what comes later, and errors', () => {
  const names = Object.keys(LATER);
  let fx: Fixture;
  beforeAll(async () => {
    fx = await buildFixture({ ...FILES, ...Object.fromEntries(names.map((name, i) => [`src/pages/v${i}.soku`, `<script>${LATER[name]![0]}</script>\n<main>${LATER[name]![1]}</main>`])) });
  }, 30_000);
  afterAll(() => fx.cleanup());
  names.forEach((name, i) => test(name, async () => {
    const [, , shown, expected = []] = LATER[name]!, errors: string[] = [], log = console.error;
    console.error = (...parts: unknown[]) => { errors.push(parts.map(String).join(' ')); };
    try {
      await fx.hydrate(`v${i}`);
      console.error = (...parts: unknown[]) => { errors.push(parts.map(String).join(' ')); };
      const text = () => $('b')!.textContent, seen = [text()], right = shown.split(' ').map((text) => (text === '-' ? '' : text));
      for (let click = 1; click <= 3; click++) {
        $('button')!.click();
        await Bun.sleep(15);
        await until(text, right[click]!);
        seen.push(text());
      }
      expect(seen).toEqual(right);
      expect(errors.length, errors.join('\n')).toBe(expected.length);
      expected.forEach((text, n) => expect(errors[n]).toContain(text));
    } finally {
      console.error = log;
    }
  }));
});

test('the server does not run it, and its HTML has what the script made', async () => {
  const fx = await buildFixture({ 'src/pages/index.soku': '<script>let n = 1, runs = 0; when(n, () => runs++); n = 2;</script><b onClick={() => n++}>{n}{runs}</b>' });
  try {
    expect(fx.app()).toContain('>2<!---->0<');
    await fx.hydrate();
    expect($('b')!.textContent).toBe('21');
  } finally {
    fx.cleanup();
  }
});

test('wrong use stops the build, and says what to write', async () => {
  const error = (script: string, template = '<p>{n}</p>') => compile(`<script>let n = 1; ${script}</script>${template}`).then(() => 'no error', (e) => e.message);
  const example = 'when(query, (text) => { … })';
  expect(await error('when(n);')).toContain(`write ${example}: first what to watch`);
  expect(await error('when(n, () => {}, true);')).toContain(`write ${example}`);
  expect(await error('when(...n, () => {});')).toContain(`write ${example}`);
  expect(await error('const run = when;')).toContain(`write ${example}`);
  expect(await error('when(() => n, () => {});')).toContain('when watches a value, and not a function');
  expect(await error('const isBig = () => n > 1; when(isBig, () => {});')).toContain('when watches a value, and isBig is a function. Write when(isBig(), …)');
  expect(await error('', '<p onClick={() => when(n, () => {})}>{n}</p>')).toContain('when(…) belongs in the script');
});

test('a prop that is called when still works', async () => {
  expect(await compile('<time>{when}</time>')).toContain('props.when');
});

test('a when that can never run gives a warning', async () => {
  const { warn } = console, compileWarnings = async (page: string) => {
    const messages: string[] = [];
    console.warn = (message: string) => { messages.push(message); };
    try { await compile(page); } finally { console.warn = warn; }
    return messages.join();
  };
  const warnings = (watched: string, change = '') => compileWarnings(`<script>import { store, user } from './store.js'; let n = 1; const limit = 5, fixed = { a: 1 }, list = [1], twice = n * 2, isBig = () => n > 1;\nwhen(${watched}, () => {});</script><b onClick={() => { n++; ${change} }}>{n}{twice}</b>`);
  // It can be a signal.
  expect(await compileWarnings("<script>import { useUser } from './user.js'; const user = useUser(), [n] = createSignal(1); when(user(), () => {});</script><b>{n}</b>")).toBe('');
  for (const watched of ['limit', 'fixed', 'fixed.a', 'window.innerWidth', '[limit, 5]']) expect(await warnings(watched)).toContain(`this when never runs: ${watched} is not state, and is not made from state (/app/src/components/A.soku:2:6)`);
  for (const watched of ['n', 'twice', 'limit + n', 'isBig()', 'props.n', 'store.n', 'user()', '[limit, n]']) expect({ watched, warnings: await warnings(watched) }).toEqual({ watched, warnings: '' });
  for (const watched of ['n', 'twice', 'limit + n', 'isBig()', 'list', 'list.length', 'props.n', 'store.n', 'user()', '[limit, n]']) expect({ watched, warnings: await warnings(watched, 'list.push(1);') }).toEqual({ watched, warnings: '' });
});

test('what only `when` reads is not state, and nothing follows it', async () => {
  const code = async (what: string) => (await compile(`<script>let n = 1, k = 0; const list = []; const save = () => { k++; send(k, list.length); }; when(n, ${what});</script><b onClick={() => { n++; list.push(1); }}>{n}{list.length}</b>`));
  for (const what of ['save', '() => { k++; send(k, list.length); }']) {
    const compiled = await code(what);
    expect(compiled).toContain('k = 0');
    expect(compiled).toContain('k++; ');
    expect(compiled).not.toContain('send(k, _$in');
  }
});
