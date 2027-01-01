import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { createEffect, createRoot, createSignal, onCleanup } from '../src/runtime/core';
import { component } from '../src/runtime/dom';
import { hydrate, renderToString } from '../src/runtime/hydration';
import { List } from '../src/runtime/primitives/list';
import { Show } from '../src/runtime/primitives/show';

/**
 * Hand-written "compiled" Counter that mirrors ComponentCompiler output:
 * template clone OR adopt _hydrationNode, path-walk text bind, delegated click.
 */
function Counter(props: any = {}) {
  let container: HTMLElement;
  if (props._hydrationNode) {
    container = props._hydrationNode;
  } else {
    const tpl = document.createElement('template');
    tpl.innerHTML = `<div class="counter">
      <div class="display"> </div>
      <button class="increment" data-on-click="increment">+</button>
    </div>`;
    container = tpl.content.firstElementChild as HTMLElement;
  }

  const [getCount, setCount] = createSignal(0);
  const state = {
    get count() { return getCount(); },
    set count(v: number) { setCount(v); },
  };
  function increment() { state.count = state.count + 1; }

  createEffect(() => {
    const display = container.querySelector('.display');
    if (display) display.textContent = String(state.count);
  });

  (container as any).increment = increment;
  return container;
}

const clone = (html: string) => {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content.firstElementChild as HTMLElement;
};

function ShowDemo(props: any = {}) {
  const container = props._hydrationNode || clone('<div class="show-demo"><!--[--><!--]--><button>Toggle</button></div>');
  const [visible, setVisible] = createSignal(true);
  Show({
    start: container.firstChild, end: container.querySelector('button').previousSibling, when: visible,
    children: (server) => server || clone('<span id="content">Visible</span>'),
  });
  container.toggle = () => setVisible(!visible());
  return container;
}

function ListDemo(props: any = {}) {
  const container = props._hydrationNode || clone('<div class="list-demo"><!--[--><!--]--><button>Add</button></div>');
  const [items, setItems] = createSignal([{ id: 1, label: 'a' }, { id: 2, label: 'b' }]);
  List({
    start: container.firstChild, end: container.querySelector('button').previousSibling, each: items, key: (item) => item.id,
    children: (item, _index, server) => {
      const row = (server || clone('<div class="row"></div>')) as HTMLElement;
      row.textContent = item.label;
      return row;
    },
  });
  container.add = () => setItems([...items(), { id: 3, label: 'c' }]);
  return container;
}

