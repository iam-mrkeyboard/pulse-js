/** Component CSS: selectors, animations and mistakes, and which elements the rules reach. */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { scopeCss, scopeDeclarations } from '../src/bundler/compiler/scope-css';
import { ComponentCompiler } from '../src/server/component-compiler';
import { createDefaultConfig } from '../src/bundler/types';
import { buildFixture, $, type Fixture } from './helpers/fixture';

const short = (css: string) => scopeCss(css, 's-1').css.replace(/\s+/g, ' ');

describe('selectors', () => {
  const cases: [name: string, from: string, to: string][] = [
    ['the element it styles', '.card > p', '.card > p.s-1'],
    ['before a state', 'a:hover', 'a.s-1:hover'],
    ['before a pseudo-element', 'li::after', 'li.s-1:after'],
    ['a pseudo-element alone', '::selection', '.s-1::selection'],
    ['everything', '*', '.s-1'],
    ['a comma inside :is()', '.x:is(.y, .z) > a', '.x:is(.y, .z) > a.s-1'],
    ['a comma in the list', 'h1, h2', 'h1.s-1, h2.s-1'],
    ['a comma in a string', 'a[title="b, c"]', 'a[title="b, c"].s-1'],
    [':global() at the end', '.a :global(.b)', '.a.s-1 .b'],
    [':global() at the start', ':global(.dark) p', '.dark p.s-1'],
    [':global() alone', ':global(.a .b:hover)', '.a .b:hover'],
    [':global() with a state', ':global(.a):hover', '.a:hover'],
    [':global() on an element of the component', '.a:global(.b)', '.a.s-1.b'],
    ['the document', 'html, body, :root', 'html, body, :root'],
    ['below the document', 'body.dark h1', 'body.dark h1.s-1'],
  ];
  test.each(cases)('%s', (_, from, to) => expect(short(`${from} { top: 0 }`)).toBe(`${to} { top: 0; }`));

  test('nested rules', () => {
    expect(short('.a { &:hover { top: 1px } & p { top: 2px } h2 { top: 3px } .dark & { top: 4px } :global(.g) { top: 5px } }'))
      .toBe('.a.s-1 { &:hover { top: 1px; } & p.s-1 { top: 2px; } & h2.s-1 { top: 3px; } .dark & { top: 4px; } & .g { top: 5px; } }');
  });

  test('rules inside @media, @supports, @container and @layer', () => {
    for (const rule of ['@media print', '@supports (color: red)', '@container (width >= 1px)', '@layer x']) expect(short(`${rule} { p { top: 0 } }`)).toBe(`${rule} { p.s-1 { top: 0; } }`);
  });

  test('CSS that is all global asks for no scope class', () => {
    expect(scopeCss(':global(p) { top: 0 } body { margin: 0 }', 's-1').usesScope).toBe(false);
    expect(scopeCss(':global(p) { top: 0 } p { margin: 0 }', 's-1').usesScope).toBe(true);
  });
});

describe('animations', () => {
  const used = (declaration: string) => short(`.a { ${declaration} } @keyframes fade { to { color: var(--c, red) } } @keyframes "spin" { to { top: 0 } }`);

  test('names and their uses get the scope', () => {
    const css = used('animation: 1s ease fade, spin 2s, other 3s');
    expect(css).toContain('animation: 1s fade-s-1, 2s spin-s-1, 3s other;');
    expect(css).toContain('@keyframes fade-s-1 { to { color: var(--c, red); } }');
    expect(css).toContain('@keyframes spin-s-1');
    expect(used('animation-name: fade, "spin"')).toContain('animation-name: fade-s-1, spin-s-1;');
    expect(used('animation: fade var(--time)')).toContain('animation: fade-s-1 var(--time);');
    expect(used('transition: fade 1s')).toContain('transition: fade 1s;');
  });

  test('-global- keeps the name for the whole page', () => {
    expect(short('@keyframes -global-fade { to { top: 0 } } p { animation: fade 1s }')).toBe('@keyframes fade { to { top: 0; } } p.s-1 { animation: 1s fade; }');
  });

  test('in a style attribute', () => {
    expect(scopeDeclarations('animation: fade 1s; color: red', new Set(['fade']), 's-1')).toBe('color:red;animation:1s fade-s-1');
    expect(scopeDeclarations('color: red', new Set(['fade']), 's-1')).toBe('color: red');
  });
});

test('CSS is written for current browsers', () => {
  expect(short('p { -webkit-backdrop-filter: blur(1px); backdrop-filter: blur(1px); user-select: none }')).toContain('-webkit-backdrop-filter: blur(1px); backdrop-filter: blur(1px); -webkit-user-select: none; user-select: none;');
  // In the shorthand, a timeline makes the whole declaration invalid.
  expect(short('p { animation: a 1s; animation-timeline: view() }')).toContain('animation: 1s a; animation-timeline: view();');
  expect(short('p { color: oklch(60% .2 30); & b { top: 0 } }')).toBe('p.s-1 { color: oklch(60% .2 30); & b.s-1 { top: 0; } }');
});

