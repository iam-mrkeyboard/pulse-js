/** `<h1 slot="title">` goes to `<slot name="title">` of the component it is in (#165). */
import { expect, test } from 'bun:test';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { buildFixture } from './helpers/fixture';

const FRAME = `<article>
  <header><slot name="title">No title</slot></header>
  <section><slot>No text</slot></section>
  <footer><slot name="foot" /></footer>
</article>`;
/** The HTML of a page with that component, without markers. */
async function page(body: string, files: Record<string, string> = {}, script = '') {
  const fx = await buildFixture({ 'src/Frame.soku': FRAME, 'src/pages/index.soku': `<script>\n  import Frame from '../Frame.soku';\n  ${script}\n</script>\n${body}`, ...files });
  const html = fx.app().replace(/<!--\[?1?\]?-->/g, '').replace(/>\s+</g, '><');
  fx.cleanup();
  return html;
}
const frame = (title: string, text: string, foot = '') => `<article><header>${title}</header><section>${text}</section><footer>${foot}</footer></article>`;

test('each part goes to its place', async () => {
  expect(await page('<Frame><h1 slot="title" class="a">News</h1><p>One</p><p>Two</p><small slot="foot">End</small></Frame>')).toBe(frame('<h1 class="a">News</h1>', '<p>One</p><p>Two</p>', '<small>End</small>'));
  expect(await page('<Frame />')).toBe(frame('No title', 'No text'));
  expect(await page('<Frame>\n  <h1 slot="title">News</h1>\n  <!-- only this -->\n</Frame>')).toBe(frame('<h1>News</h1>', 'No text'));
  expect(await page('<Frame><i slot="title">1</i>Text<i slot="title">2</i></Frame>')).toBe(frame('<i>1</i><i>2</i>', 'Text'));
});

test('a <template> is only what is in it', async () => {
  expect(await page('<Frame><template slot="title">News of {day}</template><template slot="foot"><i>a</i><i>b</i></template></Frame>', {}, "const day = 'today';")).toBe(frame('News of today', 'No text', '<i>a</i><i>b</i>'));
});

test('a slot in a slot, and a component in one', async () => {
  const files = { 'src/Page.soku': '<script>\n  import Frame from "./Frame.soku";\n</script>\n<Frame><b slot="title"><slot name="name">?</slot></b><slot /></Frame>', 'src/Name.soku': '<u>{props.of}</u>' };
  const body = '<Page><Name slot="name" of="Ana" />Hello</Page>';
  expect(await page(body, files, 'import Page from "../Page.soku"; import Name from "../Name.soku";')).toBe(frame('<b><u>Ana</u></b>', 'Hello'));
});

test('on a page with a script: handlers, an if, a List and state', async () => {
  const fx = await buildFixture({
    'src/Frame.soku': FRAME,
    'src/pages/index.soku': `<script>
  import Frame from '../Frame.soku';
  let n = 1, names = ['a'];
</script>
<Frame>
  <button slot="title" onClick={() => { n++; names.push(n); }}>{n}</button>
  <List each={names} as="name"><i>{name}</i></List>
  <b slot="foot" if={n > 1}>many</b>
  <b slot="foot" else>one</b>
</Frame>`,
  });
  try {
    expect((await fx.hydrate()).errors).toEqual([]);
    const text = (tag: string) => document.querySelector(tag)!.textContent!.trim(), button = document.querySelector('button')!;
    expect([text('header'), text('section'), text('footer')]).toEqual(['1', 'a', 'one']);
    button.click();
    expect([text('header'), text('section'), text('footer')]).toEqual(['2', 'a2', 'many']);
    expect(document.querySelector('button')).toBe(button);
  } finally { fx.cleanup(); }
}, 30_000);

test('rest props do not have the slots, and a shadow root keeps its own', async () => {
  const files = { 'src/Frame.soku': '<script>\n  const { a, ...rest } = props;\n</script>\n<p>{a}{Object.keys(rest).join()}</p><slot name="title" />' };
  expect(await page('<Frame a="1" b="2"><i slot="title">t</i></Frame>', files)).toBe('<p>1b</p><i>t</i>');
  expect(await page('<my-box><template shadowrootmode="open"><slot name="x"></slot></template><i slot="x">a</i></my-box>')).toContain('<slot name="x"></slot></template><i slot="x">a</i>');
});

test('a name that is not text', () => {
  const compile = (template: string) => new ComponentCompiler(createDefaultConfig()).compile(path.join(process.cwd(), 'src/A.soku'), `<script>import Frame from './Frame.soku'; let a = 'x';</script>\n${template}`);
  expect(compile('<slot name={a} />')).rejects.toThrow('name on <slot> has to be text, because the page is made before the value is known: name="title" (src/A.soku:2:7)');
  expect(compile('<Frame><b slot={a}>b</b></Frame>')).rejects.toThrow('slot on <b> has to be text');
});
