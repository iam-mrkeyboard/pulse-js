/** What is in an element with `is:raw` stays as written, also the same tag again (#299). */
import { expect, test } from 'bun:test';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { HTMLParser, rawEnd } from '../src/bundler/compiler/html-parser';
import { stripRawContent } from '../src/bundler/compiler/sections';

/** `|` is where the element ends. */
const cases: [name: string, tag: string, markup: string][] = [
  ['the same tag in it', 'div', '<div is:raw>a<div>{b}</div>c|</div><div>d</div>'],
  ['the same tag twice, and one in the other', 'div', '<div is:raw><div><div class="a > b">{c}</div></div><DIV></DIV>|</div>'],
  ['a tag that starts the same', 'b', '<b is:raw><br><big>{a}</big>|</b><b>c</b>'],
  ['one that closes itself', 'div', '<div is:raw><div a="b" />{c}|</div><div></div>'],
  ['the end in a comment', 'p', '<p is:raw><!-- </p> -->{a}|</p>'],
  ['a sample that only opens it', 'code', '<code is:raw><code>|</code> and <b>c</b>'],
  ['two of those', 'code', '<code is:raw><code>|</code> and <code is:raw><code></code>'],
  ['a component, and an element with that name', 'Link', '<Link is:raw><link>{a}|</Link>'],
];
test.each(cases)('%s', (_, tag, marked) => {
  const source = marked.replace('|', ''), start = source.indexOf('>') + 1, end = marked.indexOf('|');
  expect(rawEnd(source, start, tag)).toBe(end);
  expect(stripRawContent(source)).toStartWith(source.slice(0, start) + source.slice(end, source.indexOf('>', end) + 1));
  const element: any = new HTMLParser().parse(source).children![0];
  expect([element.tag, element.children.map((child: any) => child.content).join('')]).toEqual([tag, source.slice(start, end)]);
});

test('the styles of the component are not looked for in it', async () => {
  const compiler = new ComponentCompiler(createDefaultConfig({ root: '/app' }));
  await compiler.compile('/app/src/A.soku', '<div is:raw><div>{a}</div> <style>.in { top: 0 }</style></div>\n<style>.out { top: 0 }</style>');
  expect([...compiler.cssByFile.values()].join()).toMatch(/^\.out/);
});
