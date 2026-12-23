/** Rows of compiled components: updated in place, with a live index, in any kind of list. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createSignal } from '../src/runtime/core';
import { List } from '../src/runtime/primitives/list';
import { buildFixture, $, type Fixture } from './helpers/fixture';

let fx: Fixture;
const all = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector));
const texts = (selector: string) => all(selector).map((el) => el.textContent);
const api = () => (globalThis as any).__api;

beforeAll(async () => {
  fx = await buildFixture({
    'src/components/Counter.pulse': `<script>
  const [k, setK] = createSignal(0);
</script>
<b class="count" onClick={() => setK(k() + 1)}>{props.name}:{k}</b>`,
    'src/pages/rows.pulse': `<script>
  import Counter from '../components/Counter.pulse';
  const [rows, setRows] = createSignal([{ id: 1, t: 'a', tags: ['x'] }, { id: 2, t: 'b', tags: [] }]);
  const [unit, setUnit] = createSignal('kg');
  const [log, setLog] = createSignal('');
  const [calls] = createSignal({ slow: 0 });
  const slow = (t) => { calls().slow++; return t.toUpperCase(); };
  const api = (globalThis.__api = { rows: () => rows(), set: (v) => setRows(v), setUnit: (v) => setUnit(v), unit: () => unit(), slow: () => calls().slow });
</script>
<main>
  <List each={rows} as="r" key="id">
    <div class="row" onClick={() => setLog(index + r.t)}>
      <i class="n">{index}</i><u class="t">{r.t} {unit}</u><s class="slow">{slow(r.t)}</s><em class="deep">{r.user.name}</em>
      <input class="in" />
      <Counter name={r.t} />
      <Show when={r.tags.length}><q class="tags"><List each={r.tags} as="tag"><small onClick={(e) => { e.stopPropagation(); setLog(r.t + tag + index); }}>{r.t}{tag}{index}</small></List></q></Show>
    </div>
  </List>
  <p class="log">{log}</p>
</main>
`,
    'src/pages/plain.pulse': `<script>
  const [items, setItems] = createSignal(['x', 'y', 'x']);
  const [set, setSet] = createSignal(new Set([1, 2]));
  const [words, setWords] = createSignal(['one', 'two', 'three']);
  const [objects, setObjects] = createSignal([{ t: 'a' }, { t: 'b' }, { t: 'c' }]);
  const api = (globalThis.__api = { setItems: (v) => setItems(v), setSet: (v) => setSet(v), setWords: (v) => setWords(v), objects: () => objects(), setObjects: (v) => setObjects(v) });
</script>
<main>
  <ul class="dup"><List each={items} as="i"><li>{index}{i}</li></List></ul>
  <ul class="set"><List each={set} as="i"><li>{i}</li></List></ul>
  <p class="words"><List each={words} as="w">{w}, </List></p>
  <dl><List each={words} as="w"><dt>{w}</dt><dd>{w}!</dd></List></dl>
  <div class="objects"><List each={objects} as="o"><p><input />{o.t}</p></List></div>
</main>
`,
  });
}, 60_000);

afterAll(() => fx?.cleanup());

describe('a changed item', () => {
  test('updates its row in place: typed text, component state and nodes stay', async () => {
    const hyd = await fx.hydrate('rows');
    const before = all('.row'), input = all('.in')[0] as HTMLInputElement;
    // {r.user.name} fails for every row, and is reported without stopping the others.
    expect(hyd.errors.length).toBe(2);
    expect(texts('.t')).toEqual(['a kg', 'b kg']);
    all('.count')[0].click();
    input.value = 'typed';

    const [one, two] = api().rows();
    api().set([{ ...one, t: 'A', tags: ['x', 'z'], user: { name: 'Ada' } }, two]);
    expect(all('.row')).toEqual(before);
    expect(texts('.t')).toEqual(['A kg', 'b kg']);
    expect(texts('.count')).toEqual(['A:1', 'b:0']);
    expect(texts('.deep')).toEqual(['Ada', '']);
    expect(texts('small')).toEqual(['Ax0', 'Az1']);
    expect((all('.in')[0] as HTMLInputElement).value).toBe('typed');
    all('small')[1].click();
    expect($('.log')!.textContent).toBe('Az1');
  });

  test('is shown when the same update adds, removes or moves other rows (#106)', () => {
    const [one, two] = api().rows();
    const [first, second] = all('.row');
    api().set([{ ...one, t: 'B' }, two, { id: 3, t: 'c', tags: [] }]);
    expect(texts('.t')).toEqual(['B kg', 'b kg', 'c kg']);
    api().set([{ ...one, t: 'C' }, api().rows()[2]]);
    expect(texts('.t')).toEqual(['C kg', 'c kg']);
    api().set([api().rows()[1], { ...two, t: 'back' }, { ...one, t: 'D' }]);
    expect(texts('.t')).toEqual(['c kg', 'back kg', 'D kg']);
    expect(all('.row')[2]).toBe(first);
    expect(all('.row')[1]).not.toBe(second); // It was removed, so this is a new row.
  });

  test('index follows the row, in text and in handlers (#33)', () => {
    expect(texts('.n')).toEqual(['0', '1', '2']);
    api().set([{ id: 9, t: 'new', tags: [] }, ...api().rows()]);
    expect(texts('.n')).toEqual(['0', '1', '2', '3']);
    all('.row')[3].click();
    expect($('.log')!.textContent).toBe('3D');
    api().set([...api().rows()].reverse());
    expect(texts('.n')).toEqual(['0', '1', '2', '3']);
    all('.row')[0].click();
    expect($('.log')!.textContent).toBe('0D');
  });

  test('a function in a row does not run again for an unrelated signal', () => {
    const calls = api().slow();
    api().setUnit('lb');
    expect(texts('.t')).toEqual(['D lb', 'back lb', 'c lb', 'new lb']);
    expect(api().slow()).toBe(calls);
    api().set(api().rows().map((r: any) => (r.id === 9 ? { ...r, t: 'last' } : r)));
    expect(texts('.slow')).toEqual(['D', 'BACK', 'C', 'LAST']);
    expect(api().slow()).toBe(calls + 1);
  });
});

test('items with getters stay live', () => {
  // The page has its own copy of the runtime, so this reads one of its signals.
  api().set([{ id: 5, get t() { return api().unit() + '!'; }, tags: [] }]);
  expect(texts('.count')).toEqual(['lb!:0']);
  api().setUnit('g');
  expect(texts('.t')).toEqual(['g! g']);
  expect(texts('.count')).toEqual(['g!:0']);
});

describe('a list without a key', () => {
  test('shows repeated values, and anything that can be iterated (#72)', async () => {
    const app = fx.app('plain').replace(/<!---->/g, '');
    expect(app).toContain('<li>0x</li><li>1y</li><li>2x</li>');
    const hyd = await fx.hydrate('plain');
    expect(hyd.errors).toEqual([]);
    expect(texts('.dup li')).toEqual(['0x', '1y', '2x']);
    api().setItems(['x', 'y', 'x', 'y']);
    expect(texts('.dup li')).toEqual(['0x', '1y', '2x', '3y']);
    api().setItems(['y', 'x', 'x']);
    expect(texts('.dup li')).toEqual(['0y', '1x', '2x']);
    expect(texts('.set li')).toEqual(['1', '2']);
    api().setSet(new Map([['k', 'v']]).keys());
    expect(texts('.set li')).toEqual(['k']);
    api().setSet(null);
    expect(texts('.set li')).toEqual([]);
  });

  test('rows of text, and of several elements, hydrate and go away', () => {
    expect($('.words')!.textContent).toBe('one,two,three,');
    expect(texts('dt, dd')).toEqual(['one', 'one!', 'two', 'two!', 'three', 'three!']);
    api().setWords(['three', 'four']);
    expect($('.words')!.textContent).toBe('three,four,');
    expect(texts('dt, dd')).toEqual(['three', 'three!', 'four', 'four!']);
  });

  test('a row follows its item, and a replaced item updates the row in its place', () => {
    const inputs = all('.objects input') as HTMLInputElement[];
    inputs.forEach((input, i) => { input.value = 'typed ' + i; });
    const typed = () => (all('.objects input') as HTMLInputElement[]).map((input) => input.value);
    const [a, b, c] = api().objects();
    api().setObjects([b, c]);
    expect([texts('.objects p'), typed()]).toEqual([['b', 'c'], ['typed 1', 'typed 2']]);
    api().setObjects([b, { t: 'C' }, a]);
    expect([texts('.objects p'), typed()]).toEqual([['b', 'C', 'a'], ['typed 1', 'typed 2', '']]);
  });
});

test('development checks are not in production files (#36)', async () => {
  const src = fx.html('rows').match(/src="(\/assets\/[^"]+\.js)"/)![1];
  const seen = new Set<string>();
  let code = '';
  const read = async (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = await Bun.file(file).text();
    code += text;
    for (const [, next] of text.matchAll(/from\s*"(\.\/[^"]+)"/g)) await read(new URL(next, 'file://' + file).pathname);
  };
  await read(fx.dist + src);
  expect(code).toContain('list-error');
  expect(code).not.toMatch(/Duplicate key|NODE_ENV|Server and client rows differ/);
});

test('a random mix of changes keeps the rows of keys that stay', () => {
  const host = document.createElement('div');
  const [items, setItems] = createSignal<number[]>([]);
  host.append(List({ each: items, key: (i) => i, children: (i) => Object.assign(document.createElement('p'), { textContent: String(i) }) }));
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const nodes = new Map<string, Element>();
  for (let round = 0; round < 400; round++) {
    const next = items().filter(() => random(5) > 0);
    for (let i = random(4); i > 0; i--) next.splice(random(next.length + 1), 0, 1000 + round * 10 + i);
    if (random(3) === 0) next.sort(() => random(3) - 1);
    if (random(4) === 0 && next.length > 1) next.push(...next.splice(0, 1 + random(next.length - 1)));
    setItems(next);
    const rows = Array.from(host.children);
    expect(rows.map((el) => el.textContent)).toEqual(next.map(String));
    for (const el of rows) if (nodes.has(el.textContent!)) expect(el).toBe(nodes.get(el.textContent!)!);
    nodes.clear();
    for (const el of rows) nodes.set(el.textContent!, el);
  }
});
