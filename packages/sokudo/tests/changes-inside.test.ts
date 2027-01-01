/** `todos.push(todo)` and `todo.done = true` update the page. Random scripts are in plain-state-fuzz. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { buildFixture, $, tick, type Fixture, until } from './helpers/fixture';
import { ComponentCompiler } from '../src/server/component-compiler';
import { createDefaultConfig } from '../src/bundler/types';

const compile = (code: string) => new ComponentCompiler(createDefaultConfig({})).compile('src/components/A.soku', code);

const FILES = {
  // State in ordinary JavaScript, which other code changes.
  'src/lib/cart.js': `export const cart = { items: ['a'], total: 0 };
export let count = 0;
export function add(item = 'b') { cart.items.push(item); cart.total += 2; count++; }
export const size = () => cart.items.length;
export function broken() { cart.items.push('!'); throw new Error('on purpose'); }
export class Counter { n = 0; #hidden = 0; up() { this.n++; this.#hidden++; } get hidden() { return this.#hidden; } }
const listeners = []; export const listen = (fn) => { listeners.push(fn); }; export const tellLater = () => { setTimeout(tell); }; export const tell = () => { cart.total += 5; listeners.forEach((fn) => fn(cart.total)); };
export const tally = { rows: 0 }; export const tap = (x) => { tally.rows++; return x.n; };
let made = 0; export const makeBox = (user) => { const id = ++made; return { name: user.name, id: () => id }; }; export const nextId = () => ++made; export const makeEditor = (user) => ({ id: ++made, name: user.name, text() { return this.name; } });
export const upper = (list) => list.map((x) => x.toUpperCase());`,
  'src/components/Show2.soku': '<i>{props.item.name}{props.item.tags.length}</i>',
  'src/components/Edit.soku': '<button onClick={() => { props.item.name += "!"; props.item.tags.push(1); }}>edit</button><u>{props.item.name}</u>',
  'src/components/Call.soku': '<button onClick={() => props.onSave("s")}>call</button>',
  'src/components/Setup.soku': '<script>props.log.push(props.name);</script><s>{props.name}</s>',
  'src/components/New.soku': '<b>{new Kind(n).v}{new kit.Kind(n).v}</b><button onClick={() => onUp(new Kind(n).v)}>+</button>',
  'src/components/Bare.soku': '<b>{item.n}</b><button onClick={() => item.n++}>+</button>',
  'src/lib/shop.js': `export const shop = { items: [], async load() { await null; this.items.push(1); }, async fail() { await null; throw 1; } }; export const request = () => Object.assign(Promise.resolve(), { json: async () => 5 }); export const loadShop = () => shop.load(); export const five = async () => 5; export const kinds = (list) => Object.groupBy(list, (x) => (x % 2 ? "odd" : "even")); export const counter = () => { let i = 0; return () => ++i; }; export const big = (list) => list.find((x) => x > 900) ?? null; export const buy = () => { shop.items.push(2); };
const heard = []; export const hear = (fn) => { heard.push(fn); }; globalThis.shopTells = () => { setTimeout(() => { shop.items.push(3); heard.forEach((fn) => fn()); }); };
export const each = { map(fn) { return fn.call({ size: 7 }); } }; export function size() { shop.size = this.size; }`,
  'src/lib/basket.js': 'export const basket = { items: [1], get size() { return this.items.length; } }; export const put = () => { basket.items.push(1); };',
  'src/components/Buy.soku': `<script>import { put } from '../lib/basket.js';</script><button onClick={() => put()}>buy</button>`,
  'src/components/Old.soku': '<script>const [open, setOpen] = createSignal(true);</script><i>{open() && props.item.name}</i>',
};
const cart = "import { cart, add, size, count, broken, Counter, listen, tell, tellLater, nextId, makeEditor, makeBox, upper, tally, tap } from '../lib/cart.js';";
const use = (...names: string[]) => names.map((name) => `import ${name} from '../components/${name}.soku';`).join(' ');

/** Script, template, and what <b> shows at first and after each of three clicks on the button. */
const CASES: Record<string, [script: string, template: string, shown: string]> = {
  // What changes, and how.
  'push': ['let list = [1];', '<b>{list.length}</b><button onClick={() => list.push(1)}>+</button>', '1 2 3 4'],
  'push on a const': ['const list = [1];', '<b>{list.join()}</b><button onClick={() => { list.push(list.length + 1); }}>+</button>', '1 1,2 1,2,3 1,2,3,4'],
  'a whole array as text': ['const list = [1];', '<b>{list}</b><button onClick={() => list.push(2)}>+</button>', '1 1,2 1,2,2 1,2,2,2'],
  'a property': ["let user = { name: 'a' };", "<b>{user.name}</b><button onClick={() => user.name += 'b'}>+</button>", 'a ab abb abbb'],
  'a property of an array item': ['let list = [{ n: 1 }];', '<b>{list[0].n}</b><button onClick={() => list[0].n++}>+</button>', '1 2 3 4'],
  'through a name of its own': ['let user = { a: { n: 1 } };', '<b>{user.a.n}</b><button onClick={() => { const { a } = user; const same = a; same.n *= 2; }}>+</button>', '1 2 4 8'],
  'a property that comes and goes': ['const o = {};', "<b>{'x' in o ? 'yes' : 'no'}</b><button onClick={() => { if (o.x) delete o.x; else o.x = 1; }}>+</button>", 'no yes no yes'],
  'a pattern': ['const o = { a: 1, b: 2 };', '<b>{`${o.a}${o.b}`}</b><button onClick={() => { [o.a, o.b] = [o.b, o.a]; }}>+</button>', '12 21 12 21'],
  'an object pattern with a rest': ['const o = { a: 0, r: {} };', '<b>{`${o.a}${o.r.z ?? "-"}`}</b><button onClick={() => { ({ a: o.a, ...o.r } = { a: o.a + 1, z: 7 }); }}>+</button>', '0- 17 27 37'],
  'a loop that assigns to a property': ['const o = { a: 0 };', '<b>{o.a}</b><button onClick={() => { for (o.a of [1, o.a + 5]); }}>+</button>', '0 5 10 15'],
  'a number that becomes an object': ['let best = 0;', '<b>{best.n}</b><button onClick={() => { if (best) best.n++; else best = { n: 1 }; }}>+</button>', '- 1 2 3'],
  'a Map': ['const map = new Map();', '<b>{map.size}{[...map.keys()].join("")}</b><button onClick={() => map.set(map.size, 1)}>+</button>', '0 10 201 3012'],
  'a Set in an object': ['const o = { set: new Set([1]) };', '<b>{o.set.size}</b><button onClick={() => o.set.add(o.set.size + 1)}>+</button>', '1 2 3 4'],
  'a Date': ['const day = new Date(2020, 0, 1);', '<b>{day.getDate()}</b><button onClick={() => day.setDate(day.getDate() + 1)}>+</button>', '1 2 3 4'],
  'Object.assign': ['const o = { n: 0 };', '<b>{o.n}</b><button onClick={() => { Object.assign(o, { n: o.n + 1 }); }}>+</button>', '0 1 2 3'],
  'an optional call': ['let o = { list: [] };', '<b>{o.list.length}</b><button onClick={() => o?.list?.push(1)}>+</button>', '0 1 2 3'],
  'a class of the script': ['class Box { items = []; add(x) { this.items.push(x); return this; } } const box = new Box();', '<b>{box.items.length}</b><button onClick={() => box.add(1)}>+</button>', '0 1 2 3'],
  'new with a class in an object': ["import * as lib from '../lib/cart.js'; const o = { k: { Kind: class { n = 1; toString() { return 'first'; } } } }; let n = 0, seen = ''; createEffect(() => { seen = `${n}${new lib.Counter().n}${new o.k.Kind().n}`; });", '<b>{seen}{new lib.Counter().n}{new o.k.Kind().n}{new o.k.Kind}</b><button onClick={() => { n++; o.k.Kind = class { n = n + 1; toString() { return "text"; } }; }}>+</button>', '00101first 10202text 20303text 30404text'],
  'new with a class that a parent gives': [`${use('New')} let n = 1; class Kind { constructor(v) { this.v = v; } }`, '<New Kind={Kind} kit={{ Kind }} n={n} onUp={(v) => { n = v + 1; }} />', '11 22 33 44'],
  'a method of an object': ['const box = { n: 0, up() { this.n++; } };', '<b>{box.n}</b><button onClick={() => box.up()}>+</button>', '0 1 2 3'],
  'a function of the script': ['let list = [{ n: 1 }]; function up(item) { item.n++; }', '<b>{list[0].n}</b><button onClick={() => up(list[0])}>+</button>', '1 2 3 4'],
  'a function of the script as the handler': ['let list = []; const add = () => { list.push(1); };', '<b>{list.length}</b><button onClick={add}>+</button>', '0 1 2 3'],
  'a new value and a change in it': ['let list = [];', '<b>{list.length}</b><button onClick={() => { list = [...list, 1]; list.push(2); }}>+</button>', '0 2 4 6'],
  'a change that comes before a new value': ['let a = [], n = 0;', '<b>{`${a.length}${n}`}</b><button onClick={() => { a.push(1); n++; }}>+</button>', '00 11 22 33'],
  'a change that failed halfway': ['const list = [];', '<b>{list.length}</b><button onClick={() => { try { list.push(1); null.x = 1; } catch {} }}>+</button>', '0 1 2 3'],

  // Who reads it.
  'a const': ['let list = [{ done: false }, { done: false }, { done: false }]; const left = list.filter((x) => !x.done).length;', '<b>{left}</b><button onClick={() => { list[left - 1].done = true; }}>+</button>', '3 2 1 0'],
  'a const of a const': ['const list = [3, 1]; const sorted = [...list].sort(), text = sorted.join("");', '<b>{text}</b><button onClick={() => list.push(2)}>+</button>', '13 123 1223 12223'],
  'a const that is part of an object': ["const user = { tags: ['a'] }; const { tags, tags: { length } } = user;", '<b>{tags.join("")}{length}</b><button onClick={() => user.tags.push("b")}>+</button>', 'a1 ab2 abb3 abbb4'],
  'a const in the same event': ["let list = [1], log = ''; const size = list.length;", '<b>{size}{log}</b><button onClick={() => { list.push(1); log += size; list.push(1); log += size; }}>+</button>', '1 323 52345 7234567'],
  'a function': ['let list = [1]; function size() { return list.length; }', '<b>{size()}</b><button onClick={() => list.push(1)}>+</button>', '1 2 3 4'],
  'a const from a function that calls itself': ['const tree = { n: 1, kids: [{ n: 2, kids: [] }] }; const sum = (x) => x.kids.reduce((all, kid) => all + sum(kid), x.n), last = (x) => (x.kids[0] ? last(x.kids[0]) : x); const all = sum(tree), end = last(tree);', '<b>{all}{end.n}</b><button onClick={() => { end.n++; }}>+</button>', '32 43 54 65'],
  'a function in an object': ['let list = [1]; const o = { size: () => list.length };', '<b>{o.size()}</b><button onClick={() => list.push(1)}>+</button>', '1 2 3 4'],
  'if and else': ['const o = { n: 0 };', '<b if={o.n % 2}>odd</b><b else>{`e${o.n}`}</b><button onClick={() => o.n++}>+</button>', 'e0 odd e2 odd'],
  'a list of texts': ["let list = ['a'];", '<b><List each={list} as="x"><i>{x}</i></List></b><button onClick={() => list.unshift("b")}>+</button>', 'a ba bba bbba'],
  'the items of a list': ['let list = [{ n: 1 }, { n: 5 }];', '<b><List each={list} as="x"><i>{x.n}</i></List></b><button onClick={() => list[1].n++}>+</button>', '15 16 17 18'],
  'a row changes its own item': ['let list = [{ n: 1 }, { n: 5 }];', '<b><List each={list} as="x"><button onClick={() => x.n++}>{x.n}</button></List></b>', '15 25 35 45'],
  'a condition in a row': ['let list = [{ on: false }, { on: true }];', '<b><List each={list} as="x"><i if={x.on}>1</i><i else>0</i></List></b><button onClick={() => { list[0].on = !list[0].on; }}>+</button>', '01 11 01 11'],
  'a list in a list': ['let list = [{ tags: [1] }];', '<b><List each={list} as="x"><p><List each={x.tags} as="t"><i>{t}</i></List></p></List></b><button onClick={() => list[0].tags.push(2)}>+</button>', '1 12 122 1222'],
  'the key of a row': ['let list = [{ id: 1 }, { id: 2 }];', '<b><List each={list} as="x" key={x.id}><i>{x.id}</i></List></b><button onClick={() => { list[0].id += 5; list.reverse(); }}>+</button>', '12 26 67 711'],
  'a sorted list': ['let list = [{ n: 2 }, { n: 1 }];', '<b><List each={[...list].sort((a, b) => a.n - b.n)} as="x"><i>{x.n}</i></List></b><button onClick={() => { list[1].n += 2; }}>+</button>', '12 23 25 27'],
  'a list from a function': ['let list = [1]; const rows = () => list;', '<b><List each={rows} as="x"><i>{x}</i></List></b><button onClick={() => list.push(2)}>+</button>', '1 12 122 1222'],
  'an effect': ["let list = [1], seen = ''; createEffect(() => { seen = 'e' + list.length; });", '<b>{seen}</b><button onClick={() => list.push(1)}>+</button>', 'e1 e2 e3 e4'],

  // In an effect.
  'a change in an effect': ['let n = 1; const log = []; createEffect(() => { log.push(n); });', '<b>{log.join("")}</b><button onClick={() => n++}>+</button>', '1 12 123 1234'],
  'an effect does not run again for what it changes in an object': ["let n = 1; const log = []; createEffect(() => { log.push(n + ':' + log.length); });", '<b>{log.join()}</b><button onClick={() => n++}>+</button>', '1:0 1:0,2:1 1:0,2:1,3:2 1:0,2:1,3:2,4:3'],
  'an effect follows what another one changes in an object': ["let n = 1, seen = ''; const log = []; createEffect(() => { log.push(n); }); createEffect(() => { seen += log.length; });", '<b>{seen}</b><button onClick={() => n++}>+</button>', '1 12 123 1234'],
  'also one that was made before it': ["let n = 1, seen = ''; const log = []; createEffect(() => { seen += log.length; }); createEffect(() => { log.push(n); });", '<b>{seen}</b><button onClick={() => n++}>+</button>', '01 012 0123 01234'],
  'effects that change objects for each other until they agree': ["let n = 1; const a = { v: 0 }, b = { v: 0 }; createEffect(() => { a.v = Math.max(n, b.v); }); createEffect(() => { b.v = Math.min(9, a.v * 2); });", '<b>{a.v}{b.v}</b><button onClick={() => n++}>+</button>', '99 99 99 99'],
  'an effect that only adds to an object does not follow it': ["let n = 1, m = { v: 0 }; const log = []; createEffect(() => { log.push(n); });", '<b>{log.length}{m.v}</b><button onClick={() => { m.v++; }}>+</button>', '10 11 12 13'],
  'and still follows after another effect made a change': ["let n = 1, seen = ''; const a = [1], list = [0], sum = [...list, a.length]; createEffect(() => { a.push(n); }); createEffect(() => { seen = 's' + sum.length; });", '<b>{seen}</b><button onClick={() => { list.push(1); }}>+</button>', 's2 s3 s4 s5'],

  'an effect that reads a const between its changes': ["let n = 1, runs = 0; const a = [], all = a.length; createEffect(() => { runs++; a.push(n); a.push(all); a.push(all); });", '<b>{runs}:{a.join("")}</b><button onClick={() => n++}>+</button>', '1:112 2:112245 3:112245378 4:11224537841011'],
  'a const that runs after an effect touched something, and reads another const': ["let s = ''; const list = [1], other = [], ask = { get: () => 0 }; createEffect(() => { s = 'e' + ask.get(); }); const size = list.length, all = other.join('') + size;", '<b>{all}</b><button onClick={() => { if (list[0]++ > 1) other.push(0); }}>+</button>', '1 1 01 001'],
  'effects that change state and objects': ["let n = 1, s = '', t = ''; const a = [], b = [], all = [...a, ...b]; createEffect(() => { s = s + n; a.push(n); }); createEffect(() => { t = t + n; b.push(n); });", '<b>{s}:{t}:{all.length}</b><button onClick={() => n++}>+</button>', '1:1:2 12:12:4 123:123:6 1234:1234:8'],
  'one event is one change, also for an effect': ["let n = 0, seen = ''; const list = []; createEffect(() => { seen += `${n}${list.length} `; });", '<b>{seen.trim().replaceAll(" ", ",")}</b><button onClick={() => { n++; list.push(1); }}>+</button>', '00 00,11 00,11,22 00,11,22,33'],

  'an effect that only adds': ['let n = 1; const log = [], list = []; createEffect(() => log.push(n));', '<b>{log.length}{list.length}</b><button onClick={() => list.push(1)}>+</button>', '10 11 12 13'],
  'an effect that only adds to a group': ['let n = 1; const log = {}, list = []; createEffect(() => { (log[n] ??= []).push(n); });', '<b>{log[1].length}{list.length}</b><button onClick={() => list.push(1)}>+</button>', '10 11 12 13'],
  'an effect after a change by another one': ['let n = 0, k = 0, size2 = 0; const list = [], size = list.length; createEffect(() => { if (n) list.push(n); }); createEffect(() => { size2 = size; });', '<b>{size2}</b><button onClick={() => { if (k++ % 2) list.push(9); else n++; }}>+</button>', '0 1 2 3'],
  'rows of other items do not run again': [`${cart} let list = [{ n: 1 }, { n: 2 }], k = 0, runs = 0;`, '<b>{runs}</b><List each={list} as="x"><i>{tap(x)}</i></List><button onClick={() => { runs = tally.rows; if (k++) list = [...list, { n: 3 }]; else list[0].n = 7; }}>+</button>', '0 2 4 5'],
  'items of globalThis': ['globalThis.shared = [{ n: 1 }];', '<b><List each={globalThis.shared} as="x"><i>{x.n}</i></List></b><button onClick={() => { globalThis.shared[0].n++; }}>+</button>', '1 2 3 4'],

  // What a const keeps.
  'a const with a number of its own': [`${cart} let list = [1]; const id = nextId(); let same = id;`, '<b>{id === same}{list.length}</b><button onClick={() => list.push(1)}>+</button>', 'true1 true2 true3 true4'],
  'also when a function could read an object': [`${cart} let list = [1]; const show = () => list.length; const id = nextId(); let same = id; listen(show);`, '<b>{id === same}{show()}</b><button onClick={() => list.push(1)}>+</button>', 'true1 true2 true3 true4'],
  'a const from a function that a const holds': ['const list = [1]; const make = () => () => list.length, get = make(); const size = get();', '<b>{size}</b><button onClick={() => list.push(1)}>+</button>', '1 2 3 4'],
  'a const with functions from elsewhere': [`${cart} let user = { name: 'a', n: 0 }; let before = nextId(); const box = makeBox(user);`, '<b>{box.id() - before}{user.n}</b><button onClick={() => user.n++}>+</button>', '10 11 12 13'],
  'the same through a function of the script': [`${cart} let user = { name: 'a', n: 0 }; let before = nextId(); const get = () => makeBox(user); const box = get();`, '<b>{box.id() - before}{user.n}</b><button onClick={() => user.n++}>+</button>', '10 11 12 13'],
  'new of an imported class': [`${cart} const list = [1]; const make = () => new Counter();`, '<b>{new Counter().n}{make().n}{list.length}</b><button onClick={() => list.push(1)}>+</button>', '001 002 003 004'],
  'a const from a function in an object': ['const list = [1]; const box = { count: () => list.length }; const size = box.count();', '<b>{size}</b><button onClick={() => list.push(1)}>+</button>', '1 2 3 4'],
  'a group that the component changes': ['let list = [1, 2], n = { v: 0 }; const sums = list.reduce((all, x) => { all.sum = (all.sum ?? 0) + x; return all; }, {});', '<b>{sums.sum}{n.v}</b><button onClick={() => { sums.sum += 10; n.v++; }}>+</button>', '30 131 232 333'],
  'a const that the component changes': ["let user = { name: 'a', n: 0 }; const form = { name: user.name };", '<b>{form.name}{user.n}</b><button onClick={() => { form.name += "x"; user.n++; }}>+</button>', 'a0 ax1 axx2 axxx3'],
  'also its items': ["let list = [{ id: 1 }, { id: 2 }], n = { v: 0 }; const rows = list.map((x) => ({ ...x, open: false }));", '<b><List each={rows} as="r"><button onClick={() => { r.open = !r.open; n.v++; }}>{r.open ? "open" : "shut"}</button></List>{n.v}</b>', 'shutshut0 openshut1 shutshut2 openshut3'],
  'also when a function changes them': ["let list = [{ id: 1 }, { id: 2 }], n = { v: 0 }; const rows = list.map((x) => ({ ...x, open: false })); function toggle(row) { row.open = !row.open; n.v++; }", '<b><List each={rows} as="r"><button onClick={() => toggle(r)}>{r.open ? "open" : "shut"}</button></List>{n.v}</b>', 'shutshut0 openshut1 shutshut2 openshut3'],
  'also when a component changes it': [`${use('Edit')} let user = { name: 'a', n: 0 }; const copy = { ...user, tags: [] };`, '<b>{copy.name}{copy.tags.length}{user.n}</b><Edit item={copy} /><button onClick={() => user.n++}>+</button>', 'a00 a!10 a!!20 a!!!30'],
  'also when a function of the script made it': ["let user = { name: 'a', n: 0 }; function make(from) { const made = { name: from.name }; return made; } const form = make(user);", '<b>{form.name}{user.n}</b><button onClick={() => { form.name += "x"; user.n++; }}>+</button>', 'a0 ax1 axx2 axxx3'],
  'and gets a new value of what it is made from': ["let user = { name: 'a' }; const form = { name: user.name };", '<b>{form.name}</b><button onClick={() => { if (form.name.length > 1) user = { name: "b" }; else form.name += "x"; }}>+</button>', 'a ax b bx'],
  'something that a function elsewhere made': [`${cart} let user = { name: 'a' }; const editor = makeEditor(user), first = editor.id;`, '<b>{editor.id === first}{editor.text()}{user.name}</b><button onClick={() => { editor.name += "!"; user.name += "b"; }}>+</button>', 'trueaa truea!ab truea!!abb truea!!!abbb'],
  'data that a function elsewhere made': [`${cart} let list = ['a']; const all = upper(list);`, '<b>{all.join("")}</b><button onClick={() => list.push("b")}>+</button>', 'A AB ABB ABBB'],
  'a const in parentheses': [`${cart} let list = ['a']; const all = ((upper(list))), copy = ([...list]);`, '<b>{all.join("")}{copy.length}</b><button onClick={() => list.push("b")}>+</button>', 'A1 AB2 ABB3 ABBB4'],
  'a sum': ["const list = [{ k: 'a', n: 1 }]; const sums = list.reduce((all, x) => { all[x.k] = (all[x.k] ?? 0) + x.n; return all; }, {});", '<b>{Object.entries(sums).join(";")}</b><button onClick={() => list.push({ k: "b", n: list.length })}>+</button>', 'a,1 a,1;b,1 a,1;b,3 a,1;b,6'],
  'a function that sorts items into groups': ["const list = [{ k: 'a' }]; function group(items) { const out = {}; for (const x of items) (out[x.k] ||= []).push(x); return out; } const groups = group(list);", '<b>{groups.a.length}{groups.b?.length ?? "-"}</b><button onClick={() => list.push({ k: "b" })}>+</button>', '1- 11 12 13'],
  'a filter that code elsewhere gives': [`${cart} const list = ['a', 'B']; const isUpper = (x) => x === upper([x])[0], found = list.filter(isUpper).length;`, '<b>{found}</b><button onClick={() => list.push("C")}>+</button>', '1 2 3 4'],
  'a const from an item is that item': ['let list = [{ n: 1 }, { n: 5 }]; const first = list[0];', '<b>{first.n}</b><button onClick={() => { first.n++; list.reverse(); }}>+</button>', '1 5 2 6'],

  // Code that is not in the component.
  'an imported object': [cart, '<b>{cart.items.length}</b><button onClick={() => cart.items.push(1)}>+</button>', '1 2 3 4'],
  'an imported function': [`${cart} cart.items.length = 1;`, '<b>{cart.items.length}{size()}</b><button onClick={() => add()}>+</button>', '11 22 33 44'],
  'an imported function as the handler': [`${cart} cart.items.length = 1;`, '<b>{cart.items.length}</b><button onClick={add}>+</button>', '1 2 3 4'],
  'one of two as the handler': [`${cart} cart.items.length = 1; let on = true;`, '<b>{cart.items.length}</b><button onClick={on ? add : null}>+</button>', '1 2 3 4'],
  'an imported number': [`${cart} let start = count;`, '<b>{count - start}</b><button onClick={() => add()}>+</button>', '0 1 2 3'],
  'an imported class': [`${cart} const c = new Counter();`, '<b>{c.n}{c.hidden}</b><button onClick={() => c.up()}>+</button>', '00 11 22 33'],
  'an imported function that fails': [`${cart} cart.items.length = 1; let seen = 0;`, '<b>{cart.items.length}</b><button onClick={() => { try { broken(); } catch { seen++; } }}>+</button>', '1 2 3 4'],
  'a function of the script that fails halfway': [`${cart} cart.items.length = 1; let seen = 0; const go = () => broken();`, '<b>{cart.items.length}</b><button onClick={() => { try { go(); } catch { seen++; } }}>+</button>', '1 2 3 4'],
  'the same in a function': [`${cart} cart.items.length = 1; let seen = 0; const go = () => broken(); function save() { try { go(); } finally { return; } }`, '<b>{cart.items.length}</b><button onClick={save}>+</button>', '1 2 3 4'],
  'a loop that assigns, with a const read in it': ['const o = { a: 0 }; const twice = o.a * 2; let seen = "";', '<b>{o.a}{twice}{seen}</b><button onClick={() => { seen = ""; for (o.a of [1, o.a + 5]) { seen += "," + twice; } }}>+</button>', '00 510,2,10 1020,2,20 1530,2,30'],
  'other code calls a function of the script': [`${cart} let last = 0, start = cart.total; function hear(total) { last = total - start; } listen(hear);`, '<b>{last}{cart.total - start}</b><button onClick={() => tell()}>+</button>', '00 55 1010 1515'],
  'other code calls an inline function': [`${cart} let last = 0, start = cart.total; listen((total) => { last = total - start; });`, '<b>{last}{cart.total - start}</b><button onClick={() => tell()}>+</button>', '00 55 1010 1515'],

  // Other components.
  'a component gets the object': [`${use('Show2')} let item = { name: 'a', tags: [] };`, '<b><Show2 item={item} /></b><button onClick={() => { item.name += "b"; item.tags.push(1); }}>+</button>', 'a0 ab1 abb2 abbb3'],
  'a component changes it': [`${use('Edit', 'Show2')} let item = { name: 'a', tags: [] };`, '<b>{item.name}<Show2 item={item} /></b><Edit item={item} />', 'aa0 a!a!1 a!!a!!2 a!!!a!!!3'],
  'a component changes it in a const': [`${use('Edit')} const item = { name: 'a', tags: [] };`, '<b>{item.tags.length}</b><Edit item={item} />', '0 1 2 3'],
  'a component changes an item of a list': [`${use('Edit')} let list = [{ name: 'a', tags: [] }, { name: 'c', tags: [] }];`, '<b><List each={list} as="x"><i>{x.name}</i></List></b><List each={list} as="x"><div><Edit item={x} /></div></List>', 'ac a!c a!!c a!!!c'],
  'a component calls a function': [`${use('Call')} const log = [];`, '<b>{log.join("")}</b><Call onSave={(x) => log.push(x)} />', '- s ss sss'],
  'a component changes it when it starts': [`${use('Setup')} let n = 1; const log = [];`, '<b>{log.join("")}</b><List each={[...Array(n).keys()]} as="i"><Setup log={log} name={i} /></List><button onClick={() => n++}>+</button>', '0 01 012 0123'],
  'in a component with signals, one that uses its props by name': [`${use('Bare')} const [x] = createSignal(0); const item = { n: 1 };`, '<Bare item={item} />', '1 2 3 4'],
  'a getter of a store, also in a const': [`import { basket } from '../lib/basket.js'; ${use('Buy')} const before = basket.size; let first = before; const more = basket.size - first, double = more * 2;`, '<b>{basket.size - first}{more}{double}</b><Buy />', '000 112 224 336'],
  'a component changes a store that the page shows': [`import { basket } from '../lib/basket.js'; ${use('Buy')} let first = basket.items.length;`, '<b>{basket.items.length - first}</b><Buy />', '0 1 2 3'],
  'a component with signals': [`${use('Old')} let item = { name: 'a' };`, '<b><Old item={item} /></b><button onClick={() => { item.name += "b"; }}>+</button>', 'a ab abb abbb'],
};

