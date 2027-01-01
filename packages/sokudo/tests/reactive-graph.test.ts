/**
 * How the reactive core schedules, owns and recovers. Covers #29 (nested effects),
 * #30 (a throwing effect) and #31 (duplicate runs, self-writes, eager memos), then
 * checks random graphs against a plain recomputation.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  batch, createEffect, createMemo, createRoot, createSelector, createSignal, onCleanup, untrack,
} from '../src/runtime/core';

let reported: string[] = [];
const original = console.error;
beforeEach(() => {
  reported = [];
  console.error = (...args: any[]) => { reported.push(args.map((a) => a?.message ?? String(a)).join(' ')); };
});
afterEach(() => { console.error = original; });

describe('scheduling', () => {
  test('an effect that reads a signal and a memo of it runs once per write (#31)', () => {
    const [a, setA] = createSignal(1);
    const double = createMemo(() => a() * 2);
    const seen: string[] = [];
    createEffect(() => { seen.push(a() + '/' + double()); });
    setA(2);
    expect(seen).toEqual(['1/2', '2/4']);
  });

  test('a wide diamond runs its effect once and never shows a mixed state', () => {
    const [a, setA] = createSignal(0);
    const memos = Array.from({ length: 10 }, () => createMemo(() => a()));
    const seen: number[][] = [];
    createEffect(() => { seen.push(memos.map((m) => m())); });
    setA(1);
    expect(seen).toEqual([Array(10).fill(0), Array(10).fill(1)]);
  });

  test('a memo whose value did not change does not wake its readers', () => {
    const [n, setN] = createSignal(1);
    const odd = createMemo(() => n() % 2);
    let runs = 0;
    createEffect(() => { odd(); runs++; });
    setN(3);
    expect(runs).toBe(1);
    setN(4);
    expect(runs).toBe(2);
  });

  test('a memo is computed when read, once per change (#31)', () => {
    const [n, setN] = createSignal(1);
    let computed = 0;
    const m = createMemo(() => { computed++; return n() * 2; });
    expect(computed).toBe(0);
    setN(2); setN(3);
    expect(computed).toBe(0);
    expect([m(), m(), m()]).toEqual([6, 6, 6]);
    expect(computed).toBe(1);
  });

  test('inside a batch, a memo already shows the new value', () => {
    const [n, setN] = createSignal(1);
    const m = createMemo(() => n() * 2);
    expect(m()).toBe(2);
    batch(() => { setN(5); expect(m()).toBe(10); });
  });

  test('outside a batch, effects have run when the setter returns', () => {
    const [n, setN] = createSignal(0);
    let seen = -1;
    createEffect(() => { seen = n(); });
    setN(1);
    expect(seen).toBe(1);
  });

  test('a write inside an effect reaches other effects once, after it finishes', () => {
    const [a, setA] = createSignal(0), [b, setB] = createSignal(0);
    const log: string[] = [];
    createEffect(() => { log.push('start'); setB(a() + 1); setB(a() + 2); log.push('end'); });
    createEffect(() => { log.push('b=' + b()); });
    log.length = 0;
    setA(10);
    expect(log).toEqual(['start', 'end', 'b=12']);
  });

  test('an effect that writes what it reads settles', () => {
    const [n, setN] = createSignal(0);
    createEffect(() => { if (n() < 50) setN(n() + 1); });
    expect(n()).toBe(50);
    setN(0);
    expect(n()).toBe(50);
    expect(reported).toEqual([]);
  });

  test('an endless self-write is reported, and the graph still works after it (#31)', () => {
    const [n, setN] = createSignal(0), [stop, setStop] = createSignal(true);
    let other = -1;
    createEffect(() => { if (!stop()) setN(n() + 1); });
    createEffect(() => { other = n(); });
    setStop(false);
    expect(reported).toHaveLength(1);
    expect(reported[0]).toContain('loop');
    setStop(true);
    setN(-5);
    expect(other).toBe(-5);
    expect(reported).toHaveLength(1);
  });

  test('writing a signal before reading it is not a self-write', () => {
    const [n, setN] = createSignal(0), [go, setGo] = createSignal(0);
    let runs = 0;
    createEffect(() => { go(); runs++; setN(untrack(n) + 1); n(); });
    expect(runs).toBe(1);
    setGo(1);
    expect(runs).toBe(2);
    expect(reported).toEqual([]);
  });

  test('dependencies are collected again on every run', () => {
    const [on, setOn] = createSignal(true), [a, setA] = createSignal(1), [b, setB] = createSignal(2);
    let runs = 0;
    createEffect(() => { runs++; on() ? a() : b(); });
    setB(3);
    expect(runs).toBe(1);
    setOn(false);
    setA(9);
    expect(runs).toBe(2);
    setB(5);
    expect(runs).toBe(3);
  });

  test('a signal first read again after others keeps its subscription', () => {
    // The second run reads the old dependencies in a different order.
    const [flip, setFlip] = createSignal(false), [x, setX] = createSignal(0), [y, setY] = createSignal(0);
    let runs = 0;
    createEffect(() => { runs++; if (flip()) { y(); y(); } else { x(); y(); x(); } });
    createEffect(() => { x(); y(); });
    setFlip(true); setFlip(false);
    runs = 0;
    setX(1); setY(1);
    expect(runs).toBe(2);
  });

  test('a long chain of memos updates', () => {
    const [n, setN] = createSignal(0);
    let last: () => number = n;
    for (let i = 0; i < 1000; i++) { const prev = last; last = createMemo(() => prev() + 1); }
    let seen = 0;
    createEffect(() => { seen = last(); });
    setN(1);
    expect(seen).toBe(1001);
  });
});

describe('ownership', () => {
  test('an effect created inside an effect is replaced, not added (#29)', () => {
    const [a, setA] = createSignal(0), [b, setB] = createSignal(0);
    let inner = 0;
    createEffect(() => { a(); createEffect(() => { b(); inner++; }); });
    setA(1); setA(2); setA(3);
    inner = 0;
    setB(1);
    expect(inner).toBe(1);
  });

  test('the outer effect runs first, so a replaced inner effect never sees the new state', () => {
    const [user, setUser] = createSignal<{ name: string } | null>({ name: 'Ada' });
    const names: string[] = [];
    createEffect(() => { if (user()) createEffect(() => { names.push(user()!.name); }); });
    setUser(null);
    setUser({ name: 'Bo' });
    expect(names).toEqual(['Ada', 'Bo']);
    expect(reported).toEqual([]);
  });

  test('disposing a root stops nested effects and memos', () => {
    const [n, setN] = createSignal(0);
    let runs = 0, computed = 0;
    const dispose = createRoot((d) => {
      const m = createMemo(() => { computed++; return n(); });
      createEffect(() => { m(); createEffect(() => { n(); runs++; }); });
      return d;
    });
    dispose();
    runs = computed = 0;
    setN(1);
    expect([runs, computed]).toEqual([0, 0]);
  });

  test('a root created inside an effect outlives its rerun', () => {
    const [a, setA] = createSignal(0), [b, setB] = createSignal(0);
    let runs = 0;
    let dispose: (() => void) | undefined;
    createEffect(() => {
      a();
      if (!dispose) createRoot((d) => { dispose = d; createEffect(() => { b(); runs++; }); });
    });
    setA(1);
    runs = 0;
    setB(1);
    expect(runs).toBe(1);
    dispose!();
    setB(2);
    expect(runs).toBe(1);
  });

  test('what a root creates after it was disposed from inside stops too', () => {
    const [n, setN] = createSignal(1);
    const seen: number[] = [];
    let cleaned = 0;
    createRoot((dispose) => {
      dispose();
      createEffect(() => { seen.push(n()); });
      onCleanup(() => { cleaned++; });
    });
    setN(2);
    expect({ seen, cleaned }).toEqual({ seen: [1], cleaned: 1 });
  });

  test('reads inside a root do not subscribe the effect around it', () => {
    const [a, setA] = createSignal(0);
    let runs = 0;
    createEffect(() => { runs++; createRoot(() => a()); });
    setA(1);
    expect(runs).toBe(1);
  });

  test('an effect queued in the same update as its disposal does not run', () => {
    const [n, setN] = createSignal(0);
    let runs = 0;
    let dispose!: () => void;
    createEffect(() => { if (n() === 1) dispose(); });
    createRoot((d) => { dispose = d; createEffect(() => { n(); runs++; }); });
    setN(1);
    expect(runs).toBe(1);
  });

  test('an effect that disposes itself keeps nothing, even what it creates afterwards', () => {
    const [n, setN] = createSignal(0), [late, setLate] = createSignal(0);
    const calls: string[] = [];
    let runs = 0, inner = 0;
    createRoot((dispose) => {
      createEffect(() => {
        runs++;
        if (n() === 1) {
          dispose();
          late();
          onCleanup(() => calls.push('late'));
          createEffect(() => { late(); inner++; });
        }
      });
    });
    setN(1);
    expect(calls).toEqual(['late']);
    runs = inner = 0;
    setLate(1); setN(2);
    expect([runs, inner]).toEqual([0, 0]);
  });

  test('reads and writes inside a cleanup do not subscribe or reenter', () => {
    const [n, setN] = createSignal(0), [other, setOther] = createSignal(0), [log, setLog] = createSignal(0);
    let runs = 0;
    createEffect(() => { n(); runs++; onCleanup(() => { other(); setLog(untrack(log) + 1); }); });
    setN(1);
    expect([runs, log()]).toEqual([2, 1]);
    setOther(1);
    expect(runs).toBe(2);
  });
});

describe('errors', () => {
  test('one throwing effect does not stop the others or reach the setter (#30)', () => {
    const [n, setN] = createSignal(0);
    let second = -1;
    createEffect(() => { if (n() === 1) throw new Error('boom'); });
    createEffect(() => { second = n(); });
    setN(1);
    expect(second).toBe(1);
    expect(reported).toHaveLength(1);
    expect(reported[0]).toContain('boom');
    batch(() => { setN(0); setN(1); });
    expect(second).toBe(1);
    setN(2);
    expect(second).toBe(2);
  });

  test('an effect that threw runs again on the next change', () => {
    const [n, setN] = createSignal(0);
    let seen = -1;
    createEffect(() => { if (n() === 1) throw new Error('boom'); seen = n(); });
    setN(1);
    setN(2);
    expect(seen).toBe(2);
  });

  test('an outer effect that throws does not freeze a root created inside it', () => {
    const [n, setN] = createSignal(0);
    let seen = -1, created = false;
    createEffect(() => {
      // Created before the outer effect reads `n`, so it is queued first.
      if (!created) { created = true; createRoot(() => createEffect(() => { seen = n(); })); }
      if (n() === 1) throw new Error('outer');
    });
    setN(1);
    expect([seen, reported.length]).toEqual([1, 1]);
    setN(2);
    expect(seen).toBe(2);
  });

  test('an error on the first run reaches the code that created the effect', () => {
    const [n, setN] = createSignal(0);
    let runs = 0;
    expect(() => createEffect(() => { n(); runs++; throw new Error('first'); })).toThrow('first');
    setN(1);
    expect(runs).toBe(1);
  });

  test('a throwing memo throws where it is read and recovers', () => {
    const [n, setN] = createSignal(0);
    const m = createMemo(() => { if (n() === 1) throw new Error('bad'); return n() * 10; });
    let seen: any;
    createEffect(() => { try { seen = m(); } catch (e: any) { seen = e.message; } });
    setN(1);
    expect(seen).toBe('bad');
    expect(() => m()).toThrow('bad');
    setN(2);
    expect([seen, m()]).toEqual([20, 20]);
    expect(reported).toEqual([]);
  });

  test('a failed memo still throws after an update that did not change its sources', () => {
    const [n, setN] = createSignal(1);
    const odd = createMemo(() => n() % 2);
    const m = createMemo(() => { if (odd()) throw new Error('odd'); return 'even'; });
    const seen: any[] = [];
    createEffect(() => { try { seen.push(m()); } catch (e: any) { seen.push(e.message); } });
    setN(3); // `odd` is recomputed and stays 1.
    // Not toThrow(): Bun also accepts a function that returns an Error.
    let result: any;
    try { result = ['returned', m()]; } catch (e: any) { result = ['threw', e.message]; }
    expect(result).toEqual(['threw', 'odd']);
    setN(4);
    expect(seen.at(-1)).toBe('even');
    expect(new Set(seen)).toEqual(new Set(['odd', 'even']));
  });

  test('a memo that changes its own source and throws still throws for its reader', () => {
    const [n, setN] = createSignal(0);
    const m = createMemo(() => { setN(n() + 1); throw new Error('bad'); });
    expect(() => m()).toThrow('bad');
  });

  test('a throwing cleanup does not stop the other cleanups', () => {
    const calls: string[] = [];
    createRoot((dispose) => {
      onCleanup(() => calls.push('root'));
      createEffect(() => () => { throw new Error('bad cleanup'); });
      createEffect(() => () => { calls.push('effect'); });
      dispose();
    });
    expect(calls).toEqual(['effect', 'root']);
    expect(reported).toHaveLength(1);
  });
});

describe('createSelector', () => {
  test('an effect that reads the source and the selector runs once per change', () => {
    const [id, setId] = createSignal(1);
    const seen: string[] = [];
    const isSelected = createSelector(id);
    createEffect(() => { seen.push(id() + ':' + isSelected(2)); });
    setId(2);
    expect(seen).toEqual(['1:false', '2:true']);
  });

  test('it is current inside a batch', () => {
    const [id, setId] = createSignal(1);
    const isSelected = createSelector(() => id());
    batch(() => { setId(2); expect([isSelected(1), isSelected(2)]).toEqual([false, true]); });
  });

  test('an effect sees the source and a memo of the selector change together', () => {
    const [id, setId] = createSignal(1);
    const seen: string[] = [];
    let label: () => string;
    // Subscribes to the source before the selector does.
    createRoot(() => {
      createEffect(() => { seen.push(id() + ':' + (label ? label() : '-')); });
      const isSelected = createSelector(id);
      label = createMemo(() => (isSelected(2) ? 'yes' : 'no'));
    });
    setId(3);
    setId(2);
    setId(1);
    expect(seen).toEqual(['1:-', '3:no', '2:yes', '1:no']);
  });

  test('a key nobody reads any more is dropped and can come back', () => {
    const [id, setId] = createSignal(1), [key, setKey] = createSignal(1);
    const isSelected = createSelector(id);
    let seen: boolean | undefined;
    createEffect(() => { seen = isSelected(key()); });
    setKey(2); setKey(1);
    setId(2);
    expect(seen).toBe(false);
    setKey(2);
    expect(seen).toBe(true);
  });

  test('a key nobody reads any more takes no work', () => {
    const [id, setId] = createSignal(1), [key, setKey] = createSignal(1);
    let asked: number[] = [];
    const isSelected = createSelector(id, (key: number, value) => { asked.push(key); return key === value; });
    createEffect(() => { isSelected(key()); });
    setKey(2);
    asked = [];
    setId(3);
    expect([...new Set(asked)]).toEqual([2]);
  });

  test('a reader that asks again, also after another one, is there once', () => {
    const [id, setId] = createSignal(1);
    let asked: number[] = [];
    const isSelected = createSelector(id, (key: number, value) => { asked.push(key); return key === value; });
    createEffect(() => {
      for (let i = 0; i < 3; i++) isSelected(1);
      createEffect(() => { isSelected(2); });
      for (let i = 0; i < 3; i++) isSelected(1);
    });
    asked = [];
    setId(3);
    // With the value before and the one now, and then six times by the effect itself.
    expect(asked.filter((key) => key === 1)).toHaveLength(2 + 6);
  });

  test('custom equality wakes only the keys whose match changed', () => {
    const [range, setRange] = createSignal({ from: 1, to: 2 });
    const inRange = createSelector(range, (key: number, r) => key >= r.from && key <= r.to);
    const runs = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) createEffect(() => { inRange(i); runs[i]++; });
    setRange({ from: 2, to: 3 });
    expect(runs).toEqual([1, 2, 1, 2]);
  });
});

test('random graphs: effects always end with the right value, at most one run per write', () => {
  let seed = 7;
  const random = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let round = 0; round < 400; round++) {
    const signals = Array.from({ length: 5 }, () => createSignal(1));
    const nodes: (() => number)[] = signals.map((s) => s[0]);
    const plain: (() => number)[] = signals.map((s) => () => untrack(s[0]));
    for (let i = 0; i < 20; i++) {
      const [a, b, c] = [random(nodes.length), random(nodes.length), random(nodes.length)];
      const [na, nb, nc, pa, pb, pc] = [nodes[a], nodes[b], nodes[c], plain[a], plain[b], plain[c]];
      nodes.push(createMemo(() => (na() % 2 ? nb() + 1 : (nc() * 2) % 1001)));
      plain.push(() => (pa() % 2 ? pb() + 1 : (pc() * 2) % 1001));
    }
    const watched = [nodes.length - 1, nodes.length - 2, random(nodes.length)];
    const last: number[] = [], runs = [0, 0, 0], nested: number[] = [];
    watched.forEach((w, i) => createEffect(() => {
      last[i] = nodes[w]();
      runs[i]++;
      if (i === 0) createEffect(() => { nested[0] = nodes[watched[1]](); });
    }));
    for (let k = 0; k < 10; k++) {
      runs.fill(0);
      const i = random(5), v = random(100);
      if (random(2)) batch(() => { signals[i][1](v); signals[(i + 1) % 5][1](k); });
      else signals[i][1](v);
      expect(last).toEqual(watched.map((w) => plain[w]()));
      expect(nested[0]).toBe(plain[watched[1]]());
      expect(Math.max(...runs)).toBeLessThanOrEqual(1);
    }
  }
  expect(reported).toEqual([]);
});

describe('code that fails halfway', () => {
  const later = () => new Promise((resolve) => setTimeout(resolve, 0));
  /** The core as a page loads it, with the listeners that it adds to the window. */
  const load = async (name: string) => {
    const core: typeof import('../src/runtime/core') = await import(`../src/runtime/core.ts?${name}`);
    const listeners: [type: string, fn: () => void][] = [], { addEventListener } = globalThis;
    globalThis.addEventListener = ((type: string, fn: () => void) => { listeners.push([type, fn]); }) as typeof addEventListener;
    return { ...core, listeners, stop: () => { globalThis.addEventListener = addEventListener; } };
  };

  test('what reads an object looks again after an error, also when the code that changes it came later', async () => {
    for (const isLate of [false, true]) {
      const { createEffect, within, followErrors, listeners, stop } = await load(`errors-${isLate}`), list = [1], seen: number[] = [];
      try {
        if (!isLate) followErrors();
        createEffect(() => { seen.push(within(list).length); });
        if (isLate) followErrors();
        expect(listeners.map(([type]) => type)).toEqual(['error', 'unhandledrejection']);
        for (const [, fail] of listeners) {
          list.push(2);
          fail();
          await later();
        }
        followErrors(); // Another file.
        createEffect(() => { within(list); });
        // Always the same function, so the page has it once for each type.
        expect(new Set(listeners.map(([, fail]) => fail)).size).toBe(1);
        expect(seen).toEqual([1, 2, 3]);
      } finally {
        stop();
      }
    }
  });

  test('a function of another file that fails after a change, when somebody catches that', async () => {
    const { createEffect, within, calling, stop } = await load('calling'), list = [1], seen: number[] = [];
    const add = calling(function (this: any, by: number) { list.push(this.n + by); throw new Error('on purpose'); });
    createEffect(() => { seen.push(within(list).length); });
    expect(() => add.call({ n: 1 }, 2)).toThrow('on purpose');
    await later();
    expect([list, seen]).toEqual([[1, 3], [1, 2]]);
    expect(calling('not a function')()).toBe('not a function');
    stop();
  });

  test('a page without such code does not listen, and neither does the server', async () => {
    const page = await load('none');
    try {
      page.createEffect(() => { page.within([1]); });
      expect(page.listeners).toEqual([]);
      (globalThis as any).__SOKUDO_SSR__ = true;
      page.followErrors();
      page.createEffect(() => { page.within([1]); });
      expect(page.listeners).toEqual([]);
    } finally {
      delete (globalThis as any).__SOKUDO_SSR__;
      page.stop();
    }
  });
});
