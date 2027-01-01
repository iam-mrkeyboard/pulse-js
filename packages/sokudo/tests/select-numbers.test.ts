/** bind:value on a <select> gives the option's own value, a number when it is one (#167). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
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
    const page = await buildFixture({ 'src/components/Choice.pulse': '<option value={props.of}>{props.of}</option>', 'src/pages/index.pulse': await Bun.file(`${fx.root}/src/pages/index.pulse`).text() });
    try {
      expect((await page.hydrate('index', () => { ($(id) as HTMLSelectElement).selectedIndex = index; })).errors).toEqual([]);
    } finally { page.cleanup(); }
    expect([id, text(shown)]).toEqual([id, expected]);
  }
});

describe('a select does not change its state when the page loads, with', () => {
  const ROWS = '<List each={all} as="o"><option value={o}>{o}</option></List>';
  /** [state, select, what a visitor picks while the page loads, state then, state after more options came] */
  const CASES: Record<string, [start: string, select: string, picked: number | null, loaded: string, later: string]> = {
    'no options yet': ["let all = [], pick = 'b';", `<select bind:value={pick}>${ROWS}</select>`, null, 'b', 'b b'],
    'numbers that come later': ['let all = [], pick = 2;', `<select bind:value={pick}>${ROWS}</select>`, null, '2', '2 2'],
    'only options that are off': ["let all = [], pick = 'b';", `<select bind:value={pick}><option disabled>none</option>${ROWS}</select>`, null, 'b', 'b b'],
    'a first option that is off': ["let all = [], pick = 'b';", `<select bind:value={pick}><option value="" disabled>none</option><option>x</option>${ROWS}</select>`, null, 'b', 'b b'],
    'a group that is off': ["let all = [], pick = 'b';", `<select bind:value={pick}><optgroup label="g" disabled><option>q</option></optgroup><option>x</option>${ROWS}</select>`, null, 'b', 'b b'],
    'another first option': ["let all = [], pick = 'b';", `<select bind:value={pick}><option>x</option>${ROWS}</select>`, null, 'b', 'b b'],
    'a list box': ["let all = [], pick = 'b';", `<select bind:value={pick} size="3"><option>x</option><option>y</option>${ROWS}</select>`, null, 'b', 'b b'],
    // What a visitor did counts.
    'a choice that was made already': ["let all = [], pick = 'x';", `<select bind:value={pick}><option>x</option><option>y</option>${ROWS}</select>`, 1, 'y', 'y y'],
    'a choice in a list box': ["let all = [], pick = 'b';", `<select bind:value={pick} size="3"><option>x</option><option>y</option>${ROWS}</select>`, 1, 'y', 'y y'],
  };
  const names = Object.keys(CASES);
  let pages: Fixture;
  beforeAll(async () => {
    pages = await buildFixture(Object.fromEntries(names.map((name, i) => [`src/pages/s${i}.soku`, `<script>${CASES[name]![0]}</script>\n<main>${CASES[name]![1]}<i>{pick}</i><button onClick={() => all = ${CASES[name]![0].includes('= 2') ? '[1, 2]' : "['a', 'b']"}}>x</button></main>`])));
  }, 30_000);
  afterAll(() => pages?.cleanup());
  names.forEach((name, i) => test(name, async () => {
    const [, , picked, loaded, later] = CASES[name]!;
    const { errors } = await pages.hydrate(`s${i}`, picked === null ? undefined : () => { ($('select') as HTMLSelectElement).selectedIndex = picked; });
    expect([errors, text('i')]).toEqual([[], loaded]);
    $('button')!.click();
    await Bun.sleep(5);
    expect(`${text('i')} ${($('select') as HTMLSelectElement).value}`).toBe(later);
  }));
});
