// ============================================================================
// FILE: src/server/template-codegen.ts
// Prints template blocks as plain DOM code.
//
// Each block (component root, List row, Show branch, component children) becomes:
// clone the markup, walk to the nodes it needs, then mount and bind them. The same
// code hydrates: given the server's nodes, it walks those instead of a clone.
//
// Generated names start with `_$`, so they never clash with the component's own.
// Row variables are ordinary parameters: nested blocks read them from the scope.
// Nested code is not indented: that would change multi-line strings in expressions.
// ============================================================================

import type { Block, Op, Row } from './template-transformer';

/** Runtime helpers by the name the generated code calls them. */
const HELPERS: Record<string, [name: string, from: string]> = {
  _$effect: ['createEffect', 'sokudo/runtime'],
  _$tmpl: ['tmpl', 'sokudo/runtime/dom'],
  _$text: ['textNode', 'sokudo/runtime/dom'],
  _$end: ['rangeEnd', 'sokudo/runtime/dom'],
  _$str: ['str', 'sokudo/runtime/dom'],
  _$bind: ['bind', 'sokudo/runtime/dom'],
  _$attr: ['setAttr', 'sokudo/runtime/dom'],
  _$component: ['component', 'sokudo/runtime/dom'],
  _$slot: ['slot', 'sokudo/runtime/dom'],
  _$delegate: ['delegate', 'sokudo/runtime/dom'],
  _$List: ['List', 'sokudo/runtime/list'],
  _$Show: ['Show', 'sokudo/runtime/show'],
};

/** Written as DOM properties: the attribute only sets their initial value. */
const PROPERTIES = new Set(['value', 'checked', 'disabled']);

export class TemplateCodegen {
  /** Module-level declarations of the block templates. */
  readonly templates: string[] = [];
  private readonly used = new Set<string>();
  private ids = 0;

  constructor(private readonly tag: string) {}

  /** Import statements for the helpers used so far. */
  imports(): string {
    const from = new Map<string, string[]>();
    for (const alias of this.used) {
      const [name, source] = HELPERS[alias];
      from.set(source, [...(from.get(source) || []), `${name} as ${alias}`]);
    }
    return [...from].map(([source, names]) => `import { ${names.join(', ')} } from '${source}';\n`).join('');
  }

  use(helper: string): string {
    this.used.add(helper);
    return helper;
  }

  /** The component root: `node` gets its nodes, `server` is set when they came from the server. */
  root(block: Block, server: string): { node: string; code: string } {
    const node = this.id('n');
    return { node, code: `const ${node} = ${server} || ${this.template(block)}();\n${this.body(block, node, server, false).code}` };
  }

  /** `(server) => node` for a block with several root nodes. `server` is the first of them on the server's page. */
  fragment(block: Block): string {
    const server = this.id('s'), node = this.id('n');
    const { code } = this.body(block, node, server, true, `(${server} || ${node}.firstChild)`);
    const html = this.template(block, true);
    return code
      ? `(${server}) => {\nconst ${node} = ${server} ? ${server}.parentNode : ${html}();\n${code}return ${node};\n}`
      : `(${server}) => ${server} || ${html}()`;
  }

  private row(row: Row): string {
    const server = this.id('s'), node = this.id('n');
    const { code, root } = this.body(row, node, server, true);
    // Delegated events find the row on its element.
    const outer = row.outer ? `, p: [${this.rows.slice(0, -1).map((r) => r.as).join(', ')}]` : '';
    const index = row.as === 'index' ? this.id('i') : 'index';
    const context = row.context ? `${root}.__pctx = { t: '${this.tag}', v: ${row.as}, i: ${index}${outer} };\n` : '';
    const from = `${server} || ${this.template(row, row.fragment)}()`;
    return `(${row.as}, ${index}, ${server}) => {\nconst ${node} = ${from};\n${code}${context}return ${root};\n}`;
  }

  /** Rows around the block being printed, outermost first. */
  private readonly rows: Row[] = [];

  /** `first` finds the block's first node when it is not the first child of `node`. */
  private body(block: Block, node: string, server: string, nested: boolean, first?: string): { code: string; root: string } {
    const { code: walk, nodeAt } = this.walk(block.ops, node, first);
    let root = node, mounts = '', bindings = '';
    // Bindings come last: <select value={x}> needs its <option> rows to exist.
    for (const op of block.ops) {
      const target = nodeAt(op.path);
      switch (op.type) {
        case 'text':
          bindings += this.effect(`${target}.data = ${this.use('_$str')}(${op.code});`, nested, target);
          break;
        case 'attribute':
          bindings += this.effect(this.attribute(op, target), nested);
          break;
        case 'list': {
          this.rows.push(op.row);
          const row = this.row(op.row);
          this.rows.pop();
          const key = op.key ? `\n  key: (${op.row.as}${op.row.as === 'index' ? '' : ', index'}) => (${op.key}),` : '';
          mounts += `${this.use('_$List')}({\n  ${this.place(op.range, target)},\n  each: () => (${op.each}),${key}\n  adopt: true,\n  children: ${row},\n});\n`;
          break;
        }
        case 'show':
          mounts += `${this.use('_$Show')}({\n  ${this.place(op.range, target)},\n  when: () => (${op.when}),\n  adopt: true,\n  children: ${this.fragment(op.branch)},\n${
            op.fallback ? `  fallback: ${this.fallback(op.fallback)},\n` : ''}});\n`;
          break;
        case 'component': {
          const props = op.children ? [...op.props, `children: ${this.fragment(op.children)}`] : op.props;
          const call = `${this.use('_$component')}(${target}, ${op.name}, {${props.length ? ` ${props.join(', ')} ` : ''}}, ${server});\n`;
          if (op.path.length) mounts += call;
          else {
            // The row is the component: its element replaces the placeholder.
            root = this.id('n');
            mounts += `const ${root} = ${call}`;
          }
          break;
        }
        case 'slot':
          mounts += `${this.use('_$slot')}(${target}, props.children${op.fallback ? ` || (${this.fragment(op.fallback)})` : ''}, ${server});\n`;
      }
    }
    return { code: walk + mounts + bindings, root };
  }

