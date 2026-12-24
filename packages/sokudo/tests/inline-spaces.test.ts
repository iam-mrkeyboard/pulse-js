/** A space next to an element that is part of a line of text is kept (#148). */
import { expect, test } from 'bun:test';
import { HTMLParser, type ParsedNode } from '../src/bundler/compiler/html-parser';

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
