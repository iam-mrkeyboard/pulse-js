/**
 * How often an effect and `when` run. They start something each time, such as a request, so once too often is a
 * mistake, and once for their own work is one without an end.
 */
import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { buildFixture, type Fixture } from './helpers/fixture';

const FILES = {
  // `ran` counts, and stops what would never end.
  'src/lib.js': `const wait = () => new Promise((resolve) => setTimeout(resolve)); export const ran = () => { if (++globalThis.runs > 500) throw new Error('without an end'); };
export const seen = (...values) => { ran(); globalThis.last = JSON.stringify(values); };
export const save = async (x) => { ran(); await wait(); }; export const quick = async (x) => { ran(); }; export const later = (x, done) => { ran(); setTimeout(() => done(7)); };
export const search = async (text) => { ran(); await wait(); return [text + Math.random()]; };
export const connect = (id) => { ran(); const socket = { close() {} }; for (const at of [1, 4]) setTimeout(() => socket.onmessage?.({ data: 'a' }), at); return socket; };
export const load = async (state) => { ran(); state.isBusy = true; await wait(); state.isBusy = false; state.at = Math.random(); };
export const store = { n: 0, isBusy: false, async load() { ran(); this.isBusy = true; await wait(); this.isBusy = false; this.n++; }, get total() { return this.n; }, count() { return this.n; } };
export let clock = 0; export const tick = () => { clock++; };
export const api = new (class Api { calls = 0; async save(x) { ran(); this.calls++; await wait(); this.calls++; } async log() { this.calls++; await wait(); } })();`,
  'src/shared.soku': "<script>import { search } from './lib.js'; export const found = { text: 'a', list: [], open: 0 }; export async function find() { found.list = await search(found.text); }</script>",
  'src/Reads.soku': "<script>import { seen } from './lib.js'; always(() => { if (props.get) seen(props.get()); });</script><i>row</i>",
  'src/Row.soku': "<script>import { save } from './lib.js'; always(() => { save(props.of); });</script><i>{props.of.id}</i>",
  'src/Child.soku': "<script>import { save, seen } from './lib.js'; always(() => { save(props.of.query); props.onRun(); }); always(() => { if (props.read) seen(props.read()); });</script><i>{props.of.n}</i>",
};
const STATE = "const state = { room: { id: 1 }, query: 'a', list: [], n: 0, open: false, status: '' };", N = 'state.n++;', STAMP = 'function done() { state.status = Math.random(); }';