describe('what the page shows', () => {
  const names = Object.keys(CASES), page = (i: number) => `p${i}`;
  let fx: Fixture;
  beforeAll(async () => {
    fx = await buildFixture({ ...FILES, ...Object.fromEntries(names.map((name, i) => {
      const [script, template] = CASES[name]!;
      return [`src/pages/${page(i)}.soku`, `<script>${script}</script>\n<main>${template}</main>`];
    })) });
  }, 30_000);
  afterAll(() => fx.cleanup());

  names.forEach((name, i) => test(name, async () => {
    const shown = CASES[name]![2].split(' ').map((text) => (text === '-' ? '' : text));
    const { errors } = await fx.hydrate(page(i));
    await tick();
    const seen = [$('b')!.textContent];
    // The page is new when the click returns.
    for (let click = 0; click < 3; click++) seen.push(($('button')!.click(), $('b')!.textContent));
    expect({ seen, errors }).toEqual({ seen: shown, errors: [] });
  }));
});

describe('attributes that show an object', () => {
  let fx: Fixture;
  beforeAll(async () => {
    fx = await buildFixture({ 'src/pages/index.soku': `<script>const list = ['a'], look = { color: 'red' }, on = { big: false };</script>
<main><p title={list} data-x={list} class={list} style={look}></p><i class={on}></i><input value={list} />
<button onClick={() => { list.push('b'); look.color = 'blue'; on.big = true; }}>+</button></main>` });
  }, 30_000);
  afterAll(() => fx.cleanup());
  test('follow what changes in it', async () => {
    await fx.hydrate();
    const shown = () => { const p = $('p')!; return [p.title, p.dataset.x, p.className, p.style.color, $('i')!.className, ($('input') as HTMLInputElement).value]; };
    expect(shown()).toEqual(['a', 'a', 'a', 'red', '', 'a']);
    $('button')!.click();
    expect(shown()).toEqual(['a,b', 'a,b', 'a b', 'blue', 'big', 'a,b']);
  });
});

