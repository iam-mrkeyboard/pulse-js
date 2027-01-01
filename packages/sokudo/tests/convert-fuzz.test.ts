/**
 * Random components with signals, as people wrote them before v0.21, and what `sokudo convert` makes of them.
 * Both are built, and after every click both pages must show the same.
 * `FUZZ` is how many, `SEED` the first one, and `SHOW=1` prints them.
 */
import { expect, test } from 'bun:test';
import { createDefaultConfig } from '../src/bundler/types';
import { convertComponent } from '../src/convert/component';
import { ComponentCompiler } from '../src/server/component-compiler';
import { buildFixture, tick, type Fixture } from './helpers/fixture';
import { random } from './helpers/random';

const PROGRAMS = Number(process.env.FUZZ) || 30, FIRST = Number(process.env.SEED) || 1, CLICKS = 9;

const FILES: Record<string, string> = {
  // It calls what its parent gives, and reads a function of it.
  'src/components/Child.pulse': `<i class="child" onClick={() => props.onPick(props.n + 1)}>{props.n}:{props.text}:{props.get()}:{props.has(2) ? 'has' : 'not'}</i>`,
};
/** Signals in a file that is not a component. Each page gets its own, or one would start where the other ended. */
const STORE = `import { createSignal } from 'sokudo/runtime';\nexport const [far, setFar] = createSignal(1);\nexport const bump = () => setFar((n) => n + 1);`;

function dice(seed: number) {
  const next = random(seed), int = (below: number) => Math.floor(next() * below);
  return { int, chance: (of: number) => next() < of, pick: <T>(list: T[]): T => list[int(list.length)]! };
}