/** [script, what a click does, runs at the start, runs after the click, more markup] */
const CASES: Record<string, [script: string, click: string, start: number, more: number, markup?: string]> = {
  // Nothing that it reads is different.
  'a function of another file': [`${STATE} always(() => { save(state); });`, N, 1, 1],
  'one that ends at once': [`${STATE} always(() => { quick(state); });`, N, 1, 1],
  'that is waited for': [`${STATE} always(async () => { await save(state); });`, N, 1, 1],
  'two, one after the other': [`${STATE} always(async () => { await save(state); await save(state); });`, N, 2, 2],
  'in an own function': [`${STATE} async function go() { await save(state); await save(state); } always(() => { go(); });`, N, 2, 2],
  'in then, with a let': [`${STATE} let count = 0; always(() => { save(state).then(() => { count++; }); });`, N, 1, 1],
  'a callback': [`${STATE} let given = 0; always(() => { later(state, (x) => { given = x; }); });`, N, 1, 1],
  'a callback with a name': [`${STATE} let given = 0; const end = (x) => { given = x; }; always(() => { later(state, end); });`, N, 1, 1],
  'two effects': [`${STATE} always(() => { save(state); }); always(() => { save(state); });`, N, 2, 2],
  'in the markup': [`${STATE} async function more() { await save(state); }`, N, 1, 1, '{more() ? 1 : 0}'],
  'two in the markup': [`${STATE} async function more() { await save(state); } function start() { save(state); return 1; }`, N, 2, 2, '{more() ? 1 : 0}{start()}'],
  'a function of the markup that starts it': [`${STATE} function start() { save(state); return 1; }`, N, 1, 1, '{start()}'],

  // Something else in the same object changes.
  'a connection that messages arrive on': [`${STATE} always(() => { const s = connect(state.room.id); s.onmessage = (e) => { state.list.push(e.data); }; return () => s.close(); });`, N, 1, 0],
  'a connection to another room': [`${STATE} always(() => { const s = connect(state.room.id); return () => s.close(); });`, 'state.room = { id: 2 };', 1, 1],
  'to the same room in another object': [`${STATE} always(() => { const s = connect(state.room.id); return () => s.close(); });`, 'state.room = { id: 1 };', 1, 0],
  'a search': [`${STATE} always(async () => { state.list = await search(state.query); });`, N, 1, 0],
  'a search for something else': [`${STATE} always(async () => { state.list = await search(state.query); });`, "state.query = 'b';", 1, 1],
  'a search in a file that shares state': ["const state = { n: 0 }; always(() => { find(); });", 'found.open++;', 1, 0],
  'for something else there': ["const state = { n: 0 }; always(() => { find(); });", "found.text = 'b';", 1, 1],
  'a store that loads': [`${STATE} always(() => { store.load(); });`, N, 1, 0],
  'an object of another file': [`${STATE} always(async () => { await api.save(state.query); await api.log(); });`, N, 1, 0],
  'a timer': [`${STATE} always(() => { seen(state.query); const t = setTimeout(() => { state.n++; }); return () => clearTimeout(t); });`, N, 1, 0],
  'names taken out': [`${STATE} always(() => { const { query, room } = state; seen(query, room); });`, N, 1, 0],
  'one of them': [`${STATE} always(() => { const { query, room: { id } } = state; seen(query, id); });`, 'state.room.id++;', 1, 1],
  'a path with ?.': [`${STATE} always(() => { seen(state.room?.id, state.none?.id.x); });`, N, 1, 0],
  'one that is there later': [`${STATE} always(() => { seen(state.user?.name); });`, "state.user = { name: 'a' };", 1, 1],
  'one that is null': [`${STATE} const none = state.none, first = state.list.at(0) ?? null; always(() => { seen(none, first); });`, 'state.list.push(2);', 1, 1],
  'one that is gone': [`${STATE} always(() => { if (state.open || state.room) seen(state.room.id); });`, 'state.room = null;', 1, 0],
  // Nothing at the end of the path is not the same as no path.
  'one whose path is gone': [`const state = { n: 0, room: {} }; always(() => { try { seen(state.room.id); } catch { seen('no room'); } });`, 'state.room = null;', 1, 1],
  'and is there again': [`const state = { n: 0, room: null }; always(() => { try { seen(state.room.id); } catch { seen('no room'); } });`, 'state.room = {};', 1, 1],
  'an index': [`${STATE} always(() => { seen(state.list[0], state['query']); });`, "state.list.push(1);", 1, 1],
  'a child of the component': [STATE, N, 1, 0, '<Child of={state} onRun={() => {}} />'],
  'a function that the child calls': [`${STATE} const log = []; function note() { log.push(log.length); }`, N, 1, 0, '<Child of={state} onRun={note} />'],
  'a function that the child reads': [STATE, "state.query = 'b';", 2, 2, '<Child of={state} onRun={() => {}} read={() => state.query} />'],
  'in a row that gets another item': [`let rows = [{ id: 1 }]; const state = { n: 0 };`, 'rows = [{ id: 2 }];', 1, 1, '<List each={rows} as="row" key={0}><Reads get={() => row.id} /></List>'],
  'the same in braces': [`let rows = [{ id: 1 }]; const state = { n: 0 };`, 'rows = [{ id: 2 }];', 1, 1, '<List each={rows} as="row" key={0}><Reads get={() => { const { id } = row; return id; }} /></List>'],
  'a row whose item stays': [`let rows = [{ id: 1 }]; const state = { n: 0 };`, N, 1, 0, '<List each={rows} as="row" key={0}><Reads get={() => row.id} /></List>'],
  'something in that row': [`let rows = [{ id: 1, n: 0 }]; const state = { n: 0 };`, 'rows[0].id++;', 1, 1, '<List each={rows} as="row" key={0}><Reads get={() => row.id} /></List>'],
  // A function in the markup looks at the whole row.
  'something else in that row': [`let rows = [{ id: 1, n: 0 }]; const state = { n: 0 };`, 'rows[0].n++;', 1, 1, '<List each={rows} as="row" key={0}><Reads get={() => row.id} /></List>'],
  'another item with the same in it': [`let rows = [{ id: 1, n: 0 }]; const state = { n: 0 };`, 'rows = [{ id: 1, n: 0 }];', 1, 0, '<List each={rows} as="row" key={0}><Reads get={() => row.id} /></List>'],
  'the whole row': [`let rows = [{ id: 1, n: 0 }]; const state = { n: 0 };`, 'rows[0].n++;', 1, 1, '<List each={rows} as="row" key={0}><Reads get={() => row} /></List>'],
  'the place of a row': [`let rows = [{ id: 1 }, { id: 2 }]; const state = { n: 0 };`, 'rows = [rows[1], rows[0]];', 2, 2, '<List each={rows} as="row" key="id"><Reads get={() => index} /></List>'],
  'one in each row': [`let rows = [{ id: 1 }, { id: 2 }]; const state = { n: 0 };`, N, 2, 0, '<List each={rows} as="row"><Row of={row} /></List>'],
  'with a key': [`let rows = [{ id: 1 }, { id: 2 }]; const state = { n: 0 };`, N, 2, 0, '<List each={rows} as="row" key="id"><Row of={row} /></List>'],
  'in rows that are made again': [`let rows = [{ id: 1 }, { id: 2 }]; const state = { n: 0 };`, N, 2, 0, '<List each={rows.map((x) => ({ ...x }))} as="row"><Row of={row} /></List>'],
  'in a row that is new': [`let rows = [{ id: 1 }, { id: 2 }]; const state = { n: 0 };`, 'rows.push({ id: 3 });', 2, 1, '<List each={rows} as="row"><Row of={row} /></List>'],
  'in the row that changes': [`let rows = [{ id: 1 }, { id: 2 }]; const state = { n: 0 };`, 'rows[1].id = 3;', 2, 1, '<List each={rows} as="row"><Row of={row} /></List>'],

  // A const.
  'a const with a new array each time': [`${STATE} const open = state.list.filter((x) => !x.done); always(() => { save(open); });`, N, 1, 0],
  'with something else in it': [`${STATE} const open = state.list.filter((x) => !x.done); always(() => { save(open); });`, 'state.list.push({ a: 1 });', 1, 1],
  'a const with a number': [`${STATE} const count = state.list.length; always(() => { seen(count); });`, 'state.list.push(1);', 1, 1],
  'a const that it changes itself': [`${STATE} const log = [], size = log.length; always(() => { log.push(state.query); seen(size); });`, N, 1, 0],
  // Only its methods are used, and it is not known what these read.
  'a const of a class': ["const state = { n: 0, api }; const mine = state.api; always(() => { mine.save(1); });", 'state.api.calls = 50;', 1, 0],
  'another one of that class': ["const state = { n: 0, api }; const mine = state.api; always(() => { ran(); mine.log(); });", 'state.api = Object.create(api);', 1, 1],
  'a const that is null then': ["const state = { n: 0, api: null }; const mine = state.api; always(() => { ran(); mine?.log(); });", 'state.api = api;', 1, 1],
  'a const with an object of another file': ["const state = { n: 0, store }; const mine = state.store; always(() => { seen(mine.count()); });", 'state.store.n = 19;', 1, 1],
  'another object with the same in it': ["let state = { n: 0, in: { x: 1 } }; const inner = state.in; always(() => { seen(inner); });", 'state = structuredClone(state);', 1, 0],
  'and then something in that one': ["let state = { n: 0, in: { x: 1 } }, k = 0; const inner = state.in; always(() => { seen(inner); });", 'state = structuredClone(state); state.in.x++;', 1, 1],

  // Own objects and classes.
  // It is not known what a method of another file reads, or what it does: `ids.next()`.
  'a method of another file': [`${STATE} always(() => { seen(store.count()); });`, 'store.n = 19;', 1, 0],
  'a number of another file': [`${STATE} always(() => { seen(clock); });`, 'tick();', 1, 1],
  'a getter': [`${STATE} always(() => { seen(store.total); });`, 'store.n = 9;', 1, 1],
  'a method that uses this': ["const state = { n: 0, list: [], count() { return this.list.length; } }; always(() => { seen(state.count()); });", 'state.list.push(1);', 1, 1],
  'and does not use the rest': ["const state = { n: 0, list: [], count() { return this.list.length; } }; always(() => { seen(state.count()); });", N, 1, 0],
  'names taken out of this': ["const state = { n: 0, list: [], count() { const { list } = this; return list.length; } }; always(() => { seen(state.count()); });", 'state.list.push(1);', 1, 1],
  'this for another function': ["const state = { n: 0, list: [], send() { save(this); } }; always(() => { state.send(); });", N, 1, 1],
  'a method that only adds': ["const state = { n: 0, list: [], add() { this.list.push(1); this.n = 1; } }; always(() => { ran(); state.add(); });", N, 1, 0],
  'a class': ["class Cart { items = []; n = 0; add() { this.items.push(1); } count() { return this.items.length; } } const state = new Cart(); always(() => { seen(state.count()); });", 'state.add();', 1, 1],
  'a private name behind a getter': ["class Cart { #items = []; n = 0; add() { this.#items.push(1); } get count() { return this.#items.length; } } const state = new Cart(); always(() => { seen(state.count); });", 'state.add();', 1, 1],

  // It changes something that it reads.
  'before it ends': [`${STATE} always(() => { seen(state); state.n++; });`, N, 1, 1],
  'only writes': [`${STATE} const close = () => (state.open = false); always(() => { ran(); close(); });`, 'state.open = true;', 1, 0],
  'after an await': [`${STATE} always(async () => { state.status = 'saving'; await save(state); state.status = 'saved'; });`, N, 1, 1],
  'in an own function that waits': [`${STATE} async function go() { state.status = 'saving'; await save(state); state.status = 'saved'; } always(() => { go(); });`, N, 1, 1],
  'with a helper': [`${STATE} always(async () => { await save(state); done(); }); ${STAMP}`, N, 1, 1],
  'with a helper that waits too': [`${STATE} async function go() { await save(state); await end(); } async function end() { await api.log(); state.status = Math.random(); } always(() => { go(); });`, N, 1, 1],
  'with a method': ["const state = { n: 0, at: 0, done() { this.at = Math.random(); } }; always(async () => { await save(state); state.done(); });", N, 1, 1],
  'with what it waited for': [`${STATE} always(async () => { done(await save(state)); }); ${STAMP}`, N, 1, 1],
  'a method with what it waited for': ["const state = { n: 0, at: 0, set() { this.at = Math.random(); } }; always(async () => { state.set(await save(state)); });", N, 1, 1],
  'in then': [`${STATE} always(() => { save(state).then(() => { state.status = Math.random(); }); });`, N, 1, 1],
  'in then, with a name': [`${STATE} always(() => { save(state).then(done); }); ${STAMP}`, N, 1, 1],
  'when it failed': [`${STATE} always(() => { save(state).then(() => { throw new Error('on purpose'); }).catch(done); }); ${STAMP}`, N, 1, 1],
  'in a function that is called at once': [`${STATE} always(() => { (async () => { await save(state); state.status = Math.random(); })(); });`, N, 1, 1],
  'in an arrow without braces': [`${STATE} const go = async () => (await save(state), state.status = Math.random()); always(() => { go(); });`, N, 1, 1],
  'each row after an await': ["const state = { n: 0, list: [{ at: 0 }] }; always(async () => { await save(state); state.list.forEach((row) => { row.at = Math.random(); }); });", N, 1, 1],
  'after fetch': [`${STATE} always(async () => { seen(state); await fetch('data:,x').catch(() => {}); state.status = Math.random(); });`, N, 1, 1],
  'another file changes it after an await': [`${STATE} always(async () => { seen(state); await null; await load(state); });`, N, 2, 2],
  'another file changes it': [`${STATE} always(() => { load(state); });`, N, 1, 1],

  // Something else changes it, and that is new.
  'a message changes what it read': [`${STATE} always(() => { const s = connect(state.query); if (state.query === 'a') s.onmessage = () => { state.query = 'b'; }; });`, N, 2, 0],
  'a message that comes after an await': [`${STATE} always(async () => { const s = connect(state.query); await null; if (state.query === 'a') s.onmessage = () => { state.query = 'b'; }; });`, N, 2, 0],
  'one with a function that has a name': [`${STATE} always(async () => { seen(state.n); await null; if (!state.n) later(1, add); }); function add() { state.n++; }`, 'state.open = true;', 3, 0],
  'another effect does': [`${STATE} const log = []; always(() => { log.push(state.query); }); always(() => { seen(log.length); });`, "state.query = 'b';", 1, 1],
  'another effect does that later': [`${STATE} always(async () => { await save(state.query); state.status += 'x'; }); always(() => { seen(state.status); });`, "state.query = 'b';", 3, 2],
  'the handler after an await': [`${STATE} always(() => { save(state); });`, 'await null; state.n++;', 1, 1],

  'when saves': [`${STATE} when(state, () => save(state));`, N, 0, 1],
  'when changes the status of that': [`${STATE} when(state, async () => { state.status = 'saving'; await save(state); state.status = 'saved'; });`, N, 0, 1],
  // Its own change arrives together with one that is not.
  'when watches what is changed while it works': [`${STATE} when(state, async () => { await save(1); state.status = 'saved'; state.n = 5; });`, 'state.n++; setTimeout(() => { state.query += 1; });', 0, 2],
  'when does it with a helper': [`${STATE} when(state, async () => { await save(state); done(); }); ${STAMP}`, N, 0, 1],
  'when does it in then': [`${STATE} when(state, () => { save(state).then(done); }); ${STAMP}`, N, 0, 1],
  'when lets another file do it': [`${STATE} when(state, () => load(state));`, N, 0, 1],
  'two when, and the first changes what the second watches': [`${STATE} when(state.n, () => { state.status += 'x'; }); when({ ...state }, () => ran());`, N, 0, 1],
  'and the second what the first watches': [`${STATE} when({ ...state }, () => ran()); when(state.n, () => { state.status += 'x'; });`, N, 0, 2],
  'when what another one changes later': [`${STATE} when(state.n, async () => { await save(1); state.status += 'x'; }); when(state.status, () => ran());`, N, 0, 2],
};

