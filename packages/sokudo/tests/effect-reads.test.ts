/** What the compiler writes down of an effect: what it looks at, and which changes are its own work. */
import { describe, expect, test } from 'bun:test';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';

const compiler = new ComponentCompiler(createDefaultConfig());
const compile = async (script: string) => {
  const code = await compiler.compile('src/Page.soku', `<script>import { seen, save, listen, store } from './lib.js'; const state = { a: {}, list: [], n: 0, save() { this.n++; } }; let count = 0, text = '', key = 'a'; const items = state.list.filter((x) => x); function done() { state.n = 9; } ${script};</script><main>{state.n}{count}{text}{key}<button onClick={() => { state.n++; count++; text += 'a'; key += 'b'; }}>x</button></main>`);
  new Bun.Transpiler({ loader: 'js' }).transformSync(code);
  return code;
};

describe('an effect looks at', () => {
  /** What it does, and what it looks at. `own` in it is what the effect changes and does not look at. */
  test.each([
    ['seen(state.a.b)', 'state.a.b'],
    ['seen((state.a).b)', '(state.a).b'],
    ['seen(state)', ''],
    ["seen(state['a-b'].c, state.list[0].n)", "state['a-b'].c | state.list[0].n"],
    ['seen(state.a[key].b)', 'state.a'],
    ['seen(state.a?.b.c)', 'state.a?.b.c'],
    ['seen((state.a?.b).c)', '(state.a?.b).c'],
    ['seen((state.a?.b).c.map((x) => x))', '(state.a?.b).c'],
    ['seen(state.a?.list.map((x) => x))', 'state.a'],
    ['seen(state.a?.[key].b)', 'state.a'],
    ['seen(state.list.map((x) => x).length)', 'state.list'],
    ['seen(state.list.length)', 'state.list.length'],
    ['state.tag.html`x`', 'state.tag'],
    ['seen(state.a.b ? state.c : 1)', 'state.a.b | state.c'],
    ['seen({ a: state.a }, `${state.b}`, !state.c)', 'state.a | state.b | state.c'],
    ['seen(props.user.name, props.user)', 'props.user.name | props.user'],
    ['seen(store.a.n, store)', 'store.a.n | store'],
    ['seen(store.get(1), store.has(1))', 'store'],
    // It is not known what these read.
    ['seen(store.count(1), store.a.count(), props.count(), props.user.count())', ''],
    ['state.count()', ''],
    ['seen(new state.a.Box(state.n).b, new (state.a.Box)(), new store.Box)', 'state.n'],
    ['seen(items, items.length)', 'items() | items().length'],
    ['seen(count, text.length)', ''],
    ['store.save(state.a)', 'state.a'],
    // Names that are taken out.
    ['const { a, b } = state; seen(a, b)', 'state.a | state.b'],
    ['const { a = 1 } = state.in; seen(a)', 'state.in.a'],
    ['const { a, ...rest } = state.in; seen(a, rest)', 'state.in'],
    ['const { [key]: a } = state.in; seen(a)', 'state.in'],
    ['const {} = state.in', 'state.in'],
    ['const [first] = state.list; seen(first)', 'state.list'],
    // What it changes, it does not look at.
    ['state.n = 1', ''],
    ['state.a.n = state.n', 'state.n'],
    ['state.a.n += state.m', 'state.m'],
    ['seen(state.a.n++)', ''],
    ['seen(state.a.n = 2)', ''],
    ['seen(delete state.a.n)', ''],
    ['for (state.a.n of [1]) seen(1)', ''],
    ['for (state.a.n in {}) seen(1)', ''],
    ['seen([state.a.n] = [1])', ''],
    ['seen({ x: state.a.n } = { x: 1 })', ''],
    ['seen({ x: state.a.n = 3 } = {})', ''],
    ['seen([...state.a.rest] = [1])', ''],
  ])('%s: %s', async (code, looksAt) => {
    const compiled = await compile(`createEffect(() => { ${code}; })`);
    const getters = compiled.match(/^function _\$g\d+\(.*$/gm) ?? [];
    // Each follows what is in there, also in a const.
    for (const getter of getters) expect(getter).toContain('_$in(');
    const found = [...compiled.matchAll(/^function _\$g\d+\(\) \{ return (.*); \}$/gm)].map(([, path]) => path!.replace(/_\$in\((.*?)(?:, 1)?\)(?=[).?[]|$)/g, '$1'));
    expect(found.join(' | ')).toBe(looksAt);
    // All of `state` is looked at only where the code uses it so.
    if (code !== 'seen(state)') expect(compiled.split('_$written(')[1]!.split('\n')[0]).not.toContain('_$in(state)');
  });

  test.each([
    ['get size() { return this.list.length; }', 'o.list.length'],
    ['get size() { const { list, n } = this; return list.length + n; }', 'o.list | o.n'],
    ['get size() { const { b } = this.a; return b; }', 'o.a.b'],
    ['get size() { return this.list.map((x) => x).length; }', 'o.list'],
    ['send() { save(this); }', ''],
    ['add() { this.n++; this.list.push(1); delete this.a.b; }', ''],
    ['add() { this.n = this.m; }', 'o.m'],
    ['add() { return (this.a.b = 2); }', ''],
  ])('this in a method: %s: %s', async (method, looksAt) => {
    const compiled = await compile(`const box = { ${method} }; createEffect(() => { seen(box.size); })`);
    expect([...compiled.matchAll(/^function _\$g\d+\(o\) \{ return _\$in\(o\)(.*); \}$/gm)].map(([, path]) => `o${path}`).join(' | ')).toBe(looksAt);
    expect(compiled.includes('_$in(this)')).toBe(method.startsWith('send'));
  });
});

const START = 'const _$for = _$starter();', OTHER = '_$touch(void 0, void 0, _$for)', WAIT = '_$touch(await null, void 0, _$for)';

test.each([
  ['createEffect(async () => { state.n = 1; await null; state.n = 2; })', `async () => { ${START} _$touch(state.n = 1, state, _$for); ${WAIT}; _$touch(state.n = 2, state, _$for); }`],
  ['async function go() { await null; done(); }', `{ ${START} ${WAIT}; _$work(_$for, done); }`],
  ['async function go() { await null; done(1, ...state.list); }', `{ ${START} ${WAIT}; _$work(_$for, done, 1, ..._$see(_$g0)); }`],
  ['async function go() { done(await null); }', `{ ${START} _$work(_$for, done, ${WAIT}); }`],
  ['async function go() { await null\n done()\n state.save() }', `{ ${START} ${WAIT}\n _$work(_$for, done)\n _$touch(_$work(_$for, () => state.save()), state, _$for) }`],
  ['async function go() { state.save(await null); }', `{ ${START} _$touch(_$work(_$for, (...a) => state.save(...a), ${WAIT}), state, _$for); }`],
  ['function go() { save(1).then((x) => { state.n = x; }); }', `.then((x) => { ${OTHER}; _$touch(state.n = x, state, _$for); }); }`],
  ['function go() { save(1).then(done).catch(done).finally(() => done(1)); }', `.then((...a) => _$work(_$for, done, ...a)).catch((...a) => _$work(_$for, done, ...a)).finally(() => (${OTHER}, _$work(_$for, done, 1)))`],
  ['function go() { (async () => { await null; state.n++; })(); }', `{ ${START} (async () => { ${WAIT}; _$touch(state.n++, state, _$for); })(); }`],
  ['const go = async () => (await null, state.n++)', `async () => { ${START} return ( (${WAIT}, _$touch(state.n++, state, _$for))); }`],
  ['const go = async (a = () => 1) => state.n++', `async (a = () => 1) => { ${START} return ( _$touch(state.n++, state, _$for)); }`],
  ['async function go(rows) { await null; rows.forEach((row) => { row.n++; }); }', '=> { _$touch(row.n++, row, _$for); })'],
  ['async function go(rows) { await null; rows.forEach(done); }', '=> rows.forEach((...a) => _$work(_$for, done, ...a))), void 0, _$for); }'],
  ['async function go() { done(\n  await null); }', `_$work(_$for, done, \n  ${WAIT}); }`],
  ['async function go() { state.save?.(await null); }', `_$touch(state.save?.(${WAIT}), state, _$for); }`],
  ['async function go() { state.save(\n  await null,\n  2); }', `(...a) => state.save(...a), \n  ${WAIT},\n  2), state, _$for); }`],
  ['async function go() { (await store).save(await null); }', '(_$touch(await _$see(_$g0), void 0, _$for)).save(_$touch(await null, void 0, _$for))'],
  ['async function go() { (state.save(await null)); state?.save(await null); }', `(_$touch(_$work(_$for, (...a) => state.save(...a), ${WAIT}), state, _$for)); _$touch(state?.save(${WAIT}), state, _$for); }`],
  ['async function go(x) { await null; done((x)); done(((1), 2), (3)); done /* (( */ ((x)); done(/* ( */); }', `_$work(_$for, done, (x)); _$work(_$for, done, ((1), 2), (3)); _$work(_$for, done, (x)); _$work(_$for, done/* ( */); }`],
  ['async function go() { state.save((await null)); (state.save) /* ( */ (((await null)), 1); (done)((1)); }', `(...a) => state.save(...a), (${WAIT})), state, _$for); _$touch(_$work(_$for, (...a) => (state.save) /* ( */ (...a), ((${WAIT})), 1), state, _$for); ((...a) => _$work(_$for, done, ...a))((1)); }`],
  // Not its own work.
  ['async function go(n = state.n++) { await null; }', `(n = _$touch(state.n++, state)) { ${START} ${WAIT}; }`],
  ['function go() { state.n++; done(); }', '{ _$touch(state.n++, state); done(); }'],
  ['function go() { listen(() => { state.n++; }); }', '=> { _$touch(); _$touch(state.n++, state); })'],
  ['async function go() { await null; listen(() => { state.n++; done(); }); }', '=> { _$touch(); _$touch(state.n++, state); done(); })'],
  ['async function go() { await null; listen(done); }', '_$in(listen, 3)(done)), void 0, _$for); }'],
])('its own work: %s', async (script, compiled) => {
  const found = (await compile(`${script}; createEffect(() => { ${/ go\b/.test(script) ? 'go(state.list)' : ''}; })`)).split('state.n = 9, state); } ')[1]!.split('; _$written(() => { ')[0];
  expect(found).toContain(compiled);
});

test('what only a handler calls, or what runs at once, does not ask who started it', async () => {
  const compiled = await compiler.compile('src/Page.soku', "<script>import { seen } from './lib.js'; const state = { n: 0, list: [] }; async function go() { await null; state.n++; } createEffect(() => { seen(state.n); state.list.forEach((row) => { row.n++; }); });</script><button onClick={go}>{state.n}</button>");
  expect(compiled).not.toContain('_$starter');
});

test.each([
  ['() => state.n', '"read": (() => _$in(state).n) }'],
  ['(() => state.n)', '"read": ((() => _$in(state).n)) }'],
  ['/* why */ () => state.n', '"read": (() => _$in(state).n) }'],
  ['async function () { await null; }', '"read": (async function () { _$touch(await null); }) }'],
  // This makes a function each time it is read.
  ['make(() => 1)', 'get "read"() { return (_$in(make, 1)('],
  ['state.save', 'get "read"() { return (_$in(state).save); }'],
])('a function in the markup is made once: %s', async (value, compiled) => {
  const code = await compiler.compile('src/Page.soku', `<script>import Part from './Part.soku'; import { make } from './lib.js'; const state = { n: 0, save() {} };</script><main>{state.n}<Part read={${value}} /><button onClick={() => { state.n++; }}>x</button></main>`);
  expect(code.split('_$component(').at(-1)).toContain(compiled);
});
