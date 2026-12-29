/**
 * Random scripts with plain `let` and `const`. After every click the page must show what the same
 * script gives as ordinary JavaScript, where a `const` that is made from state is calculated
 * again each time it is read, and effects run when the event ends. A page from the server must show the same as one from the browser.
 */
import { test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ComponentCompiler } from '../src/server/component-compiler';
import { sokudoPlugin } from '../src/server/sokudo-plugin';
import { createDefaultConfig } from '../src/bundler/types';
import { forgetEvents } from './helpers/events';
import { random } from './helpers/random';

const PROGRAMS = Number(process.env.FUZZ) || 150, FIRST = Number(process.env.SEED) || 1;

const COMPONENTS: Record<string, string> = {
  Say: '<i>{props.text}</i>',
  // It shows what a function of its parent gives.
  Ask: '<script>const twice = props.onText() + props.onText();</script><i>{props.onText()}{twice}</i>',
};

/** `«name»` is a use of a const that follows state. */
function program(seed: number) {
  const next = random(seed);
  const pick = <T>(list: T[]) => list[Math.floor(next() * list.length)], chance = (p: number) => next() < p, int = (n: number) => Math.floor(next() * n);
  let ids = 0;
  const name = (kind: string) => `${kind}${ids++}`;

  /** Names that can be read, each as the code that reads a number or a text from it. */
  const readable: string[] = [], state: string[] = [], named: string[] = [], calls: ((x: string) => string)[] = [], actions: string[] = [];
  const value = (depth = 2, extra: string[] = []): string => {
    const all = [...readable, ...extra, ...extra];
    if (!depth || !all.length || chance(0.2)) return all.length && chance(0.7) ? pick(all) : pick(['0', '1', '2', "'x'", "''"]);
    const inner = () => value(depth - 1, extra);
    return pick([
      () => `(${inner()} + ${inner()})`, () => `(${inner()} * 2)`, () => `(${inner()} ? ${inner()} : ${inner()})`, () => `(${inner()} || ${inner()})`,
      () => `[1, 2].map((i) => i + ${inner()}).join('')`, () => `[${inner()}, ${inner()}].filter((x) => x !== ${inner()}).length`,
      () => `((x) => x + ${inner()})(${inner()})`, () => `\`\${${inner()}}-\${${inner()}}\``, () => `Object.values({ a: ${inner()}, b: ${inner()} }).join()`,
      () => `Math.max(Number(${inner()}) || 0, 3)`, ...(calls.length ? [() => pick(calls)(inner())] : []),
    ])();
  };

  /** The script, and the same with every const that follows as a function. */
  const script: string[] = [], plain: string[] = [];
  const both = (code: string) => { script.push(code); plain.push(code); };
  const follow = (id: string, init: string, uses: string[], names: string[] = [id]) => {
    script.push(`const ${id} = ${init};`);
    if (names.length === 1 && names[0] === id) plain.push(`const ${id} = () => (${init});`);
    else {
      const all = name('all');
      plain.push(`const ${all} = () => { const ${id} = ${init}; return { ${names.join(', ')} }; }, ${names.map((n) => `${n} = () => ${all}().${n}`).join(', ')};`);
    }
    readable.push(...uses);
  };
  const declareState = (...names: string[]) => { state.push(...names); readable.push(...names); };

  for (let i = 0; i < 2 + int(2); i++) {
    const a = name('a'), b = name('b');
    const [code, names] = pick([
      () => [`let ${a} = ${value(1)};`, [a]], () => [`let ${a} = ${value(1)}, ${b} = ${a} + 1;`, [a, b]], () => [`let ${a};`, [a]],
      () => [`let [${a}, ${b} = 3] = [${value(1)}${chance(0.5) ? ', 5' : ''}];`, [a, b]],
      () => [`let { ${a}, x: ${b} = ${a} } = { ${a}: ${value(1)} };`, [a, b]],
      () => [`let { y: { ${a} = 4 }, ...${b} } = { y: {}, z: 1 }; ${b} = 'r' + ${b}.z;`, [a, b]],
      () => [`let ${a} = (0, ${value(1)}); // a comment`, [a]],
    ] as (() => [string, string[]])[])();
    both(code);
    declareState(...names);
  }

  for (let i = 0; i < 5 + int(5); i++) pick([
    () => { const f = name('f'); both(`function ${f}(x) { return ${value(2, ['x'])}; }`); calls.push((x) => `${f}(${x})`); named.push(f); },
    () => { const f = name('f'); both(`const ${f} = (x) => ${value(2, ['x'])};`); calls.push((x) => `${f}(${x})`); named.push(f); },
    // A function that a function gives.
    () => {
      const make = name('make'), get = name('get');
      both(chance(0.5) ? `function ${make}() { return () => ${value()}; }` : `const ${make} = () => ({ get: () => ${value()} }).get;`);
      follow(get, `${make}()`, [`«${get}»()`]);
    },
    // One in an object that another function gets.
    () => { const run = name('run'), c = name('c'); both(`const ${run} = (o) => 'v' + o.get();`); follow(c, `${run}({ get: () => ${value()} })`, [`«${c}»`]); },
    () => { const o = name('o'); both(`const ${o} = { get: () => ${value()}, get now() { return ${value(1)}; } };`); readable.push(`${o}.get()`, `${o}.now`); },
    // Stored now, and another one later.
    () => {
      const o = name('o'), set = name('set'), late = name('late');
      both(`const ${o} = {}; ${o}.get = () => ${value()}; let ${late} = () => 'none';\nfunction ${set}() { ${late} = ${named.length && chance(0.5) ? pick(named) : `() => ${value()}`}; }`);
      state.length && actions.push(`if (${late}() === 'none') ${late} = ${named.length && chance(0.5) ? pick(named) : `() => ${value()}`};`);
      readable.push(`${o}.get()`, `${late}()`);
      actions.push(`${set}();`);
    },
    // Stored by something else that gets it.
    () => {
      const list = name('list'), add = name('add'), c = name('c');
      both(`const ${list} = []; const ${add} = (f) => { ${list}.push(f); }; ${add}(() => ${value()});`);
      follow(c, `${list}[0]()`, [`«${c}»`]);
    },
    () => { const c = name('c'); follow(c, value(3), [`«${c}»`]); },
    () => { const c = name('c'), d = name('d'); follow(`{ ${c}, p: [${d} = ${c}] }`, `{ ${c}: ${value()}, p: [${chance(0.5) ? value(1) : ''}] }`, [`«${c}»`, `«${d}»`], [c, d]); },
    () => { const c = name('c'), d = name('d'); follow(`[${c}, ...${d}]`, `[${value()}, ${value(1)}, 7]`, [`«${c}»`, `«${d}».length`], [c, d]); },
    // Made once, although it reads and changes state.
    () => { const n = name('n'), id = name('id'); both(`let ${n} = 1; const ${id} = ${chance(0.5) ? `${n}++` : `(${n} += 2)`};`); declareState(n); readable.push(id); },
    () => {
      const n = name('n'), make = name('make'), id = name('id');
      both(`let ${n} = 1; ${chance(0.5) ? `function ${make}() { ${n} = ${n} + 1; return ${n}; }` : `const ${make} = () => ++${n};`} const ${id} = ${make}();`);
      declareState(n);
      readable.push(id);
      actions.push(`${make}();`);
    },
    // An effect with a note of its own.
    () => {
      const s = name('s'), note = name('note');
      both(`let ${s} = '';\nlet ${note} = 0;`);
      const seen = value();
      script.push(`createEffect(() => { ${note}++; ${s} = 'e' + ${seen} + (${note} > 99 ? 'endless' : ''); });`);
      plain.push(`effects.push(() => { const before = ${s}; ${s} = 'e' + ${seen}; return ${s} !== before; }); effects.at(-1)();`);
      readable.push(s);
    },
  ])();

  const statement = (depth = 2): string => {
    const a = pick(state), b = pick(state), v = () => value(1);
    if (actions.length && chance(0.12)) return pick(actions);
    if (depth && chance(0.15)) return `if (${v()}) { ${statement(depth - 1)} } else { ${statement(depth - 1)} }`;
    return pick([
      `${a} = ${v()};`, `${a} += ${v()};`, `${a}++;`, `--${a};`, `${b} = ${a}++;`, `${b} = --${a};`, `${a} = ${b} = ${v()};`, `[${a}, ${b}] = [${b}, ${a}];`,
      `({ ${a}, q: ${b} = 2 } = { ${a}: ${v()} });`, `({ ${a} = 6 } = {});`, `[, ...${a}] = [1, ${v()}, 3]; ${a} = ${a}.join('');`,
      `for (${a} of [${v()}, ${v()}]);`, `for (let ${a} = 0; ${a} < 2; ${a}++) ${b === a ? 'void 0' : `${b} += ${a}`};`, `for (${a} = 0; ${a} < 3; ${a}++) void 0;`,
      `${a} ||= ${v()};`, `${a} &&= ${v()};`, `${a} ??= ${v()};`, `[1, 2].forEach((i) => { ${a} += i; });`, `{ const ${a} = 'inner'; ${b === a ? '' : `${b} = ${a};`} }`,
      `${a} = (${b}, ${v()});`, `${a} += (${a} = 5, 1);`, `${a} += ${b} = ${v()};`, `${b} = (${a}++, ${a}++);`, `${a} = typeof ${b} + ${v()};`, `${a} = ((${b}) => ${b} + 1)(${v()});`, `try { throw ${a}; } catch (${b}) { ${a} = ${a === b ? '0' : b}; }`,
      `${a} /* += */ = /* = */ ${v()};`,
    ]);
  };
  const handler = () => {
    const body = Array.from({ length: 1 + int(3) }, () => statement()).join(' ');
    if (chance(0.15)) return `async () => { ${body} await null; /* effects */ ${statement()} ${pick(state)} += await ${value(1)}; }`;
    if (chance(0.2)) return `() => ${pick([`${pick(state)}++`, `(${pick(state)} = ${value(1)})`, `${pick(state)} += 1`])}`;
    return `() => { ${body} }`;
  };

  const handlers = Array.from({ length: 4 }, handler);
  // Functions of the script do the same as a handler.
  const go = name('go');
  both(`const ${go} = ${handler()};`);
  handlers.push(go);

  const shown = Array.from({ length: 6 }, () => value());
  const conditions = [value(1), value(1)];
  const html = `<main><p>${shown.map((v) => `{${v}}`).join('|')}</p><p title={${shown[0]}}><b if={${conditions[0]}}>one{${shown[1]}}</b><b else if={${conditions[1]}}>two{${shown[2]}}</b><b else>three</b></p>
<p><Say text={${shown[3]}} /><Ask onText={() => ${shown[4]}} /></p>${handlers.map((h) => `<button onClick={${h}}>x</button>`).join('')}</main>`;
  const compiled = `<script>\nimport Say from './Say.pulse'; import Ask from './Ask.pulse';\n${script.join('\n')}\n</script>\n${html}`.replace(/[«»]/g, '');

  const asPlain = (code: string) => code.replace(/«([^»]*)»/g, '$1()').replaceAll('/* effects */', 'runEffects();');
  const text = (v: string) => `((v) => v == null || v === false ? '' : String(v))(${v})`;
  const oracle = asPlain(`const effects = [], runEffects = () => { while (effects.filter((run) => run()).length); };
${plain.join('\n')}
runEffects();
return { runEffects, handlers: [${handlers.join(', ')}], size: () => [${state.join(', ')}].join('').length, page: () => {
  const v = [${shown.map(text).join(', ')}], raw = [${shown.join(', ')}], c = [${conditions.join(', ')}];
  const isSame = raw[4] + raw[4];
  return [v.join('|'), 'title=' + (raw[0] == null || raw[0] === false ? null : raw[0] === true ? '' : String(raw[0])), c[0] ? 'one' + v[1] : c[1] ? 'two' + v[2] : 'three', v[3] + v[4] + (isSame === false || isSame == null ? '' : isSame)].join('\\n');
} };`);
  return { compiled, oracle };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test(`${PROGRAMS} random scripts show what plain JavaScript gives`, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-plain-'));
  for (const [name, source] of Object.entries(COMPONENTS)) fs.writeFileSync(`${dir}/${name}.pulse`, source);
  const g = globalThis as any, { error, warn } = console;
  let changes = 0;
  try {
    for (let seed = FIRST; seed < FIRST + PROGRAMS; seed++) {
      const { compiled, oracle } = program(seed), file = `${dir}/Page${seed}.pulse`;
      let model: { handlers: (() => any)[]; runEffects(): void; size(): number; page(): string };
      const plain = () => new Function(oracle)();
      // Some programs cannot start in plain JavaScript either, as when a name is read before it exists.
      try { plain().page(); } catch { continue; }
      fs.writeFileSync(file, compiled);
      const built = await Bun.build({ entrypoints: [file], target: 'bun', plugins: [sokudoPlugin(new ComponentCompiler(createDefaultConfig({ root: dir })))] });
      fs.writeFileSync(`${file}.mjs`, await built.outputs[0].text());
      forgetEvents();
      const Page = (await import(`${file}.mjs`)).default;

      for (const hydrate of [false, true]) {
        const app = document.createElement('div');
        document.body.replaceChildren(app);
        const errors: string[] = [];
        console.error = console.warn = (...args: any[]) => { errors.push(args.map(String).join(' ').slice(0, 300)); };
        if (hydrate) {
          g.__SOKUDO_SSR__ = true;
          try { app.append(Page({})); } finally { g.__SOKUDO_SSR__ = false; }
          app.innerHTML = app.innerHTML;
          Page({ _hydrationNode: app.firstChild });
        } else app.append(Page({}));
        await settle();
        model = plain();
        const page = () => {
          const [a, b, c] = app.querySelectorAll('p');
          return [a.textContent, `title=${b.getAttribute('title')}`, b.textContent, c.textContent].join('\n');
        };
        const next = random(seed + 0.5), log: string[] = [];
        for (let step = 0; step <= 10; step++) {
          let expected: string;
          // An error in a template is shown as nothing, and is not what this test is about.
          try { expected = model.page(); } catch { break; }
          expect({ seed, hydrate, compiled, log, page: page(), errors }).toEqual({ seed, hydrate, compiled, log, page: expected, errors: [] });
          // Some make their text many times longer with every click, until the memory is full.
          if (expected.length + model.size() > 10_000) break;
          const at = Math.floor(next() * model.handlers.length), before = expected;
          log.push(`button ${at}`);
          let waits: any;
          try { waits = model.handlers[at](); await waits; model.runEffects(); } catch { break; }
          app.querySelectorAll('button')[at].click();
          // Without an await in the handler, the page is new when the click returns.
          if (waits instanceof Promise) await settle();
          if (model.page() !== before) changes++;
        }
      }
    }
    if (PROGRAMS >= 100) expect(changes).toBeGreaterThan(PROGRAMS * 4);
  } finally {
    Object.assign(console, { error, warn });
    document.body.innerHTML = '';
    fs.rmSync(dir, { recursive: true, force: true });
  }
}, 600_000);
