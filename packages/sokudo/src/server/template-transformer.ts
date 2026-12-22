// ============================================================================
// FILE: src/server/compiler/template-transformer.ts
// Extracted from dev-server.ts - Template transformation and SSR logic
// ============================================================================

import type { ParsedNode } from '../bundler/compiler/html-parser';
import { HTML_INSIDE, misplacedIn, rejectsHosts, rejectsText, withTableBody } from './html-nesting';
import * as acorn from 'acorn';
import { createHash } from 'node:crypto';
import { walk } from 'estree-walker';

export class TemplateTransformer {
  /**
   * Strict style-src CSP mode (production build): no inline style attributes in
   * the markup. Static style="…" becomes a generated class (rules collected in
   * `styleRules`); List/Show/component wrappers rely on the base CSS rule.
   */
  public extractStyles = false;

  constructor(options: { extractStyles?: boolean } = {}) {
    this.extractStyles = !!options.extractStyles;
  }

  private transformExpression(expression: string, stateNames: Set<string>): string {
    try {
      const ast = acorn.parseExpressionAt(expression, 0, { ecmaVersion: 2020 });
      let magicString = expression;
      const replacements: { start: number, end: number, value: string }[] = [];

      walk(ast as any, {
        enter(node: any, parent: any) {
          if (node.type === 'Identifier') {
            if (stateNames.has(node.name)) {
              let isSafeToReplace = true;

              if (parent && parent.type === 'MemberExpression') {
                if (parent.property === node && !parent.computed) {
                  isSafeToReplace = false;
                }
              }

              if (parent && parent.type === 'Property') {
                if (parent.shorthand) {
                  if (parent.key === node && !parent.computed) {
                    isSafeToReplace = false;
                  }
                } else if (parent.key === node && !parent.computed) {
                  isSafeToReplace = false;
                }
              }

              const isSetter = node.name.startsWith('set');
              if (isSetter) isSafeToReplace = false;

              if (parent && parent.type === 'CallExpression' && parent.callee === node) {
                isSafeToReplace = false;
              }

              if (isSafeToReplace) {
                const replacement = node.name + '()';
                replacements.push({
                  start: node.start,
                  end: node.end,
                  value: replacement
                });
              }
            }
          }
        }
      });

      replacements.sort((a, b) => b.start - a.start);
      for (const rep of replacements) {
        magicString = magicString.slice(0, rep.start) + rep.value + magicString.slice(rep.end);
      }
      return magicString;
    } catch (e) {
      return expression;
    }
  }

