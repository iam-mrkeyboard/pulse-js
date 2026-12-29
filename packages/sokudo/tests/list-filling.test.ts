/** What a List does to be filled quickly, and that nothing else on the page notices. */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { createRoot, createSignal } from '../src/runtime/core';
import { List } from '../src/runtime/primitives/list';
import { buildFixture, $, type Fixture } from './helpers/fixture';

const items = (count: number, from = 0) => Array.from({ length: count }, (_, i) => ({ id: from + i }));

describe('an empty parent is moved to where it is before many rows go in', () => {
  const proto = (window as any).Element.prototype, original = proto.moveBefore;
  let moved: Element[] = [];
  const canMove = () => {
    proto.moveBefore = function (this: Element, node: Element, before: Node | null) {
      moved.push(node);
      this.insertBefore(node, before);
    };
  };
  afterEach(() => {
    if (original) proto.moveBefore = original;
    else delete proto.moveBefore;
    moved = [];
    document.body.innerHTML = '';
  });

  /** A List in `parent`, with a sibling on both sides. */
  const list = (parent: Element, first: any[], connected = true) => {
    const host = document.createElement('div'), start = document.createComment('['), end = document.createComment(']');
    parent.append(start, end);
    host.append(document.createElement('h2'), parent, document.createElement('p'));
    if (connected) document.body.append(host);
    const [rows, setRows] = createSignal(first);
    createRoot(() => List({ start, end, each: rows, key: (item) => item.id, children: (item) => {
      const li = document.createElement('li');
      li.textContent = item.id;
      return li;
    } }));
    const shown = () => Array.from(parent.querySelectorAll('li'), (li) => Number(li.textContent));
    return { setRows, shown, around: () => Array.from(host.children, (el) => el.localName).join() };
  };

  test('when it is filled and when every row is replaced, and not for other changes', () => {
    canMove();
    const ul = document.createElement('ul'), { setRows, shown, around } = list(ul, []);
    expect(moved).toEqual([]);
    const first = items(60);
    setRows(first);
    expect(moved).toEqual([ul]);
    expect(around()).toBe('h2,ul,p');
    expect(shown()).toEqual(first.map((item) => item.id));
    setRows([...first, ...items(60, 100)]);
    setRows(first.slice(5));
    expect(moved).toEqual([ul]);
    setRows(items(60, 500));
    expect(moved).toEqual([ul, ul]);
    expect(shown()).toEqual(items(60, 500).map((item) => item.id));
    expect(around()).toBe('h2,ul,p');
  });

  test('not when it could change something, or saves nothing', () => {
    canMove();
    list(document.createElement('ul'), items(20));
    list(document.createElement('ul'), items(60), false);
    list(document.createElement('x-list'), items(60));
    const before = document.createElement('ul'), after = document.createElement('ul');
    before.append(document.createElement('li'));
    list(before, items(60));
    const rows = list(after, []);
    after.append(document.createElement('li'));
    rows.setRows(items(60));
    const start = document.createComment('['), end = document.createComment(']');
    document.body.replaceChildren(start, end);
    createRoot(() => List({ start, end, each: () => items(60), children: () => document.createElement('i') }));
    expect(document.body.querySelectorAll('i').length).toBe(60);
    expect(moved).toEqual([]);
  });

  test('a browser without moveBefore fills it all the same', () => {
    delete proto.moveBefore;
    const { setRows, shown } = list(document.createElement('ul'), []);
    setRows(items(80));
    expect(shown()).toEqual(items(80).map((item) => item.id));
  });
});

