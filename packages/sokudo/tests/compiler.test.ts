import { describe, test, expect } from 'bun:test';
import { TemplateTransformer, type Op } from '../src/server/template-transformer';
import { HTMLParser } from '../src/bundler/compiler/html-parser';
import { ComponentCompiler } from '../src/server/component-compiler';
import { ScriptParser } from '../src/server/script-parser';
import { createDefaultConfig } from '../src/bundler/types';

describe('Sokudo Compiler: TemplateTransformer', () => {
  const transformer = new TemplateTransformer();
  const parser = new HTMLParser();

  test('should transform Show primitive correctly', () => {
    const template = `
      <Show when={isOpen}>
        <div>Content</div>
      </Show>
    `;

    // Parse AST
    const root = parser.parse(template);

    // Mock state variables
    const stateVars = [{ name: 'isOpen', value: 'false' }];

    const result = transformer.transform(root, stateVars);

    // The markup keeps only an empty host. The condition and the branch are data for the code generator.
    expect(result.html).toBe('<pulse-show style="display:contents"></pulse-show>');
    expect(result.ops).toEqual([
      { type: 'show', path: [0], range: false, when: 'isOpen()', fallback: undefined, branch: { html: '<div>Content</div>', ops: [], ns: '' } },
    ]);
  });

  test('should transform List primitive correctly', () => {
    const template = `
      <List each={items} as="item">
        <span>{item.name}</span>
      </List>
    `;

    const root = parser.parse(template);

    const stateVars = [{ name: 'items', value: '[]' }];

    const result = transformer.transform(root, stateVars);

    expect(result.html).toBe('<pulse-list style="display:contents"></pulse-list>');
    expect(result.ops).toHaveLength(1);
    // The row's paths start at its element, so the text is its first child.
    expect(result.ops[0]).toMatchObject({
      type: 'list', path: [0], each: 'items()', key: undefined,
      row: { as: 'item', html: '<span> </span>', ops: [{ type: 'text', path: [0], code: 'item.name' }] },
    });
  });

  test('keeps list item class bindings on the item, not the page root', () => {
    const template = `
      <table>
        <List each={data} as="row" key={row.id}>
          <tr class={selected === row.id ? "danger" : ""}>
            <td>{row.id}</td>
          </tr>
        </List>
      </table>
    `;
    const root = parser.parse(template);
    const stateVars = [
      { name: 'data', value: '[]' },
      { name: 'selected', value: 'null' },
    ];
    const result = transformer.transform(root, stateVars);
    expect(result.ops.map((op) => op.type)).toEqual(['list']);
    // The browser would add the <tbody>, and a host element cannot be in it.
    expect(result.html).toBe('<table><tbody><!--[--><!--]--></tbody></table>');
    const { row } = result.ops[0] as Extract<Op, { type: 'list' }>;
    expect(row.ops[0]).toMatchObject({ type: 'attribute', path: [], name: 'class', code: 'selected() === row.id ? "danger" : ""' });
  });

  test('should transform bindings correctly', () => {
    const template = `<button onclick={increment}>Count: {count}</button>`;

    const root = parser.parse(template);

    const stateVars = [
      { name: 'count', value: '0' },
      { name: 'increment', value: '() => {}' }
    ];

    const result = transformer.transform(root, stateVars);

    // Expect event binding
    // Check HTML for event attribute (static delegation)
    expect(result.html).toContain('data-on-click=');

    // Check for Text Binding ({count})
    // "Count: " is the button's first child, and a comment keeps the two texts apart.
    expect(result.ops).toEqual([{ type: 'text', path: [0, 2], code: 'count()' }]);
    expect(result.html).toBe('<button data-on-click="p:0">Count: <!----> </button>');

    // Initial check: HTML should NOT contain legacy data-ids
    expect(result.html).not.toContain('data-bind=');
    expect(result.html).not.toContain('data-pulse-id=');
  });
});

describe('Sokudo SFC compiler', () => {
  test('emits package runtime specifiers and keeps list class bindings in-item', async () => {
    const compiler = new ComponentCompiler(
      createDefaultConfig({ build: { minify: false } }),
      new ScriptParser(),
      new TemplateTransformer(),
    );
    const source = `
<script>
const state = { data: [], selected: null };
function buildData(count) {
  const data = new Array(count);
  for (let i = 0; i < count; i++) data[i] = { id: i, label: 'x' };
  return data;
}
function select(id) { state.selected = id; }
</script>
<table><List each={state.data} as="row" key={row.id}>
  <tr class={state.selected === row.id ? "danger" : ""}>
    <td>{row.id}</td>
    <td><a onClick={() => select(row.id)}>{row.label}</a></td>
  </tr>
</List></table>
`;
    const code = await compiler.compile('App.pulse', source);
    expect(code).toContain("from 'sokudo/runtime'");
    expect(code).toContain("from 'sokudo/runtime/list'");
    expect(code).not.toContain("from '/runtime/");
    expect(code).not.toMatch(/walk\(container[\s\S]*row\.id/);
    expect(code).toContain('danger');
    expect(code).toMatch(/const data = new Array/);
    expect(code).toMatch(/data\[i\] = \{ id: i/);
    expect(code).not.toMatch(/get_data\[i\]/);
  });
});

describe('Nested template-literal class attributes', () => {
  test('class={`btn btn-${x}`} emits valid JS that terser accepts', async () => {
    const { ComponentCompiler } = await import('../src/server/component-compiler');
    const { ScriptParser } = await import('../src/server/script-parser');
    const { TemplateTransformer } = await import('../src/server/template-transformer');
    const { minify } = await import('terser');

    const src = `<script>
  const variant = 'primary';
</script>
<button class={\`btn btn-\${variant}\`}>Hi</button>`;

    const compiler = new ComponentCompiler(
      { root: process.cwd(), srcDir: 'src', outDir: 'dist' } as any,
      new ScriptParser(),
      new TemplateTransformer(),
    );
    const code = await compiler.compile('Button.pulse', src);
    // Nested template literals in class attrs must not break the emitted module.
    expect(code.includes('btn btn-')).toBe(true);
    const result = await minify(code, { module: true, compress: false, mangle: false });
    expect(result.code && result.code.length > 0).toBe(true);
  });

  test('docs/components.pulse compiles and minifies', async () => {
    const { ComponentCompiler } = await import('../src/server/component-compiler');
    const { ScriptParser } = await import('../src/server/script-parser');
    const { TemplateTransformer } = await import('../src/server/template-transformer');
    const { minify } = await import('terser');
    const { readFileSync } = await import('fs');
    const path = require('path');
    const file = path.resolve(import.meta.dir, '../../../apps/docs/src/pages/docs/components.pulse');
    const src = readFileSync(file, 'utf8');
    const compiler = new ComponentCompiler(
      { root: process.cwd(), srcDir: 'src', outDir: 'dist' } as any,
      new ScriptParser(),
      new TemplateTransformer(),
    );
    const code = await compiler.compile(file, src);
    const result = await minify(code, { module: true, compress: true, mangle: false });
    expect(result.code && result.code.length > 0).toBe(true);
  });
});
