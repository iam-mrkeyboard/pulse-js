/**
 * What a <Show> hides waits: nothing in it runs until it shows again (#189). What an `if` hides ends,
 * which is `fresh` (#154). See conditions.test.ts for that in a page.
 */
import { expect, spyOn, test } from 'bun:test';
import { batch, createEffect, createMemo, createRoot, createSelector, createSignal, onCleanup, type Accessor } from '../src/runtime/core';
import { List } from '../src/runtime/primitives/list';
import { Show } from '../src/runtime/primitives/show';
import { buildFixture } from './helpers/fixture';

const page = async (script: string, markup: string, files: Record<string, string> = {}) => {
  const fx = await buildFixture({ ...files, 'src/pages/index.pulse': `<script>\n${script}\n</script>\n<main>${markup}</main>` });
  const { errors } = await fx.hydrate(), said: string[] = [], { error } = console;
  console.error = (...args) => { said.push(args.join(' ')); };
  return {
    errors, said,
    text: () => document.querySelector('main > div')!.textContent,
    click: (id: string) => document.querySelector<HTMLElement>(`#${id}`)!.click(),
    done: () => { console.error = error; fx.cleanup(); },
  };
};

test('a condition protects what is behind it', async () => {
  const { errors, said, text, click, done } = await page(`
  const [user, setUser] = createSignal({ name: 'Ana' });
  const [items, setItems] = createSignal(['a', 'b']);
  const [i, setI] = createSignal(1);
  const [open, setOpen] = createSignal(true);`, `<div>
    <Show when={user()} fallback="out"><p title={user().name}>{user().name}</p></Show>
    <Show when={i() < items().length}><i>{items()[i()].toUpperCase()}</i><List each={items()[i()].split('')} as="x"><b>{x}</b></List></Show>
    <Show when={open() || user()}><u>{user().name}</u></Show>
  </div><button id="out" onClick={() => setUser(null)} /><button id="in" onClick={() => setUser({ name: 'Ben' })} /><button id="next" onClick={() => setI(i() + 1)} /><button id="first" onClick={() => { setItems(['xy', 'z']); setI(0); }} /><button id="close" onClick={() => setOpen(false)} />`);
  const words = () => text()!.trim().split(/\s+/);
  expect([errors, words()]).toEqual([[], ['Ana', 'Bb', 'Ana']]);
  click('next');
  expect(words()).toEqual(['Ana', 'Ana']);
  // The last condition read \`user\` only now, after what it protects did.
  click('close');
  click('out');
  expect(words()).toEqual(['out']);
  click('in');
  click('first');
  expect(words()).toEqual(['Ben', 'XYxy', 'Ben']);
  expect(said).toEqual([]);
  done();
});

test('state and what a visitor typed stay, and what changed is caught up with once', async () => {
  const { said, text, click, done } = await page(`
  import Part from '../Part.pulse';
  const [open, setOpen] = createSignal(true);
  const [n, setN] = createSignal(1);
  globalThis.seen = [];`, '<div><Show when={open()}><Part n={n()} /></Show></div><button id="toggle" onClick={() => setOpen(!open())} /><button id="add" onClick={() => setN(n() + 1)} />', {
    'src/Part.pulse': "<script>\n  const [own, setOwn] = createSignal(0);\n  createEffect(() => { globalThis.seen.push(props.n); });\n  onCleanup(() => globalThis.seen.push('stopped'));\n</script>\n<p>{props.n}/{own}</p><input><button id=\"own\" onClick={() => setOwn(own() + 1)}></button>",
  });
  const seen = (globalThis as any).seen as unknown[];
  seen.length = 0;
  document.querySelector('input')!.value = 'typed';
  click('own');
  click('toggle');
  for (let i = 0; i < 3; i++) click('add');
  expect([text(), seen]).toEqual(['', []]);
  click('toggle');
  expect([text(), seen, document.querySelector('input')!.value]).toEqual(['4/1', [4], 'typed']);
  click('toggle');
  click('toggle');
  expect([text(), seen, said]).toEqual(['4/1', [4], []]);
  done();
});

const host = (node: Node) => { const div = document.createElement('div'); div.append(node); return div; };
const live = (get: () => unknown) => { const text = document.createTextNode(''); createEffect(() => { text.data = String(get()); }); return text; };

test('the fallback waits too, and a hidden part in a hidden part', () => createRoot((dispose) => {
  const [a, setA] = createSignal(true), [b, setB] = createSignal(true), [n, setN] = createSignal(0), runs = { shown: 0, inner: 0 };
  const count = (name: keyof typeof runs) => () => live(() => { runs[name]++; return `${name}${n()} `; });
  const div = host(Show({ when: a, children: () => host(Show({ when: b, children: count('inner') })), fallback: count('shown') }));
  setN(1);
  expect([div.textContent, { ...runs }]).toEqual(['inner1 ', { shown: 0, inner: 2 }]);
  setB(false); setA(false); setN(2);
  expect([div.textContent, { ...runs }]).toEqual(['shown2 ', { shown: 2, inner: 2 }]);
  setA(true); setN(3);
  expect([div.textContent, { ...runs }]).toEqual(['', { shown: 2, inner: 2 }]);
  setB(true);
  expect([div.textContent, { ...runs }]).toEqual(['inner3 ', { shown: 2, inner: 3 }]);
  setA(false);
  expect([div.textContent, { ...runs }]).toEqual(['shown3 ', { shown: 3, inner: 3 }]);
  dispose();
}));

