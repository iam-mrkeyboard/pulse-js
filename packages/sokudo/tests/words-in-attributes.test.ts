/** `data-*` and `aria-*` say true and false, and null leaves them out, as the docs say (#304). */
import { expect, test } from 'bun:test';
import { buildFixture, tick } from './helpers/fixture';

test('data-open={open} has both words, and data-open={open || null} is there or not', async () => {
  const project = await buildFixture({ 'src/pages/index.soku': `<script>
  let open = false;
</script>
<main><p data-open={open} aria-expanded={open} data-only={open || null} hidden={open}>a</p><button onClick={() => open = !open}>Turn</button></main>` });
  try {
    const names = () => document.querySelector('p')!.getAttributeNames().sort().map((name) => `${name}=${document.querySelector('p')!.getAttribute(name)}`);
    expect((await project.hydrate()).errors).toEqual([]);
    expect(project.app()).toMatch(/<p (?=[^>]*data-open="false")(?=[^>]*aria-expanded="false")(?![^>]*(?:data-only|hidden))/);
    for (const expected of [['aria-expanded=true', 'data-only=true', 'data-open=true', 'hidden='], ['aria-expanded=false', 'data-open=false']]) {
      document.querySelector('button')!.click();
      await tick();
      expect(names()).toEqual(expected);
    }
  } finally { project.cleanup(); }
});