/** Ways to only add to `state.list`. An effect that does one of these does not look at the list. */
const ADDS: Record<string, string> = {
  'in braces': 'const add = (x) => { state.list.push(x); }; always(() => { ran(); add(1); });',
  'a function that gives back what push gives': 'const add = (x) => state.list.push(x); always(() => { ran(); add(1); });',
  'the same through another function': 'const add = (x) => state.list.push(x), both = (x) => add(x); always(() => { ran(); both(1); });',
  'with return': 'function add(x) { return state.list.unshift(x); } always(() => { ran(); add(1); });',
  'in an object': 'const own = { add: (x) => state.list.push(x) }; always(() => { ran(); own.add(1); });',
  'in forEach': 'always(() => { ran(); [1, 2].forEach((x) => state.list.push(x)); });',
  'taken out in forEach': 'always(() => { ran(); [1].forEach(() => state.list.pop()); });',
  'after a condition': 'always(() => { ran(); Date.now() > 0 && state.list.push(1); });',
  'one of two': 'always(() => { ran(); Date.now() > 0 ? state.list.push(1) : state.list.pop(); });',
  'with void and a comma': 'always(() => { ran(); void (state.list.push(1), state.list.push(2)); });',
  'as the whole effect': 'always(() => (ran(), state.list.push(1)));',
  'taken out, as the whole effect': 'always(() => (ran(), state.list.pop()));',
  'after waiting': 'const add = async (x) => state.list.push(x); always(() => { ran(); add(1); });',
};
for (const [name, script] of Object.entries(ADDS)) CASES[`adding to a list, ${name}`] = [`${STATE} ${script}`, 'state.list.push(5);', 1, 0];
for (const [method, kind] of [['add(1)', 'Set'], ['delete(1)', 'Set'], ['set(1, 2)', 'Map'], ['clear()', 'Map']]) {
  CASES[`adding and deleting in a class, ${method}`] = [`class Store { all = new ${kind}(); change() { return this.all.${method}; } } const store2 = new Store(), state = { n: 0 }; always(() => { ran(); store2.change(); });`, `store2.all.${kind === 'Set' ? 'add(5)' : 'set(5, 5)'};`, 1, 0, '{store2.all.size}'];
}
Object.assign(CASES, {
  'adding to a Set': ["const state = { n: 0, tags: new Set() }; const tag = (x) => state.tags.add(x); always(() => { ran(); tag(1); });", 'state.tags.add(5);', 1, 0, '{state.tags.size}'],
  // These do look at it.
  'sorting a list and using it': [`${STATE} const sorted = () => state.list.sort(); always(() => { seen(sorted().length); });`, 'state.list.push(5);', 1, 1],
  'adding to a list and looking at it': [`${STATE} const add = (x) => (state.list.push(x), state.list.length); always(() => { ran(); add(1); });`, 'state.list.push(5);', 1, 1],
  'a condition that looks at a list': [`${STATE} always(() => { ran(); state.list.length < 1 && state.list.push(1); });`, 'state.list.push(5);', 1, 1],
  'sorting a list and using it after a comma': [`${STATE} always(() => { seen((1, state.list.sort()).length); });`, 'state.list.push(5);', 1, 1],
  'taking an item and using it': [`${STATE} const take = () => state.list.pop(); always(() => { seen(take()); });`, 'state.list.push(5);', 1, 1],
});