/** Script, template, and what <b> shows at first and some time after each of three clicks. */
const shop = "import { shop, five, buy, loadShop, hear, big, kinds, counter } from '../lib/shop.js'; let n = 0, first = shop.items.length;";
const LATER: Record<string, [script: string, template: string, shown: string]> = {
  'a timer': ['const list = [];', '<b>{list.length}</b><button onClick={() => setTimeout(() => list.push(1))}>+</button>', '0 1 2 3'],
  'after an await': ['const list = []; async function load() { await null; list.push(1); await null; list.push(2); }', '<b>{list.join("")}</b><button onClick={load}>+</button>', '- 12 1212 121212'],
  'what another file did while it was waited for': [`${cart} cart.items.length = 1; const wait = async () => { await cart.load(); }; cart.load = async () => { await null; cart.items.push(1); };`, '<b>{cart.items.length}</b><button onClick={wait}>+</button>', '1 2 3 4'],
  'the same with then': [`${cart} cart.items.length = 1; let done = 0; cart.load = async () => { await null; cart.items.push(1); };`, '<b>{cart.items.length}{done}</b><button onClick={() => cart.load().then(() => { done++; })}>+</button>', '10 21 32 43'],
  'what is done with an answer': [`${cart} cart.items.length = 1; cart.load = async () => { await null; cart.items.push(1); await null; cart.items.push(2); }; let n = 0; const fetchNow = async () => { await Promise.resolve({}).then((r) => cart.load(r)); n = 0; };`, '<b>{cart.items.length}{n}</b><button onClick={fetchNow}>+</button>', '10 30 50 70'],
  'a promise that fails': [`${cart} cart.items.length = 1; cart.load = async () => { await null; cart.items.push(1); throw 1; }; let n = 0; async function load() { try { await cart.load(); } catch { n++; } }`, '<b>{cart.items.length}{n}</b><button onClick={load}>+</button>', '10 21 32 43'],
  'a function of the script that another file calls': [`${cart} cart.total = 0; const on = () => {}; listen(on);`, '<b>{cart.total}</b><button onClick={() => tellLater()}>+</button>', '0 5 10 15'],
  'a store that loads, and nobody waits for it': [`import { shop } from '../lib/shop.js'; let first = shop.items.length;`, '<b>{shop.items.length - first}</b><button onClick={() => shop.load()}>+</button>', '0 1 2 3'],
  'a promise of another file with functions of its own': [`import { shop, request } from '../lib/shop.js'; let n = 0; const go = async () => { n += await request().json(); };`, '<b>{n}{shop.items.length * 0}</b><button onClick={go}>+</button>', '00 50 100 150'],
  'a promise that fails, with somebody who waits for it later': [`import { shop } from '../lib/shop.js'; let n = 0; const go = () => { const work = shop.fail(); work.catch(() => { n++; }); };`, '<b>{n}{shop.items.length * 0}</b><button onClick={go}>+</button>', '00 10 20 30'],
  'the same as the handler itself': [`import { shop, loadShop } from '../lib/shop.js'; let first = shop.items.length;`, '<b>{shop.items.length - first}</b><button onClick={loadShop}>+</button>', '0 1 2 3'],
  'the same through a function of the script': [`import { shop } from '../lib/shop.js'; let first = shop.items.length; const load = () => shop.load(); function go() { load(); }`, '<b>{shop.items.length - first}</b><button onClick={go}>+</button>', '0 1 2 3'],
  // Another file goes on with something that this one started.
  'work that a const started': [`${shop} const work = loadShop([n][0]);`, '<b>{shop.items.length - first}{n}{typeof work}</b><button onClick={() => { n++; }}>+</button>', '10object 21object 32object 43object'],
  'work in an object that a const has': [`${shop} const work = { of: [loadShop([n][0])] };`, '<b>{shop.items.length - first}{n}</b><button onClick={() => { n++; }}>+</button>', '10 11 12 13'],
  'a const that is nothing': [`${shop} const found = big(shop.items);`, '<b>{found ? found.n : "none"}{found === null ? "" : "!"}{shop.items.length - first}</b><button onClick={() => { buy(n); }}>+</button>', 'none0 none1 none2 none3'],
  'a const that is an object without a prototype': [`${shop} const all = kinds(shop.items); let before = kinds(shop.items).even?.length ?? 0;`, '<b>{(all.even?.length ?? 0) - before}{shop.items.length - first}</b><button onClick={() => { buy(n); }}>+</button>', '00 11 22 33'],
  'a const that is a function stays': [`${shop} const next = counter(shop.items);`, '<b>{shop.items.length - first}{shop.last}</b><button onClick={() => { shop.last = next(); buy(); }}>+</button>', '0 11 22 33'],
  'then': [shop, '<b>{shop.items.length - first}</b><button onClick={() => { five().then(buy); }}>+</button>', '0 1 2 3'],
  'then, with a method': [`${shop} shop.add = (x) => { shop.items.push(x); };`, '<b>{shop.items.length - first}</b><button onClick={() => { Promise.resolve(1).then(shop.add); }}>+</button>', '0 1 2 3'],
  'then, for something that takes time': [shop, '<b>{shop.items.length - first}</b><button onClick={() => { five().then(loadShop); }}>+</button>', '0 1 2 3'],
  'finally': [shop, '<b>{shop.items.length - first}</b><button onClick={() => { five().finally(buy); }}>+</button>', '0 1 2 3'],
  'a timer that gets a function of another file': [shop, '<b>{shop.items.length - first}</b><button onClick={() => { setTimeout(buy); }}>+</button>', '0 1 2 3'],
  'the same with window': [shop, '<b>{shop.items.length - first}</b><button onClick={() => { window.setTimeout(loadShop); }}>+</button>', '0 1 2 3'],
  'queueMicrotask': [shop, '<b>{shop.items.length - first}</b><button onClick={() => { queueMicrotask(buy); }}>+</button>', '0 1 2 3'],
  'forEach': [shop, '<b>{shop.items.length - first}</b><button onClick={() => { [1, 2].forEach(loadShop); }}>+</button>', '0 2 4 6'],
  'Promise.all': [shop, '<b>{shop.items.length - first}</b><button onClick={() => { Promise.all([1, 2].map(loadShop)); }}>+</button>', '0 2 4 6'],
  'a function that uses this': [`import { each, size } from '../lib/shop.js'; ${shop}`, '<b>{shop.size}</b><button onClick={() => { each.map(size); }}>+</button>', '- 7 7 7'],
  'another file calls a function in a function': [`${shop} function start() { const on = () => {}; hear(on); } start();`, '<b>{shop.items.length - first}</b><button onClick={() => { window.shopTells(); }}>+</button>', '0 1 2 3'],
  'an event that code sends': ['const list = []; let box; createEffect(() => { document.addEventListener("later", () => { list.push(1); }); });', '<b>{list.length}</b><button onClick={() => document.dispatchEvent(new Event("later"))}>+</button>', '0 1 2 3'],
};

