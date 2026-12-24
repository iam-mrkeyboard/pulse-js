/** bind:value on a <select> gives the option's own value, a number when it is one (#167). */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { buildFixture, $, type Fixture } from './helpers/fixture';

let fx: Fixture;
beforeAll(async () => {
  fx = await buildFixture({
    'src/components/Choice.pulse': '<option value={props.of}>{props.of}</option>',
    'src/pages/index.pulse': `<script>
  import Choice from '../components/Choice.pulse';
  const [size, setSize] = createSignal(2);
  const [sizes, setSizes] = createSignal([1, 2, 3]);
  const [plain, setPlain] = createSignal('1');
  const [mixed, setMixed] = createSignal('');
  const [word, setWord] = createSignal('a');
  const show = (value) => typeof value + ' ' + value;
</script>
<main>
  <select id="list" bind:value={size}><List each={sizes} as="s"><option value={s}>{s}</option></List></select><i id="size">{show(size())}</i>
  <select id="text" bind:value={plain}><option value="1">1</option><option value="2">2</option></select><i id="plain">{show(plain())}</i>
  <select id="mixed" bind:value={mixed}><option value="">none</option><option value={0}>0</option><option value={1.5}>1.5</option><Choice of={7} /><option>8</option></select><i id="any">{show(mixed())}</i>
  <select id="words" bind:value={word}><List each={['a', 'b']} as="w"><option value={w}>{w}</option></List></select><i id="word">{show(word())}</i>
  <button id="more" onClick={() => setSizes([10, 20, 30])}>more</button>
  <button id="set" onClick={() => setSize(20)}>set</button>
</main>`,
  });
});
afterAll(() => fx?.cleanup());

const text = (selector: string) => $(selector)!.textContent;
const pick = (selector: string, index: number) => {
  const el = $(selector) as HTMLSelectElement;
  el.selectedIndex = index;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};

test('an option with a number gives that number, and the others give text', async () => {
  expect(await fx.hydrate()).toEqual({ errors: [], replaceWith: 0 });
  expect([text('#size'), ($('#list') as any).value]).toEqual(['number 2', '2']);
  pick('#list', 2);
  expect(text('#size')).toBe('number 3');
  pick('#text', 1);
  expect(text('#plain')).toBe('string 2');
  pick('#words', 1);
  expect(text('#word')).toBe('string b');
  const any = [1, 2, 3, 4, 0].map((index) => { pick('#mixed', index); return text('#any'); });
  expect(any).toEqual(['number 0', 'number 1.5', 'number 7', 'string 8', 'string ']);
});

test('also when the options change, and from the signal to the field', async () => {
  $('#more')!.click();
  await Bun.sleep(5);
  $('#set')!.click();
  expect([text('#size'), ($('#list') as any).value]).toEqual(['number 20', '20']);
  pick('#list', 2);
  expect(text('#size')).toBe('number 30');
  pick('#list', 0);
  expect(text('#size')).toBe('number 10');
});

test('a choice made before the script ran', async () => {
  for (const [id, index, shown, expected] of [['#list', 2, '#size', 'number 3'], ['#mixed', 2, '#any', 'number 1.5']] as const) {
    // hydrate() puts the server's page in the document, then runs the script: change the field in between.
    const body = Object.getOwnPropertyDescriptor((window as any).Element.prototype, 'innerHTML')!;
    Object.defineProperty(document.body, 'innerHTML', { configurable: true, get() { return body.get!.call(this); }, set(html) { body.set!.call(this, html); ($(id) as HTMLSelectElement).selectedIndex = index; } });
    try {
      const page = await buildFixture({ 'src/components/Choice.pulse': '<option value={props.of}>{props.of}</option>', 'src/pages/index.pulse': await Bun.file(`${fx.root}/src/pages/index.pulse`).text() });
      try { expect((await page.hydrate()).errors).toEqual([]); } finally { page.cleanup(); }
    } finally { delete (document.body as any).innerHTML; }
    expect([id, text(shown)]).toEqual([id, expected]);
  }
});