  /**
   * Turn a parsed template into blocks: markup, plus what to do with its nodes.
   * `template-codegen.ts` prints them as JavaScript.
   */
  public transform(
    templateNode: ParsedNode,
    stateVars: Array<{ name: string; value: string, setterName?: string | null }>,
    componentNames: string[] = [],
    declarations: Array<{ name: string; value: any }> = [],
    tag = 'p'
  ): TransformedTemplate {
    // Event handlers, compiled to closures. The markup references them as
    // "<tag>:<index>", so the page never evaluates code from strings (CSP without
    // 'unsafe-eval') and a handler costs nothing until its event fires.
    const handlers: string[] = [];
    const events = new Set<string>();
    const styleRules: string[] = [];
    const extract = this.extractStyles;
    const HOST_STYLE = extract ? '' : ' style="display:contents"';
    let namedHandlers = false;
    let misplaced = '';

    const stateNames = new Set(stateVars.map(v => v.name));
    const setterMap = new Map<string, string>();
    stateVars.forEach(v => {
      setterMap.set(v.name, v.setterName || `set_${v.name}`);
    });

    /** A template expression as JavaScript, checked so a bad one fails the build. */
    const value = (code: string) => checkExpression(this.transformExpression(code, stateNames));

    /** Compile a handler and return its attribute. */
    const handler = (event: string, code: string, scope: Scope): string => {
      const closure = compileHandler(this.transformExpression(code, stateNames), scope.rows.map((r) => r.as));
      const row = scope.rows[scope.rows.length - 1];
      if (row && closure.usesRow) row.context = true;
      if (row && closure.usesOuterRows) row.outer = true;
      let index = handlers.indexOf(closure.code);
      if (index < 0) index = handlers.push(closure.code) - 1;
      events.add(event);
      return ` data-on-${event}="${tag}:${index}"`;
    };

    // Serialize a child list, tracking real DOM childNodes indices. Adjacent text
    // runs (e.g. "Count: " + a {count} placeholder) would merge into ONE text node
    // when the HTML is parsed (innerHTML or SSR HTML), breaking paths, so an
    // empty comment separator is emitted between them and counted in the index.
    const serializeChildren = (children: ParsedNode[], scope: Scope, basePath: number[]): string => {
      let out = '';
      let domIndex = 0;
      let prevText = false;
      for (const c of children) {
        if (c.type === 'text' && !c.content) continue;
        const isText = c.type === 'text' || (c.type === 'expression' && !isChildrenSlot(c));
        if (isText && prevText) {
          out += '<!---->';
          domIndex++;
        }
        const str = serialize(c, scope, [...basePath, domIndex]);
        if (str === '') continue;
        out += str;
        domIndex += str === RANGE ? 2 : 1;
        prevText = isText;
      }
      return out;
    };

    /** Compile `children` as a block of their own; paths start at the block's fragment. */
    const block = (children: ParsedNode[], scope: Omit<Scope, 'ops' | 'nested'>): Block => {
      const ops: Op[] = [];
      const html = serializeChildren(children, { ...scope, ops, nested: true }, []);
      return { html, ops, ns: scope.ns };
    };

    const serialize = (node: ParsedNode, scope: Scope, path: number[]): string => {
      // Whitespace is kept exactly as parsed: compiler and browser must see the same nodes.
      if (node.type === 'text') return node.content || '';
      if (node.type === 'comment') return `<!--${node.content}-->`;

      if (node.type === 'expression') {
        const content = node.content || '';
        if (isChildrenSlot(node)) {
          scope.ops.push({ type: 'slot', path });
          return '<slot></slot>';
        }
        // At the top level, an expression that uses no state, declaration or prop stays literal.
        const dynamic = scope.nested
          || [...stateNames].some((name) => content.includes(name))
          || declarations.some((d) => IDENT_RE(d.name).test(content))
          || /^\s*props\./.test(content);
        if (!dynamic) return `{${content}}`;
        const parent = scope.ancestors[scope.ancestors.length - 1];
        if (rejectsText(parent)) misplaced ||= `{${content.trim()}} cannot be directly in <${parent}>`;
        scope.ops.push({ type: 'text', path, code: value(content) });
        // A space keeps a text node in the parsed markup for the binding to write to.
        return ' ';
      }

      const tagName = node.tag!;
      const children = node.children || [];
      if (tagName === 'List') return serializeList(node, children, scope, path);
      if (tagName === 'Show') return serializeShow(node, children, scope, path);
      if (componentNames.includes(tagName)) return serializeComponent(node, children, scope, path);
      if (tagName === 'slot' && !node.attributes?.has('name')) {
        // <slot>fallback</slot>: the fallback is a block, used when the parent passes nothing.
        scope.ops.push({ type: 'slot', path, fallback: children.length ? block(children, scope) : undefined });
        return '<slot></slot>';
      }
      return serializeElement(node, children, scope, path);
    };

    /** The element around a List or Show. The root of a row has one everywhere, because a row is one node. */
    const host = (tag: string, scope: Scope): string => {
      if (scope.ns) return scope.ns === 'svg' ? '<g></g>' : '<mrow></mrow>';
      const parent = scope.ancestors[scope.ancestors.length - 1];
      if (rejectsHosts(parent)) {
        misplaced ||= `<${tag === 'pulse-list' ? 'List' : 'Show'}> cannot be the root of a <List> row in <${parent}>. Filter the array in "each", or put it inside the row's own element`;
      }
      return `<${tag}${HOST_STYLE}></${tag}>`;
    };

    const serializeList = (node: ParsedNode, children: ParsedNode[], scope: Scope, path: number[]): string => {
      const each = attrCode(node.attributes?.get('each'));
      const asAttr = node.attributes?.get('as');
      const as = (typeof asAttr === 'string' ? asAttr : asAttr?.code) || 'item';
      if (!IDENTIFIER.test(as)) {
        throw new Error(`Sokudo Error: <List as="${as}"> must be an identifier.`);
      }
      const keyAttr = node.attributes?.get('key');
      let key = attrCode(keyAttr);
      // key="id" (plain identifier) is shorthand for key={item.id}.
      if (key && typeof keyAttr === 'string' && !isBraced(keyAttr) && IDENTIFIER.test(key.trim())) {
        key = `${as}.${key.trim()}`;
      }
      const row: Row = { as, html: '', ops: [], context: false, outer: false, ns: scope.ns };
      const rowScope: Scope = { ...scope, ops: row.ops, nested: true, rows: [...scope.rows, row] };
      // A row is one node, so it can move and hydrate as a whole. Its paths start there.
      const content = children.filter((c) => c.type !== 'comment' && !(c.type === 'text' && !/\S/.test(c.content || '')));
      if (content.length === 1 && content[0].type === 'element') row.html = serialize(content[0], rowScope, []);
      else if (content.length) {
        const parent = scope.ancestors[scope.ancestors.length - 1];
        if (rejectsHosts(parent)) misplaced ||= `A <List> row in <${parent}> must be one element`;
        const wrapper = scope.ns === 'math' ? 'mrow' : !scope.ns ? 'slot' : /^(text|tspan)$/.test(parent) ? 'tspan' : 'g';
        row.html = `<${wrapper}>${serializeChildren(children, rowScope, [])}</${wrapper}>`;
      }
      const range = needsRange(scope, path);
      if (each) scope.ops.push({ type: 'list', path, range, each: value(each), key: key ? value(key) : undefined, row });
      return range ? RANGE : host('pulse-list', scope);
    };

    const serializeShow = (node: ParsedNode, children: ParsedNode[], scope: Scope, path: number[]): string => {
      const when = attrCode(node.attributes?.get('when'));
      const attr = node.attributes?.get('fallback');
      // fallback={expr} is an expression; fallback="text" a string literal.
      const fallback = attr === undefined ? undefined
        : typeof attr !== 'string' || isBraced(attr) ? value(attrCode(attr)!) : JSON.stringify(attr);
      const branch = block(children, scope);
      const range = needsRange(scope, path);
      if (when) scope.ops.push({ type: 'show', path, range, when: value(when), fallback, branch });
      return range ? RANGE : host('pulse-show', scope);
    };

    const serializeComponent = (node: ParsedNode, children: ParsedNode[], scope: Scope, path: number[]): string => {
      // String attributes are literals, {expr} attributes getters, so a child that reads
      // props.count inside an effect tracks the parent's signal.
      const props: Prop[] = [];
      node.attributes?.forEach((val, key) => {
        if (key.startsWith('bind:')) {
          throw new Error(`Sokudo Error: ${key} on <${node.tag}>: bind: works on form fields. Pass the signal and its setter as props.`);
        }
        if (typeof val !== 'string' || isBraced(val)) {
          props.push({ name: key, code: value(attrCode(val)!) });
        } else {
          props.push({ name: key, text: decodeEntities(val) });
        }
      });
      scope.ops.push({
        type: 'component', path, name: node.tag!, props,
        // Where the child puts them is unknown here.
        children: children.length ? block(children, { ...scope, ancestors: [], ns: '' }) : undefined,
      });
      return '<!---->';
    };

    const serializeElement = (node: ParsedNode, children: ParsedNode[], scope: Scope, path: number[]): string => {
      const tagName = node.tag!.toLowerCase();
      const ns = tagName === 'svg' || tagName === 'math' ? tagName : scope.ns;
      const parent = misplacedIn(tagName, scope.ancestors);
      if (parent) {
        misplaced ||= scope.ancestors.length > 1 ? `<${tagName}> cannot be inside <${parent}>`
          : `<${tagName}> cannot be at the top of a component, which is rendered in a <div>`;
      }
      let attrs = '';

      // Strict style CSP: a static style="…" becomes a generated class, merged
      // into the element's static or bound class.
      let styleCls = '';
      const styleAttr = node.attributes?.get('style');
      if (extract && typeof styleAttr === 'string' && !isBraced(styleAttr)) {
        const sc = styleClass(decodeEntities(styleAttr));
        if (sc) {
          styleCls = sc.cls;
          if (!styleRules.includes(sc.rule)) styleRules.push(sc.rule);
        }
      }
      if (styleCls && node.attributes?.get('class') === undefined) attrs += ` class="${styleCls}"`;

      node.attributes?.forEach((val, key) => {
        if (key === 'style' && styleCls) return;
        let code = typeof val !== 'string' || isBraced(val) ? attrCode(val)! : null;

        if (key.startsWith('bind:')) {
          const signal = (code ?? val as string).trim();
          const problem = bindProblem(tagName, key, node.attributes!)
            || (!stateNames.has(signal) && `it needs a signal from createSignal, and got {${signal}}. For anything else, set ${key.slice(5)}={…} and write it back in on${key === 'bind:value' ? 'Input' : 'Change'}`);
          if (problem) throw new Error(`Sokudo Error: ${key} on <${node.tag}>: ${problem}.`);
          scope.ops.push({ type: 'bind', path, name: key.slice(5) as 'value' | 'checked', get: signal, set: setterMap.get(signal)! });
          return;
        }
        if (key.startsWith('on')) {
          // onClick={fn}, onClick={() => …} and onclick="fn()" all compile to a closure.
          attrs += handler(key.slice(2).toLowerCase(), code ?? val as string, scope);
          return;
        }
        if (code !== null) {
          if (key === 'class' && styleCls) code = `((${code}) || '') + " ${styleCls}"`;
          scope.ops.push({ type: 'attribute', path, name: key, code: value(code), svg: ns !== '', as: writtenAs(tagName, key) });
          return;
        }
        if (key.startsWith('data-on-')) namedHandlers = true;
        if (key === 'class' && styleCls) val = val ? `${val} ${styleCls}` : styleCls;
        attrs += ` ${key}="${(val as string).replaceAll('"', '&quot;')}"`;
      });

      if (tagName === 'table') children = withTableBody(children);
      const inner = serializeChildren(children, {
        ...scope, ns: HTML_INSIDE.has(tagName) ? '' : ns, ancestors: [...scope.ancestors, tagName],
      }, path);
      if (VOID_ELEMENTS.has(tagName) && children.length === 0) return `<${tagName}${attrs} />`;
      return `<${tagName}${attrs}>${inner}</${tagName}>`;
    };

    const ops: Op[] = [];
    // The component's own root element is a <div>.
    const html = serializeChildren(templateNode.children || [], { ops, rows: [], nested: false, ns: '', ancestors: ['div'] }, []);
    if (misplaced && ops.length) {
      throw new Error(`Sokudo Error: ${misplaced}. Browsers move or drop it, so the page would not match this component.`);
    }
    return { html, ops, ns: '', handlers, events, styleRules, namedHandlers };
  }
}