test('`createEffect`, the name before v0.21, does the same', async () => {
  const compile = (script: string) => new ComponentCompiler(createDefaultConfig({ root: '/app' })).compile('/app/src/A.soku', `<script>import { ran, seen, save, quick, later, search, connect, load, store, api, clock, tick } from './lib.js'; ${script}</script><b onClick={() => state.n++}>{state.n}</b>`);
  let compared = 0;
  for (const [script] of Object.values(CASES)) if (script.includes('always(')) {
    compared++;
    const [now, before] = [await compile(script), await compile(script.replaceAll('always(', 'createEffect('))].map((code) => code.replaceAll('createEffect', 'always').replaceAll(/_\$x = { t: '(\w+)'/.exec(code)![1]!, 'its own name'));
    expect(before).toBe(now);
  }
  expect(compared).toBeGreaterThan(80);
});

const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((resolve) => setTimeout(resolve, 1)); };

describe('an effect runs once for', () => {
  const names = Object.keys(CASES), g = globalThis as any;
  let fx: Fixture;
  beforeAll(async () => {
    g.runs = 0;
    fx = await buildFixture({ ...FILES, ...Object.fromEntries(names.map((name, i) => {
      const [script, click, , , markup = ''] = CASES[name]!;
      return [`src/Case${i}.soku`, `<script>import { ran, seen, save, quick, later, search, connect, load, store, api, clock, tick } from './lib.js'; import { found, find } from './shared.soku'; import Child from './Child.soku'; import Reads from './Reads.soku'; import Row from './Row.soku'; ${script}</script>\n<main><b>{state.n}</b>${markup}<button onClick={${click.startsWith('await') ? 'async ' : ''}() => { ${click} }}>x</button></main>`];
    })), ...Object.fromEntries(names.map((_, i) => [`src/pages/p${i}.soku`, `<script>import Case from '../Case${i}.soku'; let isHere = true;</script>\n<section><Case if={isHere} /><u onClick={() => { isHere = false; }}>leave</u></section>`])) });
  }, 30_000);
  afterAll(() => fx.cleanup());
  names.forEach((name, i) => test(name, async () => {
    const [, , atStart, afterClick] = CASES[name]!;
    g.runs = 0;
    const { errors } = await fx.hydrate(`p${i}`);
    await settle();
    const first = g.runs;
    document.querySelector('button')!.click();
    await settle();
    const more = g.runs - first;
    // The tests share the document and the files.
    document.querySelector('u')!.click();
    expect(document.querySelector('main')).toBeNull();
    expect({ start: first, more, errors }).toEqual({ start: atStart, more: afterClick, errors: [] });
  }));
});