/** A component with signals. */
function component(seed: number): string {
  const { int, pick, chance } = dice(seed);
  const call = (name: string) => (chance(0.6) ? `${name}()` : name);
  const isFar = chance(0.3);
  let depth = 0;

  const num = (own: string[] = []): string => {
    const simple = [() => String(int(5)), () => call('n'), () => call('m'), () => call('sum'), () => `${call('list')}.length`, () => `${call('text')}.length`, ...own.map((name) => () => name), ...(isFar ? [() => 'far()'] : [])];
    if (depth > 1 || chance(0.5)) return pick(simple)();
    depth++;
    const made = pick([
      () => `${num(own)} + ${num(own)}`, () => `${num(own)} - ${num(own)}`, () => `(${num(own)} + ${num(own)}) % 7`, () => `(${bool(own)} ? ${num(own)} : ${num(own)})`, () => `Math.max(${num(own)}, ${num(own)})`,
      () => `${call('list')}.reduce((all, item) => all + item.n, ${num(own)})`,
    ])();
    depth--;
    return made;
  };
  const bool = (own: string[] = []): string => pick([() => `${call('open')}`, () => `!${call('open')}`, () => `${num(own)} > ${num(own)}`, () => `isPicked(${num(own)})`, () => `!isPicked(${num(own)})`, () => `${call('open')} && isPicked(${num(own)})`, () => `isNear(${num(own)})`])();
  const str = (own: string[] = []): string => pick([() => `'${pick(['a', 'b', 'it'])}'`, () => call('text'), () => `\`${'${'}${num(own)}}x\``, () => `(${bool(own)} ? 'y' : ${call('text')})`, () => `${call('text')} + (${num(own)})`])();
  const item = (own: string[] = []) => `{ id: id++, n: ${num(own)} }`;
  const many = (own: string[] = []): string => pick([() => `[...${call('list')}, ${item(own)}]`, () => `${call('list')}.filter((item) => item.n !== ${num(own)})`, () => `${call('list')}.map((item) => item.id === ${num(own)} ? { ...item, n: item.n + 1 } : item)`, () => `${call('list')}.toReversed()`, () => `${call('list')}.slice(1)`])();

  /** It sets state. */
  const set = (own: string[] = []): string => pick([
    () => { const [name, old] = pick([['N', 'n'], ['M', 'm']]), c = pick(['c', 'prev', old]); return pick([`set${name}(${num(own)})`, `set${name}(${c} => ${c} + 1)`, `set${name}((${c}) => ${c} - 1)`, `set${name}(${old}() + 1)`, `set${name}(${old} + ${int(4)})`, `set${name}((c) => (c + ${num(own)}) % 50)`, `set${name}((${c}) => ${c} * 2 % 40)`, `set${name}(twice)`]); },
    () => pick([`setText(${str(own)})`, `setText((t) => (t + (${num(own)})).slice(-6))`, `setText((text) => text.toUpperCase())`]),
    () => pick([`setOpen(!open())`, `setOpen((o) => !o)`, `setOpen(${bool(own)})`, `setOpen(!open)`]),
    () => pick([`setList(${many(own)})`, `setList((l) => [...l, ${item(own)}].slice(-5))`, `setList((l) => l.map((item, i) => ({ ...item, n: item.n + l.length + i })))`, `setList((l) => { const copy = [...l]; copy.push(${item(own)}); return copy.slice(-4); })`, `setList(l => l.filter((item) => item.n % 2 === ${num(own)} % 2))`]),
    () => `setPicked(${pick([num(own), 'null'])})`,
    () => `setUser(${pick(['null', `{ name: ${str(own)}, n: ${num(own)} }`, `(user) => user && { ...user, n: user.n + 1 }`, `(u) => u ? null : { name: ${str(own)}, n: 1 }`])})`,
    ...(isFar ? [() => 'bump()', () => `setFar(${int(5)})`] : []),
  ])();
  const statement = (own: string[] = [], deep = 0): string => pick([
    () => `${set(own)};`, () => `${set(own)};`, () => `${set(own)};`,
    () => `if (${bool(own)}) ${set(own)};`,
    () => (deep > 1 ? `${set(own)};` : `if (${bool(own)}) { ${statement(own, deep + 1)} } else { ${statement(own, deep + 1)} }`),
    () => (deep > 1 ? `${set(own)};` : `batch(() => {\n    ${statement(own, deep + 1)}\n    ${set(own)};\n  });`),
    () => `${bool(own)} && ${set(own)};`,
    () => `${bool(own)} ? ${set(own)} : ${set(own)};`,
    () => `{ setN(${num(own)}); const was = n(); setM(was + ${num([...own, 'was'])}); }`,
    () => `for (const one of [1, 2]) ${pick([`setN((c) => c + one)`, `setList((l) => [...l, { id: id++, n: one }].slice(-5))`])};`,
    () => `last = ${num(own)};`,
    () => `setText(String(last) + (${num(own)}));`,
  ])();
  const several = (own: string[] = []) => Array.from({ length: 1 + int(3) }, () => `\n  ${statement(own)}`).join('');

  const memo = (name: string, value: string) => pick([`const ${name} = createMemo(() => ${value});`, `const ${name} = createMemo(() => { return ${value}; });`, `const ${name} = createMemo(() => {\n    const own = ${num()};\n    if (own > 90) return own;\n    return ${value};\n  });`]);
  const script = [
    chance(0.5) && "import { createSignal, createMemo, createEffect, createSelector, batch } from 'sokudo/runtime';",
    isFar && "import { far, setFar, bump } from '../store.js';",
    "import Child from '../components/Child.pulse';",
    'let id = 10, last = 0;',
    `const [n, setN] = createSignal(${int(4)}), [m, setM] = createSignal(${int(4)});`,
    `const [text, setText] = createSignal('${pick(['', 'a'])}');`,
    `const [open, setOpen] = createSignal(${chance(0.5)});`,
    'const [list, setList] = createSignal([\n  { id: 1, n: 1 }, // one\n  { id: 2, n: 2 },\n]);',
    `const [picked, setPicked] = createSignal(${pick(['1', '2', 'null'])});`,
    'const [user, setUser] = createSignal(null), [more, setMore] = createSignal(0);',
    'const sum = createMemo(() => n() + m);',
    'const isPicked = createSelector(picked);',
    `const isNear = createSelector(() => ${pick(['user()?.n', 'sum()', 'n()'])});`,
    'const twice = (value) => value * 2 % 30;',
    // Kept from the start. Not with what another file gives: a const follows that now.
    `const first = ${num().replaceAll('far()', '1')};`,
    `const started = { at: ${num().replaceAll('far()', '1')} };`,
    memo('big', num()), memo('title', str()), memo('shown', `list().filter((item) => item.n !== ${num()})`), memo('whole', `({ a: ${num()}, b: big() })`),
    `const now = () => ${num()};`,
    `function go() {${several()}\n}`,
    `function take(value) {${several(['value'])}\n}`,
    `const step = () => ${set()};`,
    `const both = () => batch(() => {${several()}\n});`,
    `async function later() {${several()}\n  await null;${several()}\n}`,
    'createEffect(() => { document.title = `${text()}/${sum()}/${list().length}`; });',
    `createEffect(() => { setMore(${call('n')} > 30 ? ${int(5)} : sum); });`,
  ].filter(Boolean).join('\n  ');

  const handler = () => pick([`{() => ${set()}}`, `{() => { ${statement()} ${statement()} }}`, '{go}', '{() => go()}', '{step}', '{both}', '{later}', `{() => take(${num()})}`, `{() => batch(() => ${set()})}`, `{() => { step(); ${set()}; }}`]);
  const show = (inside: string) => pick([
    () => `<Show when={${bool()}}>\n    ${inside}\n  </Show>`, () => `<Show when={${bool()}} fallback="it's ${int(9)} &amp; off">${inside}</Show>`,
    () => `<Show when={${bool()}} fallback={${num()}}>\n    ${inside}\n  </Show>`, () => `<Show when={${bool()}}>${inside} and {${num()}}</Show>`,
    () => `<Show when={${bool()}}>\n    <section>\n      <Show when={${bool()}}>\n        ${inside}\n      </Show>\n    </section>\n  </Show>`,
  ])();
  const markup = [
    `<p title={${str()}} class={${bool()} ? 'on' : 'off'}>{${num()}} {${str()}} {big} {title()}</p>`,
    `<p>{first} {started.at} {now()} {whole().a} {whole.b} {user() ? user().name : 'nobody'} {more} {${num()}}</p>`,
    `<ul><List each={${pick(['list()', 'list', 'shown()', 'shown'])}} as="row" key={row.id}><li class={isPicked(row.id) ? 'picked' : ''} onClick={() => ${pick(['setPicked(row.id)', `setList((l) => l.filter((item) => item !== row))`, 'setM(row.n)', 'take(row.n)'])}}>{row.n}{index}{${num(['row.n'])}}</li></List></ul>`,
    show(`<p class="a">{${num()}} <b>{${str()}}</b></p>`), show('<Child n={m} text={text()} get={() => big()} has={isPicked} onPick={setM} />'),
    `<Child n={${num()}} text={${str()}} get={now} has={(k) => isPicked(k)} onPick={(v) => ${pick(['setN(v % 9)', 'setPicked(v)'])}} />`,
    `<input bind:value={text} /><input type="checkbox" bind:checked={open} /><input class="in" value={text()} onInput={(e) => setText(e.target.value)} />`,
    ...Array.from({ length: 5 }, () => `<button onClick=${handler()} disabled={${num()} > 99}>{${num()}}</button>`),
    `<button onclick="setN(n() + 1)">q</button>`,
  ].join('\n  ');
  return `<script>\n  ${script}\n</script>\n\n<main>\n  ${markup}\n</main>\n`;
}

