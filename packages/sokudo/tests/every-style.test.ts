/** A component can have more than one `<style>`, and `media` on one (#298). */
import { expect, test } from 'bun:test';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';

async function compile(source: string) {
  const compiler = new ComponentCompiler(createDefaultConfig({ root: '/app' })), file = '/app/src/A.soku';
  const code = await compiler.compile(file, source), scope = ComponentCompiler.scopeHash(file, source, '/app');
  return { code, css: compiler.cssByFile.get(path.resolve(file))!.replaceAll(`.s-${scope}`, '§').replace(/\s+/g, ' ').trim() };
}
const P = '<p class="a">A</p>\n';

test('all of them are scoped, in their order, and none is in the page', async () => {
  const { code, css } = await compile(`<style>.a { color: red }</style>\n${P}<style>.b { color: blue }</style>\n<style>.b { color: green }</style>`);
  expect(css).toBe('.a§ { color: red; } .b§ { color: green; }');
  expect(code).not.toContain('<style');
});

test('they share their animations', async () => {
  const { css } = await compile(`${P}<style>.a { animation: fade 1s }</style><style>@keyframes fade { to { top: 0 } }</style>`);
  const name = /@keyframes ([\w-]+)/.exec(css)![1]!;
  expect(name).not.toBe('fade');
  expect(css).toContain(`1s ${name}`);
});

test('what one leaves open ends with it', async () => {
  for (const open of ['.a { top: 0', '@media print { .a { top: 0', '.a { top: 0 } /* a note']) {
    const { css } = await compile(`${P}<style>${open}</style><style>.b { top: 1px }</style>`);
    expect(css).toEndWith('} .b§ { top: 1px; }');
  }
});

test('media goes around the rules, and has to be text', async () => {
  expect((await compile(`${P}<style media="print">.a { top: 0 }</style><style>.a { top: 1px }</style>`)).css).toBe('@media print { .a§ { top: 0; } } .a§ { top: 1px; }');
  expect((await compile(`${P}<style media="(width >= 40rem)">.a { top: 0 }</style>`)).css).toContain('40rem) { .a§ { top: 0; } }');
  await expect(compile(`${P}<style media={when}>.a { top: 0 }</style>`)).rejects.toThrow('Write it as text: media="print" (/app/src/A.soku:2:21)');
});

test('a mistake in any of them names its line', async () => {
  await expect(compile(`${P}<style media="print">.b { top: 0 }</style>\n<style>\n.a { top: 0 }\n.b] { top: 0 }\n</style>`)).rejects.toThrow(/\(\/app\/src\/A\.soku:5:\d+\)/);
  await expect(compile(`${P}<style>.b { top: 0 }</style>\n<style>\n.a::after { content: "</style>" }\n</style>`)).rejects.toThrow('Write <\\/style> (/app/src/A.soku:4:23)');
});

test('a style inside an element stays as written', async () => {
  const { code, css } = await compile(`<svg><style>.q { fill: red }</style><path class="q" /></svg>\n<style>.a { top: 0 }</style>`);
  expect(code).toContain('.q { fill: red }');
  expect(css).toBe('.a§ { top: 0; }');
});