test.each([
  ['an effect', 'always(async () => { state.found = await search(state.query); });', '1', '1'],
  ['an effect with a let', "let text = 'a'; always(async () => { state.found = await search(text); });", '1', '0'],
  ['when', 'when(state.query, async (text) => { state.found = await search(text); });', '0', '1'],
])('a function in the markup that starts something shows what %s loads later', async (_, script, start, after) => {
  const fx = await buildFixture({
    ...FILES,
    'src/pages/index.soku': `<script>import { save, search } from '../lib.js'; const state = { found: [], query: 'a' }; function count() { save(1); return state.found.length; } ${script}</script><main><b>{count()}</b><button onClick={() => { state.query = 'b'; state.found = []; }}>x</button></main>`,
  });
  try {
    (globalThis as any).runs = 0;
    await fx.hydrate();
    await settle();
    const shown = () => document.querySelector('b')!.textContent;
    expect(shown()).toBe(start);
    document.querySelector('button')!.click();
    await settle();
    expect(shown()).toBe(after);
  } finally { fx.cleanup(); }
}, 30_000);

test.each([
  ['a function in the markup', 'function start() { load(state); return 1; }', '{start()}'],
  ['an async one', 'async function start() { await load(state); }', "{start() ? 1 : 0}"],
  ['a const', 'const started = start(state.id); function start(id) { load(state); return id; }', '{started}'],
])('the rest of the page shows what %s loads', async (_, script, markup) => {
  const fx = await buildFixture({
    ...FILES,
    'src/pages/index.soku': `<script>import { load, seen } from '../lib.js'; const state = { id: 1, at: 0, isBusy: false }; ${script} always(() => { seen(state.at > 0); });</script><main><b>{state.at ? 'there' : 'not yet'}</b>${markup}<button onClick={() => { state.at = 0; state.id++; }}>x</button></main>`,
  });
  try {
    (globalThis as any).runs = 0;
    await fx.hydrate();
    await settle();
    const shown = () => [document.querySelector('b')!.textContent, (globalThis as any).last];
    expect(shown()).toEqual(['there', '[true]']);
    document.querySelector('button')!.click();
    await settle();
    expect(shown()).toEqual(['there', '[true]']);
  } finally { fx.cleanup(); }
}, 30_000);

