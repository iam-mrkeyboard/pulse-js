/** `<select value={x}>` shows x as soon as there is an option for it, until the visitor chooses something (#255). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { $, buildFixture, type Fixture } from './helpers/fixture';

const ROWS = '<List each={all} as="o"><option value={o}>{o}</option></List>';
const ABC = "['a', 'b', 'c']";
/** What the buttons do. `pick` is a visitor. */
const STEPS = { load: `all = ${ABC};`, less: "all = ['a', 'c'];", none: 'all = [];', set: "city = 'c';" };
type Step = keyof typeof STEPS | `pick ${string}`;
const SELECT = `<select value={city}>${ROWS}</select>`;
const CASES: Record<string, [all: string, select: string, steps: Step[], shown: string]> = {
  'the options are there': [ABC, SELECT, [], 'b'],
  'they come later': ['[]', SELECT, ['load'], 'b'],
  'after another first option': ['[]', `<select value={city}><option value="">Choose</option>${ROWS}</select>`, ['load'], 'b'],
  'with only a text': ['[]', '<select value={city}><List each={all} as="o"><option>{o}</option></List></select>', ['load'], 'b'],
  'they go and come back': [ABC, SELECT, ['none', 'load'], 'b'],
  'there is no option for it': [ABC, SELECT, ['less'], ''],
  'the value is set before they come': ['[]', SELECT, ['set', 'load'], 'c'],
  'the value is set after they came': ['[]', SELECT, ['load', 'set'], 'c'],
  'a visitor chose another one': [ABC, SELECT, ['pick c', 'less', 'load'], 'c'],
  'the value is set after a choice': [ABC, SELECT, ['pick a', 'set'], 'c'],
  'it is in a row': ['[]', `<List each={[city]} as="row"><select value={row}>${ROWS}</select></List>`, ['load'], 'b'],
};

describe('the select shows its value when', () => {
  const names = Object.keys(CASES);
  let fx: Fixture;
  beforeAll(async () => {
    fx = await buildFixture(Object.fromEntries(names.map((name, i) => [`src/pages/s${i}.soku`, `<script>\n  let all = ${CASES[name]![0]}, city = 'b';\n</script>
<main>${CASES[name]![1]}${Object.entries(STEPS).map(([step, code]) => `<button id="${step}" onClick={() => { ${code} }}>${step}</button>`).join('')}</main>`])));
  }, 30_000);
  afterAll(() => fx?.cleanup());
  test.each(names)('%s', async (name) => {
    const [, , steps, shown] = CASES[name]!;
    const page = `s${names.indexOf(name)}`;
    // Also before its script runs.
    if (CASES[name]![0] === ABC) expect(fx.html(page)).toMatch(/<option value="b" selected="">/);
    expect((await fx.hydrate(page)).errors).toEqual([]);
    const select = $('select') as HTMLSelectElement;
    for (const step of steps) {
      if (step.startsWith('pick ')) {
        select.value = step.slice(5);
        select.dispatchEvent(new Event('input', { bubbles: true }));
      } else $(`#${step}`)!.click();
      await Bun.sleep(1);
    }
    expect(select.value).toBe(shown);
  });
});
