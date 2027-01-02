/** Code between quotes, as in `<List each="items">`, uses names as code in braces does (#275). */
import { expect, test } from 'bun:test';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { buildFixture, tick } from './helpers/fixture';

const files = { 'src/lib/ops.ts': `export interface Item { id: number }
export const seedItems = [{ id: 1 }, { id: 2 }], yes = true, keyOf = (item: Item) => item.id, add = (n: number, by = 1) => n + by, log: string[] = [], word = 'x';` };
const page = (lang: string) => `<script${lang}>
  import { ${lang ? 'type Item as Kind, Item, ' : ''}seedItems, yes, keyOf, add, log, word } from '../lib/ops';
  let n${lang && ': number'} = 0;
  ${lang && 'const first = (items: Item[]): Item | undefined => items[0];'}
</script>
<main>
  <List each="seedItems" as="it" key="keyOf(it)"><li>{it.id}</li></List>
  <Show when='yes'><i>yes</i></Show>
  <button onclick="n = add(n), log.push(&quot;Item&quot;)" title="word">{n} {word}</button>
  <b onClick="yes && (n = add(n, 5))">more</b>
</main>`;

test.each(['', ' lang="ts"'])('<script%s>: a list, a condition and handlers between quotes', async (lang) => {
  const project = await buildFixture({ ...files, 'src/pages/index.soku': page(lang) });
  try {
    expect((await project.hydrate()).errors).toEqual([]);
    expect([...document.querySelectorAll('li, i')].map((el) => el.textContent)).toEqual(['1', '2', 'yes']);
    document.querySelector('button')!.click();
    await tick();
    document.querySelector('b')!.click();
    await tick();
    expect(document.querySelector('button')!.textContent).toBe('6 x');
  } finally { project.cleanup(); }
});

test('an import goes when text only looks like its name', async () => {
  const code = await new ComponentCompiler(createDefaultConfig()).compile('/app/src/A.soku', `<script lang="ts">\n  import { Item, other } from './ops';\n  let a: Item;\n</script>\n<p title="Item" data-each="other">Item<b onclick="log('Item')">other</b></p>`);
  expect(code).not.toContain('./ops');
});
