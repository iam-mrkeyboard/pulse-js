// ============================================================================
// FILE: src/server/template-codegen.ts
// Prints template blocks as plain DOM code.
//
// Each block (component root, List row, Show branch, component children) becomes:
// clone the markup, walk to the nodes it needs, then mount and bind them. The same
// code hydrates: given the server's nodes, it walks those instead of a clone.
//
// Generated names start with `_$`, so they never clash with the component's own.
// Row variables are ordinary parameters: nested blocks read them from the scope. When a
// row gets another item, its own bindings write what differs, and nested parts that
// follow the row run again.
// Nested code is not indented: that would change multi-line strings in expressions.
// ============================================================================

import { CALLING, TOUCH, WORK } from './changes';
import { SEE, STARTER } from './effect-reads';
import { functionIn, givesText, inspectExpression } from './expression';
import { INSIDE } from './scope';
import { IDENT_RE, type Block, type Op, type Row, type Unit } from './template-transformer';

/** Runtime helpers by the name the generated code calls them. */
const HELPERS: Record<string, [name: string, from: string]> = {
  _$effect: ['createEffect', 'sokudo/runtime'],
  _$memo: ['createMemo', 'sokudo/runtime'],
  _$const: ['createConst', 'sokudo/runtime'],
  _$made: ['createMade', 'sokudo/runtime'],
  _$in: ['within', 'sokudo/runtime'],
  _$touch: ['touch', 'sokudo/runtime'],
  _$calling: ['calling', 'sokudo/runtime'],
  _$errors: ['followErrors', 'sokudo/runtime'],
  _$prop: ['prop', 'sokudo/runtime/dom'],
  _$tmpl: ['tmpl', 'sokudo/runtime/dom'],
  _$unwrap: ['unwrap', 'sokudo/runtime/dom'],
  _$text: ['textNode', 'sokudo/runtime/dom'],
  _$end: ['rangeEnd', 'sokudo/runtime/dom'],
  _$str: ['str', 'sokudo/runtime/dom'],
  _$now: ['now', 'sokudo/runtime/dom'],
  _$bind: ['bind', 'sokudo/runtime/dom'],
  _$fail: ['fail', 'sokudo/runtime/dom'],
  _$follow: ['follow', 'sokudo/runtime'],
  _$attr: ['setAttr', 'sokudo/runtime/dom'],
  _$style: ['setStyle', 'sokudo/runtime/dom'],
  _$class: ['classText', 'sokudo/runtime/dom'],
  _$url: ['safeUrl', 'sokudo/runtime/dom'],
  _$field: ['setField', 'sokudo/runtime/dom'],
  _$option: ['setOption', 'sokudo/runtime/dom'],
  _$bindField: ['bindField', 'sokudo/runtime/dom'],
  _$select: ['setSelect', 'sokudo/runtime/dom'],
  _$word: ['setWord', 'sokudo/runtime/dom'],
  _$component: ['component', 'sokudo/runtime/dom'],
  _$slot: ['slot', 'sokudo/runtime/dom'],
  _$delegate: ['delegate', 'sokudo/runtime/dom'],
  _$around: ['around', 'sokudo/runtime/dom'],
  _$List: ['List', 'sokudo/runtime/list'],
  _$Show: ['Show', 'sokudo/runtime/show'],
  _$when: ['when', 'sokudo/runtime/when'],
  _$written: ['createWritten', 'sokudo/runtime/when'],
  _$see: ['see', 'sokudo/runtime'],
  _$starter: ['starter', 'sokudo/runtime'],
  _$work: ['workFor', 'sokudo/runtime'],
};


interface RowInScope {
  as: string;
  index: string;
  /** The variable that holds the row. */
  self: string;
  /** Handlers find it on an element. */
  context: boolean;
  /** Code outside the row's own bindings reads its variables. */
  followed: boolean;
  usesIndex: boolean;
}

export class TemplateCodegen {
  /** Module-level declarations of the block templates. */
  readonly templates: string[] = [];
  private readonly used = new Set<string>();
  private ids = 0;
  private readonly cheap: Set<string>;