/** Markup and what to do with its nodes. A path is child indexes from the block's root. */
export interface Block {
  html: string;
  ops: Op[];
  /** `svg` or `math` when the markup belongs inside one. */
  ns: string;
}

/** A List row. Its root is one element. */
export interface Row extends Block {
  /** The row variable. */
  as: string;
  /** A handler inside reads the row (or an enclosing row), so the row element must carry it. */
  context: boolean;
  outer: boolean;
}

/** As an attribute, a URL that must not be `javascript:`, a form field's state, or a property. */
export type WrittenAs = 'attribute' | 'url' | 'field' | 'property';

/** A component's prop: an expression, or literal text. */
export type Prop = { name: string; code: string; text?: undefined } | { name: string; code?: undefined; text: string };

export type Op =
  | { type: 'text'; path: number[]; code: string }
  | { type: 'attribute'; path: number[]; name: string; code: string; svg: boolean; as: WrittenAs }
  | { type: 'bind'; path: number[]; name: 'value' | 'checked'; get: string; set: string }
  | { type: 'list'; path: number[]; range: boolean; each: string; key?: string; row: Row }
  | { type: 'show'; path: number[]; range: boolean; when: string; fallback?: string; branch: Block }
  | { type: 'component'; path: number[]; name: string; props: Prop[]; children?: Block }
  | { type: 'slot'; path: number[]; fallback?: Block };

