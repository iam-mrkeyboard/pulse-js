/** List and Show own what they render: nothing they removed keeps running (#34). */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { batch, createEffect, createRoot, createSignal, onCleanup } from '../src/runtime/core';
import { List } from '../src/runtime/primitives/list';
import { Show } from '../src/runtime/primitives/show';
import { buildFixture, $, type Fixture } from './helpers/fixture';

let host: HTMLElement;
beforeEach(() => { document.body.innerHTML = ''; host = document.createElement('div'); document.body.append(host); });

/** A node whose text follows `read`, counting its updates. */
function live(read: () => any, count: { runs: number }) {
  const el = document.createElement('b');
  createEffect(() => { el.textContent = String(read()); count.runs++; });
  return el;
}

describe('Show', () => {
  test('a branch stays reactive after it is hidden and shown again', () => {
    const [on, setOn] = createSignal(false), [n, setN] = createSignal(0);
    const count = { runs: 0 };
    host.append(Show({ when: on, children: () => live(n, count) }));
    setOn(true);
    setN(1);
    expect(host.textContent).toBe('1');
    setOn(false); setOn(true);
    setN(2);
    expect(host.textContent).toBe('2');
    count.runs = 0;
    setN(3);
    expect(count.runs).toBe(1);
  });

  test('the fallback stays reactive too', () => {
    const [on, setOn] = createSignal(false), [n, setN] = createSignal(0);
    const count = { runs: 0 };
    host.append(Show({ when: on, children: () => document.createElement('i'), fallback: () => live(n, count) }));
    setOn(true); setOn(false);
    setN(4);
    expect(host.textContent).toBe('4');
  });

  test('reading a signal while rendering a branch does not rerun the Show', () => {
    const [on, setOn] = createSignal(false), [n, setN] = createSignal(0);
    let whens = 0;
    host.append(Show({ when: () => { whens++; return on(); }, children: () => { n(); return document.createElement('i'); } }));
    setOn(true);
    whens = 0;
    setN(1);
    expect(whens).toBe(0);
  });

  test('a branch first shown after mount stops when the Show is disposed', () => {
    const [on, setOn] = createSignal(false), [n, setN] = createSignal(0);
    const count = { runs: 0 };
    let cleaned = 0;
    const dispose = createRoot((d) => {
      host.append(Show({ when: on, children: () => { onCleanup(() => cleaned++); return live(n, count); } }));
      return d;
    });
    setOn(true);
    expect(cleaned).toBe(0);
    dispose();
    count.runs = 0;
    setN(1); setN(2);
    expect([count.runs, cleaned]).toEqual([0, 1]);
  });
});

describe('List', () => {
  test('rows survive reruns, and stop when removed', () => {
    const [items, setItems] = createSignal([1, 2]), [n, setN] = createSignal(0);
    const count = { runs: 0 };
    host.append(List({ each: items, key: (i) => i, children: () => live(n, count) }));
    setItems([1, 2, 3]);
    count.runs = 0;
    setN(1);
    expect([host.textContent, count.runs]).toEqual(['111', 3]);
    setItems([3]);
    count.runs = 0;
    setN(2);
    expect([host.textContent, count.runs]).toEqual(['2', 1]);
  });

  test('removing an outer row stops the rows of the list inside it', () => {
    const [outer, setOuter] = createSignal([1]), [n, setN] = createSignal(0);
    const count = { runs: 0 };
    host.append(List({
      each: outer,
      key: (i) => i,
      children: () => {
        const row = document.createElement('p');
        row.append(List({ each: () => [1, 2, 3], key: (i) => i, children: () => live(n, count) }));
        return row;
      },
    }));
    expect(count.runs).toBe(3);
    setOuter([]);
    count.runs = 0;
    setN(1);
    expect(count.runs).toBe(0);
  });

  test('a row effect does not run when the same update removes the row', () => {
    const [rows, setRows] = createSignal<number[]>([1]), [data, setData] = createSignal<any>({ 1: 'a' });
    const errors: any[] = [];
    const original = console.error;
    console.error = (...a) => errors.push(a);
    try {
      host.append(List({ each: rows, key: (i) => i, children: (i) => live(() => data()[i].length, { runs: 0 }) }));
      batch(() => { setData({}); setRows([]); });
    } finally { console.error = original; }
    expect(errors).toEqual([]);
    expect(host.textContent).toBe('');
  });
});

describe('compiled page', () => {
  let fx: Fixture;
  beforeAll(async () => {
    fx = await buildFixture({
      'src/pages/index.pulse': `<script>
  const [rows, setRows] = createSignal([{ id: 1 }, { id: 2 }]);
  const [open, setOpen] = createSignal(false);
  const [n, setN] = createSignal(0);
  const double = createMemo(() => n() * 2);
</script>
<main>
  <p class="sum">{n() + '/' + double()}</p>
  <ol><List each={rows} as="row" key={row.id}><li><Show when={open}><b class="v">{n}</b></Show></li></List></ol>
  <button class="open" onClick={() => setOpen(!open())}>open</button>
  <button class="inc" onClick={() => setN(n() + 1)}>inc</button>
  <button class="drop" onClick={() => setRows([])}>drop</button>
</main>
`,
    });
  });
  afterAll(() => fx?.cleanup());

  test('a Show in a removed row stops updating (#34)', async () => {
    expect((await fx.hydrate()).errors).toEqual([]);
    $('.open')!.click();
    $('.inc')!.click();
    const v = $('.v')!;
    expect([v.textContent, $('.sum')!.textContent]).toEqual(['1', '1/2']);
    $('.open')!.click(); $('.open')!.click();
    $('.inc')!.click();
    expect($('.v')!.textContent).toBe('2');
    $('.drop')!.click();
    expect(v.isConnected).toBe(false);
    $('.inc')!.click();
    expect([v.textContent, $('.sum')!.textContent]).toEqual(['2', '3/6']);
  });
});

test('a removed component stops what it started, with an effect or without', async () => {
  const fx = await buildFixture({
    'src/log.js': 'export const log = [];\nglobalThis.cleaned = log;\n',
    'src/components/Timer.soku': "<script>import { log } from '../log.js'; onCleanup(() => log.push('timer'));</script><i>x</i>",
    'src/components/Title.soku': "<script>import { log } from '../log.js'; const { id, n } = props; createEffect(() => { log.push(`title ${id} ${n}`); });</script><b>{id}</b>",
    'src/pages/index.soku': `<script>import Timer from '../components/Timer.soku'; import Title from '../components/Title.soku'; let rows = [1, 2], n = 0;</script>
<main><List each={rows} as="row"><p><Timer /><Title id={row} n={n} /></p></List><button onClick={() => rows = [2]}>drop</button><button onClick={() => n++}>inc</button></main>`,
  });
  try {
    expect((await fx.hydrate()).errors).toEqual([]);
    const { cleaned } = globalThis as any, [drop, inc] = document.querySelectorAll('button'), since = () => cleaned.splice(0);
    since();
    drop!.click();
    expect(since()).toEqual(['timer']);
    inc!.click();
    expect(since()).toEqual(['title 2 1']);
  } finally {
    fx.cleanup();
  }
});
