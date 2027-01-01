/**
 * Random code that reads signals by name, with parameters, locals, patterns and catch
 * clauses of the same names. Compiled, it must give what the same code gives as plain
 * JavaScript with ordinary variables.
 */
import { expect, test } from 'bun:test';
import * as acorn from 'acorn';
import { compileScript } from '../src/server/script-compiler';
import { TemplateTransformer } from '../src/server/template-transformer';
import { HTMLParser } from '../src/bundler/compiler/html-parser';

const NAMES = ['a', 'b', 'settings'];

function random(seed: number) {
  let state = (seed * 2654435761) >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T,>(list: T[]) => list[Math.floor(next() * list.length)];
  const name = () => pick(NAMES);

  function expression(depth: number): string {
    if (depth <= 0) return pick([name(), name(), '1', "'x'", `{ ${name()} }`, `[${name()}]`]);
    const e = () => expression(depth - 1), n = name();
    return pick([
      () => n,
      () => `(${e()} + ${e()})`,
      () => `(${e()} ? ${e()} : ${e()})`,
      () => `\`\${${e()}}-${n}\``,
      () => `{ ${n}, k: ${e()}, ${pick(NAMES)}: ${e()}, [${n}]: 1 }`,
      () => `[...[${e()}], ${e()}]`,
      () => `new Box(${e()}).v`,
      () => `new settings.in.Box(${e()}).v`,
      () => `new settings['in'][${e()} && 'Box'](${e()}).v`,
      () => `new (${n} ? settings.in.Box : Box)().v`,
      () => `({ ${n}: ${e()} }).${n}`,
      () => `[${e()}].map(${n} => ${e()})`,
      () => `[{ ${n}: ${e()} }].map(({ ${n} }) => ${e()})`,
      () => `((${n}, k = ${e()}) => ${e()})(${e()})`,
      () => `(function ${n}() { return typeof ${n} + ${pick(NAMES.filter((x) => x !== n))}; })()`,
      () => `(() => { ${statements(depth - 1)} return ${e()}; })()`,
    ])();
  }
  function statements(depth: number): string {
    const e = () => expression(depth - 1), n = name();
    return pick([
      () => `const ${n} = ${pick(['1', "'local'"])};`,
      () => `let { ${n}, other = ${e().replaceAll(n, '2')} } = { ${n}: 3 }; ${n} += 1;`,
      () => `const [${n}] = [4];`,
      () => `if (true) { const ${n} = 5; out.push(${e()}); }`,
      () => `for (const ${n} of [6]) out.push(${e()});`,
      () => `for (let ${n} = 0; ${n} < 2; ${n}++) out.push(${n});`,
      () => `try { throw 7; } catch (${n}) { out.push(${e()}); }`,
      () => `if (true) { var ${n} = 8; }`,
      () => `out.push(${e()});`,
    ])();
  }
  return { expression, statements };
}

const values = 'class Made { constructor(v) { this.v = v; } } const inner = { Made, in: { Box: Made } };';
const signals = `${values} const [a, setA] = createSignal('A'), [Box, setBox] = createSignal(Made), [settings, setSettings] = createSignal(inner); const b = createMemo(() => 2);`;
const run = (code: string) => {
  try {
    return new Function('createSignal', 'createMemo', `const out = [];\n${code}\nreturn JSON.stringify(out);`)((v: any) => [() => v, () => {}], (f: any) => f);
  } catch (error: any) {
    // The same mistake can be worded differently: "a" or "a()".
    return error.name;
  }
};
const parse = (code: string) => acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' });

test('reads of state match plain variables, in scripts and templates', () => {
  let compared = 0;
  for (let seed = 1; seed <= 1500; seed++) {
    const { expression, statements } = random(seed);
    const script = `(() => { ${statements(3)} })(); out.push(${expression(3)});`, shown = `(${expression(3)})`;
    const plain = run(`${values} const a = 'A', b = 2, Box = Made, settings = inner;\n${script}\nout.push(${shown});`);
    if (plain === 'SyntaxError') continue; // A name declared twice.
    const { body, bindings } = compileScript(`${signals}\n${script}`, parse(`${signals}\n${script}`));
    const { ops } = new TemplateTransformer().transform(new HTMLParser().parse(`<p title={${shown}}></p>`), { bindings: bindings.set('out', { kind: 'value' }) });
    const compiled = run(`${body}\nout.push(${(ops[0] as { code: string }).code});`);
    if (compiled !== plain) throw new Error(`seed ${seed}\n${script}\n${shown}\n-- compiled\n${body}\n${JSON.stringify(ops)}\nplain ${plain}\ncompiled ${compiled}`);
    if (plain.startsWith('[')) compared++;
  }
  expect(compared).toBeGreaterThan(1000);
}, 60_000);