/** What a visitor sees and can use, without our own marks. A row that went and came back in one event has no mark of the server. */
function shown(node: Node): string {
  if (node.nodeType === 3) return node.textContent!;
  if (node.nodeType !== 1) return '';
  const el = node as HTMLInputElement, attributes = [...el.attributes].filter(({ name }) => !/^data-(on|p-key)/.test(name)).map(({ name, value }) => ` ${name}=${value}`).sort().join('');
  return `<${el.localName}${attributes}${/^input$/.test(el.localName) ? `|${el.value}|${el.checked}` : ''}>${[...el.childNodes].map(shown).join('').trim().replace(/\s+/g, ' ')}</${el.localName}>`.replace(/ ?(<\/?(?:p|ul|section)\b[^<>]*>) ?/g, '$1');
}

const SIZE = 15;
const groups = Array.from({ length: Math.ceil(PROGRAMS / SIZE) }, (_, i) => FIRST + i * SIZE);
const compiler = new ComponentCompiler(createDefaultConfig({}));
let kept = 0, total = 0;

test.each(groups)('converted components show the same, from seed %i', async (from) => {
  const files: Record<string, string> = { ...FILES }, seeds: number[] = [];
  for (let seed = from; seed < Math.min(from + SIZE, FIRST + PROGRAMS); seed++) {
    const before = component(seed), { code, kept: why } = convertComponent(before, (after) => compiler.namesThatFollow('src/pages/a.pulse', after));
    if (process.env.SHOW) console.log(before, '=======', code, why);
    total++;
    if (why) {
      // The reasons that this test can give. Any other is a mistake of the converter.
      expect([seed, why.message]).toEqual([seed, expect.stringMatching(/reads (far|setFar|bump) from another file/)]);
      kept++;
      continue;
    }
    expect([seed, /create(Signal|Memo|Selector)/.test(code)]).toEqual([seed, false]);
    // It is finished: a second time changes nothing.
    expect(convertComponent(code).code).toBe(code);
    for (const [name, text] of [[`old${seed}`, before], [`new${seed}`, code]]) {
      files[`src/pages/${name}.pulse`] = text!.replace('../store.js', `../${name}.js`);
      files[`src/${name}.js`] = STORE;
    }
    seeds.push(seed);
  }
  const fx: Fixture = await buildFixture(files, 'sokudo-convert-');
  try {
    for (const seed of seeds) {
      const run = async (page: string) => {
        const { int, pick } = dice(seed + 1e6), seen: unknown[] = [], { errors } = await fx.hydrate(page);
        const note = () => seen.push(shown(document.querySelector('main')!), document.title);
        seen.push(errors);
        note();
        for (let i = 0; i < CLICKS; i++) {
          const targets = [...document.querySelectorAll<HTMLElement>('button, li, .child, input')], target = targets[int(targets.length)]!;
          if (target.localName === 'input' && (target as HTMLInputElement).type !== 'checkbox') {
            (target as HTMLInputElement).value = pick(['x', 'yy', '']);
            target.dispatchEvent(new Event('input', { bubbles: true }));
          } else target.click();
          await tick();
          note();
        }
        return seen;
      };
      const before = await run(`old${seed}`), after = await run(`new${seed}`);
      const at = before.findIndex((value, i) => String(value) !== String(after[i]));
      expect({ seed, step: at, seen: after[at] }).toEqual({ seed, step: at, seen: before[at] });
    }
  } finally {
    fx.cleanup();
  }
}, 30_000);

test('most of them could be converted', () => {
  expect(kept / total).toBeLessThan(0.3);
});
