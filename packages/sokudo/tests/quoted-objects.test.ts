/** An object in quotes is text for other libraries, such as Alpine and htmx. Elsewhere the message says what to write (#303). */
import { expect, spyOn, test } from 'bun:test';
import { buildFixture } from './helpers/fixture';

const SCRIPT = '<script>\n  let open = false, a = 1, b = 2;\n</script>\n';
async function build(markup: string, script = '') {
  const spy = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const project = await buildFixture({ 'src/pages/index.soku': `${script}<main>${markup}</main>` });
    document.body.innerHTML = project.app();
    const found = { element: document.querySelector('main')!.firstElementChild!, html: project.html() };
    project.cleanup();
    return found;
  } finally { spy.mockRestore(); }
}

test.each([
  ['x-data', '{ open: false }'],
  ['x-data', '{}'],
  ['x-data', "{ open: false, toggle() { this.open = !this.open }, say: 'a } b' }"],
  ['hx-vals', '{"q": "1", "all": {"b": [1, 2]}}'],
  ['data-options', '{"a": 1}'],
  ['@click.once', '{ a: 1 }'],
  [':class', '{ on: open }'],
])('%s=%p is text, and the page needs no script for it', async (name, value) => {
  const { element, html } = await build(`<div ${name}="${value.replaceAll('"', '&quot;')}">a</div>`);
  expect(element.getAttribute(name)).toBe(value);
  expect(html).not.toContain('<script');
});

test('with single quotes, and next to state', async () => {
  const { element } = await build(`<div data-json='{"a": 1}' data-open={open}>a</div>`, SCRIPT);
  expect([element.getAttribute('data-json'), element.getAttribute('data-open')]).toEqual(['{"a": 1}', 'false']);
});

test('what was an expression in quotes still is', async () => {
  const { element } = await build(`<div data-a="{a}" title="{open ? 'on' : 'off'}" data-both="{ a }" class="{a + 1}">a</div>`, SCRIPT);
  expect(['data-a', 'title', 'data-both', 'class'].map((name) => element.getAttribute(name))).toEqual(['1', 'off', '1', '2']);
});

test('elsewhere the message says what to write, and where', async () => {
  await expect(build('<p class="{ on: open }">a</p>', SCRIPT)).rejects.toThrow(/class=.*\{ on: open \}.* has an object in quotes\. Write class=\{\{ on: open \}\} \(.*src\/pages\/index\.soku:4:17\)/);
  await expect(build('<p title="{ a: 1 }">a</p>')).rejects.toThrow('has an object in quotes. Write title={{ a: 1 }}, or for the text title={');
  await expect(build('<p title="{a} and {b}">a</p>', SCRIPT)).rejects.toThrow('is plain text. For a value in it, write title={`${a} and ${b}`}');
  await expect(build('<p data-a="{a +}">a</p>', SCRIPT)).rejects.toThrow('cannot compile template expression {a +}');
});
