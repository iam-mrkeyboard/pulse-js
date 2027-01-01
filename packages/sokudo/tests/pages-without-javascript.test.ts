/** Which pages get JavaScript: those where something can happen after the server ran the script (src/server/later.ts). */
import { afterAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DependencyAnalyzer, isInteractive } from '../src/bundler/dependency-analyzer';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { buildFixture, tick, writeFiles, type Fixture } from './helpers/fixture';

const FILES = {
  'src/api.js': `
    export const load = async () => 1;
    export const fail = async () => { throw new Error('no'); };
    export const subscribe = (fn) => { setTimeout(fn); return () => {}; };
    export const connect = (on) => { setTimeout(() => on.message()); return {}; };
    export const open = () => { const socket = {}; setTimeout(() => socket.onmessage()); return socket; };
    export async function* ticks() { yield 1; }
    export const put = (list) => { list.push(1); };
    export const same = (x) => x;
    export const rows = [1];`,
  'src/store.js': 'export const store = { n: 0 }; export const bump = () => { store.n++; };',
  'src/shared.soku': '<script>export let total = 0; export const box = { n: 0 }; export function raise() { total++; }</script>',
  'src/Later.soku': "<script>import { subscribe } from './api.js'; const stop = subscribe(props.run); const kept = [stop];</script>",
};
const IMPORTS = "import { load, fail, subscribe, connect, open, ticks, put, same, rows } from '../api.js'; import { store, bump } from '../store.js'; import { total, box, raise } from '../shared.soku'; import Later from '../Later.soku';";