describe('a row writes only what its markup does not have', () => {
  const page = `<script>
  const [on, setOn] = createSignal(2);
  const [rows, setRows] = createSignal([{ id: 1, name: '' }, { id: 2, name: 'two' }, { id: 3, name: null }]);
</script>
<main><ul><List each={rows} as="row" key="id"><li class={on() === row.id ? 'on' : null} onClick={() => setOn(row.id)}>{row.name}<b class={row.name}>{row.id}</b>{row.name}</li></List></ul>
<button onClick={() => setRows([...rows(), { id: 4, name: 'four' }])}>add</button><i onClick={() => setRows(rows().map((r) => ({ ...r, name: r.name ? '' : 'n' + r.id })))}>names</i></main>`;
  let fx: Fixture;
  // A page's script runs once, so each test has its own page.
  beforeAll(async () => { fx = await buildFixture({ 'src/pages/index.pulse': page, 'src/pages/other.pulse': page }); });
  afterAll(() => fx.cleanup());
  const list = () => $('ul')!.innerHTML.replace(/ data-[\w-]+="[^"]*"|<!--.*?-->/g, '');

  test('no empty class, and a class comes and goes, also one that the server wrote', async () => {
    const html = '<li><b>1</b></li><li class="on">two<b class="two">2</b>two</li><li><b>3</b></li>';
    expect(fx.app()).not.toContain('class=""');
    expect((await fx.hydrate()).errors).toEqual([]);
    expect(list()).toBe(html);
    $('button')!.click();
    expect(list()).toBe(html + '<li>four<b class="four">4</b>four</li>');
    document.querySelectorAll('li')[2].click();
    expect(list()).toBe('<li><b>1</b></li><li>two<b class="two">2</b>two</li><li class="on"><b>3</b></li><li>four<b class="four">4</b>four</li>');
    $('i')!.click();
    expect(list()).toBe('<li>n1<b class="n1">1</b>n1</li><li><b>2</b></li><li class="on">n3<b class="n3">3</b>n3</li><li><b>4</b></li>');
    $('i')!.click();
    expect(list()).toBe('<li><b>1</b></li><li>n2<b class="n2">2</b>n2</li><li class="on"><b>3</b></li><li>n4<b class="n4">4</b>n4</li>');
  });

  test('a class from the server that the browser does not want goes', async () => {
    const { app } = fx;
    try {
      fx.app = (name) => app(name).replace('<li', '<li class="old"');
      await fx.hydrate('other');
      expect(list()).toStartWith('<li><b>1</b></li><li class="on">');
    } finally {
      fx.app = app;
    }
  });
});

describe('a row runs like any effect', () => {
  /** A List whose rows write themselves with `write`, as compiled ones do. */
  const rowsOf = (count: number, write: (item: any) => void) => {
    const start = document.createComment('['), end = document.createComment(']');
    document.createElement('div').append(start, end);
    createRoot(() => List({ start, end, each: () => items(count), key: (item) => item.id, children: (_item, _index, _server, row) => {
      row!.fn = write;
      return document.createElement('p');
    } }));
  };

  test('it follows only what its last run read', () => {
    const [on, setOn] = createSignal(true), [text, setText] = createSignal('a');
    let runs = 0;
    rowsOf(1, () => { runs++; if (on()) text(); });
    setText('b');
    expect(runs).toBe(2);
    setOn(false);
    setText('c');
    expect(runs).toBe(3);
    setOn(true);
    setText('d');
    expect(runs).toBe(5);
  });

  test('an error in one is reported, and the others and later changes go on', () => {
    const [n, setN] = createSignal(0), seen: string[] = [], logged: string[] = [], { error } = console;
    console.error = (where: any, reason: any) => { logged.push(`${where} ${reason.message}`); };
    try {
      rowsOf(3, (item) => {
        if (item.id === 1 && n() === 1) throw new Error('no');
        seen.push(`${item.id}:${n()}`);
      });
      setN(1);
      setN(2);
    } finally {
      console.error = error;
    }
    expect(logged).toEqual(['[Sokudo] Error in an effect: no']);
    expect(seen.sort()).toEqual(['0:0', '0:1', '0:2', '1:0', '1:2', '2:0', '2:1', '2:2']);
  });
});
