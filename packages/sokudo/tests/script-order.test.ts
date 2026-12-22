/** The statements of a component run in the order of its script. */
import { expect, test } from 'bun:test';
import { $, buildFixture } from './helpers/fixture';

test('signals, constants, memos and functions can use what is above them', async () => {
  const fx = await buildFixture({
    'src/pages/index.pulse': `<script>
  const prices = [5, 10];
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const [total, setTotal] = createSignal(sum(prices));
  const withTax = createMemo(() => total() * 2);
  const first = withTax();
  const [shown, setShown] = createSignal(first + bonus());
  function bonus() { return 1; }
</script>
<button onClick={() => { setTotal(20); setShown(withTax()); }}>{total} {shown}</button>`,
  });
  try {
    const text = () => $('button')!.textContent;
    expect(fx.app().replace(/<!--.*?-->/g, '')).toContain('>15 31</button>');
    expect((await fx.hydrate()).errors).toEqual([]);
    expect(text()).toBe('15 31');
    $('button')!.click();
    expect(text()).toBe('20 40');
  } finally {
    fx.cleanup();
  }
});
