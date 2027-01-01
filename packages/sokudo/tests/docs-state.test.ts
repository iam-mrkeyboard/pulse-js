/** The examples on the page about state (apps/docs/src/pages/docs/reactivity.soku) do what the text next to them says. */
import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import path from 'node:path';
import { $, buildFixture, tick, until, type Fixture } from './helpers/fixture';

const PAGE = path.join(import.meta.dir, '../../../apps/docs/src/pages/docs/reactivity.soku');
const plain = (code: string) => code.replace(/&(lt|gt|amp);/g, (_, name) => ({ lt: '<', gt: '>', amp: '&' })[name as 'lt']!);
/** In the order of the page. The cart is two files. */
const NAMES = ['counter', 'total', 'copy', 'todos', 'search', 'rename', 'title', 'stopwatch', 'state/cart', 'cart'];

let fx: Fixture;
beforeAll(async () => {
  const samples = [...(await Bun.file(PAGE).text()).matchAll(/<pre><code is:raw>([^]*?)<\/code><\/pre>/g)].map((m) => plain(m[1]!));
  expect(samples.length).toBe(NAMES.length);
  fx = await buildFixture(Object.fromEntries(samples.map((code, i) => [NAMES[i]!.includes('/') ? `src/${NAMES[i]}.soku` : `src/pages/${NAMES[i]}.soku`, code])));
}, 30_000);
afterAll(() => fx?.cleanup());

const open = async (page: string) => { expect((await fx.hydrate(page)).errors).toEqual([]); return [...document.querySelectorAll('button')]; };
const type = (field: HTMLInputElement, value: string) => { field.value = value; field.dispatchEvent(new Event('input', { bubbles: true })); return tick(); };
const shown = () => $('#app')!.textContent!.replace(/\s+/g, ' ').trim();

test('a let is state, and a const follows it', async () => {
  const [button] = await open('counter');
  button!.click(); button!.click();
  expect(button!.textContent).toBe('Clicked 2 times');
  await open('total');
  await type($('input') as HTMLInputElement, '5');
  expect(shown()).toBe('Total: 500');
});

test('a copy in a let stays', async () => {
  await open('copy');
  await type($('input') as HTMLInputElement, 'Ben');
  expect(shown()).toBe('Hello, Ben! You were Ana.');
});

test('a change inside an object or a list shows', async () => {
  const [add] = await open('todos');
  expect($('p')!.textContent).toBe('1 left');
  (document.querySelectorAll('input')[1] as HTMLInputElement).click();
  expect($('p')!.textContent).toBe('0 left');
  add!.click();
  expect([$('p')!.textContent, document.querySelectorAll('label')[2]!.textContent!.trim()]).toEqual(['1 left', 'Rest']);
});

test('when runs after a change, and a slow old answer does not replace a new one', async () => {
  const asked: string[] = [];
  const mock = spyOn(globalThis, 'fetch').mockImplementation(((url: string, { signal }: RequestInit) => {
    asked.push(url);
    return new Promise((resolve, reject) => {
      signal!.addEventListener('abort', () => reject(signal!.reason));
      setTimeout(() => resolve(Response.json([{ id: 1, title: url }])), url.endsWith('=a') ? 60 : 5);
    });
  }) as any);
  try {
    await open('search');
    expect(asked).toEqual([]);
    const field = $('input') as HTMLInputElement;
    await type(field, 'a');
    await type(field, 'a b');
    await until(shown, '/api/homes?q=a%20b');
    await Bun.sleep(80);
    expect([asked, shown()]).toEqual([['/api/homes?q=a', '/api/homes?q=a%20b'], '/api/homes?q=a%20b']);
  } finally {
    mock.mockRestore();
  }
});

test('when can use what the change put on the page', async () => {
  const [button] = await open('rename');
  button!.click();
  await tick();
  expect(document.activeElement!.id).toBe('name');
});

test('an effect runs now and after a change, and cleans up before the next time', async () => {
  const [read] = await open('title');
  expect(document.title).toBe('2 new messages');
  read!.click();
  expect(document.title).toBe('0 new messages');
  const starts = spyOn(globalThis, 'setInterval'), stops = spyOn(globalThis, 'clearInterval');
  try {
    const [watch] = await open('stopwatch');
    expect([starts.mock.calls.length, stops.mock.calls.length]).toEqual([1, 0]);
    (starts.mock.calls[0]![0] as () => void)();
    await tick();
    expect(watch!.textContent).toBe('1 s');
    watch!.click();
    expect([starts.mock.calls.length, stops.mock.calls.length]).toEqual([1, 1]);
  } finally {
    starts.mockRestore(); stops.mockRestore();
  }
});

test('shared state', async () => {
  const [tea, empty] = await open('cart');
  tea!.click(); tea!.click();
  expect($('p')!.textContent).toBe('2 in the cart: $6');
  empty!.click();
  expect($('p')!.textContent).toBe('0 in the cart: $0');
});
