/** Browsers say `input` and then `change`. Test tools and scripts often only say `change` (#280). */
import { expect, test } from 'bun:test';
import { buildFixture } from './helpers/fixture';

/** A page of its own each time: a script runs once. */
async function open() {
  const project = await buildFixture({ 'src/pages/index.soku': `<script>
  let choice = 'a', text = 'a', amount = 1, more = false, writes = 0;
  const cities = ['a', 'b', ...(more ? ['c'] : [])];
  when(choice, () => { writes++; });
</script>
<main>
  <select id="choice" bind:value={choice}><option value="a">A</option><option value="b">B</option></select>
  <input id="text" bind:value={text} />
  <input id="amount" type="number" bind:value={amount} />
  <select id="city" value={'a'}><List each={cities} as="city"><option value={city}>{city}</option></List></select>
  <button onClick={() => { more = true; }}>more</button>
  <p>{choice} {text} {amount} {writes}</p>
</main>` });
  try { expect((await project.hydrate()).errors).toEqual([]); } finally { project.cleanup(); }
}

const field = (id: string) => document.getElementById(id) as HTMLInputElement;
const say = (id: string, value: string, ...events: string[]) => {
  field(id).value = value;
  for (const name of events) field(id).dispatchEvent(new Event(name, { bubbles: true }));
};
const shown = () => document.querySelector('p')!.textContent;

test('a field tells the state with input, with change and with both', async () => {
  for (const events of [['input'], ['change'], ['input', 'change']]) {
    await open();
    expect(shown()).toBe('a a 1 0');
    say('choice', 'b', ...events);
    say('text', 'b', ...events);
    say('amount', '2', ...events);
    await Bun.sleep(1); // The page changes when the events are done.
    // Two events for one choice are one change.
    expect([events, shown()]).toEqual([events, 'b b 2 1']);
  }
});

test('a choice stays when options come later', async () => {
  for (const event of ['input', 'change']) {
    await open();
    say('city', 'b', event);
    document.querySelector('button')!.click();
    await Bun.sleep(5);
    expect([event, field('city').value, document.querySelectorAll('#city option').length]).toEqual([event, 'b', 3]);
  }
});