/** What changes: the start of the script, the code of the change, and what shows it. First it is 0, and then 1. All pages run in one process here, so what other files hold is set to 0 first. */
const CHANGES: Record<string, [start: string, code: string, shown: string]> = {
  'a let': ['let n = 0;', 'n++;', 'n'],
  'a let in a pattern': ['let n = 0;', '[n] = [1];', 'n'],
  'a list': ['const list = [];', 'list.push(1);', 'list.length'],
  'an object': ['const user = { n: 0 };', 'user.n = 1;', 'user.n'],
  'an object, by Object.assign': ['const user = { n: 0 };', 'Object.assign(user, { n: 1 });', 'user.n'],
  'a function that does it': ['let n = 0; function add() { n++; }', 'add();', 'n'],
  'a function that calls another one': ['let n = 0; const add = () => { n++; }, addAll = () => add();', 'addAll();', 'n'],
  'a method of an own object': ['const cart = { items: [], add() { this.items.push(1); } };', 'cart.add();', 'cart.items.length'],
  'a method of an own class': ['class Cart { items = []; add() { this.items.push(1); } } const cart = new Cart();', 'cart.add();', 'cart.items.length'],
  'a function of another file that gets it': ['const list = [];', 'put(list);', 'list.length'],
  'what another file holds': ['store.n = 0;', 'bump();', 'store.n'],
  'what another file holds, itself': ['store.n = 0;', 'store.n++;', 'store.n'],
  'shared state': ['total = 0;', 'total++;', 'total'],
  'shared state, by a shared function': ['total = 0;', 'raise();', 'total'],
  'an object that is shared': ['box.n = 0;', 'box.n++;', 'box.n'],
};
/** Ways to run it later: the script, and what the page has besides the value. */
const LATER: Record<string, (change: string) => [script: string, markup?: string]> = {
  'then': (c) => [`load().then(() => { ${c} });`],
  'catch': (c) => [`const wait = fail(); wait.catch(() => { ${c} });`],
  'finally, in a function': (c) => [`function go() { return load().finally(() => { ${c} }); } const wait = [go()];`],
  'an async function': (c) => [`async function go() { await load(); ${c} } go();`],
  'an async function in a const': (c) => [`const go = async () => { await load(); ${c} }; const wait = go();`],
  'an async function called at once': (c) => [`(async () => { await load(); ${c} })();`],
  'an async function in a list method': (c) => [`const all = [1].map(async () => { await load(); ${c} });`],
  'an async method': (c) => [`class Loader { async go() { await load(); ${c} } } const loader = new Loader(); loader.go();`],
  'for await': (c) => [`async function go() { for await (const tick of ticks()) { ${c} } } go();`],
  'a callback': (c) => [`subscribe(() => { ${c} });`],
  'a callback, and the result is kept': (c) => [`const stop = subscribe(() => { ${c} }), kept = [stop];`],
  'a callback in an if': (c) => [`if (rows.length) subscribe(() => { ${c} });`],
  'a callback of a function that starts it': (c) => [`function start() { return subscribe(() => { ${c} }); } const kept = [start()];`],
  'a callback in a list method': (c) => [`const kept = [1].map(() => subscribe(() => { ${c} }));`],
  'a callback that a function makes': (c) => [`const make = () => () => { ${c} }; const kept = [subscribe(make())];`],
  'a function with a name': (c) => [`function later() { ${c} } const kept = [subscribe(later)];`],
  'a function through a variable': (c) => [`const later = () => { ${c} }, again = later; const kept = [subscribe(again)];`],
  'a function in an object': (c) => [`const kept = [connect({ message: () => { ${c} } })];`],
  'a method in an object': (c) => [`const kept = [connect({ message() { ${c} } })];`],
  'an object with a method': (c) => [`const on = { message() { ${c} } }; const kept = [connect(on)];`],
  'an object of a class': (c) => [`class On { message() { ${c} } } const on = new On(); const kept = [connect(on)];`],
  'an object of a class, made there': (c) => [`class On { message() { ${c} } } const kept = [connect(new On())];`],
  'a method taken from an object': (c) => [`const on = { message() { ${c} } }; const kept = [subscribe(on.message)];`],
  'a property': (c) => [`const socket = open(); socket.onmessage = () => { ${c} };`],
  'a timer': (c) => [`setTimeout(() => { ${c} });`],
  'a microtask': (c) => [`queueMicrotask(() => { ${c} });`],
  'a promise of its own': (c) => [`new Promise((done) => { done(1); }).then(() => { ${c} });`],
  'a function for a component': (c) => ['', `<Later run={() => { ${c} }} />`],
  'a function with a name for a component': (c) => [`const go = () => { ${c} };`, '<Later run={go} />'],
};
/** Ways to run it at once, on the server. A page where nothing else happens needs no JavaScript. */
const NOW: Record<string, (change: string) => string> = {
  'itself': (c) => c,
  'a block': (c) => `if (true) { ${c} }`,
  'a function': (c) => `function go() { ${c} } go();`,
  'a function called at once': (c) => `(() => { ${c} })();`,
  'a list method': (c) => `[1].forEach(() => { ${c} });`,
  'a list method of another file\'s list': (c) => `rows.forEach(() => { ${c} });`,
  'a list method with a function that has a name': (c) => `const go = () => { ${c} }; [1].forEach(go);`,
  'a method': (c) => `const it = { go() { ${c} } }; it.go();`,
  'a method of a class': (c) => `class It { go() { ${c} } } const it = new It(); it.go();`,
  'a constructor': (c) => `class It { constructor() { ${c} } } const it = new It();`,
  'a promise': (c) => `const wait = [new Promise(() => { ${c} })];`,
};
/** These call code of another file only for what it does, and what that is, nobody knows. */
const OUTSIDE = new Set(['a function of another file that gets it', 'what another file holds']);

const names = (table: object) => Object.keys(table);
const page = ([start, , shown]: [string, string, string], script: string, markup = '') => `<script>${IMPORTS} ${start} ${script}</script><main><b>{${shown}}</b>${markup}</main>`;
const pages: Record<string, string> = {};
names(LATER).forEach((way, i) => names(CHANGES).forEach((what, j) => { const [script, markup] = LATER[way]!(CHANGES[what]![1]); pages[`src/pages/later-${i}-${j}.soku`] = page(CHANGES[what]!, script, markup); }));
names(NOW).forEach((way, i) => names(CHANGES).forEach((what, j) => { pages[`src/pages/now-${i}-${j}.soku`] = page(CHANGES[what]!, NOW[way]!(CHANGES[what]![1])); }));

