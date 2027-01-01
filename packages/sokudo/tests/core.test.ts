import { describe, test, expect, spyOn } from 'bun:test';
import { createSignal, createEffect, createConst, createMemo, createRoot, createState, flush, onCleanup, batch, createSelector } from '../src/runtime/core';
import { renderToString } from '../src/runtime/hydration';

describe('Sokudo Core Reactivity', () => {
  test('createSignal should track values', () => {
    const [count, setCount] = createSignal(0);
    expect(count()).toBe(0);
    setCount(1);
    expect(count()).toBe(1);
  });

  test('createEffect should run initially', () => {
    let value = 0;
    createEffect(() => {
      value = 1;
    });
    expect(value).toBe(1);
  });

  test('createEffect should re-run when signal changes (async scheduler)', async () => {
    const [count, setCount] = createSignal(0);
    let double = 0;

    createEffect(() => {
      double = count() * 2;
    });

    expect(double).toBe(0);
    setCount(2);
    // Should depend on scheduler. If microtask, we await.
    // Assuming flushUpdates or await null works for microtasks.
    await new Promise(r => setTimeout(r, 0));
    expect(double).toBe(4);
  });

  test('createMemo should compute derived values', async () => {
    const [count, setCount] = createSignal(1);
    const double = createMemo(() => count() * 2);

    expect(double()).toBe(2);
    setCount(2);
    await new Promise(r => setTimeout(r, 0)); // Allow scheduler to run
    expect(double()).toBe(4);
  });

  test('scheduler should batch updates', async () => {
    const [count, setCount] = createSignal(0);
    let runs = 0;

    createEffect(() => {
      count();
      runs++;
    });

    expect(runs).toBe(1);

    // Multiple updates in same tick
    // Multiple updates in same tick
    batch(() => {
      setCount(1);
      setCount(2);
      setCount(3);
    });

    await new Promise(r => setTimeout(r, 0));

    // Should run once for initial, and once for batched update (or twice total)
    // Actually, createEffect runs synchronously initially. 
    // Then setting 1, 2, 3 should trigger scheduler. 
    // Scheduler deduplicates/batches? 
    // The scheduler implemented in previous steps uses queueMicrotask and Set.
    // So it should run ONCE for the final value.
    expect(runs).toBe(2);
    expect(count()).toBe(3);
  });

  test('createSelector only notifies keys whose match status changed', () => {
    const [selected, setSelected] = createSignal<number | null>(null);
    const isSelected = createSelector(selected);
    const runs = new Map<number, number>();
    for (let i = 1; i <= 20; i++) {
      const id = i;
      createEffect(() => {
        isSelected(id);
        runs.set(id, (runs.get(id) || 0) + 1);
      });
    }
    for (let i = 1; i <= 20; i++) expect(runs.get(i)).toBe(1);

    setSelected(4);
    expect(runs.get(4)).toBe(2);
    for (let i = 1; i <= 20; i++) {
      if (i !== 4) expect(runs.get(i)).toBe(1);
    }

    setSelected(9);
    expect(runs.get(4)).toBe(3);
    expect(runs.get(9)).toBe(2);
    for (let i = 1; i <= 20; i++) {
      if (i !== 4 && i !== 9) expect(runs.get(i)).toBe(1);
    }
  });
});

describe('onCleanup', () => {
  test('in a root: runs when the root is disposed, once', () => {
    let cleaned = 0;
    const dispose = createRoot((d) => {
      onCleanup(() => cleaned++);
      return d;
    });
    expect(cleaned).toBe(0);
    dispose();
    dispose();
    expect(cleaned).toBe(1);
  });

  test('in an effect: runs before each rerun, beside a returned function', () => {
    const log: string[] = [];
    const [id, setId] = createSignal('a');
    const dispose = createRoot((d) => {
      createEffect(() => {
        const current = id();
        onCleanup(() => log.push(`close ${current}`));
        return () => log.push(`leave ${current}`);
      });
      return d;
    });
    setId('b');
    expect(log).toEqual(['close a', 'leave a']);
    dispose();
    expect(log).toEqual(['close a', 'leave a', 'close b', 'leave b']);
  });

  test('with nothing to clean up after: warns, except in production', () => {
    const { warn } = console;
    const env = process.env.NODE_ENV;
    const warnings: unknown[] = [];
    console.warn = (message) => warnings.push(message);
    try {
      for (const mode of ['production', 'development']) {
        process.env.NODE_ENV = mode;
        onCleanup(() => {});
        expect(warnings).toHaveLength(mode === 'production' ? 0 : 1);
      }
    } finally {
      console.warn = warn;
      process.env.NODE_ENV = env;
    }
  });
});

