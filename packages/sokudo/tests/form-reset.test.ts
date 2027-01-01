/** After a form is reset, the state behind its fields is what they show: what it was when they were made (#256). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { $, buildFixture, type Fixture } from './helpers/fixture';

const FIELDS = `<input id="name" bind:value={name} /><input id="on" type="checkbox" bind:checked={on} /><input id="age" type="number" bind:value={age} />
<select bind:value={size}><option value={1}>1</option><option value={2}>2</option><option value={3}>3</option></select><textarea bind:value={text}></textarea>`;
const page = (form: string, more = '') => `<script>
  let name = 'Ana', on = true, age = null, size = 2, text = 'a', open = false;
</script>
<main>${form}<button id="open" onClick={() => { open = true; }}>open</button>${more}<p>{JSON.stringify([name, on, age, size, text])}</p></main>`;
const FIRST = ['Ana', true, null, 2, 'a'], TYPED = ['Ben', false, 7, 3, 'b'];

describe('a reset', () => {
  let fx: Fixture;
  beforeAll(async () => {
    fx = await buildFixture({
      'src/pages/rendered.soku': page(`<form>${FIELDS}</form>`),
      'src/pages/later.soku': page(`<form><div if={open}>${FIELDS}</div></form>`),
      'src/pages/outside.soku': page('<form id="f"></form>', FIELDS.replace(/<(input|select|textarea)/g, '<$1 form="f"')),
      'src/pages/stopped.soku': page(`<form onReset={(e) => e.preventDefault()}>${FIELDS}</form>`),
      'src/pages/quiet.soku': page(`<form onReset={(e) => e.stopPropagation()}>${FIELDS}</form>`),
    });
  }, 30_000);
  afterAll(() => fx?.cleanup());

  const field = (selector: string) => $(selector) as HTMLInputElement;
  const fill = () => {
    for (const [selector, value] of [['#name', 'Ben'], ['#age', '7'], ['select', '3'], ['textarea', 'b']]) {
      field(selector!).value = value!;
      field(selector!).dispatchEvent(new Event('input', { bubbles: true }));
    }
    field('#on').checked = false;
    field('#on').dispatchEvent(new Event('change', { bubbles: true }));
  };
  const reset = (name: string) => {
    const form = $('form') as HTMLFormElement;
    // The reset() of happy-dom does not ask whether it may.
    if (name === 'stopped') form.dispatchEvent(new Event('reset', { bubbles: true, cancelable: true }));
    else form.reset();
  };
  const state = () => JSON.parse($('p')!.textContent!);
  const shown = () => [field('#name').value, field('#on').checked, field('#age').value === '' ? null : +field('#age').value, +field('select').value, field('textarea').value];

  test.each([['rendered', FIRST], ['later', FIRST], ['outside', FIRST], ['stopped', TYPED], ['quiet', FIRST]])('%s', async (name, expected) => {
    expect((await fx.hydrate(name)).errors).toEqual([]);
    $('#open')!.click();
    // One that a library adds itself.
    if (name === 'quiet') $('form')!.addEventListener('reset', (event) => event.stopPropagation());
    fill();
    await Bun.sleep(1);
    expect([state(), shown()]).toEqual([TYPED, TYPED]);
    reset(name);
    await Bun.sleep(5);
    expect([state(), shown()]).toEqual([expected, expected]);
    // Again, without a change in between.
    reset(name);
    await Bun.sleep(5);
    expect([state(), shown()]).toEqual([expected, expected]);
  });
});