/** Two that never agree, and rows that are new at each look, so their effects are too. */
test.each([
  ['effects', "const a = { x: 0 }, b = { x: 0 }; always(() => { a.x = b.x + 1; }); always(() => { b.x = a.x + 1; });", ''],
  ['rows with another key each time', "const rows = [{ id: 1 }, { id: 2 }];", '<List each={rows} as="row" key={Math.random()}><Row of={row} /></List>'],
])('%s that never end are stopped, and the page goes on', async (_, script, markup) => {
  const fx = await buildFixture({
    'src/lib.js': 'export const seen = () => {};',
    'src/Row.soku': "<script>import { seen } from './lib.js'; always(() => { seen(props.of); });</script><i>row</i>",
    'src/pages/index.soku': `<script>import Row from '../Row.soku'; const state = { n: 0 }; ${script}</script><main><b>{state.n}</b>${markup}<button onClick={() => { state.n++; }}>x</button></main>`,
  });
  try {
    const { errors } = await fx.hydrate();
    expect(errors.join()).toContain('Endless loop: effects keep triggering each other');
    const button = document.querySelector('button')!, error = console.error;
    console.error = () => {};
    try {
      for (const shown of ['1', '2']) {
        button.click();
        await settle();
        expect(document.querySelector('b')!.textContent).toBe(shown);
      }
    } finally { console.error = error; }
  } finally { fx.cleanup(); }
}, 30_000);

