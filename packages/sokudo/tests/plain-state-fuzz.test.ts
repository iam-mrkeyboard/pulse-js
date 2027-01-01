/**
 * Random scripts with plain `let` and `const`, and changes inside objects. After every click the page must show what the same
 * script gives as ordinary JavaScript, where a `const` that is made from state is calculated
 * again each time it is read, and effects run when the event ends. A page from the server must show the same as one from the browser.
 * Nothing is different when a part of the script is in a file that shares state.
 */
import { test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as acorn from 'acorn';
import { ComponentCompiler } from '../src/server/component-compiler';
import { declaredIn } from '../src/server/scope';
import { sokudoPlugin } from '../src/server/sokudo-plugin';
import { createDefaultConfig } from '../src/bundler/types';
import { forgetEvents } from './helpers/events';
import { random } from './helpers/random';

const PROGRAMS = Number(process.env.FUZZ) || 150, FIRST = Number(process.env.SEED) || 1;

const COMPONENTS: Record<string, string> = {
  Say: '<i>{props.text}</i>',
  // It shows what a function of its parent gives.
  Ask: '<script>const twice = props.onText() + props.onText();</script><i>{props.onText()}{twice}</i>',
  // It shows an object, and changes something in it.
  Item: '<script>const twice = props.of.n * 2;</script><i onClick={() => { props.of.n++; props.of.tags.push(props.of.n); }}>{props.of.n}:{twice}:{props.of.tags.length}</i>',
};
/** State in a file of its own. */
const STORE = `export const store = { list: [{ n: 1, tags: [] }], n: 0, more: { n: 5, tags: [1] } };
export let version = 0;
export const push = (n) => { store.list.push({ n, tags: [n] }); version++; return store.list.length; };
export const change = (item) => { item.n += 2; store.n++; };
export const total = () => store.list.reduce((sum, item) => sum + item.n, store.n);
export function fail(item) { item.tags.push('f'); throw new Error('on purpose'); }
export const bump = () => { store.more.n++; };
export const later = async (item) => { await null; item.n += 3; version++; };`;
const SHARED = 'store, version, push, change, total, fail, bump, later';

/** Move the first statements of a script to files that share state. `rest` is what comes after the script. */
function share(seed: number, script: string[], rest: string): { files: Record<string, string>; script: string } {
  const next = random(seed + 0.25), files: Record<string, string> = {}, int = (n: number) => Math.floor(next() * n);
  const isShared = next() < 0.5, store = `./store${seed}.${isShared ? 'soku' : 'js'}`;
  files[store] = isShared ? `<script>\n${STORE}\n</script>` : STORE;
  const parts: string[][] = [], left = [...script];
  // Work that a file starts when it is loaded has ended before the script of a component begins.
  const late = script.findIndex((code) => /^const \w+ = .*\blater\(|\.map\(later\)/.test(code)), movable = () => (late < 0 ? left.length : late - script.length + left.length);
  for (let i = int(3); i; i--) parts.push(left.splice(0, int(4) ? Math.min(1 + int(left.length), movable()) : movable()));
  const names = parts.map((part) => acorn.parse(part.join('\n'), { ecmaVersion: 'latest', sourceType: 'module' }).body.flatMap((node: any) => (node.declarations ?? [node]).flatMap(({ id }: any) => declaredIn(id)).map((id: any) => id.name as string)));
  const uses = (name: string, code: string) => new RegExp(`(?<!\\w|(?<!\\.\\.)\\.)${name}\\b`).test(code);
  /** What code gets from the files before it. */
  const imports = (code: string, count: number) => [`import { ${SHARED} } from '${store}';`, ...names.slice(0, count).flatMap((from, i) => {
    const used = from.filter((name) => uses(name, code));
    return [used.length ? `import { ${used.join(', ')} } from './part${seed}-${i}.soku';` : `import './part${seed}-${i}.soku';`];
  })].join('\n');
  const main = `${left.join('\n')}\n`;
  parts.forEach((part, i) => {
    const code = part.join('\n'), after = [...parts.slice(i + 1).flat(), main, rest].join('\n');
    files[`./part${seed}-${i}.soku`] = `<script>\n${imports(code, i)}\n${code}\nexport { ${names[i]!.filter((name) => uses(name, after)).join(', ')} };\n</script>`;
  });
  return { files, script: `${imports(main + rest, parts.length)}\n${main}` };
}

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
      ...(state.length ? [() => `(${pick(['0', '1', '2', '3', "'x'", "''", 'null'])} ${pick(['===', '!=='])} ${pick(state)})`, () => `(${pick(state)} === ${int(4)} ? ${inner()} : ${inner()})`] : []),
      () => `[1, 2].map((i) => i + ${inner()}).join('')`, () => `[${inner()}, ${inner()}].filter((x) => x !== ${inner()}).length`,
      () => `((x) => x + ${inner()})(${inner()})`, () => `\`\${${inner()}}-\${${inner()}}\``, () => `Object.values({ a: ${inner()}, b: ${inner()} }).join()`,
      () => `Math.max(Number(${inner()}) || 0, 3)`, ...(calls.length ? [() => pick(calls)(inner())] : []),
    ])();
  };

  /** The script, and the same with every const that follows as a function. */
  const script: string[] = [], plain: string[] = [];
  /** Code that gives an object `{ n, tags }`, and code that gives a list of them. */
  const objects = ['store.more', 'store.list[0]'], lists = ['store.list'];
  const whens: string[] = [];
  let hasLateWork = false;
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

  readable.push('store.n', 'store.list.length', 'store.more.n', 'store.list.at(-1).n', 'version', "store.more.tags.join('')");
  for (let i = 0; i < 5 + int(5); i++) pick([
    // Objects that change inside: a `let` and a `const`, their items, and what is made from them.
    // A const with state in it would follow that, and be another object.
    () => { const o = name('o'), isLet = chance(0.5); both(`${isLet ? 'let' : 'const'} ${o} = { n: ${int(9)}, tags: [${isLet ? value(0) : int(9)}], in: { n: 1, tags: [] } };`); objects.push(o, `${o}.in`); readable.push(`${o}.n`, `${o}.tags.length`, `${o}.in.n`, `${o}.tags.join('')`); },
    () => { const l = name('l'), isLet = chance(0.5); both(`${isLet ? 'let' : 'const'} ${l} = [{ n: ${int(5)}, tags: [] }, { n: ${int(5)}, tags: [${isLet ? value(0) : "'t'"}] }];`); lists.push(l); objects.push(`${l}[0]`, `${l}.at(-1)`); readable.push(`${l}.length`, `${l}[0].n`, `${l}.map((x) => x.n + x.tags.join('')).join()`); },
    () => { const c = name('c'), l = pick(lists); follow(c, pick([`${l}.filter((x) => x.n % 2).length`, `[...${l}].sort((a, b) => a.n - b.n)[0].n`, `${l}.reduce((sums, x) => { sums[x.n] = (sums[x.n] ?? 0) + 1; return sums; }, {})[1]`, `${l}.map((x) => x.tags.length + ${value(0)}).join()`]), [`«${c}»`]); },
    () => { const c = name('c'), o = pick(objects); follow(c, pick([o, `{ of: ${o} }.of`, `[${o}, ${pick(objects)}].at(${int(2)})`]), [`«${c}».n`, `«${c}».tags.length`]); objects.push(`«${c}»`); },
    () => { const c = name('c'), o = pick(objects); follow(`{ n: ${c} }`, o, [`«${c}»`], [c]); },
    () => { const f = name('f'), l = pick(lists); both(`function ${f}() { let sum = 0; for (const x of ${l}) sum += x.n; return sum; }`); readable.push(`${f}()`); },
    () => { const f = name('f'); both(`const ${f} = (x) => { ${pick(['x.n++;', 'x.tags.push(x.n);', '({ n: x.n } = { n: x.n * 2 % 99 });', "if (x.tags.length > 3) x.tags.length = 0; else x.tags.unshift('u');"])} };`); actions.push(`${f}(${pick(objects)});`); },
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
    // Work that goes on when the script has ended. With a `when`, it would matter how often the page looks meanwhile.
    () => {
      if (whens.length) return;
      hasLateWork = true;
      const c = name('c'), o = pick(objects), work = pick([`later(${o})`, `later(${o}).then(bump)`, `Promise.all([${o}, ${pick(objects)}].map(later))`, `[later(${o})]`, `{ work: later(${o}) }`]);
      both(`const ${c} = ${work};`);
      // The last two are made again after a change when somebody reads them, and that starts it again. So is one with a const that is another object now.
      if (!/^[[{]|«/.test(work) && chance(0.5)) readable.push(`typeof ${c}`);
    },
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
    // Statements need all names, so they come later.
    () => { if (!hasLateWork) whens.push(pick([value(), value(1), `[${value(1)}, ${value(1)}]`, pick(objects), pick(lists)])); },
  ])();

  const statement = (depth = 2): string => {
    const a = pick(state), b = pick(state), v = () => value(1);
    if (chance(0.45)) {
      const o = pick(objects), l = pick(lists);
      return pick([
        `${o}.n++;`, `${o}.n = ${int(9)};`, `${o}.tags.push(${v()});`, `${o}.tags = [${v()}];`, `${o}.tags.length = 0;`, `{ const { tags } = ${o}; tags.reverse(); tags.push(1); }`, `{ const same = ${o}; same.n += 3; }`,
        `${l}.push({ n: ${int(9)}, tags: [] });`, `if (${l}.length > 2) ${l}.pop();`, `${l}.reverse();`, `if (${l}.length < 9) ${l}.unshift({ ...${l}[0], n: ${int(9)} });`, `${l}.forEach((x) => { x.n++; });`, `for (const x of ${l}) x.tags.push(x.n);`,
        `[${l}[0], ${l}[${l}.length - 1]] = [${l}.at(-1), ${l}[0]];`, `push(${int(9)});`, `change(${o});`, `try { fail(${o}); } catch {}`, `${a} = push(${int(9)});`, `store.n = ${int(9)}; ${a} = total();`, `delete ${o}.tags[0];`,
        ...(l === 'store.list' ? [] : [`${l}.sort((a, b) => a.n - b.n);`]),
      ]);
    }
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
    if (chance(0.15)) return `async () => { ${body} await null; /* effects */ ${statement()} ${pick(state)} += await /* during( */ ${value(1)} /* ) */; }`;
    if (chance(0.2)) return `() => ${pick([`${pick(state)}++`, `(${pick(state)} = ${value(1)})`, `${pick(state)} += 1`])}`;
    // What goes on later.
    const o = pick(objects);
    const late = whens.length || chance(0.5) ? '' : pick([
      `later(${o});`, `later(${o}).then(bump);`, `later(${o}).finally(bump);`, 'Promise.resolve().then(bump);', 'setTimeout(bump);', 'queueMicrotask(bump);', `[${o}, ${pick(objects)}].forEach(later);`, `Promise.all([${o}].map(later));`,
      `{ const done = () => { ${pick(state)}++; bump(); }; later(${o}).then(done); }`, 'new Promise((done) => setTimeout(done)).then(bump);', `(async () => { await later(${o}); ${statement()} })();`,
    ]);
    return `() => { ${body} ${late} }`;
  };

  for (const watched of whens) {
    const body = Array.from({ length: 1 + int(2) }, () => statement()).join(' ') + (chance(0.5) ? ` ${pick(state)} = typeof now === 'object' ? 'o' : now;` : '');
    script.push(`when(${watched}, (now) => { ${body} });`);
    plain.push(`when(() => (${watched}), (now) => { ${body} });`);
  }

  // A const does not follow what only code in another file reads.
  readable.push('total()');
  const handlers = Array.from({ length: 4 }, handler);
  // Functions of the script do the same as a handler.
  const go = name('go');
  both(`const ${go} = ${handler()};`);
  handlers.push(go);

  const shown = Array.from({ length: 6 }, () => value());
  const conditions = [value(1), value(1)];
  const rows = pick(lists), item = pick(objects);
  /** State that rows compare themselves with, and what a click on a row does. */
  const at = pick(state), other = pick(state), choose = pick(['x.n += 2;', `${at} = x.n;`, `${other} = x.n; ${at} = 1;`]);
  const html = `<main><p>${shown.map((v) => `{${v}}`).join('|')}</p><p title={${shown[0]}}><b if={${conditions[0]}}>one{${shown[1]}}</b><b else if={${conditions[1]}}>two{${shown[2]}}</b><b else>three</b></p>
<p><Say text={${shown[3]}} /><Ask onText={() => ${shown[4]}} /></p>
<p><List each={${rows}} as="x"><u onClick={() => { ${choose} }} title={x.n === ${at}}>{x.n}<b if={x.n % 2}>odd</b>{x.n === ${at} ? '=' : ''}{${other} !== index && '#'}<b if={${at} === x.n}>at</b><Say text={x.n !== ${other}} /><List each={x.tags} as="t"><s>{t}{t === ${at} && '!'}{x.n === ${other} && '~'}</s></List></u></List></p><p><Item of={${item}} /></p>${handlers.map((h) => `<button onClick={${h}}>x</button>`).join('')}</main>`;
  const marks = /[«»]/g, shared = share(seed, script.map((code) => code.replace(marks, '')), html.replace(marks, ''));
  const compiled = `<script>\nimport Say from './Say.pulse'; import Ask from './Ask.pulse'; import Item from './Item.pulse';\n${shared.script}</script>\n${html}`.replace(marks, '');

  const asPlain = (code: string) => code.replace(/«([^»]*)»/g, '$1()').replaceAll('/* effects */', 'runEffects();').replaceAll('/* during( */', 'during(').replaceAll('/* ) */', ')');
  const text = (v: string) => `((v) => v == null || v === false ? '' : String(v))(${v})`;
  const oracle = asPlain(`${STORE.replaceAll('export ', '')}
const effects = [], whens = [];
let runs = 0;
const runEffects = () => {
  runs = 0;
  do {
    while (effects.filter((run) => run()).length);
    for (const one of whens) one.shown = structuredClone(one.watch());
  } while (whens.filter((one) => one.next()).length);
};
// What was changed before an await is on the page before the code after it goes on.
const during = (value) => (runEffects(), value);
// The same in it, and the same object in the same places.
const isSame = (a, b, met = new Map(), back = new Map()) => {
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return Object.is(a, b);
  if (met.has(a) || back.has(b)) return met.get(a) === b && back.get(b) === a;
  met.set(a, b); back.set(b, a);
  const names = Object.keys(a);
  return Array.isArray(a) === Array.isArray(b) && a.length === b.length && names.join() === Object.keys(b).join() && names.every((name) => isSame(a[name], b[name], met, back));
};
const when = (watch, run) => {
  let old = structuredClone(watch());
  const one = { watch, next() {
    const now = watch();
    if (isSame(old, one.shown)) return false;
    // One before it changed this. It comes again when the page shows that.
    if (!isSame(one.shown, now)) return true;
    if (++runs > 50) throw new Error('They change each other forever');
    run(now);
    old = structuredClone(watch());
    return true;
  } };
  whens.push(one);
};
${plain.join('\n')}
runEffects();
return { runEffects, handlers: [${handlers.join(', ')}], size: () => [${state.join(', ')}].join('').length, page: () => {
  const v = [${shown.map(text).join(', ')}], raw = [${shown.join(', ')}], c = [${conditions.join(', ')}];
  const isSame = raw[4] + raw[4];
  return [v.join('|'), 'title=' + (raw[0] == null || raw[0] === false ? null : raw[0] === true ? '' : String(raw[0])), c[0] ? 'one' + v[1] : c[1] ? 'two' + v[2] : 'three', v[3] + v[4] + (isSame === false || isSame == null ? '' : isSame),
    ${rows}.map((x, index) => x.n + (x.n % 2 ? 'odd' : '') + (x.n === ${at} ? '=' : '') + (${other} !== index ? '#' : '') + (${at} === x.n ? 'at' : '') + (x.n !== ${other} || '') + [...x.tags].map((t) => (t == null || t === false ? '' : String(t)) + (t === ${at} ? '!' : '') + (x.n === ${other} ? '~' : '')).join('')).join(''), ${item}.n + ':' + ${item}.n * 2 + ':' + ${item}.tags.length].join('\\n');
}, row: (i) => { const x = ${rows}[i]; ${choose} }, item: () => { const of = ${item}; of.n++; of.tags.push(of.n); } };`);
  return { compiled, files: shared.files, oracle };
}

/** Two timers of the same moment can run right after each other, and the page follows a little later. */
const settle = async (timers = 1) => { while (timers--) await new Promise((resolve) => setTimeout(resolve, 0)); };

test(`${PROGRAMS} random scripts show what plain JavaScript gives`, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-plain-'));
  for (const [name, source] of Object.entries(COMPONENTS)) fs.writeFileSync(`${dir}/${name}.pulse`, source);
  const g = globalThis as any, { error, warn } = console;
  let changes = 0;
  try {
    for (let seed = FIRST; seed < FIRST + PROGRAMS; seed++) {
      const { compiled, files, oracle } = program(seed), file = `${dir}/Page${seed}.pulse`;
      let model: { handlers: (() => any)[]; runEffects(): void; size(): number; page(): string; row(i: number): void; item(): void };
      const plain = () => new Function(oracle)();
      // Some programs cannot start in plain JavaScript either, as when a name is read before it exists.
      try { plain().page(); } catch { continue; }
      fs.writeFileSync(file, compiled);
      for (const [name, code] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), code);
      const built = await Bun.build({ entrypoints: [file], target: 'bun', plugins: [sokudoPlugin(new ComponentCompiler(createDefaultConfig({ root: dir })))] });
      fs.writeFileSync(`${file}.mjs`, await built.outputs[0].text());
      const isLate = /\b(bump|later)\b/.test(oracle.split('const effects')[1]!);
      /** With the store as it is at first. */
      const load = async (copy: string) => (forgetEvents(), (await import(`${file}.mjs?${copy}`)).default);

      for (const hydrate of [false, true]) {
        const app = document.createElement('div');
        document.body.replaceChildren(app);
        const errors: string[] = [];
        console.error = console.warn = (...args: any[]) => { errors.push(args.map(String).join(' ').slice(0, 300)); };
        if (hydrate) {
          const onServer = await load('server');
          g.__SOKUDO_SSR__ = true;
          try { app.append(onServer({})); } finally { g.__SOKUDO_SSR__ = false; }
          app.innerHTML = app.innerHTML;
          (await load('client'))({ _hydrationNode: app.firstChild });
        } else app.append((await load('new'))({}));
        await settle();
        model = plain();
        if (isLate) {
          await settle(2);
          model.runEffects();
        }
        const page = () => {
          const [a, b, c, rows, item] = app.querySelectorAll('p');
          return [a.textContent, `title=${b.getAttribute('title')}`, b.textContent, c.textContent, rows.textContent, item.textContent].join('\n');
        };
        const next = random(seed + 0.5), log: string[] = [];
        for (let step = 0; step <= 10; step++) {
          let expected: string;
          // An error in a template is shown as nothing, and is not what this test is about.
          try { expected = model.page(); } catch { break; }
          expect({ seed, hydrate, compiled, files, log, page: page(), errors }).toEqual({ seed, hydrate, compiled, files, log, page: expected, errors: [] });
          // Some make their text many times longer with every click, until the memory is full.
          if (expected.length + model.size() > 10_000) break;
          // One of the buttons, a row, or the component that changes its object.
          const before = expected, rows = app.querySelectorAll('u'), at = Math.floor(next() * (model.handlers.length + rows.length + 1)), row = at - model.handlers.length;
          log.push(row < 0 ? `button ${at}` : row < rows.length ? `row ${row}` : 'item');
          let waits: any;
          try { waits = row < 0 ? model.handlers[at]() : row < rows.length ? model.row(row) : model.item(); await waits; if (isLate) await settle(2); model.runEffects(); } catch { break; }
          (row < 0 ? app.querySelectorAll('button')[at] : rows[row] ?? app.querySelectorAll('p')[4].querySelector('i')).click();
          // Without an await in the handler, the page is new when the click returns.
          if (waits instanceof Promise || isLate) await settle(isLate ? 2 : 1);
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