describe('changes that come later', () => {
  const names = Object.keys(LATER);
  let fx: Fixture;
  beforeAll(async () => {
    fx = await buildFixture({ ...FILES, ...Object.fromEntries(names.map((name, i) => [`src/pages/l${i}.soku`, `<script>${LATER[name]![0]}</script>\n<main>${LATER[name]![1]}</main>`])) });
  }, 30_000);
  afterAll(() => fx.cleanup());
  names.forEach((name, i) => test(name, async () => {
    const { errors } = await fx.hydrate(`l${i}`);
    const text = () => $('b')!.textContent, right = LATER[name]![2].split(' ').map((text) => (text === '-' ? '' : text));
    await until(text, right[0]!);
    const seen = [text()];
    for (let click = 1; click <= 3; click++) {
      $('button')!.click();
      await tick();
      await tick();
      await until(text, right[click]!);
      seen.push(text());
    }
    expect({ seen, errors }).toEqual({ seen: right, errors: [] });
  }));
});

/** Code of a function in the script, and the same as it is compiled. `[…]` is where the page is told, with the object if it is known. */
const MARKS: [code: string, marked: string][] = [
  // Nothing in an object can have changed.
  ['n = Math.max(n, 2) + parseInt("3");', ''],
  ['const answer = await fetch("/x"); text = await answer.text();', ''],
  ['text = await (await fetch("/x")).json();', ''],
  ['fetch("/x").then((answer) => answer.json()).then((data) => { text = data; });', ''],
  ['text = text.trim().replace("a", "b").split("").join("");', ''],
  ['e.preventDefault(); e.stopPropagation();', ''],
  ['document.title = text; document.querySelector("p").classList.add("x"); localStorage.setItem("n", n);', ''],
  ['clearTimeout(n); n = setTimeout(() => { n = 0; }, 9); console.log(n); location.href = "/";', ''],
  ['const copy = [...list].sort((a, b) => a - b); text = copy[0];', ''],
  ['text = list.filter((x) => x).map((x) => x + 1).length;', ''],
  ['text = JSON.stringify(list); n = new Date().getTime() + new Map().size;', ''],
  ['own(); text = own();', ''],
  // Something can.
  ['list.push(1);', '[list.push(1), list]'],
  ['list[0].tags.push(1);', '[list[0].tags.push(1), list[0].tags]'],
  ['list[n].done = true;', '[list[n].done = true, list[n]]'],
  ['list.at(-1).done = true;', '[list.at(-1).done = true]'],
  ['[list[0], list[1]] = [1, 2];', '[[list[0], list[1]] = [1, 2]]'],
  ['e.detail.item.done = true;', '[e.detail.item.done = true, e.detail.item]'],
  ['save(list);', '[save(list)]'],
  ['store?.items?.push(1);', '[store?.items?.push(1), store?.items]'],
  ['const answer = await save(); text = answer;', 'const answer = [await [save()]];'],
  ['const answer = await fetch("/x"); answer.items = 1;', '[answer.items = 1, answer]'],
  ['await fetch("/x").then((answer) => save(answer));', '[await fetch("/x").then((answer) => [save(answer)])]'],
  ['list.sort(save);', '[list.sort(save), list]'],
  ['[...list].sort(save);', '[[...list].sort(save)]'],
  ['list.forEach(save);', '[list.forEach(_$calling(save))]'],
  ['list.map(save); list.map(own);', '[list.map(_$calling(save))]; list.map(own);'],
  ['list.map(save, store); list.filter(save);', '[list.map(save, store)]; [list.filter(save)];'],
  ['setTimeout(save, 5); window.setInterval(store.tick, 5); window.setTimeout(own);', 'setTimeout(_$calling(save), 5); window.setInterval(_$calling(store.tick), 5); window.setTimeout(own);'],
  ['requestAnimationFrame(save); requestIdleCallback(save); queueMicrotask(save ?? own);', 'requestAnimationFrame(_$calling(save)); requestIdleCallback(_$calling(save)); queueMicrotask(_$calling(save ?? own));'],
  ['new ResizeObserver(save); new IntersectionObserver(store.seen, {});', 'new ResizeObserver(_$calling(save)); new IntersectionObserver(_$calling(store.seen), {});'],
  ['setTimeout(...list); setTimeout(...list, 5);', ''],
  ['window.alert(store.text); window.open(store.url);', ''],
  ['const setTimeout = own; setTimeout(store.tick);', '[setTimeout(store.tick)]'],
  ['const go = () => setTimeout(tick); let tick = () => {}; tick = save; go();', 'setTimeout(_$calling(tick));'],
  ['const console = store; fetch("/x").then(console.log);', '[fetch("/x").then(console.log)]'],
  ['new Promise((done) => { save(done); });', 'new Promise((done) => { [save(done)]; });'],
  ['await new Promise((done) => setTimeout(done, 9));', '[await new Promise((done) => setTimeout(done, 9))]'],
  ['new Promise((done, fail) => { setTimeout(done, 9); fetch("/x").then(done, fail); });', ''],
  ['const tick = () => { n++; }; setTimeout(tick); setTimeout(tock); function tock() { n--; }', ''],
  ['{ let tick = () => {}; tick = save; setTimeout(tick); }', 'setTimeout(_$calling(tick));'],
  ['save().then(store.set);', '[[save()].then(store.set)]'],
  ['save().then(own).catch(own);', '[save()].then(own).catch(own);'],
  ['fetch("/x").then(save, own);', '[fetch("/x").then(save, own)]'],
  ['fetch("/x").then(console.log).then(own).then(String).then(Math.round).then(window.alert).finally(location.reload);', ''],
  ['const hear = () => { text; }; save(hear);', 'const hear = () => { []; text; }; [save(hear)]'],
  ['save(hear); save({ hear }); function hear() { text; }', '[save(hear)]; [save({ hear })]; function hear() { []; text; }'],
  ['const go = () => save(hear), hear = () => { text; }; go();', 'hear = () => { []; text; };'],
  ['let a = fetch("/x"); a = save(); await a;', '[await a]'],
  ['store.get(1);', '[store.get(1)]'],
  ['store?.items.push(1).toString();', '[store?.items.push(1).toString()]'],
  ['store.on = () => { text; };', '[store.on = () => { []; text; }, store]'],
  ['save`x`;', '[save`x`]'],
  ['String.raw`x`;', ''],
  ['new Save(list);', '[new Save(list)]'],
  ['save(() => { text; });', '[save(() => { []; text; })]'],
  ['save({ done: () => { text; } });', '[save({ done: () => { []; text; } })]'],
  ['save([1, function () { text; }]);', '[save([1, function () { []; text; }])]'],
  ['store.load().then(() => { text; });', '[store.load(), store].then(() => { []; text; })'],
  ['save(() => text);', '[save(() => ([], text))]'],
  ['list.map((x) => x.go());', 'list.map((x) => [x.go(), x])'],
  ['const { items } = store; items.reverse();', '[items.reverse(), items]'],
  ['throw save;', ''],
  ['try { own(); } catch { n++; }', ''],
  ['try { own(); } catch { n++; } list.push(1);', 'catch { [];'],
  ['for (store.x of list) n++;', '{ []; _$set_n'],
  ['save(own);', '[save(own)]'],
  ['document.dispatchEvent(new Event("x"));', '[document.dispatchEvent(new Event("x")), document]'],
];

