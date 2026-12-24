/** <Card featured />: a prop without a value is true (#163). */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { buildFixture, $, type Fixture } from './helpers/fixture';

let fx: Fixture;
beforeAll(async () => {
  fx = await buildFixture({
    'src/components/Flag.pulse': '<i class={props.class}><Show when={props.featured} fallback="no"><b>yes</b></Show> {typeof props.featured} {String(props.featured)}</i>',
    'src/components/Field.pulse': '<input disabled={props.disabled} aria-label="field" />',
    'src/pages/index.pulse': `<script>
  import Flag from '../components/Flag.pulse';
  import Field from '../components/Field.pulse';
  const [n, setN] = createSignal(0);
</script>
<main>
  <p id="bare"><Flag featured /></p>
  <p id="open"><Flag featured>x</Flag></p>
  <p id="empty"><Flag featured="" /></p>
  <p id="text"><Flag featured="a" /></p>
  <p id="missing"><Flag /></p>
  <p id="class"><Flag class featured /></p>
  <Field disabled />
  <button disabled>native</button>
  <List each={[1]} as="x"><p class="row"><Flag featured /></p></List>
  <button id="go" onClick={() => setN(n() + 1)}>{n}</button>
</main>`,
  });
});
afterAll(() => fx?.cleanup());

const shown = () => Object.fromEntries(['#bare', '#open', '#empty', '#text', '#missing', '.row'].map((id) => [id, $(id)!.textContent]));
const expected = {
  '#bare': 'yes boolean true', '#open': 'yes boolean true', '.row': 'yes boolean true',
  // As written: an empty string.
  '#empty': 'no string ', '#text': 'yes string a', '#missing': 'no undefined undefined',
};

test('on the server and in the browser', async () => {
  document.body.innerHTML = fx.app();
  expect(shown()).toEqual(expected);
  expect(await fx.hydrate()).toEqual({ errors: [], replaceWith: 0 });
  expect(shown()).toEqual(expected);
});

test('attributes of elements stay as they are', () => {
  expect(document.querySelectorAll('[disabled]')).toHaveLength(2);
  expect(fx.app()).toContain('<button disabled="">native</button>');
  expect($('#class i')!.className).toBe('');
});
