/** A name in a template means what the script imports under it (#190), and both forms of `class` go together (#200). */
import { expect, spyOn, test } from 'bun:test';
import { buildFixture } from './helpers/fixture';

const click = () => document.querySelector('button')!.click();
const main = () => document.querySelector('main')!.innerHTML.replace(/<!--.*?-->/g, '').replace(/<button.*/s, '').replace(/ class="s-\w+"/g, '');
const page = async (script: string, markup: string, files: Record<string, string> = {}, style = '') => {
  const fx = await buildFixture({ ...files, 'src/pages/index.pulse': `<script>\n${script}\n</script>\n<main>${markup}<button onClick={() => setOn(!on())}>b</button></main>${style}` });
  try {
    const server = /<main[^>]*>(.*?)<button/s.exec(fx.html())![1].replace(/<!--.*?-->/g, '');
    const { errors } = await fx.hydrate();
    const before = main();
    click();
    return { server, errors, before, after: main() };
  } finally {
    fx.cleanup();
  }
};
const signal = 'const [on, setOn] = createSignal(true);';

test('your own Show and List are used when you import them', async () => {
  const result = await page(`import Show from '../Show.pulse';\nimport List from '../List.pulse';\n${signal}`, '<Show text={on() ? "yes" : "no"} /><List><li>in</li></List>', {
    'src/Show.pulse': '<p id="mine">{text}</p>',
    // The other one is still Sokudo's.
    'src/List.pulse': '<ul><Show when={true}>{children}</Show></ul>',
  });
  const shown = (text: string) => `<p id="mine">${text}</p><ul><li>in</li></ul>`;
  expect(result).toEqual({ server: shown('yes'), errors: [], before: shown('yes'), after: shown('no') });
});

test('an own component can be alone in a page, in a row and in a table', async () => {
  const files = { 'src/List.pulse': '<b>{name}</b>', 'src/Rows.pulse': '<tbody>{children}</tbody>' };
  const { server, errors } = await page(`import List from '../List.pulse';\nimport Show from '../Rows.pulse';\n${signal}`, '<List name="a" /><table><Show><tr><td>row</td></tr></Show></table>', files);
  expect([server, errors]).toEqual(['<b>a</b><table><tbody><tr><td>row</td></tr></tbody></table>', []]);
});

test("Sokudo's Show and List keep working when they are imported, also under another name", async () => {
  const parts = (show: string, list: string) => `<${show} when={on()} fallback="off"><b>on</b></${show}><${list} each={[1, 2]} as="x"><i>{x}</i></${list}>`;
  const expected = { server: '<b>on</b><i>1</i><i>2</i>', errors: [], before: '<b>on</b><i>1</i><i>2</i>', after: 'off<i>1</i><i>2</i>' };
  expect(await page(signal, parts('Show', 'List'))).toEqual(expected);
  for (const from of ['sokudo', 'sokudo/runtime']) {
    const source = (name: string) => (from === 'sokudo' ? from : `${from}/${name}`);
    expect(await page(`import { Show } from '${source('show')}';\nimport { List } from '${source('list')}';\n${signal}`, parts('Show', 'List'))).toEqual(expected);
    expect(await page(`import { Show as If } from '${source('show')}';\nimport { List as Each } from '${source('list')}';\n${signal}`, parts('If', 'Each'))).toEqual(expected);
  }
});

test('a static class stays when class={…} changes, in either order', async () => {
  const result = await page(`import Card from '../Card.pulse';\nconst [on, setOn] = createSignal(true);\nconst name = (value) => value;`, [
    '<a class="base" class={on() ? \'on\' : \'off\'}></a>',
    '<b class={on() ? \'on\' : null} class="base  wide" class="a&amp;b"></b>',
    '<i class="{on() ? \'on\' : \'off\'}" class="base"></i>',
    '<u class="one" class="two"></u>',
    '<s class class={name(\'only\')}></s>',
    '<Card class="base" class={on() ? \'on\' : null} />',
  ].join(''), { 'src/Card.pulse': '<em class={props.class}></em>' });
  const classes = (html: string) => [...html.matchAll(/<([abiu]|s|em) class="([^"]*)"/g)].map(([, tag, value]) => `${tag}: ${value.replace('&amp;', '&').split(/\s+/).filter(Boolean).sort().join(' ')}`);
  expect(result.errors).toEqual([]);
  const on = ['a: base on', 'b: a&b base on wide', 'i: base on', 'u: one two', 's: only', 'em: base on'];
  expect(classes(result.server)).toEqual(on);
  expect(classes(result.before)).toEqual(on);
  expect(classes(result.after)).toEqual(['a: base off', 'b: a&b base wide', 'i: base off', 'u: one two', 's: only', 'em: base']);
});

test('both forms with the scope of a <style>, also around a component', async () => {
  const { server, errors } = await page(`import Card from '../Card.pulse';\n${signal}`, `<a class="base" class={on() ? 'on' : ''}></a><Card class="base" class={on() && 'on'} />`, { 'src/Card.pulse': '<em class={props.class}></em>' }, '<style>.base { color: red }</style>');
  const scope = /s-\w+/.exec(server)![0];
  expect([...server.matchAll(/class="([^"]*)"/g)].map(([, value]) => value.split(/\s+/).sort())).toEqual([['base', 'on', scope], ['base', 'on', scope]]);
  expect(errors).toEqual([]);
});

test('a mistake in a class is named', async () => {
  expect(page(signal, '<a class="{on}x" class={on()}></a>')).rejects.toThrow('is plain text');
});

// Until v0.20.3 the last one was used without a word, so an app can have this.
test('of two class={…} the last one is used, with a warning', async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const result = await page(`import Card from '../Card.pulse';\n${signal}`, `<a class={on() ? 1 : 2} class="b" class={on() ? 3 : 4}></a><Card class={on()} class={on() ? 'x' : 'y'} />`, { 'src/Card.pulse': '<i class={props.class}></i>' });
    expect(result).toEqual({ server: '<a class="3 b"></a><i class="x"></i>', errors: [], before: '<a class="3 b"></a><i class="x"></i>', after: '<a class="4 b"></a><i class="y"></i>' });
    const said = (tag: string, column: number) => `⚠ <${tag}> has two class={…}, and only the last one is used. Write one with both in it: class={[…, …]} (src/pages/index.pulse:5:${column})`;
    expect(warn.mock.calls.map(([text]) => text.replace(/\(.*src/, '(src'))).toEqual([said('a', 7), said('Card', 66)]);
  } finally {
    warn.mockRestore();
  }
});