describe('what counts as a change', () => {
  for (const [code, marked] of MARKS) test(code, async () => {
    // With an object that the page shows, and another change, so that something can follow.
    const js = await compile(`<script>import { save, store, Save } from './save.js'; let list = [1], n = 0, text = '';
async function run(e) { /* from */ ${code} /* to */ }
function own() { return 1; }</script><p onClick={run}>{list}{store.x}{text}{n}</p>`);
    const inside = js.split('/* from */')[1]!.split('/* to */')[0]!.trim();
    // Show `_$touch(…)` as `[…]`.
    const open: string[] = [];
    const out = inside.replaceAll('_$touch(', '\u0001').replace(/[\u0001()]/g, (char) => (char === ')' ? open.pop()! : (open.push(char === '(' ? ')' : ']'), char === '(' ? '(' : '[')));
    if (marked) expect(out).toContain(marked);
    else expect(out.replaceAll('_$calling(', '<calling>(')).toBe(inside);
  });
});

/** How a `const` is made, and the start of what it compiles to. See `Made` in core.ts for the numbers. */
const MAKES: [code: string, compiled: string][] = [
  ['list.reduce((all, x) => { all[x.n] = 1; return all; }, {})', '_$made(2, '],
  ['list.map((x) => { const tags = []; tags.push(x); return tags; })', '_$made(6, '],
  ['group()', '_$made(2, '],
  ['sums()', '_$made(2, '],
  ['tags()', '_$made(2, '],
  ['mark()', '_$made(3, '],
  ['list.map((x) => ({ ...x }))', '_$made(6, '],
  ['list.filter((x) => x.n)', '_$made(2, '],
  ['[...list].sort((x, y) => x.n - y.n)', '_$made(2, '],
  ['make(list)', '_$made(1, '],
  ['props.make(list)', '_$made(1, () => (_$in(props, 2).make('],
  ['list.length', '_$const('],
  // Functions that call themselves, or each other.
  ['last(list)', '_$const('],
  ['deep(list)', '_$made(2, '],
  ['ping(list)', '_$made(6, '],
];
describe('how a const is made', () => {
  for (const [code, compiled] of MAKES) test(code, async () => {
    expect(await compile(`<script>import { make } from './make.js'; let list = [{ n: 1 }];
function group() { const all = {}; all.n = list.length; return all; }
function sums() { return list.reduce((all, x) => { all[x.n] = 1; return all; }, {}); }
function tags() { const all = []; all.push(list.length); return all; }
function mark() { return list.map((x) => { x.seen = 1; return x; }); }
function last(x) { return x.next ? last(x.next) : x; }
function deep(x) { return x.next ? deep(x.next) : { x }; }
function ping(x) { return x.n ? pong(x) : x.map((y) => ({ y })); }
function pong(x) { return ping(x[0]); }
const it = ${code};</script><p onClick={() => list.push(1)}>{it}</p>`)).toContain(`const it = ${compiled}`);
  });
});

