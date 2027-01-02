/** Something in a row can take the whole List away while the List still adds rows. Nothing of it may go on (#204). */
import { afterEach, expect, spyOn, test } from 'bun:test';
import { createEffect, createRoot, createSignal, List, onCleanup, Show } from '../src/runtime/index';
import '../src/server/ssr';

const errors = spyOn(console, 'error').mockImplementation(() => {});
afterEach(() => { expect(errors.mock.calls).toEqual([]); document.body.replaceChildren(); });

/** A List in the page whose row `at` runs `away` while it is made. `seen` are the rows whose effects ran for a change after that. */
function build(compiled: boolean, first: number[], then: number[], at: number, key?: (item: number) => number) {
  const [n, setN] = createSignal(0), [items, setItems] = createSignal(first), seen: number[] = [], ended: number[] = [];
  createRoot((dispose) => {
    const holder = document.body.appendChild(document.createElement('ul')), marks = ['[', ']'].map((mark) => holder.appendChild(document.createComment(mark)));
    const made = List({
      ...(compiled && { start: marks[0], end: marks[1] }), each: items, key,
      children: (item) => {
        createEffect(() => { if (n()) seen.push(item); });
        if (item === at) {
          dispose();
          holder.replaceChildren();
        }
        createEffect(() => { if (n()) seen.push(item); });
        onCleanup(() => ended.push(item));
        return document.createElement('li');
      },
    });
    if (!compiled) holder.append(made);
  });
  setItems(then);
  setN(1);
  return { seen, ended: ended.sort((a, b) => a - b) };
}

for (const compiled of [true, false]) {
  const how = compiled ? 'compiled' : 'by hand';
  test(`${how}: the first rows`, () => expect(build(compiled, [], [1, 2, 3], 2)).toEqual({ seen: [], ended: [1, 2, 3] }));
  test(`${how}: one more at the end`, () => expect(build(compiled, [1, 2], [1, 2, 3], 3)).toEqual({ seen: [], ended: [1, 2, 3] }));
  test(`${how}: in the middle, while others move`, () => expect(build(compiled, [1, 2, 3, 4, 5], [5, 2, 9, 4, 1, 3], 9, (item) => item)).toEqual({ seen: [], ended: [1, 2, 3, 4, 5, 9] }));
  test(`${how}: all others`, () => expect(build(compiled, [1, 2], [7, 8, 9], 8, (item) => item)).toEqual({ seen: [], ended: [1, 2, 7, 8, 9] }));
}

test('a row that hides the <Show> around its List', () => {
  const [open, setOpen] = createSignal(true), [items, setItems] = createSignal<number[]>([]), [n, setN] = createSignal(0);
  let runs = 0;
  document.body.append(Show({
    fresh: true, when: open,
    children: () => List({ each: items, children: (item) => {
      if (item === 2) setOpen(false);
      createEffect(() => { n(); runs++; });
      return document.createElement('li');
    } }),
  }));
  setItems([1, 2, 3]);
  const before = runs;
  setN(1);
  expect(runs - before).toBe(0);
  expect(document.querySelectorAll('li').length).toBe(0);
});
