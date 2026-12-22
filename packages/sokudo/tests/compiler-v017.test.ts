/**
 * v0.17 compiler fixes: page classifier, script declarations, template parsing.
 */
import { describe, test, expect } from 'bun:test';
import { usesReactiveScript } from '../src/bundler/dependency-analyzer';
import { HTMLParser } from '../src/bundler/compiler/html-parser';
import { UnifiedParser } from '../src/bundler/compiler/unified-parser';

describe('classifier: usesReactiveScript', () => {
  test('plain data is not reactive', () => {
    expect(usesReactiveScript(`let posts = [{ id: 1, title: 'a' }];\nconst year = 2026;`)).toBe(false);
    expect(usesReactiveScript(`import Nav from './Nav.pulse';\nlet title = "createSignal() in a string";`)).toBe(false);
  });
  test('signals, effects, lifecycle, state and browser APIs are reactive', () => {
    expect(usesReactiveScript(`const [c, setC] = createSignal(0);`)).toBe(true);
    expect(usesReactiveScript(`createEffect(() => {});`)).toBe(true);
    expect(usesReactiveScript(`onCleanup(() => {});`)).toBe(true);
    expect(usesReactiveScript(`const t = localStorage.getItem('t');`)).toBe(true);
    expect(usesReactiveScript(`setTimeout(() => {}, 10);`)).toBe(true);
  });
  test('untokenizable script is treated as reactive (safe default)', () => {
    expect(usesReactiveScript("let x = 'unterminated")).toBe(true);
  });
});

describe('HTMLParser: raw text, comments, whitespace', () => {
  const parse = (s: string) => new HTMLParser().parse(s) as any;
  test('<pre>/<code> children are parsed (expressions interpolate)', () => {
    const code = parse('<pre><code>{code}</code></pre>').children[0].children[0];
    expect(code.children).toEqual([{ type: 'expression', content: 'code', at: 12 }]);
  });
  test('markup that HTML allows', () => {
    const show = (n: any): string => n.type === 'text' ? n.content : `<${n.tag}${[...n.attributes].map(([k, v]) => ` ${k}=${v}`).join('')}>${n.children.map(show).join('')}</>`;
    const cases = {
      'a < b, 1 <2': 'a < b, 1 <2',
      '<ul><li>a<li>b</ul>': '<ul><li>a</><li>b</></>',
      '<table><tr><td>1<td>2<tr><td>3</table>': '<table><tr><td>1</><td>2</></><tr><td>3</></></>',
      '<picture><source src=/a/b.png><img src=c></picture>': '<picture><source src=/a/b.png></><img src=c></></>',
      '<i data-a_b="1" x.y @z hidden/>': '<i data-a_b=1 x.y= @z= hidden=></>',
      '<!DOCTYPE html><DIV>a</div>': '<DIV>a</>',
    };
    for (const [html, tree] of Object.entries(cases)) expect(parse(html).children.map(show).join('')).toBe(tree);
  });
  test('is:raw keeps children as literal text and is stripped', () => {
    const code = parse('<code is:raw>{a} <b>{c}</b></code>').children[0];
    expect(code.attributes.has('is:raw')).toBe(false);
    expect(code.children.length).toBe(1);
    expect(code.children[0]).toMatchObject({ type: 'text', content: '{a} <b>{c}</b>' });
  });
  test('comments are dropped from the tree', () => {
    const root = parse('<div><!-- note --><p>x</p></div>');
    expect(root.children[0].children.map((c: any) => c.tag)).toEqual(['p']);
  });
  test('a space after an inline element is kept; block-level indentation is dropped', () => {
    const p = parse('<div>\n  <p><strong>v0.17</strong> — a release</p>\n</div>').children[0];
    expect(p.children.length).toBe(1);
    expect(p.children[0].children[1]).toEqual({ type: 'text', content: ' — a release' });
  });
  test('<pre> keeps whitespace verbatim', () => {
    const pre = parse('<pre>  a\n    b\n</pre>').children[0];
    expect(pre.children).toEqual([{ type: 'text', content: '  a\n    b\n' }]);
  });
});

describe('UnifiedParser: leading comments before the template', () => {
  test('// and <!-- --> header comments are not part of the template', () => {
    const ast: any = new UnifiedParser().parse(`// ===\n// header\n<!-- note -->\n<script>\n  let a = 1;\n</script>\n<p>{a}</p>\n`, 'x.pulse');
    expect(ast.template.code).not.toContain('header');
    expect(ast.template.code).not.toContain('note');
    expect(ast.template.code.trim()).toBe('<p>{a}</p>');
  });
});
