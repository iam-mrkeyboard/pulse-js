/** `index="i"` gives the index of a row another name, so that a list in a list can show both (#201). */
import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { buildFixture, type Fixture } from './helpers/fixture';

const BOARD = `<script>
  let rows = [{ id: 'a', cells: ['x', 'y'] }, { id: 'b', cells: ['z'] }];
  let said = '';
  const turn = () => { rows = rows.toReversed(); };
  const cut = () => { rows[0].cells.shift(); };
</script>

<button id="turn" onClick={turn}>Turn</button>
<button id="cut" onClick={cut}>Cut</button>
<output>{said}</output>
<List each={rows} as="row" index="r" key="id">
  <ul class={r % 2 ? 'odd' : 'even'}>
    <List each={row.cells} as="cell" index="c" key={cell}>
      <li title={r + ':' + c} onClick={() => { said = row.id + cell + r + c; }}>{r}.{c} {cell}<b if={c === r}>=</b></li>
    </List>
    <List each={row.cells}><li class="plain">{r}/{index}{item}</li></List>
  </ul>
</List>`;

let fx: Fixture;
beforeAll(async () => {
  fx = await buildFixture({ 'src/pages/index.soku': BOARD });
  expect((await fx.hydrate()).errors).toEqual([]);
}, 30_000);
afterAll(() => fx.cleanup());

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const shown = () => all('li').map((li) => li.textContent);
const click = (el: HTMLElement) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));

test('a row reads its own index and the one around it', () => {
  expect(fx.app()).toContain('title="1:0"');
  expect(shown()).toEqual(['0.0 x=', '0.1 y', '0/0x', '0/1y', '1.0 z', '1/0z']);
  click(all('li')[1]!);
  expect(all('output')[0]!.textContent).toBe('ay01');
});

test('both follow when rows move and change', () => {
  const [first] = all('li');
  click(all('#turn')[0]!);
  expect(shown()).toEqual(['0.0 z=', '0/0z', '1.0 x', '1.1 y=', '1/0x', '1/1y']);
  expect(all('ul').map((ul) => ul.className)).toEqual(['even', 'odd']);
  expect(all('li')[2]).toBe(first);
  click(first!);
  expect(all('output')[0]!.textContent).toBe('ax10');
  click(all('#turn')[0]!);
  click(all('#cut')[0]!);
  expect(shown()).toEqual(['0.0 y=', '0/0y', '1.0 z', '1/0z']);
  expect(all('li')[0]!.title).toBe('0:0');
  click(all('li')[0]!);
  expect(all('output')[0]!.textContent).toBe('ay00');
});

test('names that cannot be', async () => {
  const compile = (list: string) => new ComponentCompiler(createDefaultConfig()).compile(path.join(process.cwd(), 'src/A.soku'), `<script>let a = [1];</script>\n${list}<p>{item}</p></List>`);
  expect(compile('<List each={a} index="1st">')).rejects.toThrow('<List index="1st"> must be an identifier. (src/A.soku:2:1)');
  expect(compile('<List each={a} as="i" index="i">')).rejects.toThrow('as and index on this <List> are both i. Give one of them another name (src/A.soku:2:1)');
  expect(compile('<List each={a} index="item">')).rejects.toThrow('as and index on this <List> are both item.');
  // {index} is not there when it has another name.
  expect(compile('<List each={a} index="i"><b>{index}</b>')).rejects.toThrow('{index} uses index, which the script does not declare');
});

test('an attribute that a List does not have', async () => {
  const said: string[] = [], spy = spyOn(console, 'warn').mockImplementation((text) => { said.push(text); });
  const compile = (template: string) => new ComponentCompiler(createDefaultConfig()).compile(path.join(process.cwd(), 'src/A.soku'), `<script>let a = [1], open = true;</script>\n${template}`);
  await compile('<List each={a} class="list" ><p if={open}>{item}</p></List>');
  await compile('<List each={a} indx="i" if={open}><p>{item}</p></List><p else>None</p>');
  await compile('<List each={a} sort><p>{item}</p></List>');
  await compile('<Show when={open} fallbak="No"><p>{a}</p></Show>');
  spy.mockRestore();
  expect(said).toEqual([
    '⚠ class on <List> does nothing. Put it on the element in it (src/A.soku:2:16)',
    '⚠ indx on <List> does nothing. Did you mean index? (src/A.soku:2:16)',
    '⚠ sort on <List> does nothing. It takes each, as, index and key (src/A.soku:2:16)',
    '⚠ fallbak on <Show> does nothing. Did you mean fallback? (src/A.soku:2:19)',
  ]);
});
