/** Names that start with `_$` are for compiled code. A component that has one says so, and where (#300). */
import { expect, test } from 'bun:test';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';

const compile = (source: string) => new ComponentCompiler(createDefaultConfig({ root: '/app' })).compile('/app/src/A.soku', source).then(() => 'it compiles', (error) => String(error.message));
const message = (name: string, place: string) => `names that start with _$ are for the code that Sokudo makes. Call ${name} something else (/app/src/A.soku:${place})`;

test.each([
  ['state', '<script>\n  let _$x = 1;\n</script>\n<p>{_$x}</p>', '_$x', '2:7'],
  ['the name of a setter', '<script>let x = 1; let _$set_x = 2;</script><p onClick={() => x++}>{x}{_$set_x}</p>', '_$set_x', '1:24'],
  ['a function', '<script>\n  let x = { a: 1 };\n  function _$in(a) { return 5; }\n</script>\n<p>{_$in(x)}</p>', '_$in', '3:12'],
  ['a parameter', '<script>const f = (_$in) => _$in;</script><p>{f(1)}</p>', '_$in', '1:20'],
  ['a pattern', '<script>const { a: [_$t1] } = props;</script><p>{1}</p>', '_$t1', '1:21'],
  ['an import', "<script>import { _$h } from './a.js';</script><p>{1}</p>", '_$h', '1:18'],
  ['a handler', '<p onClick={(_$e) => _$e.x}>a</p>', '_$e', '1:14'],
  ['a List', '<script>let all = [1];</script><List each={all} as="_$n0"><p>a</p></List>', '_$n0', '1:32'],
  ['TypeScript', '<script lang="ts">\n  let _$x: number = 1;\n</script>\n<p>{_$x}</p>', '_$x', '2:7'],
])('%s', async (_, source, name, place) => expect(await compile(source)).toBe(`Sokudo Error: ${message(name, place)}`));

test('a property, a name of another file and _$ alone can be anything', async () => {
  expect(await compile("<script>import { _$a as a } from './a.js'; let _$ = { _$b: 1, _$c() {} }; class A { _$d = 1; }</script><p title={_$._$b} onClick={() => _$ = { _$b: a }}>{'_$text'} _$x</p>")).toBe('it compiles');
});
