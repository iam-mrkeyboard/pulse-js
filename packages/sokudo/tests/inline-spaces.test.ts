/** A space next to an element that is part of a line of text is kept (#148). */
import { expect, test } from 'bun:test';
import { HTMLParser, type ParsedNode } from '../src/bundler/compiler/html-parser';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { $, buildFixture } from './helpers/fixture';

/** What the page shows: the text, and [tag] for each element in it. */
const shown = (html: string): string => {
  const text = (node: ParsedNode): string => (node.type === 'text' ? node.content! : `[${node.tag}]`);
  return new HTMLParser().parse(html).children![0].children!.map(text).join('');
};

/** Every element that a browser puts in a line of text (`display: inline`, `inline-block`, `ruby`, or replaced). */
const INLINE = `a abbr acronym audio b bdi bdo big button canvas cite code data del dfn em font i iframe ins kbd label map mark math meter nobr object output
  picture progress q ruby s samp select small span strike strong sub sup svg textarea time tt u var video my-counter`.split(/\s+/);
const BLOCK = 'address article aside blockquote details dialog div dl fieldset figure footer form h1 h2 header hr main menu nav ol p pre search section table ul'.split(' ');

test('words next to an inline element keep their space', () => {
  for (const tag of INLINE) {
    expect([tag, shown(`<main>before <${tag}>x</${tag}> after</main>`)]).toEqual([tag, `before [${tag}] after`]);
    expect([tag, shown(`<main><${tag}>x</${tag}>\n  <${tag}>y</${tag}></main>`)]).toEqual([tag, `[${tag}] [${tag}]`]);
    // None is added.
    expect([tag, shown(`<main>before<${tag}>x</${tag}>after</main>`)]).toEqual([tag, `before[${tag}]after`]);
  }
  for (const tag of ['br', 'embed', 'img', 'input', 'wbr']) expect([tag, shown(`<main>before <${tag}> after</main>`)]).toEqual([tag, `before [${tag}] after`]);
});

test('capitals make no difference', () => {
  expect(shown('<main>before <OUTPUT>x</OUTPUT> after</main>')).toBe('before [OUTPUT] after');
});

test('space next to a block element is still dropped', () => {
  for (const tag of BLOCK) {
    if (tag === 'hr') continue;
    expect([tag, shown(`<main>before <${tag}>x</${tag}> after</main>`)]).toEqual([tag, `before[${tag}]after`]);
    expect([tag, shown(`<main>\n  <${tag}>x</${tag}>\n  <${tag}>y</${tag}>\n</main>`)]).toEqual([tag, `[${tag}][${tag}]`]);
  }
});

/** The same with what is in the elements: `a<b> c</b>` is a[b: c]. */
const inside = (html: string): string => {
  const text = (node: ParsedNode): string => (node.type === 'text' ? node.content! : node.type === 'expression' ? `{${node.content}}` : `[${node.tag}:${node.children!.map(text).join('')}]`);
  return new HTMLParser().parse(html).children!.map(text).join('');
};

test('a space at the edge of a piece of text is kept (#253)', () => {
  for (const tag of 'a abbr b bdi cite code data del dfn em i ins kbd label map mark output q s samp small span strong sub sup time u var my-word Word List Show slot tspan textPath'.split(' ')) {
    expect([tag, inside(`<p><${tag}>Hello </${tag}><${tag}> world</${tag}></p>`)]).toEqual([tag, `[p:[${tag}:Hello ][${tag}: world]]`]);
    // A component that is given only a space is given nothing.
    const only = /^[A-Z]|^slot$/.test(tag) ? '' : ' ';
    expect([tag, inside(`<p>a<${tag}> </${tag}>b<${tag}> {c} </${tag}>d<${tag}> <b>e</b> </${tag}>`)]).toEqual([tag, `[p:a[${tag}:${only}]b[${tag}: {c} ]d[${tag}: [b:e] ]]`]);
    // None is added, and more than one is one.
    expect([tag, inside(`<p><${tag}>a</${tag}><${tag}>  <!-- note -->\t b</${tag}>`)]).toEqual([tag, `[p:[${tag}:a][${tag}: b]]`]);
    // A line break only lays out the source, and a browser does not show a space next to a block.
    expect([tag, inside(`<p>(<${tag}>\n  a\n</${tag}>).<${tag}>\n  {b}\r\n</${tag}>`)]).toEqual([tag, `[p:([${tag}:a]).[${tag}:{b}]]`]);
    expect([tag, inside(`<main><${tag}> <div>a</div> </${tag}></main>`)]).toEqual([tag, `[main:[${tag}:[div:a]]]`]);
  }
  for (const tag of ['p', 'li', 'td', 'h1', 'div', 'button', 'text']) expect([tag, inside(`<${tag}> a </${tag}>`)]).toEqual([tag, `[${tag}:a]`]);
});

test('a page with such spaces hydrates and updates', async () => {
  const fx = await buildFixture({
    'src/More.soku': '<u>{props.children}</u>',
    'src/pages/index.soku': `<script>
  import More from '../More.soku';
  let count = 2, selected = 1, tags = ['x', 'y'];
</script>
<main><p>{count} items<Show when={selected}> with {selected} selected</Show><More> and more</More>:<List each={tags} as="tag"> <b>{tag}</b></List><i> </i><em>{count} </em>{selected}<s if={selected}> end</s></p>
<button onClick={() => { count++; tags = ['z', ...tags]; }}>a</button><button onClick={() => { selected = selected ? 0 : 5; }}>b</button></main>`,
  });
  try {
    expect((await fx.hydrate()).errors).toEqual([]);
    const [add, select] = document.querySelectorAll('button'), text = () => $('p')!.textContent;
    expect(text()).toBe('2 items with 1 selected and more: x y 2 1 end');
    add!.click();
    expect(text()).toBe('3 items with 1 selected and more: z x y 3 1 end');
    select!.click();
    expect(text()).toBe('3 items and more: z x y 3 0');
    select!.click();
    expect(text()).toBe('3 items with 5 selected and more: z x y 3 5 end');
  } finally { fx.cleanup(); }
});

test('a space that nobody sees does not make a row more than its element', async () => {
  // A row that is more than one element starts with a marker.
  const row = async (markup: string) => (await new ComponentCompiler(createDefaultConfig()).compile('Rows.soku', `<script>import Row from './Row.soku'; let rows = [1];</script>\n${markup}`)).includes('`<!--[--> <');
  const list = (space: string, el: string) => `<List each={rows} as="r">${space}${el}${space}</List>`;
  expect(await row(`<p>${list(' ', '<b>{r}</b>')}</p>`)).toBe(true);
  for (const markup of [`<p>${list('\n  ', '<b>{r}</b>')}</p>`, `<pre>${list('\n', '<b>{r}</b>')}</pre>`, `<ul>${list(' ', '<li>{r}</li>')}</ul>`, `<table><tbody>${list(' ', '<Row r={r} />')}</tbody></table>`]) expect([markup, await row(markup)]).toEqual([markup, false]);
});