  /**
   * `reads`: functions that only read state (signals, memos, selectors). `props`: the same
   * for props, which can report a change and still give the same value. `followsInside`: an object
   * can be the same one, and have changed inside.
   */
  constructor(private readonly reads = new Set<string>(), props: string[] = [], private readonly followsInside = false) {
    this.cheap = new Set([...reads, ...props, INSIDE]);
  }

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

  /** Use what compiled code calls. Gives what the file does when it is loaded. */
  useIn(code: string): string {
    const used = ['_$prop', '_$memo', '_$const', '_$made', '_$when', '_$written', SEE, STARTER, WORK, INSIDE, TOUCH, CALLING].filter((helper) => new RegExp(`${helper.replace('$', '\\$')}\\b`).test(code));
    used.forEach((helper) => this.use(helper));
    return used.includes(TOUCH) || used.includes(CALLING) ? `${this.use('_$errors')}();\n` : '';
  }

  /**
   * The component root. `node` is its element or the comment that opens its range, `result`
   * what the component returns, and `server` is set when hydrating the server's nodes.
   */
  root(block: Unit, server: string): { node: string; code: string; result: string } {
    const { node, start, code } = this.take(block, server);
    return { node: start, code: code + this.body(block, node, server, false, start).code, result: start === node ? node : `${server} || ${node}` };
  }