describe('createState, for a plain let', () => {
  test('who only compares it with something runs when that gives another answer', () => {
    const [selected, setSelected] = createState<any>(1), log: string[] = [], keys = [1, 2, null, 'x'];
    const set = (value: any) => { log.length = 0; setSelected(value); flush(); return log.sort().join(' '); };
    for (const key of keys) createEffect(() => { log.push(`${key}:${selected(key) === key}`); });
    // Two in one run, a memo, and one that needs each value too.
    createEffect(() => { log.push(`either:${selected(2) === 2 || selected('x') === 'x'}`); });
    const isOne = createMemo(() => selected(1) === 1);
    createEffect(() => { log.push(`memo:${isOne()}`); });
    createEffect(() => { log.push(`all:${selected()}${selected(1) === 1}`); });
    expect(set(2)).toBe('1:false 2:true all:2false either:true memo:false');
    expect(set('x')).toBe('2:false all:xfalse either:true x:true');
    expect(set(7)).toBe('all:7false either:false x:false');
    expect(set(null)).toBe('all:nullfalse null:true');
    // The same number, and one that is not even the same as itself.
    expect([set(NaN), set(0), set(-0)]).toEqual(['all:NaNfalse null:false', 'all:0false', '']);
  });

  test('what it is compared with can be something else in the next run', () => {
    const [selected, setSelected] = createState(1), [key, setKey] = createState(1);
    const log: string[] = [], isSelected = createMemo(() => selected(key()) === key());
    createEffect(() => { log.push(`${key()}:${selected(key()) === key()}`); });
    setKey(2); flush();
    setSelected(3); flush(); // Nothing: 2 is not selected, as before.
    setSelected(2);
    // Code that reads it before the event has ended gets the new answer too.
    expect(isSelected()).toBe(true);
    flush();
    setSelected(1);
    expect(isSelected()).toBe(false);
    flush();
    expect(log).toEqual(['1:true', '2:false', '2:true', '2:false']);
  });

  test('the setter gives the new value, and the page follows when the code is done', async () => {
    const [count, setCount] = createState(1), log: string[] = [];
    const double = createConst(() => count() * 2);
    createEffect(() => { log.push(`${count()} ${double()}`); });
    expect(setCount(5)).toBe(5);
    expect(setCount((old: number) => ++old, 1)).toBe(6);
    expect([count(), double()]).toEqual([6, 12]);
    expect(log).toEqual(['1 2']);
    await Promise.resolve();
    expect(log).toEqual(['1 2', '6 12']);
    // Twice: the first time leaves nothing behind.
    setCount(7);
    setCount(7);
    await Promise.resolve();
    expect(log).toEqual(['1 2', '6 12', '7 14']);
    setCount(7);
    flush();
    expect(log).toHaveLength(3);
  });

  test('many changes ask for one microtask, and a change that nobody follows for none', async () => {
    const [seen, setSeen] = createState(0), [, setOther] = createState(0), log: number[] = [], ask = spyOn(globalThis, 'queueMicrotask');
    createEffect(() => { log.push(seen()); });
    for (let i = 1; i < 9; i++) { setOther(i); setSeen(i); }
    const asked = ask.mock.calls.length;
    ask.mockRestore();
    await Promise.resolve();
    expect([asked, log]).toEqual([1, [0, 8]]);
  });

  test('a const that sets a signal, read after an await', async () => {
    const [n, setN] = createState(1), [last, setLast] = createSignal(0), log: number[] = [];
    const double = createConst(() => { setLast(n()); return n() * 2; });
    createEffect(() => { log.push(last()); });
    setN(3);
    await Promise.resolve();
    expect([double(), log]).toEqual([6, [0]]);
    await Promise.resolve();
    expect(log).toEqual([0, 3]);
  });

  test('a function is a value like any other', () => {
    const one = () => 1, [get, set] = createState<() => number>(() => 0);
    expect(set(one)).toBe(one);
    expect(get()).toBe(one);
  });

  test('an effect follows what it changes only when others change it, and a signal as before', async () => {
    const [total, setTotal] = createState(0), [add, setAdd] = createState(1), [signal, setSignal] = createSignal(0);
    let runs = 0;
    createEffect(() => {
      runs++;
      setTotal(total() + add());
      if (signal() < 3) setSignal(signal() + 1);
    });
    expect([total(), signal(), runs]).toEqual([4, 3, 4]);
    setAdd(2);
    await Promise.resolve();
    expect([total(), runs]).toEqual([6, 5]);
    setTotal(0);
    await Promise.resolve();
    expect([total(), runs]).toEqual([2, 6]);
  });

  test('renderToString has the changes', () => {
    const [text, setText] = createState('old');
    expect(renderToString(() => {
      const p = document.createElement('p');
      createEffect(() => { p.textContent = text(); });
      setText('new');
      return p;
    })).toBe('<p>new</p>');
  });
});
