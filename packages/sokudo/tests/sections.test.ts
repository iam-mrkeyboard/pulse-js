/** Which parts of a .pulse file are setup code and component CSS, and which are markup. */
import { describe, expect, test } from 'bun:test';
import { splitSections } from '../src/bundler/compiler/sections';
import { $, buildFixture } from './helpers/fixture';

const DATA = '<script type="application/ld+json">{"@type": "Person", "name": "Ada"}</script>';

/** [name, file, script, template, styles] */
const cases: [string, string, string, string, string?][] = [
  ['blocks around the markup', '<script>let a;</script>\n<p>{a}</p>\n<style>p {}</style>', 'let a;', '<p>{a}</p>', 'p {}'],
  ['no blocks', '<p>hi</p>', '', '<p>hi</p>'],
  ['data before the setup code', `${DATA}<script>let a;</script>`, 'let a;', DATA],
  ['a script with src', '<script src="/x.js"></script><script>let a;</script>', 'let a;', '<script src="/x.js"></script>'],
  ['src only inside another value', '<script title="no src = here">let a;</script>', 'let a;', ''],
  ['blocks inside an element', '<div><script>x()</script><style>b {}</style></div>', '', '<div><script>x()</script><style>b {}</style></div>'],
  ['TypeScript types', '<script lang="ts" type="text/typescript">let a: number;</script><p></p>', 'let a        ;', '<p></p>'],
  ['a block in a comment', '<p></p><!-- <script>old()</script> --><script>let a;</script>', 'let a;', '<p></p><!-- <script>old()</script> -->'],
  ['a block shown as text', '<code is:raw><script>x()</script></code><script>let a;</script>', 'let a;', '<code is:raw><script>x()</script></code>'],
  ['a tag in a string of the script', '<script>const t = "<style>b {}</style>";</script><p></p>', 'const t = "<style>b {}</style>";', '<p></p>'],
  ['> in an attribute', '<a title="a > b" href={x > 1 ? "/" : "#"}>x</a><script>let a;</script>', 'let a;', '<a title="a > b" href={x > 1 ? "/" : "#"}>x</a>'],
  ['a brace that is only text', '<p>:{ </p><script>let a;</script>', 'let a;', '<p>:{ </p>'],
  // Elements that HTML lets you leave open
  ['an open <p>', '<p>Hello {a}\n<script>let a;</script>', 'let a;', '<p>Hello {a}'],
  ['open <li>s', '<ul><li>One<li>Two</ul><script>let a;</script>', 'let a;', '<ul><li>One<li>Two</ul>'],
  ['an open <p> in a closed element', '<main><p>x<script>y()</script></main>', '', '<main><p>x<script>y()</script></main>'],
  // Setup code without a <script>
  ['code before the markup', 'const a = 1;\n<p>{a}</p>', 'const a = 1;', '<p>{a}</p>'],
  ['code before the markup, and a script', 'const a = 1;\n<p>{a}</p>\n<script>const b = 2;</script>', 'const a = 1;\nconst b = 2;', '<p>{a}</p>'],
  ['TypeScript before the markup', 'const a: number = 1;\n<p>{a}</p>', 'const a: number = 1;', '<p>{a}</p>'],
  ['text that has a keyword in it', 'Now let us start. <b>x</b><script>const a = 1;</script>', 'const a = 1;', 'Now let us start. <b>x</b>'],
  ['a comment at the top', '// Counter\n<script>let a;</script>\n<!-- markup --><p></p>', 'let a;', '<p></p>'],
];

describe('splitSections', () => {
  for (const [name, file, script, template, styles = ''] of cases) {
    test(name, () => {
      const parts = splitSections(file);
      expect({ script: parts.script.trim(), template: parts.template.trim(), styles: parts.styles.trim() }).toEqual({ script, template, styles });
    });
  }
});

test('JSON-LD reaches the page unchanged and survives hydration', async () => {
  const fx = await buildFixture({
    'src/pages/index.pulse': `<main>${DATA}<p>static</p></main>`,
    'src/pages/live.pulse': `<script>const [n, setN] = createSignal(1);</script>\n<main>${DATA}<button onClick={() => setN(n() + 1)}>{n}</button></main>`,
  });
  try {
    expect(fx.app()).toContain(`${DATA}<p>static</p>`);
    expect(fx.app('live')).toContain(DATA);
    expect((await fx.hydrate('live')).errors).toEqual([]);
    $('button')!.click();
    expect($('button')!.textContent).toBe('2');
    expect($('script')!.outerHTML).toBe(DATA);
  } finally {
    fx.cleanup();
  }
});

describe('where the markup starts, without a <script> (#301)', () => {
  const cases = [
    'let a = 1, b = 2;\nlet ok = a<b;|<main>{ok}</main>',
    'let a = 1, b = 2;\nconst ok = a<b && b>a|<main>{ok}</main>',
    'let m = [1];\nconst few = m.length<3\n  && m.length<9;|<p>{few}</p>',
    'for (let i = 0; i<3; i++) { run(i); }|<p>a</p>',
    'const a = "<b>x</b>";|<p>{a}</p>',
    'const a = `\n<b>x</b>\n`;|<p>{a}</p>',
    'const a = /<b>/;|<p>{a}</p>',
    'const a = 1; // <i> no|<p>{a}</p>',
    "import A from './A.soku'|<A />",
    'let a = 1|<!-- a note -->\n<p>{a}</p>',
    'const a = 1;|<my-tag\n  class="x">{a}</my-tag>',
  ];
  for (const marked of cases) test(marked.replace(/\n/g, ' '), () => {
    const [script, template] = marked.split('|') as [string, string], sections = splitSections(`${script}\n${template}`);
    expect([sections.script, sections.template]).toEqual([script, template.replace(/^<!--.*?-->\n/, '')]);
  });

  test('on the same line, and after a mistake', () => {
    expect(splitSections('const a = 1; <p>{a}</p>')).toMatchObject({ script: 'const a = 1;', template: '<p>{a}</p>' });
    expect(splitSections('let ok = a<b; let x = ;\n<p>a</p>')).toMatchObject({ script: 'let ok = a<b; let x = ;', template: '<p>a</p>' });
  });
});