/** A call in a const, what uses the const, and whether the page looks again when its work ends. That costs a simple page 0.7 KB, so not when it surely is no promise. */
const WORK: [code: string, use: string, isFollowed: boolean][] = [
  ['load(n)', '', true],
  ['load(n)', '{it}', false],
  ['load(n)', '<b title={it}>x</b>', false],
  ['load(n)', '<List each={it} as="x"><i>{x}</i></List>', false],
  ['load(n)', '<b if={it}>x</b>', true],
  ['load(n)', '<Say text={it} />', true],
  ['load(n)', '<Say text={it.name} />', false],
  ['load(n)', '{it.name}', false],
  ['load(n)', '{it[0]}', false],
  ['load(n)', '{`${it}`}', false],
  ['load(n)', '{html`${it}`}', true],
  ['load(n)', '{it + 1}', false],
  ['load(n)', '{-it}', false],
  ['load(n)', '{it() && 1}', false],
  ['load(n)', '{[...it]}', false],
  ['load(n)', '{String(it)}', false],
  ['load(n)', '{it && it.length}', false],
  ['load(n)', "{it || 'none'}", false],
  ['load(n)', '{n && it}', false],
  ['load(n)', '{(it ?? 1)}', false],
  // These say nothing: a promise can be there or not.
  ['load(n)', '{it === 1}', true],
  ['load(n)', '{!it}', true],
  ['load(n)', "{it && 'busy'}", true],
  ['load(n)', '<Show when={it}>x</Show>', true],
  ['load(n)', "{it ? 'busy' : ''}", true],
  ['load(n)', '{(it, 1)}', true],
  ['load(n)', '{format(it)}', true],
  ['load(n)', '{[n].includes(it)}', true],
  ['load(n)', "{it instanceof Promise}", true],
  // Somebody waits for it.
  ['load(n)', "{it.name}<script>async function go() { await it; } go();</script>", true],
  ['load(n)', '{it.name}<script>it.then(() => {});</script>', true],
  // Through another name.
  ['load(n)', '{other}<script>const other = it;</script>', false],
  ['load(n)', '<script>const other = it;</script>', true],
  ['load(n)', '<script>const { name } = it;</script>', false],
  ['load(n)', '<script>for (const x of it) n;</script>', false],
  ['load(n)', "<script>function go() { const other = it; return other.name; } go();</script>", true],
  ['other || load(n)', '<script>const other = it;</script>', true],
  ['load(n)', '{other.name}<script>const other = { name: n }; function go() { const other = it; return 1; } go();</script>', true],
  // What is around the call.
  ['load(n).name', '', false],
  ['load(n) + 1', '', false],
  ['load(n) === 1', '', false],
  ['!load(n)', '', false],
  ['load(n) && 1', '', false],
  ['(load(n) ? 1 : 2)', '', false],
  ['String(load(n))', '', false],
  ['`${load(n)}`', '', false],
  ['[...load(n)]', '', false],
  ['load(n)()', '', true],
  ['load(n)()', '{it}', false],
  ['void load(n)', '', true],
  ['(load(n), 1)', '', true],
  ['(1, load(n))', '', true],
  ['n && load(n)', '', true],
  ['(n ? load(n) : null)', '', true],
  ['[load(n)]', '{it[0]}', true],
  ['{ of: load(n) }', '{it.of}', true],
  ['store.load(n)', '', true],
  ['html`${n}`', '', true],
  ['html`${n}`', '{it}', false],
  ['load(n).then((x) => x.name)', '{typeof it}', true],
  ['load(n).catch(() => null)', '', true],
  ['fetch(`/${n}`).then(load)', '', true],
  ['Promise.all([load(n)])', '', true],
  ['Promise.all([n].map(load))', '', true],
  ['[n].map(load)', '', false],
  // Not a promise.
  ['[new Job(n)]', '', false],
  ['[n].filter(load)', '', false],
];
describe('work that a const starts', () => {
  for (const [code, use, isFollowed] of WORK) test(`${code} ${use}: ${isFollowed}`, async () => {
    const [, template, script = ''] = /^(.*?)(?:<script>(.*)<\/script>)?$/.exec(use)!;
    const js = await compile(`<script>import Say from './Say.soku'; import { load, store, html, format, Job } from './load.js'; let n = 0;\nconst it = ${code};\n${script}</script><main onClick={() => { n++; }}>${template}{n}</main>`);
    const made = /^const it = (.*)$/m.exec(js)![1]!;
    expect(made.includes('_$touch(') || made.includes('_$calling(')).toBe(isFollowed);
  });
});

test('what somebody put in an event can be an object of the page, and the rest of it is the browser\'s', async () => {
  const js = await compile('<script>let list = [];</script><p onClick={() => { event.detail.item.n++; event.target.value = 1; this.title = 2; list.push(1); }}>{list}</p>');
  expect(js).toContain('_$touch(event.detail.item.n++, event.detail.item); event.target.value = 1; _$this.title = 2;');
});

test('a const that nothing can change stays an ordinary const', async () => {
  const js = await compile(`<script>import { nextId, ids } from './ids.js'; let list = [1]; const id = nextId(), other = ids.next(), size = 2 * 3;</script><p id={id} onClick={() => list.push(1)}>{list}{other}{size}</p>`);
  expect(js).toContain('const id = _$touch(nextId()), other = _$touch(ids.next(), ids), size = 2 * 3;');
});
