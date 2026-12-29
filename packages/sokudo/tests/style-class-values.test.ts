/** `style` and `class` from an object or array (#198, #70), and styles that the server's page keeps as they are written. */
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { givesText } from '../src/server/expression';
import { ensureSSRDom } from '../src/server/ssr';
import { isDeclaration } from '../src/server/template-transformer';
import { buildFixture } from './helpers/fixture';

/** Build and use a page. `styles` are those of the server's page, `look` reads the page before and after a click. */
const use = async <T>(script: string, markup: string, look: () => T, files: Record<string, string> = {}) => {
  const fx = await buildFixture({ ...files, 'src/pages/index.pulse': `<script>\n  const [on, setOn] = createSignal(true);\n${script}\n</script>\n<main>${markup}<button onClick={() => setOn(!on())}>b</button></main>` });
  try {
    const html = fx.html(), css = /href="(\/assets\/[^"]+\.css)"/.exec(html)?.[1], rules = css ? fs.readFileSync(path.join(fx.dist, css), 'utf8') : '';
    const styles = [...html.matchAll(/class="(?:[^"]* )?(pd-\w+)/g)].map(([, name]) => new RegExp(`\\.${name}:not\\(#_#_#_\\)\\{([^]*?)\\}\\n?(?=\\.|$)`).exec(rules)?.[1].replace(/;(?=[-\w]+:)/g, '; '));
    const { errors } = await fx.hydrate();
    const before = look();
    document.querySelector('button')!.click();
    return { html, styles, errors, before, after: look() };
  } finally {
    fx.cleanup();
  }
};
const styleOf = (selector = 'p') => () => document.querySelector(selector)!.getAttribute('style');
const classes = () => [...document.querySelectorAll('main [id]')].map((el) => `${el.id}: ${el.getAttribute('class')}`);

test('a style object follows its signals, and leaves out what is empty', async () => {
  const { styles, errors, before, after } = await use('', "<p style={{ color: on() ? 'red' : 'blue', fontSize: '12px', '--maxWidth': 4, WebkitLineClamp: 2, margin: null, padding: undefined, border: on() && '1px solid', opacity: 0, top: '' }}>x</p>", styleOf());
  const rest = (color: string, border = '') => `color: ${color}; font-size: 12px; --maxWidth: 4; -webkit-line-clamp: 2;${border} opacity: 0`;
  expect({ styles, errors, before, after }).toEqual({ styles: [rest('red', ' border: 1px solid;')], errors: [], before: rest('red', ' border: 1px solid;'), after: rest('blue') });
});

test('an object from anywhere, and !important', async () => {
  const { styles, before, after } = await use("  import Box from '../Box.pulse';\n  const look = () => (on() ? { color: 'red !important' } : 'color: tan');", '<Box style={look()} />', styleOf('b'), { 'src/Box.pulse': '<b style={props.style}>x</b>' });
  expect([styles, before, after]).toEqual([['color: red !important'], 'color: red !important', 'color: tan']);
});

test('a value cannot add another property', async () => {
  const { styles, before } = await use("  const evil = ['red; position: fixed', 'red } main { display: none', 'red /*'];", '<List each={evil} as="x"><p style={{ color: x, top: \'1px\' }}>x</p></List><i style={\'left: 1px; color: \' + evil[1]}>y</i>', styleOf());
  expect([styles, before]).toEqual([['top: 1px', 'top: 1px', 'top: 1px', 'left: 1px'], 'top: 1px']);
});

test('the page from the server has the values that only a browser knows', async () => {
  const { styles, before } = await use('', "<p style={(on() ? 'color: oklch(60% 0.2 30)' : '') + '; width: clamp(1rem, 5vw, 3rem)'}>x</p><i style={{ color: 'light-dark(red, tan)', background: 'url(\"data:image/svg+xml;utf8,<svg/>\")' }}>y</i>", styleOf());
  expect(styles).toEqual(['color: oklch(60% 0.2 30); width: clamp(1rem, 5vw, 3rem)', 'color: light-dark(red, tan); background: url("data:image/svg+xml;utf8,<svg/>")']);
  expect(before).toBe('color: oklch(60% 0.2 30); width: clamp(1rem, 5vw, 3rem)');
});

test('what a declaration is', () => {
  for (const good of ['color: red', '--x: {a:b}', '-webkit-x:1', "content: '}'", 'content: "\\""', 'a: url(x;y)', 'color: red /* } */', 'color: red !important', 'width: calc((1px + 2px) * 3)']) expect([good, isDeclaration(good)]).toEqual([good, true]);
  for (const bad of ['', 'color', 'color:', 'color: !important', ': red', '1x: 2', 'color: red }', 'color: (', 'color: (]', 'color: )', "content: 'x", 'content: "a\nb"', 'color: red /*', 'color: red\\', 'color: red; top: 1px']) expect([bad, isDeclaration(bad)]).toEqual([bad, false]);
});