describe('which pages get JavaScript', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-later-'));
  afterAll(() => fs.rmSync(root, { recursive: true }));
  test('every way, with every change', async () => {
    writeFiles(root, { ...FILES, ...pages });
    const wrong: string[] = [];
    for (const [i, way] of [...names(LATER), ...names(NOW)].entries()) for (const [j, what] of names(CHANGES).entries()) {
      const isLater = i < names(LATER).length, file = `src/pages/${isLater ? `later-${i}` : `now-${i - names(LATER).length}`}-${j}.soku`;
      const graph = await new DependencyAnalyzer(createDefaultConfig({ root })).analyze(file);
      if (isInteractive(graph, path.join(root, file)) !== isLater && (isLater || !OUTSIDE.has(what))) wrong.push(`${way}, ${what}: ${isLater ? 'no ' : ''}JavaScript`);
    }
    expect(wrong).toEqual([]);
  }, 30_000);
});

/** All these pages, built. Only the tests that need them wait for it. */
let app: Promise<Fixture> | undefined;
const build = () => (app ??= buildFixture({ ...FILES, ...pages }));
afterAll(async () => { if (app) (await app).cleanup(); });
const hasScript = (fx: Fixture, name: string) => fx.html(name).includes('type="module"');
const value = () => document.querySelector('b')!.textContent;