describe('mistakes', () => {
  const compile = (style: string) => new ComponentCompiler(createDefaultConfig({ root: '/p' })).compile('/p/A.pulse', `<p>a</p>\n\n<style>\n${style}\n</style>\n`);

  test('CSS that is not valid stops the build, and says where it is', async () => {
    await expect(compile('  p { top: 0 }\n  ..a { top: 0 }')).rejects.toThrow(/the CSS is not valid: .*class selector.* \(\/p\/A\.pulse:5:4\)/);
    await expect(compile('  :global .a { top: 0 }')).rejects.toThrow(/write the selector inside the parentheses: :global\(\.name\) \(\/p\/A\.pulse:4:4\)/);
  });

  test('a selector that no browser knows gives a warning', async () => {
    const warnings: string[] = [], warn = console.warn;
    console.warn = (message: string) => { warnings.push(message); };
    try { await compile('  p:deep(b) { top: 0 }'); } finally { console.warn = warn; }
    expect(warnings).toEqual([expect.stringMatching(/'deep' is not recognized.*\(\/p\/A\.pulse:4:\d+\)/)]);
  });
});

describe('on a page', () => {
  let fx: Fixture;
  beforeAll(async () => {
    fx = await buildFixture({
      'src/components/Child.pulse': '<div class={props.class}><p class="inner">child</p><slot /></div>\n<style>.inner { top: 1px } @keyframes move { to { opacity: 0 } } p { animation: move 1s }</style>\n',
      'src/components/Plain.pulse': '<p class="plain">no CSS</p>\n',
      'src/pages/index.pulse': `<script>
  import Child from '../components/Child.pulse';
  import Plain from '../components/Plain.pulse';
  const [n, setN] = createSignal(0);
  const [rows] = createSignal(['a']);
</script>
<main><p class="own">page</p><Child class="given"><p class="passed">{n}</p></Child><Child class={n() ? 'odd' : undefined} /><Plain />
<ul><List each={rows} as="row"><li>{row}</li></List></ul><Show when={n() > 0}><b>shown</b></Show><button style="animation: move 2s" onClick={() => setN(n() + 1)}>go</button></main>
<style>p { color: red } .given { top: 2px } @keyframes move { to { scale: 2 } } main > .inner, main .inner { top: 9px } li, b { top: 3px }</style>
`,
    });
  });
  afterAll(() => fx?.cleanup());

  const css = () => fs.readFileSync(path.join(fx.dist, fx.html().match(/href="(\/assets\/[^"]+\.css)"/)![1]), 'utf8');
  /** The elements of the page that a rule of the page component reaches. */
  const reached = (selector: string) => Array.from(document.querySelectorAll(css().split('}').map((rule) => rule.split('{')[0].trim()).find((s) => s.startsWith(selector))!));

  test("rules reach the component's own elements, in rows, branches and what it passes to a child", async () => {
    expect((await fx.hydrate()).errors).toEqual([]);
    ($('button') as HTMLElement).click();
    expect(reached('li.').map((el) => el.localName)).toEqual(['li', 'b']);
    expect(css()).toMatch(/\np\.s-\w+ \{\s+color: red/);
    const scope = css().match(/\np\.(s-\w+) \{\s+color: red/)![1];
    expect(Array.from(document.querySelectorAll(`p.${scope}`)).map((el) => el.className.split(' ')[0])).toEqual(['own', 'passed']);
  });

  test('rules do not reach a child component', () => {
    const rule = css().match(/main > (\.inner\.s-\w+), main \.inner/)![1];
    expect(document.querySelectorAll('.inner').length).toBe(2);
    expect(document.querySelectorAll(rule).length).toBe(0);
    expect($('.plain')!.className).toBe('plain');
  });

  test('a class given to a component brings its rules with it', () => {
    expect(reached('.given').map((el) => el.localName)).toEqual(['div']);
    const second = document.querySelectorAll('main > div')[1];
    expect(second.className).toMatch(/^odd s-\w+ s-\w+$/);
  });

  test('two animations with one name stay apart', () => {
    const names = [...css().matchAll(/@keyframes (\S+)/g)].map((m) => m[1]);
    expect(names.length).toBe(2);
    expect(new Set(names).size).toBe(2);
    expect(css()).toMatch(new RegExp(`:not\\(#_#_#_\\)\\{animation:2s ${names[1]}\\}`));
  });

  test("the page's rules come after those of its components", () => {
    expect(css().indexOf('.inner')).toBeLessThan(css().indexOf('.given'));
  });
});