test('the DOM of the server keeps styles like a browser does', () => {
  ensureSSRDom();
  const el = document.createElement('p');
  el.style.color = 'red';
  el.style.setProperty('COLOR', 'oklch(1 0 0)');
  el.style.setProperty('width', '1px', 'important');
  el.style.setProperty('--a', '1; color: tan');
  expect([el.getAttribute('style'), el.style.getPropertyValue('color'), el.style.getPropertyValue('width'), el.style.getPropertyValue('--a')]).toEqual(['COLOR: oklch(1 0 0); width: 1px !important', 'oklch(1 0 0)', '1px', '']);
  el.style.color = el.style.width = '';
  expect(el.hasAttribute('style')).toBe(false);
  el.style.margin = '1px';
  expect(el.style.getPropertyValue('margin-top')).toBe('1px');
});

test('a class from an object, an array or both, with and without a static class', async () => {
  const { errors, html, before, after } = await use("  import Card from '../Card.pulse';\n  const list = () => ['x', on() && 'y', [null, { z: !on() }]];\n  const none = undefined;", [
    '<a id="a" class={{ hot: on(), cold: !on(), both: true }}></a>', '<a id="b" class={[\'one\', on() ? \'on\' : \'off\']}></a>', '<a id="c" class="base" class={list()}></a>',
    '<a id="d" class={none}></a>', '<svg><g id="e" class={{ hot: on() }}></g></svg>', '<a id="f" class={on() ? \'t\' : { u: true }}></a>',
    '<Card class={{ hot: on() }} name="g" /><Card class="base" class={{ hot: on() }} name="h" /><Card name="i" /><Card class={none} name="j" />',
    '<List each={[1, 2]} as="x"><a id={x} class={{ first: x === 1, on: on() }}></a></List>',
  ].join(''), classes, { 'src/Card.pulse': "<script>\n  const { class: given = 'default', name } = props;\n</script>\n<a id={name} class={given}></a>" });
  expect(errors).toEqual([]);
  expect(before).toEqual(['a: hot both', 'b: one on', 'c: x y base', 'd: ', 'e: hot', 'f: t', 'g: hot', 'h: hot base', 'i: default', 'j: default', '1: first on', '2: on']);
  expect(after).toEqual(['a: cold both', 'b: one off', 'c: x z base', 'd: ', 'e: ', 'f: u', 'g: ', 'h: base', 'i: default', 'j: default', '1: first', '2: ']);
  for (const text of ['class="hot both"', 'class="x y base"', 'class="hot base"']) expect(html).toContain(text);
});

test('a component with a <style> of its own, in a page with one', async () => {
  const card = "<script>\n  const { class: given = 'default', name } = props;\n</script>\n<a id={name} class={given}></a>\n<style>a { color: tan }</style>";
  const page = "<script>\n  import Card from '../Card.pulse';\n  const none = undefined;\n</script>\n<main><a id=\"a\" class={{ hot: true, no: false }}></a><Card class={{ hot: true }} name=\"b\" /><Card class={!none && 't'} name=\"c\" /><Card class={none} name=\"d\" /><Card class={[none]} name=\"e\" /></main>\n<style>.hot { color: red }</style>";
  const fx = await buildFixture({ 'src/Card.pulse': card, 'src/pages/index.pulse': page });
  const scopes: string[] = [], found = [...fx.html().matchAll(/<a([^>]*)>/g)].map(([, text]) => {
    const names = /class="([^"]*)"/.exec(text)![1].split(' ');
    for (const name of names) if (/^s-/.test(name) && !scopes.includes(name)) scopes.push(name);
    return `${/id="(\w)"/.exec(text)![1]}: ${names.map((name) => (/^s-/.test(name) ? 'xy'[scopes.indexOf(name)] : name)).sort().join(' ')}`;
  });
  // x: the page, whose rules reach what it passes. y: the card.
  expect(found).toEqual(['a: hot x', 'b: hot x y', 'c: t x y', 'd: default y', 'e: x y']);
  fx.cleanup();
});

test('whether an expression gives text', () => {
  for (const text of ["'a'", '`a ${b}`', "a + 'b'", "on() ? 'a' : ''", "on() && 'a'", "'a' || 'b'", 'null', 'undefined', "x.join(' ')", "(a ? 'b' : null)", '!a', "'ab'.slice(1)"]) expect([text, givesText(text)]).toEqual([text, true]);
  for (const other of ['a', 'a()', 'a.b', '{ a: 1 }', '[a]', "a || 'b'", "a ?? 'b'", "a ? b : 'c'", "a ? 'c' : b", 'a && b', 'a.slice(1)', "a.b('c')", "a[join]()", 'a)']) expect([other, givesText(other)]).toEqual([other, false]);
});

test('a value that does nothing is reported while developing', async () => {
  const { setStyle } = await import('../src/runtime/dom');
  const { warn } = console, said: string[] = [];
  console.warn = (...args) => { said.push(args.join(' ')); };
  try {
    setStyle(document.createElement('p'), { color: 'red', width: 'a;b', height: '', top: null });
  } finally { console.warn = warn; }
  expect(said).toEqual(['[Sokudo] The style width: a;b does nothing, because the browser does not accept it.']);
});