describe('Adopt-and-bind hydration', () => {
  let root: HTMLDivElement;

  beforeEach(() => {
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  afterEach(() => {
    root.remove();
  });

  test('Counter: preserves DOM identity and updates existing text node', () => {
    // SSR
    const html = renderToString(Counter);
    root.innerHTML = html;
    const ssrDisplay = root.querySelector('.display')!;
    const ssrBtn = root.querySelector('.increment')!;
    const ssrRoot = root.firstElementChild!;

    // Hydrate
    hydrate(Counter, root);

    expect(root.firstElementChild).toBe(ssrRoot);
    expect(root.querySelector('.display')).toBe(ssrDisplay);
    expect(root.querySelector('.increment')).toBe(ssrBtn);
    expect(ssrDisplay.textContent).toBe('0');

    (ssrRoot as any).increment();
    expect(ssrDisplay.textContent).toBe('1');
    (ssrRoot as any).increment();
    expect(ssrDisplay.textContent).toBe('2');
  });

  test('Show: the branch from the server stays, and is the one that hides and returns', () => {
    root.innerHTML = renderToString(ShowDemo);
    const content = root.querySelector('#content');
    expect(content).not.toBeNull();
    const demo = hydrate(ShowDemo, root) as any;
    expect(demo).toBe(root.firstElementChild);
    expect(root.querySelector('#content')).toBe(content);
    demo.toggle();
    expect(root.querySelector('#content')).toBeNull();
    demo.toggle();
    expect(root.querySelector('#content')).toBe(content);
  });

  test('List: rows from the server stay when others are added', () => {
    root.innerHTML = renderToString(ListDemo);
    const rows = Array.from(root.querySelectorAll('.row'));
    expect(rows.map((row) => row.getAttribute('data-p-key'))).toEqual(['1', '2']);
    const demo = hydrate(ListDemo, root) as any;
    demo.add();
    const now = Array.from(root.querySelectorAll('.row'));
    expect(now.slice(0, 2)).toEqual(rows);
    expect(now.map((row) => row.textContent)).toEqual(['a', 'b', 'c']);
  });

  describe('List: the server rendered other rows than the browser has items', () => {
    /** Hydrate a list of `ids` over server rows with these keys. null is a row without a key. */
    function hydrateRows(server: (string | null)[], ids: string[]) {
      const host = document.createElement('ul');
      const rows = server.map((key) => {
        const row = document.createElement('li');
        if (key !== null) row.setAttribute('data-p-key', key);
        row.textContent = key;
        return host.appendChild(row);
      });
      const [start, end] = ['[', ']'].map((data) => document.createComment(data));
      host.prepend(start);
      host.append(end);
      root.append(host);
      const bound: string[] = [];
      const [items, setItems] = createSignal(ids);
      const { warn } = console;
      const warnings: unknown[] = [];
      console.warn = (message) => warnings.push(message);
      try {
        List({
          each: items, start, end, key: (id) => id,
          children: (id, _index, server) => {
            if (server) bound.push(id);
            const row = server || document.createElement('li');
            row.textContent = id;
            return row;
          },
        });
      } finally {
        console.warn = warn;
      }
      const now = () => Array.from(host.children);
      return { rows, now, bound, setItems, warnings, shown: () => now().map((row) => row.textContent) };
    }

    const cases: [string, (string | null)[], string[], string[]][] = [
      // name, server rows, items, rows taken over
      ['the same rows', ['a', 'b'], ['a', 'b'], ['a', 'b']],
      ['more items than rows', ['b'], ['a', 'b', 'c'], ['b']],
      ['more rows than items', ['a', 'x', 'b', 'y'], ['a', 'b'], ['a', 'b']],
      ['another order', ['c', 'a', 'b'], ['a', 'b', 'c'], ['a', 'b', 'c']],
      ['no row in common', ['x', 'y'], ['a', 'b'], []],
      ['no items', ['a', 'b'], [], []],
    ];
    for (const [name, server, ids, taken] of cases) {
      test(name, () => {
        const list = hydrateRows(server, ids);
        expect(list.shown()).toEqual(ids);
        expect(list.bound).toEqual(taken);
        for (const id of taken) expect(list.now()[ids.indexOf(id)]).toBe(list.rows[server.indexOf(id)]);
        expect(list.warnings).toHaveLength(name === 'the same rows' ? 0 : 1);
        // The list still works afterwards, and keeps its rows.
        const before = list.now();
        list.setItems([...ids, 'z']);
        expect(list.shown()).toEqual([...ids, 'z']);
        expect(list.now().slice(0, -1)).toEqual(before);
      });
    }

    test('rows without a key are taken by position', () => {
      const list = hydrateRows([null, null], ['a', 'b', 'c']);
      expect(list.now().slice(0, 2)).toEqual(list.rows);
      expect(list.shown()).toEqual(['a', 'b', 'c']);
    });

    test('one row is not given to two items with the same key', () => {
      const list = hydrateRows(['a', 'b'], ['a', 'a', 'b']);
      expect(list.bound).toEqual(['a', 'b']);
    });
  });

  test('Mismatch: missing SSR root falls back to client render', () => {
    root.innerHTML = ''; // empty — no SSR
    const { warn } = console, warnings: string[] = [];
    console.warn = (message) => warnings.push(message);
    try {
      expect(hydrate(Counter, root)).toBe(root.querySelector('.counter')!);
    } finally {
      console.warn = warn;
    }
    expect(warnings.join()).toContain('Nothing to hydrate');
    expect(root.querySelector('.counter')).not.toBeNull();
    expect(root.querySelector('.display')!.textContent).toBe('0');
  });

  describe('a component that fails', () => {
    /** Run `fn` and return the errors it logged. */
    function logged(fn: () => void): string[] {
      const { error } = console, errors: string[] = [];
      console.error = (...args) => errors.push(args.join(' '));
      try { fn(); } finally { console.error = error; }
      return errors;
    }

    test('is built again without the server\'s nodes, and the first try is stopped', () => {
      const [n, setN] = createSignal(0);
      const log: string[] = [];
      const Fussy = (props: any) => {
        const attempt = props._hydrationNode ? 'first' : 'second';
        createEffect(() => { log.push(`${attempt} ${n()}`); });
        onCleanup(() => log.push(`${attempt} stopped`));
        if (props._hydrationNode) throw new Error('no such node');
        return clone('<p>browser</p>');
      };
      root.innerHTML = '<p>server</p>';
      expect(logged(() => hydrate(Fussy, root))).toEqual(['[Sokudo] Error in <Fussy>: Error: no such node']);
      expect(root.innerHTML).toBe('<p>browser</p>');
      setN(1);
      expect(log).toEqual(['first 0', 'first stopped', 'second 0', 'second 1']);
    });

    test('with several nodes: all that the server rendered for it goes, and nothing else', () => {
      const Fussy = (props: any) => {
        if (props._hydrationNode) throw new Error('no such node');
        const nodes = document.createDocumentFragment();
        nodes.append(document.createComment('['), 'new', clone('<p>browser</p>'), document.createComment(']'));
        return nodes;
      };
      root.innerHTML = '<!--[-->old<p>server</p><!--[--><i>in it</i><!--]--><!--]--><footer>stays</footer>';
      expect(logged(() => hydrate(Fussy, root))).toHaveLength(1);
      expect(root.innerHTML).toBe('<!--[-->new<p>browser</p><!--]--><footer>stays</footer>');
    });

    test('in the browser too: the page keeps what the server rendered', () => {
      root.innerHTML = '<p>server</p>';
      const Broken = () => { throw new Error('always'); };
      expect(logged(() => hydrate(Broken, root))).toHaveLength(2);
      expect(root.innerHTML).toBe('<p>server</p>');
    });

    test('inside another one, does not stop what is around it', () => {
      const [n, setN] = createSignal(0);
      const seen: number[] = [];
      const Broken = () => { createEffect(() => { n(); seen.push(-1); }); throw new Error('always'); };
      const Page = () => {
        const page = clone('<div><p></p><!----></div>');
        createEffect(() => { seen.push(n()); });
        onCleanup(() => seen.push(99));
        component(page.lastChild!, Broken, {});
        return page;
      };
      logged(() => root.append(createRoot((stop) => { dispose = stop; return Page(); })));
      setN(1);
      expect(seen).toEqual([0, -1, 1]);
      dispose();
      expect(seen).toEqual([0, -1, 1, 99]);
    });
    let dispose = () => {};
  });

  test('hydrate does not call replaceWith on matching root', () => {
    const html = renderToString(Counter);
    root.innerHTML = html;
    const ssrRoot = root.firstElementChild!;
    let replaced = false;
    const orig = ssrRoot.replaceWith.bind(ssrRoot);
    (ssrRoot as any).replaceWith = (...args: any[]) => {
      replaced = true;
      return orig(...args);
    };
    hydrate(Counter, root);
    expect(replaced).toBe(false);
    expect(root.firstElementChild).toBe(ssrRoot);
  });
});