export interface TransformedTemplate extends Block {
  /** Event handler closures; the markup refers to them by index. */
  handlers: string[];
  /** Event types the template listens to. */
  events: Set<string>;
  styleRules: string[];
  /** The markup names handlers itself (data-on-click="save"). */
  namedHandlers: boolean;
}

interface Scope {
  ops: Op[];
  /** Enclosing rows, outermost first. */
  rows: Row[];
  /** Inside a row, branch or component children, where every expression is evaluated. */
  nested: boolean;
  /** `svg` or `math` inside one: markup there is parsed differently. */
  ns: string;
  /** Elements around, outermost first, through Lists and Shows. */
  ancestors: string[];
}

/**
 * Marks the place of a List or Show with two comments, where a host element is not
 * allowed (tables, <select>). A row that is itself a List or Show needs a single element.
 */
const RANGE = '<!--[--><!--]-->';
const needsRange = (scope: Scope, path: number[]) => path.length > 0 && (scope.ns !== '' || rejectsHosts(scope.ancestors[scope.ancestors.length - 1]));

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const VOID_ELEMENTS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const isBraced = (s: string) => /^\{[\s\S]*\}$/.test(s.trim());

/** `{props.children}`: where a component puts the markup its parent passed. */
export function isChildrenSlot(node: ParsedNode): boolean {
  return node.type === 'expression' && (node.content || '').trim() === 'props.children';
}

