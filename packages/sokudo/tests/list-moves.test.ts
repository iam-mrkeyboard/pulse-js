/** Every change between small lists. Order, kept rows, cleanups, and never more moves than needed. */
import { describe, expect, test } from 'bun:test';
import { createRoot, createSignal, onCleanup, type Row } from '../src/runtime/core';
import { List } from '../src/runtime/primitives/list';

/** Every sequence of up to `length` of these letters. */
function sequences(letters: string, length: number, repeat: boolean): string[] {
  const all = [''];
  for (const text of all) {
    if (text.length < length) for (const letter of letters) if (repeat || !text.includes(letter)) all.push(text + letter);
  }
  return all;
}

/** The most rows that can stay where they are: the longest common subsequence. */
function staying(from: string, to: string): number {
  let row = new Array(to.length + 1).fill(0);
  for (const letter of from) row = row.reduce((next, _, i) => [...next, i && Math.max(next[i - 1], row[i], to[i - 1] === letter ? row[i - 1] + 1 : 0)], [] as number[]);
  return row[to.length];
}

const count = (text: string, letter: string) => text.split(letter).length - 1;
const kept = (from: string, to: string) => [...new Set(from)].reduce((sum, letter) => sum + Math.min(count(from, letter), count(to, letter)), 0);

/** A list of letters. `ranges` makes each row two nodes between comments. */
function list(from: string, keyed: boolean, ranges: boolean) {
  const host = document.createElement('div');
  host.innerHTML = '<!--[--><!--]-->';
  const [items, setItems] = createSignal([...from]);
  let moves = 0, live = 0;
  const stop = createRoot((dispose) => {
    List({
      start: host.firstChild!,
      end: host.lastChild!,
      each: items,
      key: keyed ? (item) => item : undefined,
      children: (item, _index, _server, row?: Row) => {
        live++;
        onCleanup(() => live--);
        const element = document.createElement('i');
        row!.fn = (now) => { element.textContent = now; };
        if (!ranges) return element;
        const part = document.createDocumentFragment();
        const start = document.createComment('[');
        part.append(start, element, 'x', (row!.end = document.createComment(']')));
        return start;
      },
    });
    return dispose;
  });
  const insert = host.insertBefore.bind(host);
  host.insertBefore = ((node: any, ref: any) => {
    if (node.parentNode === host && (!ranges || node.data === '[')) moves++;
    return insert(node, ref);
  }) as any;
  return {
    set: setItems,
    text: () => [...host.children].map((el) => el.textContent).join(''),
    nodes: () => [...host.childNodes].map((node: any) => node.data ?? 'i').join(''),
    elements: () => [...host.children],
    get moves() { return moves; },
    get live() { return live; },
    stop,
  };
}

/** Quicker than expect() for a hundred thousand comparisons, and it says which change failed. */
const same = (change: string, what: string, got: unknown, wanted: unknown) => {
  if (got !== wanted) throw new Error(`${change}, ${what}: got ${got}, wanted ${wanted}`);
};

describe('every change between small lists', () => {
  for (const ranges of [false, true]) test(`unique keys, rows of ${ranges ? 'several nodes' : 'one element'}`, () => {
    for (let n = 0; n <= 5; n++) {
      const from = 'abcde'.slice(0, n);
      for (const to of sequences(n < 5 ? from + 'xy' : from, n < 5 ? 5 : 5, false)) {
        const rows = list(from, true, ranges), before = rows.elements(), change = `${from} → ${to}`;
        rows.set([...to]);
        same(change, 'order', rows.text(), to);
        if (ranges) same(change, 'nodes', rows.nodes(), `[${'[ix]'.repeat(to.length)}]`);
        rows.elements().forEach((el, i) => { if (from.includes(to[i])) same(change, `row ${to[i]} kept`, before.indexOf(el), from.indexOf(to[i])); });
        same(change, 'rows alive', rows.live, to.length);
        // Only the needed moves. When rows trade places and those between them are new or gone, one more is fine.
        const needed = kept(from, to) - staying(from, to), changed = from.length + to.length > 2 * kept(from, to);
        if (!(changed && needed && rows.moves === needed + 1)) same(change, 'moves', rows.moves, needed);
        // And back again, so that the rows it kept are in order too.
        rows.set([...from]);
        same(change + ' and back', 'order', rows.text(), from);
        rows.stop();
        same(change, 'rows after disposal', rows.live, 0);
      }
    }
  });

  for (const keyed of [true, false]) test(`repeated values, ${keyed ? 'with' : 'without'} a key`, () => {
    const warn = console.warn;
    if (keyed) console.warn = () => {}; // Duplicate keys: a warning, and still the right page.
    try {
      const all = sequences('abc', 4, true).filter((text) => keyed ? text.length < 4 : true);
      for (const from of all) for (const to of all) {
        if (from.length + to.length > 7) continue;
        const rows = list(from, keyed, false), before = rows.elements(), change = `${from} → ${to}`;
        rows.set([...to]);
        same(change, 'order', rows.text(), to);
        same(change, 'rows alive', rows.live, to.length);
        const stayed = rows.elements().filter((el) => before.includes(el)).length;
        if (keyed) same(change, 'rows kept', stayed, kept(from, to));
        else if (stayed < kept(from, to)) same(change, 'rows kept', stayed, `at least ${kept(from, to)}`);
        rows.set([...from]);
        same(change + ' and back', 'order', rows.text(), from);
        rows.stop();
        same(change, 'rows after disposal', rows.live, 0);
      }
    } finally {
      console.warn = warn;
    }
  });
});

test('a swap, a reversal and a moved row take the fewest moves in a long list', () => {
  const ids = Array.from({ length: 200 }, (_, i) => String.fromCharCode(1000 + i)), text = ids.join('');
  const swapped = ids.slice();
  [swapped[1], swapped[198]] = [swapped[198], swapped[1]];
  for (const [to, moves] of [[swapped, 2], [ids.slice().reverse(), 199], [[...ids.slice(1), ids[0]], 1], [[ids[199], ...ids.slice(0, 199)], 1]] as const) {
    const rows = list(text, true, false);
    rows.set([...to]);
    expect(rows.text()).toBe(to.join(''));
    expect(rows.moves).toBe(moves);
  }
});
