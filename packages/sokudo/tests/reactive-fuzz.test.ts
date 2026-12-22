/**
 * Random programs of signals, memos, selectors, nested effects and roots, some of which
 * throw, checked after every write against the same expressions computed directly.
 * A failure prints the seed that reproduces it.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import {
  batch, createEffect, createMemo, createRoot, createSelector, createSignal, onCleanup, untrack,
} from '../src/runtime/core';

const original = console.error;
beforeAll(() => { console.error = () => {}; });
afterAll(() => { console.error = original; });

/** A reactive read and the same value computed from the plain array. */
type Expr = { read: () => number; plain: () => number };
type Live = { alive: boolean; seen: number; want: () => number };

function runProgram(seed: number) {
  let state = seed;
  const random = (n: number) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return (state >> 8) % n;
  };
  const oneIn = (n: number) => random(n) === 0;

  const values = [0, 1, 2, 3, 4, 5];
  const signals = values.map((v) => createSignal(v));
  const isFirst = createSelector(signals[0][0]);
  const live = new Set<Live>();
  const roots: (() => void)[] = [];
  let budget = 60;
  const problems: string[] = [];

  /** `memos` holds only memos that outlive the reader: a disposed memo keeps its last value. */
  const expression = (depth: number, memos: Expr[]): Expr => {
    const kind = random(depth > 0 ? 7 : 3), i = random(6);
    if (kind < 2) return { read: () => signals[i][0](), plain: () => values[i] };
    if (kind === 2) {
      const key = random(8);
      return { read: () => +isFirst(key), plain: () => +(values[0] === key) };
    }
    if (kind === 5 && memos.length) return memos[random(memos.length)];
    const a = expression(depth - 1, memos), b = expression(depth - 1, memos), c = expression(depth - 1, memos);
    if (kind === 3) return { read: () => a.read() + b.read(), plain: () => a.plain() + b.plain() };
    if (kind === 4) return { read: () => (a.read() % 2 ? b.read() : c.read()), plain: () => (a.plain() % 2 ? b.plain() : c.plain()) };
    return { read: () => { a.read(); b.read(); return a.read(); }, plain: a.plain };
  };

  const addMemo = (memos: Expr[]) => {
    const inner = expression(2, memos), throws = oneIn(12);
    const memo = createMemo(() => {
      const v = inner.read();
      if (throws && v === 3) throw new Error('memo');
      return v % 5;
    });
    memos.push({
      read: () => { try { return memo(); } catch { return -1; } },
      plain: () => { const v = inner.plain(); return throws && v === 3 ? -1 : v % 5; },
    });
  };

  const addEffect = (depth: number, parentAlive: () => boolean, outer: Expr[]) => {
    if (budget-- <= 0) return;
    const { read, plain } = expression(3, outer);
    const children = depth > 0 ? random(3) : 0, throws = oneIn(15), hasMemo = oneIn(4), hasRoot = oneIn(6);
    let current: Live | null = null, first = true;
    createEffect(() => {
      if (current?.alive) problems.push('reran without its cleanup');
      if (!parentAlive()) problems.push('ran after its parent was disposed');
      const me: Live = (current = { alive: true, seen: NaN, want: plain });
      live.add(me);
      onCleanup(() => {
        if (!me.alive) problems.push('cleaned up twice');
        me.alive = false;
        live.delete(me);
      });
      me.seen = read();
      const memos = outer.slice();
      if (hasMemo) addMemo(memos);
      for (let i = 0; i < children; i++) addEffect(depth - 1, () => me.alive, memos);
      if (hasRoot && first) untrack(() => addRoot(depth - 1));
      first = false;
      if (throws && me.seen === 2) throw new Error('effect');
    });
  };

  const shared: Expr[] = [];
  const addRoot = (depth: number) => {
    if (budget <= 0) return;
    let alive = true;
    const memos = shared.slice();
    createRoot((dispose) => {
      roots.push(dispose);
      onCleanup(() => { alive = false; });
      for (let i = random(3); i >= 0; i--) {
        if (oneIn(3)) addMemo(memos);
        try { addEffect(depth, () => alive, memos); } catch { /* threw on its first run */ }
      }
    });
  };

  const write = () => {
    const i = random(6), v = random(8);
    values[i] = v;
    signals[i][1](v);
  };
  const check = (step: string) => {
    for (const { seen, want } of live) if (seen !== want()) problems.push(`an effect saw ${seen}, expected ${want()}`);
    if (problems.length) throw new Error(`seed ${seed}, ${step}: ${problems[0]}`);
  };

  for (let i = 0; i < 4; i++) addMemo(shared);
  for (let i = 0; i < 3; i++) addRoot(3);
  check('start');
  for (let step = 0; step < 25; step++) {
    budget = Math.max(budget, 15);
    const action = random(10);
    if (action < 6) write();
    else if (action < 8) batch(() => { for (let i = 0; i < 3; i++) write(); });
    else if (action === 8 && roots.length) roots.splice(random(roots.length), 1)[0]();
    else addRoot(2);
    check(`step ${step}`);
  }
  for (const dispose of roots) dispose();
  if (live.size) throw new Error(`seed ${seed}: ${live.size} effects alive after every root was disposed`);
}

test('random programs stay consistent', () => {
  for (let seed = 1; seed <= 300; seed++) runProgram(seed);
  expect(true).toBe(true);
});