  /**
   * Take the server's nodes, or a fresh copy. `start` is the block's element, or the comment
   * that opens its range. Paths lead from `node`: that element, or what holds the range.
   */
  private take(block: Unit, server: string): { node: string; start: string; code: string } {
    const node = this.id('n');
    if (block.root !== 'range') return { node, start: node, code: `const ${node} = ${server} || ${this.template(block)}();\n` };
    const start = this.id('n');
    return { node, start, code: `const ${node} = ${server} ? ${server}.parentNode : ${this.template(block, true)}(), ${start} = ${server} || ${node}.firstChild;\n` };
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

  /** Rows around the code being printed, outermost first. */
  private readonly rows: RowInScope[] = [];

  /** `(item, index, server, row) => node`. The runtime runs `row.fn` now, and again for another item. */
  private row(row: Row): { code: string; usesIndex: boolean } {
    const server = this.id('s'), self = this.id('r');
    const index = row.as === row.index ? this.id('i') : row.index;
    const scope: RowInScope = { as: row.as, index: row.index, self, context: row.context, followed: false, usesIndex: false };
    this.rows.push(scope);
    const { node, start, code: take } = this.take(row, server);
    const { code, root, shared } = this.body(row, node, server, true, start, self);
    this.rows.pop();
    const end = row.root === 'range' ? `${self}.end = ${this.use('_$end')}(${start});\n` : '';

    let fn = '';
    if (scope.followed) {
      const item = this.id('v'), i = this.id('v');
      fn = `(${item}${scope.usesIndex ? `, ${i}` : ''}) => {\n${row.as} = ${item};\n${scope.usesIndex ? `${index} = ${i};\n` : ''}${shared}}`;
    } else if (shared) fn = `(${row.as}${scope.usesIndex ? `, ${index}` : ''}) => {\n${shared}}`;
    // Delegated events find the row on its element.
    const outer = row.outer ? `${self}.outer = [${this.rows.map((r) => r.self).join(', ')}];\n` : '';
    const context = row.context ? `${root}.__pctx = ${self};\n${self}.handlers = _$x;\n${outer}` : '';
    const params = [row.as, index, server, ...(fn || context || row.root !== 'element' ? [self] : [])].join(', ');
    return {
      code: `(${params}) => {\n${take}${end}${code}${fn && `${self}.fn = ${fn};\n`}${context}return ${root};\n}`,
      usesIndex: scope.usesIndex,
    };
  }

  /**
   * Rows whose variables `code` reads. `own` leaves out the innermost one: code in its
   * `fn` runs again anyway.
   */
  private rowsIn(code: string, own = false): RowInScope[] {
    const found: RowInScope[] = [], hidden = new Set<string>();
    for (let i = this.rows.length - 1; i >= 0; i--) {
      const row = this.rows[i], reads = (name: string) => !hidden.has(name) && IDENT_RE(name).test(code);
      const index = row.index !== row.as && reads(row.index);
      if (index) row.usesIndex = true;
      if ((index || reads(row.as)) && !(own && i === this.rows.length - 1)) {
        row.followed = true;
        found.push(row);
      }
      hidden.add(row.as).add(row.index);
    }
    return found;
  }

  /** `code`, run again when a row it reads gets another item. */
  private following(code: string): string {
    const rows = this.rowsIn(code);
    return rows.length ? `(${rows.map((r) => `${this.use('_$follow')}(${r.self})`).join(', ')}, ${code})` : `(${code})`;
  }

  /**
   * A function in a prop. It is made once: another one at each look would run what follows the prop
   * again. It follows the rows it reads when it is called.
   */
  private callback(code: string): string {
    const { body } = functionIn(code), rows = this.rowsIn(code).map((r) => `${this.use('_$follow')}(${r.self})`).join(', ');
    if (!rows) return `(${code})`;
    const inside = code.slice(body.start, body.end);
    return `(${code.slice(0, body.start)}${body.type === 'BlockStatement' ? `{ ${rows}; ${inside.slice(1)}` : `(${rows}, ${inside})`}${code.slice(body.end)})`;
  }

  /**
   * `first` finds the block's first node when it is not the first child of `node`. `row` is
   * the variable of a List row. `root` is the row's first node, and `shared` the code of its
   * own bindings.
   */
  private body(block: Block, node: string, server: string, nested: boolean, first?: string, row?: string): { code: string; root: string; shared: string } {
    const isRow = row !== undefined;
    const { code: walk, nodeAt } = this.walk(block.ops, node, first === node ? undefined : first, isRow ? server : '');
    let root = first ?? node, mounts = '', bindings = '', shared = '';
    const last: string[] = [], sharedCode: string[] = [];
    // Bindings come last: <select value={x}> needs its <option> rows to exist.
    for (const op of block.ops) {
      const target = nodeAt(op.path);
      switch (op.type) {
        case 'text':
        case 'attribute': {
          const text = op.type === 'text' ? target : '';
          const isRead = this.reads.has(/^([\w$]+)\(\)$/.exec(op.code)?.[1] ?? '');
          const { shareable, throws } = nested ? inspectExpression(op.code, this.rows.map((r) => r.as), this.cheap) : { shareable: false, throws: true };
          if (nested && shareable) {
            const previous = this.write(op, target, last, server);
            shared += throws ? `try { ${previous.code} } catch (e) { ${previous.last && `${previous.last} = `}${this.use('_$fail')}(e${text && `, ${text}`}); }\n` : `${previous.code}\n`;
            sharedCode.push(op.code);
          } else {
            // A signal only reports real changes. Anything else can give the same value again.
            const { code } = this.write(op, target, isRead || (nested && !(op.type === 'attribute' && (op.as === 'field' || op.as === 'select'))) ? null : last, server);
            const follow = this.rowsIn(op.code).map((r) => `${this.use('_$follow')}(${r.self}); `).join('');
            bindings += this.effect(`${follow}${code.includes('_$v') ? 'let _$v; ' : ''}${code}`, nested, text);
          }
          break;
        }
        case 'bind':
          bindings += `${this.use('_$bindField')}(${target}, "${op.name}", ${op.get}, ${op.set}, ${server});\n`;
          break;
        case 'list': {
          const each = this.following(op.each);
          const inner = this.row(op.row);
          const key = op.key ? `\n  key: (${op.row.as}${op.row.as === op.row.index ? '' : `, ${op.row.index}`}) => (${op.key}),` : '';
          mounts += `${this.use('_$List')}({\n  ${this.place(target)},\n  each: () => ${each},${key}${inner.usesIndex ? '\n  index: true,' : ''}\n  children: ${inner.code},\n});\n`;
          break;
        }
        case 'show':
          mounts += `${this.use('_$Show')}({\n  ${this.place(target)},\n  when: () => ${this.following(op.when)},${op.fresh ? '\n  fresh: true,' : ''}\n  children: ${this.fragment(op.branch)},\n${
            op.otherwise ? `  fallback: ${this.fragment(op.otherwise)},\n` : op.fallback ? `  fallback: ${this.fallback(op.fallback)},\n` : ''}});\n`;
          break;
        case 'component': {
          const props = op.props.map(({ name, code, text, also, scope }) => (code === undefined ? `${JSON.stringify(name)}: ${JSON.stringify(text)}`
            : functionIn(code) ? `${JSON.stringify(name)}: ${this.callback(code)}`
            : `get ${JSON.stringify(name)}() { return ${this.following(also ? this.classOf(code, also) : scope ? `((_$c) => _$c && ${this.classOf('_$c', scope, givesText(code))})(${code})` : code)}; }`));
          if (op.children) props.push(`children: ${this.fragment(op.children)}`);
          if (op.slots) props.push(`$slots: { ${op.slots.map(([name, content]) => `${JSON.stringify(name)}: ${this.fragment(content)}`).join(', ')} }`);
          const call = `${this.use('_$component')}(${target}, ${op.name}, {${props.length ? ` ${props.join(', ')} ` : ''}}, ${server}${op.path.length ? '' : `, ${row}`});\n`;
          if (op.path.length) mounts += call;
          else {
            // The row is the component: its nodes replace the placeholder.
            root = this.id('n');
            mounts += `const ${root} = ${call}`;
          }
          break;
        }
        case 'slot':
          mounts += `${this.use('_$slot')}(${target}, ${this.rangeEnd(target)}, ${op.name ? `props.$slots?.[${JSON.stringify(op.name)}]` : 'props.children'}${op.fallback ? ` || (${this.fragment(op.fallback)})` : ''}, ${server});\n`;
          break;
        case 'owner': {
          const around = this.rows[this.rows.length - 1];
          // The element of a row has it already.
          if (!around?.context) mounts += `${target}.__px = _$x;\n`;
          else if (!isRow || op.path.length) mounts += `${target}.__pctx = ${around.self};\n`;
        }
      }
    }
    if (shared) {
      const follow = this.rowsIn(sharedCode.join(' , '), isRow).map((r) => `${this.use('_$follow')}(${r.self});\n`).join('');
      shared = `${follow}${shared.includes('_$v') ? 'let _$v;\n' : ''}${shared}`;
      if (!isRow) bindings = `${this.use('_$bind')}(() => {\n${shared}});\n${bindings}`;
    }
    const lasts = last.length ? `let ${last.join(', ')};\n` : '';
    return { code: walk + mounts + lasts + bindings, root, shared: isRow ? shared : '' };
  }

  /**
   * Write a text or attribute, when `seen` is given only if the value differs from the last
   * one, which it then declares. `_$v` holds the new value.
   */
  private write(op: Extract<Op, { type: 'text' | 'attribute' }>, target: string, seen: string[] | null, server: string): { code: string; last: string } {
    let value: string, set: (value: string) => string;
    /** As text, an object differs when what it shows does. */
    const canChange = this.followsInside && !givesText(op.code);
    if (op.type === 'text') {
      const str = this.use('_$str');
      value = op.joined ? op.code : `${str}(${op.code})`;
      set = (v) => `${target}.data = ${v}`;
    } else if (op.name === 'class') {
      value = this.classOf(op.code, op.also);
      // An SVG element's className is read-only.
      set = (v) => (op.svg ? `${this.use('_$attr')}(${target}, "class", ${v})` : `${target}.className = ${v}`);
    } else if (op.name === 'style') {
      value = `(${op.code})`;
      set = (v) => `${this.use('_$style')}(${target}, ${v})`;
    } else {
      const code = canChange && op.as !== 'property' && (op.as !== 'field' || op.name === 'value') ? `(${this.use('_$now')}(${op.code}))` : `(${op.code})`;
      value = op.as === 'url' ? `${this.use('_$url')}${code}` : code;
      const name = JSON.stringify(op.name);
      set = (v) => (op.as === 'property' ? `${target}.${op.name} = ${v}`
        : op.as === 'field' || op.as === 'select' ? `${this.use(op.as === 'field' ? '_$field' : '_$select')}(${target}, ${name}, ${v}, ${server})`
          : `${this.use(op.as === 'option' ? '_$option' : op.as === 'word' ? '_$word' : '_$attr')}(${target}, ${name}, ${v})`);
    }
    if (!seen || (canChange && op.type === 'attribute' && (op.name === 'style' || op.as === 'property'))) return { code: `${set(value)};`, last: '' };
    const last = this.id('p');
    if (op.type === 'attribute' && op.name === 'class' && !op.svg && server !== '_$h') {
      // Most rows have no class, and a fresh copy of the markup has none yet: nothing to write.
      seen.push(`${last} = ${server} ? ${target}.className : ''`);
      return { code: `(_$v = ${value}) !== ${last} && ((${last} = _$v) ? ${target}.className = _$v : ${target}.removeAttribute("class"));`, last };
    }
    seen.push(last);
    return { code: `(_$v = ${value}) !== ${last} && (${set(`${last} = _$v`)});`, last };
  }

  /** Code that gives the text of a class, with the classes in `also`, which are always there. */
  private classOf(code: string, also = '', isText = givesText(code)): string {
    if (isText) return also ? `((${code}) || '') + ${JSON.stringify(` ${also}`)}` : `(${code}) || ''`;
    return `${this.use('_$class')}(${also ? `[${code}, ${JSON.stringify(also)}]` : code})`;
  }

  /** Where a List or Show goes. */
  private place(start: string): string {
    return `start: ${start},\n  end: ${this.rangeEnd(start)}`;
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

  private fallback(code: string): string {
    const server = this.id('s'), text = this.id('n');
    return `(${server}) => {\n  const ${text} = ${server} || document.createTextNode('');\n  ${this.effect(`${text}.data = ${this.use('_$str')}(${this.following(code)});`, true, text)}  return ${text};\n}`;
  }

  private template({ html, ns }: Block, fragment = false): string {
    const id = this.id('t');
    // Parsed on its own, <circle> would be an unknown HTML element. The runtime removes the wrapper.
    if (ns) html = `<${ns}>${html}</${ns}>`;
    this.templates.push(`const ${id} = ${this.use('_$tmpl')}(\`${escapeTemplate(html)}\`${ns ? `, ${fragment}, ${this.use('_$unwrap')}` : fragment ? ', true' : ''});\n`);
    return id;
  }

  private id(kind: string): string {
    return `_$${kind}${this.ids++}`;
  }

  /**
   * Walk from `root` to every node the operations use, in document order and before
   * anything changes the tree. A node used once is written in place. `server` is the variable
   * with the node to hydrate, if a fresh copy of the markup must cost as little as possible.
   */
  private walk(ops: Op[], root: string, first = `${root}.firstChild`, server = ''): { code: string; nodeAt: (path: number[]) => string } {
    interface Step { children: Map<number, Step>; text: boolean; range: boolean; component: boolean; target: boolean; name: string }
    const step = (): Step => ({ children: new Map(), text: false, range: false, component: false, target: false, name: '' });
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
      if (op.type === 'component') at.component = true;
      if (op.type === 'list' || op.type === 'show' || op.type === 'slot') at.range = true;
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
        // The server's HTML has no text node where the text was empty. A fresh copy of the markup always has one.
        if (child.text) node = `${server && `${server} ? `}${this.use('_$text')}(${from}, ${node})${server && ` : ${node}`}`;
        if (child.target || child.children.size > 1 || needsParent(child) || i < children.length - 1) {
          child.name = this.id('n');
          code += `const ${child.name} = ${node};\n`;
          node = child.name;
        }
        visit(child, node, `${node}.firstChild`);
        prev = node;
        prevIndex = index;
        // On the server's page there can be any number of nodes here. In the markup, a range has two, and a component one.
        if (child.range || (child.component && i < children.length - 1)) {
          prev = this.rangeEnd(node);
          if (child.range) prevIndex++;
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