describe('a change that comes later reaches the page', () => {
  for (const [i, way] of names(LATER).entries()) test(way, async () => {
    const fx = await build(), wrong: string[] = [];
    for (const [j, what] of names(CHANGES).entries()) {
      const name = `later-${i}-${j}`;
      if (!hasScript(fx, name)) { wrong.push(`${what}: no JavaScript`); continue; }
      const { errors } = await fx.hydrate(name);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await tick();
      if (value() !== '1' || errors.length) wrong.push(`${what}: ${value()} ${errors}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);
});

describe('what the script does at once needs no JavaScript', () => {
  for (const [i, way] of names(NOW).entries()) test(way, async () => {
    const fx = await build(), wrong = names(CHANGES).flatMap((what, j) => {
      const name = `now-${i}-${j}`, shown = />([^<]*)<\/b>/.exec(fx.app(name))![1];
      return shown === '1' && (OUTSIDE.has(what) || !hasScript(fx, name)) ? [] : [`${what}: ${shown}${hasScript(fx, name) ? ', JavaScript' : ''}`];
    });
    expect(wrong).toEqual([]);
  }, 60_000);
});

describe('one page at a time', () => {
  const LIB = {
    'src/lib.js': `
      export const posts = [{ title: 'B c', date: new Date(2), draft: false, tags: ['x'] }, { title: 'A b', date: new Date(1), draft: true, tags: [] }];
      export const getPosts = () => posts; export const yearOf = (date) => date.getFullYear(); export const urlFor = (post) => '/' + post.title;
      export const groupBy = (list, by) => { const groups = {}; for (const item of list) (groups[by(item)] ??= []).push(item); return groups; };
      export const markdown = (options) => ({ render: (text) => options.link(text) }); export const track = () => true; export class Tracker {}
      export const load = async () => [1, 2];`,
    'src/Card.soku': "<script>const text = props.format ? props.format('a b') : 'none';</script><i>{text}</i>",
    'src/items.soku': "<script>import { load } from './lib.js'; export let items = []; export async function fill() { items = await load(); }</script>",
    'src/plain.css': 'p { color: red; }',
    'src/list.soku': "<script>import { getPosts } from './lib.js'; export const list = getPosts();</script>",
    'src/start.js': 'globalThis.started = true;',
    'src/size.soku': '<script>let size = 1; function grow() { size++; } export { size, grow };</script>',
    'src/session.soku': '<script>export let user = { name: "Bo" }; export const cart = { items: [], add(item) { this.items.push(item); } }; export function logout() { user = null; }</script>',
  };
  const all = "import { posts, getPosts, yearOf, urlFor, groupBy, markdown, track, Tracker, load } from '../lib.js'; import Card from '../Card.soku';";
  const built = async (script: string, markup = '<p>text</p>') => {
    const one = await buildFixture({ ...LIB, 'src/pages/index.soku': `<script>${all} ${script}</script><main>${markup}</main>` });
    try { return one.html().includes('type="module"'); } finally { one.cleanup(); }
  };

  const STATIC: Record<string, [script: string, markup?: string]> = {
    'sorted and filtered posts': ['const shown = getPosts().filter((p) => !p.draft).sort((a, b) => b.date - a.date);', '<List each={shown} as="p"><b>{p.title}</b></List>'],
    'posts sorted in place': ['posts.sort((a, b) => a.date - b.date);', '{posts.length}'],
    'functions of other files in a callback': ['const years = groupBy(posts, (p) => yearOf(p.date)), urls = posts.map((p) => ({ ...p, url: urlFor(p) }));', '{Object.keys(years).length}{urls[0].url}{posts.length}'],
    'a date in a callback': ["const days = new Intl.DateTimeFormat('en'), byDay = groupBy(posts, (p) => days.format(p.date) + p.date.toLocaleString());", '{Object.keys(byDay).length}{days.format(posts[0].date)}'],
    'an object with functions, for another file': ["const md = markdown({ link: (text) => text.trim() }), html = groupBy(posts, (p) => md.render(p.title));", '{Object.keys(html).length}'],
    'a function that remembers': ["const known = new Map(); const slug = (text) => { if (!known.has(text)) known.set(text, text.toLowerCase()); return known.get(text); };", '{slug("A")}{posts.map((p) => slug(p.title)).join()}'],
    'the first of each kind': ['const seen = new Set(), first = posts.filter((p) => { if (seen.has(p.draft)) return false; seen.add(p.draft); return true; });', '{first.length}'],
    'a sum': ['let words = 0; getPosts().forEach((p) => { words += p.title.length; }); for (const p of posts) words++;', '{words}'],
    'a class': ["class Post { constructor(p) { this.title = p.title; } get url() { return '/' + this.title; } rename(t) { this.title = t; return this; } } const first = new Post(posts[0]); first.rename('c');", '{first.url}'],
    'a function for a component': ["const up = (text) => text.toUpperCase();", '<Card format={up} /><Card format={(text) => text.trim()} />'],
    'a const that is not used, and starts nothing': ['const unused = { a: 1 }, f = () => { let n = 0; n++; return n; };', '{f()}'],
    '`when` for something that never changes': ['let n = 1, m = 0; when(n, async () => { m++; await load(); m++; });', '{n}{m}'],
    'an async function that nothing calls': ['let n = 1; async function more() { await load(); n++; }', '{n}'],
    'files that are only imported, with nothing to start': ["import '../plain.css'; import '../Card.soku'; import '../session.soku';"],
    'a shared value that another file makes': ["import { list } from '../list.soku';", '{list.length}'],
    'shared names in a list': ["import { size, grow } from '../size.soku';", '{size}'],
    'shared state that nothing changes': ["import { user, cart } from '../session.soku';", '{user.name}{cart.items.length}'],
  };
  for (const [name, [script, markup]] of Object.entries(STATIC)) test(`no JavaScript: ${name}`, async () => { expect(await built(script, markup)).toBe(false); });

  const INTERACTIVE: Record<string, [script: string, markup?: string]> = {
    'the browser': ["document.title = 'x';"],
    'a value from the browser': ["const isWide = matchMedia('(min-width: 9px)').matches;", '{isWide ? 1 : 0}'],
    'a file that is only imported': ["import '../start.js';"],
    'code of another file': ["track('view');"],
    'in an if': ["if (posts.length) { track('view'); }"],
    'in one of two': ["posts.length ? track('a') : 0;"],
    'in a row': ["(track('a'), posts.length);"],
    'after &&': ["posts.length && track('view');"],
    'in a function': ["function start() { track('view'); } start();"],
    'with void': ["void track('view');"],
    'with a result that nothing uses': ["const done = track('view');"],
    'a class of another file': ['new Tracker();'],
    'in a list method': ["posts.forEach((p) => { track(p.title); });"],
    'with a result that is only replaced': ["let done = track('view'); done = null;"],
    'with a result whose name is only text': ["const done = track('view');", "<p>done {'done'}</p><pre is:raw>{done}</pre>"],
    'in a function that only the page calls': ["function start() { track('view'); return 1; }", '{start()}'],
    'import()': ["const later = import('../lib.js');", '{later ? 1 : 0}'],
  };
  for (const [name, [script, markup]] of Object.entries(INTERACTIVE)) test(`JavaScript for what code does: ${name}`, async () => { expect(await built(script, markup)).toBe(true); });

  /** `() => bump()` can give a value, or do something. It counts when it can change what the component shows. */
  test('a call in a callback whose value may be used', () => {
    const imports = "import { store, bump } from './store.js'; import { yearOf, label } from './dates.js'; import { subscribe, arrange, merge, map, list } from './lib.js';";
    const look = (script: string, markup: string) => canRunLater(`${imports} ${script}`, markup);
    const start = 'const kept = [subscribe(() => bump())];';
    expect({
      'the page shows an object of the same file': look(start, '{store.n}'),
      'through a const': look(`${start} const view = [store];`, '{view[0].n}'),
      'through a function': look(`${start} const count = () => store.n;`, '{count()}'),
      'a method of the object': look('const kept = [subscribe(() => store.add(1))];', '{store.n}'),
      'it gets an object that the page shows': look('const user = { n: 0 }; const kept = [subscribe(() => merge(user, 1))];', '{user.n}'),
      'it gets something in it': look('const user = { at: { n: 0 } }; const kept = [subscribe(() => merge(user.at))];', '{user.at.n}'),
      'a function that a parent gave': look('const kept = [subscribe((x) => props.onDone(x))];', 'text'),
      'taken from props': look('const { onDone } = props; const kept = [subscribe((x) => onDone(x))];', 'text'),
      'a template tag': look('const user = { n: 0 }; const kept = [subscribe(() => { merge`${user}`; })];', '{user.n}'),
      'nothing uses its value': look('const box = [map(1)]; const kept = [subscribe(() => { box[0].start(); })];', 'text'),
      'a function named as a method of lists': look('let n = 0; const kept = [map(() => { n++; })];', '{n}'),
    }).toEqual(expect.objectContaining(Object.fromEntries(['the page shows an object of the same file', 'through a const', 'through a function', 'a method of the object', 'it gets an object that the page shows', 'it gets something in it', 'a function that a parent gave', 'taken from props', 'a template tag', 'nothing uses its value', 'a function named as a method of lists'].map((name) => [name, true]))));
    expect({
      'the page shows something else': look(`${start} let other = 1;`, '{other}'),
      'the page only calls a function of that file': look('const years = arrange(list, (post) => yearOf(post.date));', '{label(1)}{years.length}'),
      'a name in a function of a const': look('const all = arrange(list, (post) => bump(post)), show = arrange(list, () => store);', '{show.length}{all.length}'),
      'it gets an object that nothing shows': look("const options = { year: 'numeric' }; const years = arrange(list, (post) => yearOf(post.date, options));", '{years.length}'),
      'it waits for a value': look('const kept = [subscribe(async () => yearOf(await label(1)))];', 'text'),
    }).toEqual({ 'the page shows something else': false, 'the page only calls a function of that file': false, 'a name in a function of a const': false, 'it gets an object that nothing shows': false, 'it waits for a value': false });
  });

  test('a function of another file that runs later', () => {
    const look = ([script, markup]: readonly [string, string?]) => canRunLater(`import { store, bump } from './store.js'; import { load, track, yearOf, posts } from './lib.js'; ${script}`, markup ?? '{store.n}');
    for (const way of [
      ['setTimeout(bump, 5);'], ['window.setInterval(bump, 5);'], ['setTimeout(store.add);'], ['const kept = [setInterval(bump, 5)];'], ['setTimeout(track);', 'text'], ['new ResizeObserver(bump).observe(document.body);'],
      ['function go() { setTimeout(bump); } go();'], ['const kept = [posts.map(() => setTimeout(bump))];'], ['const { add } = store; setTimeout(add);'], ['setTimeout(props.onDone);', 'text'],
      ['posts.forEach(track);', 'text'], ['const go = () => posts.forEach(track); go();', 'text'], ['posts.map(track);', 'text'], ['Promise.all(posts.map(track));', 'text'], ['Promise.all([track(1), track(2)]);', 'text'], ['const done = Promise.all([track(1)]);', 'text'],
      ["track('view').catch(() => {});", 'text'], ["track('view').then(() => {}).finally(() => {});", 'text'], ["fetch('/x').then(track);", 'text'], ["const kept = [fetch('/x').then(bump)];"], ["const kept = [fetch('/x').then(yearOf, store.fail)];"],
    ] as const) expect([way, look(way)]).toEqual([way, true]);
    for (const way of [
      ['const years = posts.map(yearOf);', '{years.length}'], ['const years = [...posts].sort(yearOf);', '{years.length}'], ["const kept = [fetch('/x').then(yearOf)];"], ["const kept = [Promise.all([load(1)])];"], ['console.log(yearOf(1));', 'text'], ['console.log([yearOf(1)]);', 'text'],
      ['when(store.n, bump);'], ['function never() { setTimeout(bump); }'], ["function never() { fetch('/x').then(bump); }"], ['setTimeout(console.log);'], ["fetch('/x').then(console.log);"], ['const size = load(1).then.length;', '{size}'],
    ] as const) expect([way, look(way)]).toEqual([way, false]);
  });

  test('a method that changes something, and what the script does with its object', () => {
    const cart = 'const cart = { items: [], add() { this.items.push(1); }, size() { return this.items.length; } };';
    const look = (script: string) => canRunLater(`import { subscribe, connect } from './lib.js'; ${script}`, '{cart.items.length}');
    for (const [script, isLater] of [
      [`${cart} cart.add();`, false], [`${cart} const { items } = cart;`, true], [`${cart} const kept = [subscribe(cart.add)];`, true], [`${cart} const kept = [subscribe(cart.size)];`, false],
      [`${cart} const kept = [connect(cart)];`, true], [`${cart} const kept = [subscribe(cart['add'])];`, true],
      ['const cart = [() => { cart.length = 0; }]; const kept = [connect(1)];', true], ['class Cart { items = []; add() { this.items.push(1); } } const cart = new Cart();', false],
      ['class Cart { items = []; constructor() { this.items.push(1); } } const cart = new Cart(), kept = [connect(cart)];', false], ['class Cart { items = []; add() { this.items.push(1); } } const cart = new Cart(); const kept = [connect(cart)];', true],
      ['let n = 0; const cart = connect({ items: [], add() { n++; } });', true],
    ] as const) expect([script, look(script)]).toEqual([script, isLater]);
    // A component that gets the object is looked at itself.
    for (const more of ['', 'by={(item) => item.n}']) expect(canRunLater(`import Cart from './Cart.soku'; ${cart}`, `<Cart cart={cart} ${more} />`)).toBe(false);
  });

  const canRunLater = (script: string, markup: string) => new ComponentCompiler(createDefaultConfig()).canRunLater('src/A.soku', `<script>${script}</script><p>${markup}</p>`);
  test('a function that only the page calls can start something', () => {
    expect(canRunLater('let n = 0; async function more() { await 1; n++; }', '{more() ? 1 : 0}{n}')).toBe(true);
    expect(canRunLater("import { load } from './lib.js'; let n = 0; function start() { return load().then(() => { n++; }); }", '{start() ? 1 : 0}{n}')).toBe(true);
    expect(canRunLater('let n = 0; function add() { n++; return n; }', '{add()}')).toBe(false);
    expect(canRunLater('const [n, setN] = createSignal(0);', '{n}')).toBe(true);
  });

  test('a shared function that ends later, called when the page starts', async () => {
    const one = await buildFixture({ ...LIB, 'src/pages/index.soku': "<script>import { items, fill } from '../items.soku'; fill();</script><main><b>{items.length}</b></main>" });
    try {
      expect(one.app()).toContain('<b>0</b>');
      await one.hydrate();
      await tick();
      expect(value()).toBe('2');
    } finally {
      one.cleanup();
    }
  });
});