  /** Where a List or Show goes: into a host element, or between two comments. */
  private place(range: boolean, target: string): string {
    return range ? `start: ${target},\n  end: ${this.rangeEnd(target)}` : `host: ${target}`;
  }

  private rangeEnd(start: string): string {
    return start.replace('n', 'e');
  }

  /** At the top level a failing binding fails the component. Inside a block it must not take the block with it. */
  private effect(statement: string, nested: boolean, text = ''): string {
    return nested
      ? `${this.use('_$bind')}(() => { ${statement} }${text && `, ${text}`});\n`
      : `${this.use('_$effect')}(() => { ${statement} });\n`;
  }

  private attribute({ name, code, svg }: Extract<Op, { type: 'attribute' }>, target: string): string {
    if (PROPERTIES.has(name)) return `${target}.${name} = (${code});`;
    // An SVG element's className is read-only.
    if (name === 'class' && !svg) return `${target}.className = (${code}) ?? '';`;
    return `${this.use('_$attr')}(${target}, ${JSON.stringify(name)}, (${code})${name === 'class' ? " ?? ''" : ''});`;
  }

  private fallback(code: string): string {
    const server = this.id('s'), text = this.id('n');
    return `(${server}) => {\n  const ${text} = ${server} || document.createTextNode('');\n  ${this.effect(`${text}.data = ${this.use('_$str')}(${code});`, true, text)}  return ${text};\n}`;
  }

  private template({ html, ns }: Block, fragment = false): string {
    const id = this.id('t');
    // Parsed on its own, <circle> would be an unknown HTML element. The runtime removes the wrapper.
    if (ns) html = `<${ns}>${html}</${ns}>`;
    this.templates.push(`const ${id} = ${this.use('_$tmpl')}(\`${escapeTemplate(html)}\`${ns ? `, ${fragment}, true` : fragment ? ', true' : ''});\n`);
    return id;
  }

  private id(kind: string): string {
    return `_$${kind}${this.ids++}`;
  }

  /**
   * Walk from `root` to every node the operations use, in document order and before
   * anything changes the tree. A node used once is written in place.
   */
  private walk(ops: Op[], root: string, first = `${root}.firstChild`): { code: string; nodeAt: (path: number[]) => string } {
    interface Step { children: Map<number, Step>; text: boolean; range: boolean; target: boolean; name: string }
    const step = (): Step => ({ children: new Map(), text: false, range: false, target: false, name: '' });
    const tree = step();
    tree.name = root;
    for (const op of ops) {
      let at = tree;
      for (const index of op.path) {
        if (!at.children.has(index)) at.children.set(index, step());
        at = at.children.get(index)!;
      }
      at.target = true;
      if (op.type === 'text') at.text = true;
      if ((op.type === 'list' || op.type === 'show') && op.range) at.range = true;
    }

    let code = '';
    const visit = (parent: Step, from: string, first: string) => {
      const children = [...parent.children].sort(([a], [b]) => a - b);
      let prev = '', prevIndex = 0;
      // Counting from the start only works while nothing before has a changing number of nodes.
      let countable = first === `${from}.firstChild`;
      children.forEach(([index, child], i) => {
        const steps = prev ? index - prevIndex : index;
        let node = steps > 4 && countable ? `${from}.childNodes[${index}]`
          : (prev || first) + '.nextSibling'.repeat(steps);
        // The server's HTML has no text node where the text was empty.
        if (child.text) node = `${this.use('_$text')}(${from}, ${node})`;
        if (child.target || child.children.size > 1 || needsParent(child) || i < children.length - 1) {
          child.name = this.id('n');
          code += `const ${child.name} = ${node};\n`;
          node = child.name;
        }
        visit(child, node, `${node}.firstChild`);
        prev = node;
        prevIndex = index;
        if (child.range) {
          prev = this.rangeEnd(node);
          prevIndex++;
          code += `const ${prev} = ${this.use('_$end')}(${node});\n`;
          countable = false;
        }
      });
    };
    /** The lookup of a text child names its parent twice. */
    const needsParent = (node: Step) => [...node.children.values()].some((c) => c.text);
    visit(tree, root, first);

    return {
      code,
      nodeAt: (path) => {
        let at = tree;
        for (const index of path) at = at.children.get(index)!;
        return at.name;
      },
    };
  }
}

/** Escape a string for a JS template literal. */
export function escapeTemplate(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
}
