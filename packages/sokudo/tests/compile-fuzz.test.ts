/**
 * Random components with functions that call each other, promises, timers and parentheses. What the compiler
 * gives must be valid JavaScript. What a page then shows is checked in plain-state-fuzz and effects-fuzz.
 */
import { expect, test } from 'bun:test';
import * as acorn from 'acorn';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { random } from './helpers/random';

const COMPONENTS = Number(process.env.FUZZ) || 400, FIRST = Number(process.env.SEED) || 1;

function component(seed: number): string {
  const next = random(seed), pick = <T>(list: T[]) => list[Math.floor(next() * list.length)]!;
  const own = ['f', 'g', 'h'], call = () => pick([...own, 'load', 'store.load', '(f)', '(store.load)', 'store.at?.load', 'Kind.of']);
  const value = (depth: number): string => {
    if (!depth) return pick(['list', 'state', 'n', 'x', '[x]', '({ x })', 'load(x)', 'store.list[0]', 'n++', 'state.m', "'text'"]);
    const v = () => value(depth - 1);
    return pick([
      () => `${pick(own)}(${v()})`, () => `${call()}(${v()})`, () => `${call()}((${v()}), ${v()})`, () => `${call()}(/* ( */ ((${v()})))`, () => `${call()}()`,
      () => `[${v()}, ...[${v()}]]`, () => `({ a: ${v()}, x })`, () => `(n ? ${v()} : ${v()})`, () => `(${v()} ?? ${v()})`, () => `\`\${${v()}}\``, () => `(state.a = ${v()})`, () => `(n = ${v()})`,
      () => `(${v()}).map(${pick([...own, 'load', '(x) => x.a'])})`, () => `(${v()}).forEach((x) => ${v()})`, () => `new ${pick(['Kind', 'store.Kind', 'state.in.Kind', '(store.Kind)'])}(${v()})`, () => `(${v()})?.a`,
      () => `load(${v()}).then(${call()}).catch(${pick(own)})`, () => `new Promise((done) => setTimeout(done, ${v()}))`, () => `Promise.all([${v()}].map(load))`,
      () => `(() => { const a = ${v()}, b = () => ${v()}; ${pick(['load(b);', 'setTimeout(b);', ''])} return b; })()`, () => `(async () => { await ${v()}; ${call()}((${v()})); return ${v()}; })()`,
    ])();
  };
  const declare = (name: string) => pick([
    () => `function ${name}(x) { const a = ${value(2)}; ${pick(['', 'state.b = a;', 'n++;', 'list.push(a);'])} return ${value(2)}; }`,
    () => `const ${name} = (x) => ${value(2)};`,
    () => `async function ${name}(x) { await ${value(1)}; ${value(1)}; return ${value(2)}; }`,
  ])();
  return `<script>import { load, store, Kind } from './lib.js'; import Say from './Say.soku'; let n = 0, x = 1; const list = [], state = { in: {} };
${own.map(declare).join('\n')}
Kind; store; const one = ${value(2)}, two = ${value(3)};
createEffect(() => { ${value(2)}; });
when(${pick(['two', 'state.m', 'n'])}, ${pick(['f', 'load', `(now) => { ${value(1)}; }`])});
</script><main title={${value(1)}} onClick={() => { n++; ${value(2)}; }}>{one}{two}{${value(2)}}<List each={${value(1)}} as="row"><i onClick={${pick(['f', 'load', `() => ${value(1)}`])}}>{row.a}{${value(1)}}</i></List><Say text={${value(1)}} onDone={${pick(['g', 'load', `() => ${value(1)}`])}} /></main>`;
}

/** Without the names that are made from the text of the file. */
const plain = (code: string) => code.replace(/[0-9a-z]{6,8}(?=:\d)/g, '#').replace(/t: '[^']*'/, 't');

test(`${COMPONENTS} random components give valid code`, async () => {
  const compiler = new ComponentCompiler(createDefaultConfig()), { warn } = console;
  console.warn = () => {};
  try {
    for (let seed = FIRST; seed < FIRST + COMPONENTS; seed++) {
      const source = component(seed);
      let code = '';
      try {
        code = await compiler.compile('src/Page.soku', source);
        acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' });
        // In a TypeScript component it is the same code.
        if (seed % 4 === 0) expect(plain(await compiler.compile('src/Page.soku', source.replace('<script>', '<script lang="ts">')))).toBe(plain(code));
      } catch (error: any) {
        expect({ seed, source, error: String(error), at: code.split('\n')[error.loc?.line - 1] }).toBe(null as any);
      }
    }
  } finally {
    console.warn = warn;
  }
}, 120_000);