test('a list, a selection and a memo in a hidden part', () => createRoot((dispose) => {
  const [open, setOpen] = createSignal(true), [items, setItems] = createSignal([1, 2]), [picked, setPicked] = createSignal(1), [n, setN] = createSignal(1);
  let double: Accessor<number>, computed = 0;
  const div = host(Show({ when: open, children: () => {
    const isPicked = createSelector(picked);
    double = createMemo(() => { computed++; return n() * 2; });
    return host(List({ each: items, children: (item: any) => host(live(() => `${item}${isPicked(item) ? '*' : ''}:${double()} `)) } as any));
  } }));
  expect(div.textContent).toBe('1*:2 2:2 ');
  setOpen(false);
  setItems([2, 3]); setPicked(3); setN(5);
  expect([div.textContent, computed]).toEqual(['', 1]);
  // Read from outside, a memo is right at any time.
  expect([double!(), computed]).toEqual([10, 2]);
  setOpen(true);
  expect([div.textContent, computed]).toEqual(['2:10 3*:10 ', 2]);
  dispose();
}));

test('a hidden part that is removed stops, and does not come back', () => {
  const [open, setOpen] = createSignal(true), [n, setN] = createSignal(0), log: string[] = [];
  const dispose = createRoot((dispose) => {
    host(Show({ when: open, children: () => { onCleanup(() => log.push('cleaned')); return live(() => { log.push(`n${n()}`); return n(); }); } }));
    return dispose;
  });
  setOpen(false); setN(1);
  dispose();
  setOpen(true); setN(2);
  expect(log).toEqual(['n0', 'cleaned']);
});

for (const fresh of [false, true]) test(`a part that fails leaves nothing behind, ${fresh ? 'in an if' : 'in a <Show>'}`, () => createRoot((dispose) => {
  const errors = spyOn(console, 'error').mockImplementation(() => {}), [n, setN] = createSignal(0), runs: number[] = [];
  const div = host(Show({ when: () => n() % 2, fresh, children: () => { createEffect(() => { runs.push(n()); }); if (runs.length < 2) throw new Error('not yet'); return live(() => 'done'); } }));
  setN(1);
  expect([runs, div.textContent, errors.mock.calls.length]).toEqual([[1], '', 1]);
  setN(2);
  expect(runs).toEqual([1]);
  setN(3);
  expect([runs, div.textContent, errors.mock.calls.length]).toEqual([[1, 3], 'done', 1]);
  errors.mockRestore();
  dispose();
}));

for (const fresh of [false, true]) test(`300 random pages: nothing hidden ${fresh ? 'is left' : 'runs'}, and everything shown is right`, () => {
  let seed = 1, alive = 0, most = 0;
  /** One text, which counts for as long as it can change. */
  const counted = (get: () => unknown) => { alive++; onCleanup(() => alive--); return live(get); };
  const random = (max: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * max); };
  const errors = spyOn(console, 'error').mockImplementation(() => {});
  for (let run = 0; run < 300; run++) createRoot((dispose) => {
    seed = run * 7919 + 1;
    const signals = Array.from({ length: 5 }, () => createSignal(random(3))), problems: string[] = [];
    /** Build a part, and return what it must show now. \`shown\` says whether it is on the page at all. */
    const build = (depth: number, shown: () => boolean): [() => Node, () => string] => {
      const [get] = signals[random(5)]!, kind = depth ? random(4) : 0;
      const [other] = signals[random(5)]!, memo = random(2) ? createMemo(() => other() * 10) : other;
      if (!kind) return [() => counted(() => { if (!shown()) problems.push(`run ${run}: a hidden part ran`); return `${get()}${memo()} `; }), () => `${get()}${memo()} `];
      if (kind === 1) {
        const [make, expected] = build(depth - 1, shown), [make2, expected2] = build(depth - 1, shown);
        return [() => host(document.createDocumentFragment().appendChild(host(make())).parentNode!.appendChild(host(make2())).parentNode!), () => expected() + expected2()];
      }
      if (kind === 2) return [() => host(List({ each: () => Array.from({ length: get() }, (_, i) => i), children: (item: any) => host(counted(() => { if (!shown()) problems.push(`run ${run}: a hidden row ran`); return `${item}-${memo()} `; })) } as any)), () => Array.from({ length: get() }, (_, i) => `${i}-${memo()} `).join('')];
      // With \`||\`, the second signal is read only some of the time, so in another order than what is in it.
      const when = random(2) ? () => get() > 0 : () => get() === 1 || other() > 1;
      const [make, expected] = build(depth - 1, () => shown() && when()), [make2, expected2] = build(depth - 1, () => shown() && !when());
      return [() => host(Show({ when, children: make, fallback: make2, fresh })), () => (when() ? expected() : expected2())];
    };
    const [make, expected] = build(4, () => true), div = host(make());
    /** Every text has one space at its end. */
    const texts = () => expected().split(' ').length - 1;
    for (let step = 0; step < 25; step++) {
      const write = () => signals[random(5)]![1](random(3));
      if (random(3)) write(); else batch(() => { write(); write(); write(); });
      if (div.textContent !== expected()) problems.push(`run ${run}, step ${step}: ${div.textContent} instead of ${expected()}`);
      if (fresh ? alive !== texts() : alive < texts()) problems.push(`run ${run}, step ${step}: ${alive} texts are alive, and ${texts()} are shown`);
      most = Math.max(most, alive - texts());
    }
    dispose();
    expect([problems, alive]).toEqual([[], 0]);
  });
  expect(errors.mock.calls).toEqual([]);
  if (!fresh) expect(most).toBeGreaterThan(5); // The test can see hidden parts that are left.
  errors.mockRestore();
});
