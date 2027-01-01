/**
 * Random effects in random components. After every click, each effect must have seen what plain JavaScript
 * reads there now, and must not have run when nothing that it looks at is different.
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

const PROGRAMS = Number(process.env.FUZZ) || 120, FIRST = Number(process.env.SEED) || 1;

const FILES: Record<string, string> = {
  // `seen` is told what an effect reads. The others do something later.
  'lib.js': `export const seen = (id, value) => { globalThis.seen(id, value); }; export const wait = async (value) => { await null; };
export const shop = { n: 1, list: [{ n: 1 }], get total() { return this.n + this.list.length; }, async load() { this.isBusy = true; await null; this.isBusy = false; } };`,
  'store.soku': `<script>
export const store = { a: { n: 1 }, list: [{ n: 1, tags: [] }], n: 0, count() { return this.list.length; }, get sum() { return this.n + this.a.n; } };
export let version = 0;
export const size = () => store.list.length + version;
export const add = (n) => { store.list.push({ n, tags: [] }); version++; };
</script>`,
  'Watch.soku': `<script>import { seen } from './lib.js'; const id = props.id; createEffect(() => { seen(id, [props.of.n, props.of.tags]); }); createEffect(() => { seen('read', props.read()); });</script><i>{props.of.n}</i>`,
};

/** What an effect reads: the code, and what it may look at for that when it is more. */
interface Read { code: string; all?: string }

