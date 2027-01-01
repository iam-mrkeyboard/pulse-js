/** A component can have the name of an HTML element: `<Link>` is not a `<link>`. */
import { expect, test } from 'bun:test';
import { HTMLParser } from '../src/bundler/compiler/html-parser';
import { splitSections } from '../src/bundler/compiler/sections';
import { $, buildFixture } from './helpers/fixture';

/** Without an end, with only text in it, with an end that can be left out, and the rest. */
const NAMES = 'Link Input Img Base Meta Source Col Title Textarea Script Style Option Li P Td Pre Body Head Select Template Slot Svg Button Table'.split(' ');

test('what is between its tags is shown, and its page works', async () => {
  const files = Object.fromEntries(NAMES.map((name) => [`src/${name}.soku`, '<em>{props.children}</em>']));
  const fx = await buildFixture({
    ...files,
    ...Object.fromEntries(NAMES.map((name) => [`src/pages/${name.toLowerCase()}.soku`, `<script>
  import ${name} from '../${name}.soku';
  let count = 1;
</script>
<main><div>x <${name}>in <b onClick={() => count++}>{count}</b><!-- note --></${name}></div><ul><li><${name}>1</${name}><li><${name} /></ul></main>`])),
  });
  try {
    for (const name of NAMES) {
      const { errors } = await fx.hydrate(name.toLowerCase());
      ($('b') as HTMLElement | null)?.click();
      const shown = $('main')!.innerHTML.replace(/<!--.*?-->| data-[^ >]*/g, '');
      expect([name, errors, shown]).toEqual([name, [], '<div>x <em>in <b>2</b></em></div><ul><li><em>1</em></li><li><em></em></li></ul>']);
    }
  } finally { fx.cleanup(); }
}, 30_000);

const shape = (markup: string): string => {
  const write = (node: any): string => node.type === 'text' ? node.content : `<${node.tag}>${node.children.map(write).join('')}</>`;
  return new HTMLParser().parse(markup).children!.map(write).join('');
};

test('tags of HTML are not its tags', () => {
  expect(shape('<Link>a<link>b</Link>')).toBe('<Link>a<link></>b</>');
  expect(shape('<ul><li><Li>a<li>b</li></Li></ul>')).toBe('<ul><li><Li>a<li>b</></></></>');
  expect(() => shape('<div><Div>a</div></Div>')).toThrow('<Div> is never closed, and </div> comes after it');
  // Capitals alone are HTML.
  expect(shape('<DIV>a<BR>b</div>')).toBe('<DIV>a<BR></>b</>');
});

test('one without an end that was taken for the element still works', () => {
  expect(shape('<div><Input value="a">b<InputGroup>c</InputGroup></div>')).toBe('<div><Input></>b<InputGroup>c</></>');
});

test('a component called Script or Style is not the script or style of the file', () => {
  const markup = '<Script>{a}</Script><Style>b</Style>', { script, template, styles } = splitSections(markup);
  expect({ script, template, styles }).toEqual({ script: '', template: markup, styles: '' });
});