/** Decode the character references a static attribute value may contain (props are values, not markup). */
function decodeEntities(s: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return named[e.toLowerCase()] ?? m;
  });
}

/** Split a style attribute into declarations (`;` outside quotes / parentheses). */
export function splitDeclarations(css: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let cur = '';
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (quote) {
      if (c === '\\') { cur += c + (css[++i] ?? ''); continue; }
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (c === ';' && depth === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * Class + rule replacing an inline style attribute (strict style-src CSP).
 * Declarations are !important so they keep beating stylesheet rules the way an
 * inline style does. `prefix` is 'ps' for compile-time styles, 'pd' for styles
 * the server render produced (removed again when a style binding takes over).
 */
export function styleClass(css: string, prefix = 'ps'): { cls: string; rule: string } | null {
  const decls = splitDeclarations(css).filter((d) => d.includes(':'));
  if (!decls.length) return null;
  const body = decls.map((d) => (/!important\s*$/i.test(d) ? d : `${d} !important`)).join(';');
  const cls = `${prefix}-${parseInt(createHash('sha256').update(body).digest('hex').slice(0, 10), 16).toString(36)}`;
  return { cls, rule: `.${cls}{${body}}` };
}

/** Attribute value as expression source: {code} objects, "{code}" strings, or plain strings. */
function attrCode(attr: string | { code: string } | undefined): string | undefined {
  if (attr === undefined || attr === null) return undefined;
  if (typeof attr !== 'string') return attr.code;
  const t = attr.trim();
  return /^\{[\s\S]*\}$/.test(t) ? t.slice(1, -1) : attr;
}

/** `name` used as an identifier: not a property (`x.name`), but a spread (`...name`) counts. */
export const IDENT_RE = (name: string) => new RegExp(`(^|[^\\w$.]|\\.\\.\\.)${name.replace(/\$/g, '\\$')}([^\\w$]|$)`);

const URL_ATTRIBUTES = new Set(['href', 'xlink:href', 'src', 'action', 'formaction', 'data']);
/** State that an attribute only sets at first. After that the page changes the property. */
const FIELDS: Record<string, string[]> = {
  value: ['input', 'textarea', 'select'], checked: ['input'], selected: ['option'], muted: ['video', 'audio'],
};

function writtenAs(tag: string, name: string): WrittenAs {
  if (FIELDS[name]?.includes(tag)) return 'field';
  if (name === 'indeterminate' && tag === 'input') return 'property';
  // Custom elements take rich values as properties.
  if (tag.includes('-') && (name === 'value' || name === 'checked')) return 'property';
  return URL_ATTRIBUTES.has(name.toLowerCase()) ? 'url' : 'attribute';
}

/** Why `bind:…` cannot work on this element. */
function bindProblem(tag: string, directive: string, attributes: Map<string, any>): string {
  const type = attributes.get('type'), input = tag === 'input';
  if (directive === 'bind:value') {
    if (!FIELDS.value.includes(tag)) return 'it works on <input>, <textarea> and <select>';
    if (tag === 'select' && attributes.has('multiple')) return 'a <select multiple> has several values. Read e.target.selectedOptions in onChange';
    if (input && type === 'checkbox') return 'a checkbox is on or off. Use bind:checked';
    if (input && type === 'radio') return 'set checked={…} and write the choice back in onChange';
    if (input && type === 'file') return 'a page cannot set the chosen files. Read e.target.files in onChange';
    return '';
  }
  if (directive === 'bind:checked') {
    if (!input || (typeof type === 'string' && !isBraced(type) && type !== 'checkbox')) {
      return type === 'radio' ? 'a radio button is not told when another one is chosen. Set checked={…} and write the choice back in onChange'
        : 'it works on <input type="checkbox">';
    }
    return '';
  }
  return 'only bind:value and bind:checked exist';
}

/** Throws for code that is not one JavaScript expression, so it fails the build and not the page. */
export function checkExpression(code: string): string {
  const src = code.trim().replace(/;+\s*$/, '');
  try {
    const node: any = acorn.parseExpressionAt(src, 0, { ecmaVersion: 'latest', sourceType: 'module', preserveParens: true });
    const rest = src.slice(node.end).trim();
    if (rest) throw new Error(`unexpected "${rest.slice(0, 20)}"`);
  } catch (e: any) {
    throw new Error(`Sokudo Error: cannot compile template expression {${code}}: ${e?.message || e}`);
  }
  return src;
}

export interface Handler {
  code: string;
  usesRow: boolean;
  usesOuterRows: boolean;
}

/**
 * Compile an event handler to closure source: `(e)` at the top level, where `event` is an
 * alias of `e`, and `(e, item, index, $p)` in a List row, where `item` is the innermost
 * row variable (alias `row`, unless an enclosing row has that name) and `$p` the enclosing rows' items, outermost first.
 * The closure returns the expression's value. The runtime calls it with the event when it
 * is a function, so `onClick={save}` and `onClick={() => save(1)}` both work.
 * Trailing parameters the handler does not use are left out.
 */
export function compileHandler(code: string, rowVars: string[]): Handler {
  let src = code.trim().replace(/;+\s*$/, '');
  const isReturnBody = /^return\b/.test(src);
  if (isReturnBody) {
    try {
      acorn.parse(`(function(){${src}})`, { ecmaVersion: 'latest' });
    } catch (e: any) {
      throw new Error(`Sokudo Error: cannot compile template expression {${code}}: ${e?.message || e}`);
    }
  } else src = checkExpression(src);

  const uses = (name: string) => IDENT_RE(name).test(src);
  const cur = rowVars[rowVars.length - 1];
  const prelude: string[] = [];
  let usesOuterRows = false;
  // Enclosing rows' variables (innermost binding of a repeated name wins).
  for (let i = rowVars.length - 2; i >= 0; i--) {
    const name = rowVars[i];
    if (name === cur || rowVars.slice(i + 1, -1).includes(name) || !uses(name)) continue;
    prelude.push(`const ${name} = $p[${i}];`);
    usesOuterRows = true;
  }
  if (!cur && uses('event')) prelude.push('const event = e;');
  if (cur && !rowVars.includes('row') && uses('row')) prelude.push(`const row = ${cur};`);

  const params = cur ? ['e', cur, 'index', '$p'] : ['e'];
  const pre = prelude.join(' ');
  const needed = (p: string) => (p === '$p' ? usesOuterRows : uses(p) || IDENT_RE(p).test(pre));
  while (params.length && !needed(params[params.length - 1])) params.pop();
  const head = `(${params.join(', ')}) =>`;
  const body = isReturnBody ? `{ ${pre} ${src} }` : pre ? `{ ${pre} return (${src}); }` : `(${src})`;
  return { code: `${head} ${body}`, usesRow: params.length > 1, usesOuterRows };
}