function program(seed: number) {
  const next = random(seed), int = (n: number) => Math.floor(next() * n), pick = <T>(list: T[]) => list[int(list.length)]!, chance = (p: number) => next() < p;
  let ids = 0;
  const script: string[] = [], plain: string[] = [], both = (code: string) => { script.push(code); plain.push(code); };
  const reads: Read[] = [
    { code: 'store.a.n' }, { code: 'store.list' }, { code: 'store.list.length' }, { code: 'store.sum' }, { code: 'store.count()' }, { code: 'version' }, { code: 'size()', all: '[store.list.length, version]' },
    { code: 'shop.n' }, { code: 'shop.total' }, { code: 'shop.list[0].n' }, { code: 'shop.list' },
  ];
  const objects = ['store.a', 'store.list[0]', 'shop.list[0]'], lists = ['store.list'], numbers = ['store.n', 'store.a.n', 'shop.n'], lets: string[] = [];
  /** `«name»` is a use of a const that follows state. */
  const follow = (name: string, init: string) => { script.push(`const ${name} = ${init};`); plain.push(`const ${name} = () => (${init});`); return `«${name}»`; };

  for (let i = 0; i < 4 + int(5); i++) {
    const id = ids++, o = pick(objects), l = pick(lists), read = pick(reads).code;
    pick([
      () => { both(`${pick(['let', 'const'])} o${id} = { n: ${int(5)}, tags: [1], in: { n: 1, tags: [] }, list: [{ n: 1, tags: [] }], key: 'n' };`); objects.push(`o${id}`, `o${id}.in`); lists.push(`o${id}.list`); numbers.push(`o${id}.n`, `o${id}.in.n`); reads.push({ code: `o${id}.in` }, { code: `o${id}.in.n` }, { code: `o${id}.tags` }, { code: `o${id}[o${id}.key]`, all: `o${id}` }, { code: `o${id}.list[0]?.n` }); },
      () => { both(`let n${id} = ${int(5)};`); lets.push(`n${id}`); reads.push({ code: `n${id}` }); },
      () => { both(`function f${id}() { return ${read}; }`); reads.push({ code: `f${id}()`, all: reads.find((r) => r.code === read)!.all }); },
      () => { both(`const box${id} = { n: 1, items: [1], add() { this.items.push(1); this.n++; }, size() { return this.items.length; }, get now() { return ${read}; } };`); numbers.push(`box${id}.n`); reads.push({ code: `box${id}.size()` }, { code: `box${id}.now` }); objects.push(`{ n: box${id}.add(), tags: [] }`); },
      () => { reads.push({ code: follow(`c${id}`, `${l}.length * 2`) }); },
      () => { reads.push({ code: follow(`c${id}`, `${l}.filter((x) => x.n % 2)`) }); },
      () => { reads.push({ code: `${follow(`c${id}`, `${l}.map((x) => ({ n: x.n }))`)}.length` }); },
      () => { reads.push({ code: `${follow(`c${id}`, o.startsWith('{') ? 'store.a' : o)}.n` }); },
      () => { reads.push({ code: `${l}.map((x) => x.n).join()`, all: l }); },
      () => { reads.push({ code: `${l}.at(-1)?.n`, all: l }); },
    ])();
  }

  // ---- Effects ----

  const effects: { id: number; reads: Read[]; after: string; late: string }[] = [];
  both('const out = {}, late = {};');
  for (let i = 0; i < 2 + int(3); i++) {
    const mine = Array.from({ length: 1 + int(3) }, () => pick(reads)), others = effects.filter(({ after }) => after);
    if (others.length && chance(0.4)) mine.push({ code: `out.e${pick(others).id}` });
    if (chance(0.2)) mine.push({ code: 'late' });
    // It changes something that only effects after it read, or later something that it reads itself.
    const after = chance(0.35) ? `out.e${i} = String(${mine[0]!.code}).length;` : '';
    effects.push({ id: i, reads: mine, after, late: '' });
  }
  const one = pick(effects);
  if (!effects.some((e) => e !== one && e.reads.some((r) => r.code === 'late'))) {
    one.late = `late.at = (late.at ?? 0) + 1;`;
    if (chance(0.7)) one.reads.push({ code: 'late' });
  }
  both('function stamp() { late.at = (late.at ?? 0) + 1; }');
  for (const { id, reads: mine, after, late } of [...effects].sort(() => next() - 0.5)) {
    const list = mine.map((r) => r.code).join(', '), done = late && chance(0.4) ? 'stamp();' : late;
    // The same work, written in different ways.
    const work = !late ? '' : pick([`await wait(1); ${done}`, `await shop.load(); ${done}`, `await null; [1].forEach(() => { ${done} });`, `await wait(2); await wait(3); ${done}`]);
    const then = !late ? '' : pick([`wait(1).then(() => { ${done} });`, `(async () => { ${work} })();`, `go${id}();`]);
    if (then.startsWith('go')) script.push(`async function go${id}() { ${work} }`);
    script.push(`createEffect(${late && chance(0.5) ? `async () => { seen(${id}, [${list}]); ${after} ${work} }` : `() => { ${chance(0.3) ? `const all = [${list}]; seen(${id}, all);` : `seen(${id}, [${list}]);`} ${after} ${then} }`});`);
  }
  const shown = pick(objects.filter((o) => !o.startsWith('{'))), given = pick(reads);
  plain.push(`const effects = [${[...effects.map(({ id, reads: mine, after, late }) => `{ id: ${id}, read: () => [${mine.map((r) => r.code).join(', ')}], all: () => [${mine.map((r) => r.all ?? r.code).join(', ')}], run() { ${after} }, late() { ${late} } }`),
    `{ id: 'watch', read: () => [${shown}.n, ${shown}.tags], all: () => [${shown}.n, ${shown}.tags], run() {}, late() {} }`,
    `{ id: 'read', read: () => ${given.code}, all: () => ${given.code}, run() {}, late() {} }`].join(', ')}];`);

  // Functions in the markup that show something and start work. The work changes nothing: when it changes what an effect
  // looks at, and that calls another file, the page is written again and starts it again.
  const shows = Array.from({ length: int(3) }, () => pick([`${pick(numbers)}`, 'JSON.stringify(late)', `${pick(lists)}.length`, `JSON.stringify(${pick(lists)})`]));
  script.push(...shows.map((code, i) => `function show${i}() { seen('show'); ${pick(['wait(1);', 'wait(1).then(() => {});'])} return ${code}; }`));
  plain.push(`const shows = [${shows.map((code) => `() => ${code}`).join(', ')}];`);

  // ---- Clicks ----

  const statement = () => {
    const o = pick(objects), l = pick(lists), n = pick(numbers);
    return pick([
      () => `${n}++;`, () => `${n} = ${int(4)};`, () => `${n} = ${n};`, () => (o.startsWith('{') ? `${o};`.replace(/^\{ n: (.*), tags: \[\] \};$/, '$1;') : `${o}.n = ${int(4)};`),
      () => `${l}.push({ n: ${int(4)}, tags: [] });`, () => `if (${l}.length > 1) ${l}.pop();`, () => `${l}[0].tags.push(${int(3)});`, () => `${l}.forEach((x) => { x.n = ${int(3)}; });`,
      () => `add(${int(4)});`, () => (lets.length ? `${pick(lets)}++;` : 'version++;'), () => 'version++;', () => 'late.other = (late.other ?? 0) + 1;',
      // The same in it again.
      () => { const own = objects.filter((name) => /^o\d+$/.test(name) && script.some((code) => code.startsWith(`let ${name} =`))); return own.length ? ((name) => `${name} = structuredClone(${name});`)(pick(own)) : 'void 0;'; },
    ])();
  };
  const handlers = Array.from({ length: 5 }, () => Array.from({ length: 1 + int(3) }, statement).join(' ')).map((body) => (chance(0.2) ? `async () => { ${body} await wait(1); ${statement()} }` : `() => { ${body} }`));
  const marks = /[«»]/g, calls = (code: string) => code.replace(/«([^»]*)»/g, '$1()');
  const compiled = `<script>\nimport { seen, wait, shop } from './lib.js'; import { store, version, size, add } from './store.soku'; import Watch from './Watch.soku';\n${script.join('\n')}\n</script>
<main><b>{late.at}</b><Watch id="watch" of={${shown}} read={() => ${given.code}} />${shows.map((_, i) => `<s>{show${i}()}</s>`).join('')}${handlers.map((h) => `<button onClick={${h}}>x</button>`).join('')}</main>`.replace(marks, '');
  const model = `const wait = async () => { await null; };\n${FILES['lib.js']!.split('\n')[1]!.replace('export ', '')}\n${FILES['store.soku']!.replace(/<\/?script>/g, '').replaceAll('export ', '')}\n${calls(plain.join('\n'))}\nreturn { effects, shows, handlers: [${handlers.map(calls).join(', ')}] };`;
  return { compiled, model };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const text = (value: any) => JSON.stringify(value, (_, inner) => (inner === undefined ? 'undefined' : inner));

test(`${PROGRAMS} random components: an effect runs when what it reads is different, and only then`, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-effects-')), g = globalThis as any, { error, warn } = console;
  for (const [name, source] of Object.entries(FILES)) fs.writeFileSync(`${dir}/${name}`, source);
  let ran = 0, stayed = 0;
  try {
    for (let seed = FIRST; seed < FIRST + PROGRAMS; seed++) {
      const { compiled, model: code } = program(seed), file = `${dir}/Page${seed}.soku`;
      fs.writeFileSync(file, compiled);
      const built = await Bun.build({ entrypoints: [file], target: 'bun', plugins: [sokudoPlugin(new ComponentCompiler(createDefaultConfig({ root: dir })))] });
      fs.writeFileSync(`${file}.mjs`, await built.outputs[0]!.text());
      const errors: string[] = [], log: string[] = [], told = new Map<any, string[]>();
      console.error = console.warn = (...args: any[]) => { errors.push(args.map(String).join(' ').slice(0, 300)); };
      g.seen = (id: any, value: any) => { told.set(id, [...(told.get(id) ?? []), text(value)]); if (told.get(id)!.length > 300) throw new Error('endless'); };
      const { effects, shows, handlers } = new Function(code)() as { shows: (() => any)[]; effects: { id: any; read(): any; all(): any; run(): void; late(): void }[]; handlers: (() => any)[] };
      const known = new Map<any, string>(), expected = new Map<any, number>();
      /** Runs the effects of the model whose values are different, until none is. */
      const run = () => {
        const all = new Set<any>();
        for (let round = 0; round < 50; round++) {
          const due = effects.filter((e) => known.get(e.id) !== text(e.all()));
          if (!due.length) break;
          for (const effect of due) { effect.run(); known.set(effect.id, text(effect.all())); expected.set(effect.id, (expected.get(effect.id) ?? 0) + 1); all.add(effect); }
        }
        // Later its own work changes something. That is new for the others only.
        const late = [...all].filter((e) => String(e.late).includes('late.at'));
        for (const effect of late) { effect.late(); known.set(effect.id, text(effect.all())); }
        if (late.length) run();
      };
      forgetEvents();
      const app = document.createElement('div');
      document.body.replaceChildren(app);
      const check = (what: string, isWaiting = false) => {
        const now = Object.fromEntries(effects.map((e) => [e.id, text(e.read())])), last = Object.fromEntries(effects.map((e) => [e.id, told.get(e.id)?.at(-1)]));
        // What an effect changed after it looked is not in what it saw.
        for (const e of effects) if (String(e.late).includes('late.at') && last[e.id]) { now[e.id] = now[e.id]!.replace(/"at":\d+/g, '"at":0').replace(/\{\}/g, '{"at":0}'); last[e.id] = last[e.id]!.replace(/"at":\d+/g, '"at":0').replace(/\{\}/g, '{"at":0}').replace(/\{"other"/g, '{"at":0,"other"'); }
        expect({ seed, compiled, log, what, seen: last, errors }).toEqual({ seed, compiled, log, what, seen: now, errors: [] });
        // An effect can have run once more than here, and then it counted once more. `{late.at}` starts nothing, so it is right.
        const at = `"at":${app.querySelector('b')!.textContent}`;
        expect({ seed, compiled, log, what, page: Array.from(app.querySelectorAll('s'), (s) => s.textContent) }).toEqual({ seed, compiled, log, what, page: shows.map((show) => String(show()).replace(/"at":\d+/, at)) });
        const runs = Object.fromEntries(effects.map((e) => [e.id, told.get(e.id)!.length]));
        for (const { id, late } of effects) {
          // In a function that a parent gives, an effect looks at the whole object. And when a handler goes on at the same
          // moment as the work of an effect, it is not known who changed what, so the effect looks once more.
          const more = runs[id]! - expected.get(id)!;
          if (id === 'read' ? more > 0 : isWaiting && String(late).includes('late.at') && more > 0 && more < 3) expected.set(id, runs[id]!);
        }
        // More rounds can be needed when effects change something for each other, in another order.
        const isPlain = effects.every((e) => !String(e.run).includes('out.'));
        if (isPlain) expect({ seed, compiled, log, what, runs }).toEqual({ seed, compiled, log, what, runs: Object.fromEntries(expected) });
      };
      app.append((await import(`${file}.mjs`)).default({}));
      run();
      for (let i = 0; i < 4; i++) await settle();
      check('start');
      /** Nothing goes on when nobody does anything. */
      const rests = async () => {
        const count = told.get('show')?.length;
        for (let i = 0; i < 4; i++) await settle();
        expect({ seed, compiled, log, shows: told.get('show')?.length }).toEqual({ seed, compiled, log, shows: count });
      };
      await rests();
      const next = random(seed + 0.5);
      for (let step = 0; step < 8; step++) {
        const at = Math.floor(next() * handlers.length), before = new Map(expected);
        log.push(`button ${at}`);
        const waits = handlers[at]!.toString().startsWith('async');
        const done = handlers[at]!();
        if (waits) {
          // The page follows what came before the await first.
          run();
          await done;
        }
        run();
        app.querySelectorAll('button')[at]!.click();
        for (let i = 0; i < 4; i++) await settle();
        check('click', waits);
        for (const { id } of effects) if (before.get(id) === expected.get(id)) stayed++; else ran++;
      }
      await rests();
    }
    if (PROGRAMS >= 100) expect([ran > PROGRAMS * 5, stayed > PROGRAMS * 5]).toEqual([true, true]);
  } finally {
    Object.assign(console, { error, warn });
    fs.rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);