// A loop has two steps, and it can be stopped after each of them: a row that is made changes an object, and
// because of that all rows are made again. A click starts it one step later.
test.each([['at the start', 'let isOpen = true, m = 0;', 'm++'], ['by a click', 'let isOpen = false;', 'isOpen = true']])('later changes in objects show when a loop was stopped that began %s', async (_, script, start) => {
  const fx = await buildFixture({
    'src/Row.soku': '<script>props.of.times = (props.of.times ?? 0) + 1;</script><i>row</i>',
    'src/pages/index.soku': `<script>import Row from '../Row.soku'; const state = { n: 0 }, rows = [{ id: 1 }]; ${script}</script><main><b>{state.n}</b><u if={isOpen}><List each={rows} as="row" key={Math.random()}><Row of={row} /></List></u><button onClick={() => { ${start}; }}>x</button><em onClick={() => { state.n++; }}>x</em></main>`,
  });
  const error = console.error, errors: string[] = [];
  console.error = (...args) => { errors.push(args.map(String).join(' ')); };
  try {
    errors.push(...(await fx.hydrate()).errors.map(String));
    document.querySelector('button')!.click();
    await settle();
    expect(errors.join()).toContain('Endless loop: effects keep triggering each other');
    for (const shown of ['1', '2']) {
      document.querySelector('em')!.click();
      await settle();
      expect(document.querySelector('b')!.textContent).toBe(shown);
    }
  } finally { console.error = error; fx.cleanup(); }
}, 30_000);

// What the first or the second one does after that must show too.
test.each(['a.x', 'b.x'])('two `when` that never agree are stopped, and the page goes on: %s', async (late) => {
  const run = (from: string, to: string) => `when(${from}, async () => { ${to} = ${from} + 1; ${from === late ? 'await null; state.n = 1;' : ''} });`;
  const fx = await buildFixture({
    'src/pages/index.soku': `<script>const a = { x: 0 }, b = { x: 0 }, state = { n: 0 }; ${run('a.x', 'b.x')} ${run('b.x', 'a.x')}</script><main><b>{state.n}</b><button onClick={() => { a.x++; }}>x</button></main>`,
  });
  try {
    await fx.hydrate();
    const error = console.error, errors: string[] = [];
    console.error = (...args) => { errors.push(args.map(String).join(' ')); };
    try { document.querySelector('button')!.click(); await settle(); } finally { console.error = error; }
    expect(errors.join()).toContain('Endless loop: effects keep triggering each other');
    expect(document.querySelector('b')!.textContent).toBe('1');
  } finally { fx.cleanup(); }
}, 30_000);
