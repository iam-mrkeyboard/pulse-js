// ============================================================================
// FILE: src/server/compiler/template-transformer.ts
// Extracted from dev-server.ts - Template transformation and SSR logic
// ============================================================================

import { holdsOnlyText, isExpression, type ParsedNode } from '../bundler/compiler/html-parser';
import { meantEvent } from './events';
import { HTML_INSIDE, misplacedIn, namespaceOf, rejectsText, withTableBody } from './html-nesting';
import { SourceError } from '../bundler/compiler/errors';
import { constantText } from './expression';
import { changeEdits, findChanges } from './changes';
import { followsInside, templateNames, type PlainState, type TemplateExpression, type TemplateUse } from './plain-state';
import { GLOBALS, INSIDE, ONLY_IN_SCRIPT, RUNTIME, applyEdits, compilerName, findCompilerName, isCompilerName, isFunction, newEdits, outerReferences, parseExpression, readEdits, runtimeApi, shorten, type Bindings, type Edit, type Reference } from './scope';
import * as acorn from 'acorn';
import { walk } from 'estree-walker';
import { createHash } from 'node:crypto';

export interface TemplateOptions {
  /** What the names declared in the script are. */
  bindings?: Bindings;
  /** Names of imported components. */
  components?: string[];
  /** Names a script would have to declare are props: `{title}` means `{props.title}`. */
  namesAreProps?: boolean;
  /** See `CompiledScript`. */
  usesSignals?: boolean;
  /** What is state. It is found out from a first look at the same template. */
  plain?: PlainState | null;
  /** Prefix of event handler references. */
  tag?: string;
  /** Class for every element, which the component's CSS asks for. */
  scope?: string;
  /** Turns the declarations of a `style` attribute into what the page needs. */
  declarations?: (css: string) => string;
}

export class TemplateTransformer {
  /**
   * Turn a parsed template into blocks: markup, plus what to do with its nodes.
   * `template-codegen.ts` prints them as JavaScript.
   */
  public transform(templateNode: ParsedNode, { bindings = new Map(), components = [], namesAreProps = false, usesSignals = false, plain: state, tag = 'p', scope: scopeClass = '', declarations = (css) => css }: TemplateOptions = {}): TransformedTemplate {
    // Event handlers, compiled to closures. The markup references them as
    // "<tag>:<index>", so the page never evaluates code from strings (CSP without
    // 'unsafe-eval') and a handler costs nothing until its event fires.
    const handlers: string[] = [];
    const events = new Set<string>();
    let eventsInRanges = false;
    /** How often the markup refers to a handler. */
    let references = 0;
    /** Rules for the classes that static `style` attributes become. A strict style-src CSP allows no attributes. */
    const styleRules: string[] = [];
    /** The first thing that a browser would move or drop. */
    let misplaced: SourceError | undefined;
    const warnings: SourceError[] = [];

    /** Runtime functions the template calls. */
    const runtime = new Set<string>();
    /** Script names whose value the page shows, names that handlers use, and plain ones they change. */
    const slots = new Set<string>(), readProps = new Set<string>(), givenProps: TransformedTemplate['givenProps'] = [];
    const shown = new Set<string>(), handlerNames = new Set<string>(), changed = new Map<string, number>(), uses: TemplateUse[] = [], expressions: TemplateExpression[] = [];

    /**
     * The code of a template expression. Reads of state become calls, and a name that is
     * declared nowhere fails the build. A handler, or a callback for a component, runs
     * later, in the browser only, where another script can have declared the name.
     */
    const compile = (expression: Source, scope: Scope, use: 'value' | 'handler' | 'callback' = 'value'): string => {
      const { code: source, at, near } = expression;
      if (at === undefined) {
        // A quoted value: only the place of its element is known.
        try {
          return compile({ code: source, at: 0, near }, scope, use);
        } catch (error) {
          throw error instanceof SourceError ? new SourceError(error.message, near) : error;
        }
      }
      const handler = use !== 'value';
      // `return save()` is the body of a function.
      const isBody = use === 'handler' && /^\s*return\b/.test(source);
      const before = isBody ? '(function(){' : '';
      const code = `${before}${isBody ? source : source.replace(/[;\s]+$/, '')}${isBody ? '\n})' : ''}`;
      const start = at - before.length;
      const node = parseExpression(code, start, source.trim());
      const fail = (message: string, position: number): never => { throw new SourceError(message, start + position); };
      const taken = code.includes('_$') && findCompilerName(node);
      if (taken) fail(compilerName(taken.name), taken.start);

      const { rows } = scope, inRow = (name: string) => isOfRow(name, scope);
      const given = (name: string) => use === 'handler' && (name === 'e' || name === 'event' || (name === 'row' && rows.length > 0));
      /** What an event of an element runs. What it returns is not used. */
      const run = isBody ? node.expression : use === 'handler' && isFunction(node) ? node : null;
      const references = outerReferences(node, run?.type === 'ArrowFunctionExpression' ? run.body : undefined).filter((r) => !inRow(r.name));
      const edits: Edit[] = [];
      const part: TemplateExpression = { node, references, use, given: use === 'handler' ? ['e', 'event', 'this', ...(rows.length ? ['row'] : [])].filter((name) => !inRow(name)) : [] };
      expressions.push(part);
      const changes = state?.isChanging ? findChanges(node, templateNames(part, bindings, state.types), bindings, use) : [];
      /** Reads in the event itself. The page does not depend on them. */
      const inEvent = new Set<Reference>(), isInside = state && followsInside(state, bindings, changes);
      for (const reference of references) {
        const { name, node: id, parent, write, changesLater, around } = reference, kind = bindings.get(name)?.kind;
        // Itself, or a function that it calls. One that it passes on can be used for anything.
        const isDirect = !around.length || (around.length === 1 && around[0] === run);
        const binding = bindings.get(name), api = binding ? (binding.kind === 'runtime' ? binding.api : '') : namesAreProps ? '' : name;
        if (ONLY_IN_SCRIPT.has(api)) fail(`${api}(…) belongs in the script. There it runs ${ONLY_IN_SCRIPT.get(api)}`, id.start);
        const isSeen = use !== 'handler' || !isDirect || (kind === 'function' && id !== node && !(parent?.type === 'CallExpression' && parent.callee === id));
        if (!isSeen) inEvent.add(reference);
        if (kind) {
          (handler ? handlerNames : shown).add(name);
          uses.push({ name, seen: isSeen, write });
          // Without signals, the page follows what is in an object.
          if (handler && kind === 'value' && (write || (usesSignals && changesLater)) && !changed.has(name)) changed.set(name, near ?? start + id.start);
          continue;
        }
        if (name === 'props' || given(name) || GLOBALS.has(name)) continue;
        if (RUNTIME.has(name) && !ONLY_IN_SCRIPT.has(name)) {
          runtime.add(name);
          continue;
        }
        if (parent?.type === 'UnaryExpression' && parent.operator === 'typeof') continue;
        if (namesAreProps && !write) {
          readProps.add(name);
          const prop = state?.followsInside && isSeen ? `${INSIDE}(props.${name})` : `props.${name}`;
          const value = !handler || id === node ? prop : `("${name}" in props ? ${prop} : ${name})`;
          edits.push(...newEdits(reference), { start: id.start, end: id.end, text: parent?.type === 'Property' && parent.shorthand ? `${name}: ${value}` : value });
        } else if (!handler) {
          fail(`{${shorten(source)}} uses ${name}, which the script does not declare. For a prop, write props.${name}, and for a global, window.${name}. For the text itself, write {'{${name}}'}, or put is:raw on the element`, id.start);
        }
      }
      /**
       * In `row.id === selected`, the other side. Then a row that is not the one before or the one now
       * does not run again. An object is the same one or not, whatever changes in it. A function can
       * compare many things, so there each change counts.
       */
      const comparedWith = ({ node: id, parent, around }: Reference): string => {
        if (around.length || parent?.type !== 'BinaryExpression' || !/^[!=]==$/.test(parent.operator)) return '';
        const other = parent.left === id ? parent.right : parent.left;
        let start = other;
        while (start.type === 'MemberExpression' && !start.computed) start = start.object;
        const isPlain = other.type === 'Literal' || (start.type === 'Identifier' && inRow(start.name));
        return isPlain ? code.slice(other.start, other.end) : '';
      };
      edits.push(...readEdits(references, bindings, 'template', code, start, (r) => (inEvent.has(r) ? null : isInside?.(r) ?? null), comparedWith));
      if (use === 'handler') edits.push(...elementReads(isBody ? node.expression.body : node));
      edits.push(...changeEdits(changes, (part) => applyEdits(code, edits, part.start, part.end)));
      const result = applyEdits(code, edits, node.start, node.end);
      return isBody ? result.slice(before.length, -3).trim() : result;
    };
    /** One that is text, an attribute or the items of a List. */
    const compileShown = (expression: Source, scope: Scope): string => {
      const code = compile(expression, scope);
      expressions.at(-1)!.isShown = true;
      return code;
    };
    /** Compile a handler and return its attribute. */
    const handler = (event: string, source: Source, scope: Scope): string => {
      const closure = compileHandler(compile(source, scope, 'handler'), scope.rows, (name) => bindings.has(name));
      const row = scope.rows[scope.rows.length - 1];
      if (row && closure.usesRow) row.context = true;
      if (row && closure.usesOuterRows) row.outer = true;
      let index = handlers.indexOf(closure.code);
      if (index < 0) index = handlers.push(closure.code) - 1;
      events.add(event);
      references++;
      // What it needs is on the elements around it, unless that component or row is not an element.
      // What is passed to another component has it on an element of its own.
      const inRange = row && closure.usesRow ? row.root !== 'element' : !scope.passed && root.root !== 'element';
      eventsInRanges ||= inRange;
      return ` data-on-${event}="${tag}:${index}${inRange ? '[' : ''}"`;
    };

    /** An attribute's quoted text. Braces in it are text too, which a name in them says was not meant. */
    const plain = (key: string, text: string, node: ParsedNode, scope: Scope): string => {
      const name = /\{\s*(?:(props)\.)?([A-Za-z_$][\w$]*)[^{}]*\}/.exec(text);
      if (name && (name[1] || bindings.has(name[2]) || isOfRow(name[2], scope))) {
        throw new SourceError(`${key}="${text}" on <${node.tag}> is plain text. For a value in it, write ${key}={\`${text.replaceAll('{', '${')}\`}`, node.at);
      }
      return text;
    };

    /** `{children}`: where a component puts the markup its parent passed. */
    const isSlot = (node: ParsedNode): boolean => {
      if (node.type !== 'expression') return false;
      const code = node.content!.trim(), binding = bindings.get(code);
      return code === 'props.children' || (binding ? binding.kind === 'prop' && binding.prop === 'children' : namesAreProps && code === 'children');
    };

    // Serialize a child list, tracking real DOM childNodes indices. Adjacent text
    // runs (e.g. "Count: " + a {count} placeholder) would merge into ONE text node
    // when the HTML is parsed (innerHTML or SSR HTML), breaking paths, so an
    // empty comment separator is emitted between them and counted in the index.
    const serializeChildren = (children: ParsedNode[], scope: Scope, basePath: number[], domIndex = 0): string => {
      let out = '';
      let prevText = false;
      for (const c of withConstants(children, scope)) {
        if (c.type === 'text' && !c.content) continue;
        const isRange = !!c.builtIn || isSlotNode(c, scope.ancestors) || isSlot(c);
        const isText = c.type === 'text' || (c.type === 'expression' && !isRange);
        if (isText && prevText) {
          out += '<!---->';
          domIndex++;
        }
        out += serialize(c, scope, [...basePath, domIndex]);
        domIndex += isRange ? 2 : 1;
        prevText = isText;
      }
      return out;
    };

    /** Write constants such as {'\\u00a0'} into the markup, joined with the text around them. */
    const withConstants = (children: ParsedNode[], scope: Omit<Scope, 'ops' | 'nested'>): ParsedNode[] => {
      const out: ParsedNode[] = [];
      for (const child of children) {
        if (child.type === 'comment') continue;
        const text = child.type === 'expression' ? constantText(child.content!) : null;
        const node = text === null ? child : { type: 'text' as const, content: text };
        const parent = scope.ancestors[scope.ancestors.length - 1];
        if (text?.trim() && rejectsText(parent)) misplaced ||= new SourceError(`{${child.content}} cannot be directly in <${parent}>`, child.at);
        const last = out[out.length - 1];
        if (node.type === 'text' && last?.type === 'text') out[out.length - 1] = { type: 'text', content: (last.content || '') + (node.content || '') };
        else out.push(node);
      }
      return out;
    };

    /** Compile `children` as a block of their own; paths start at the block's fragment. */
    const block = (children: ParsedNode[], scope: Omit<Scope, 'ops' | 'nested'>): Block => {
      const ops: Op[] = [], ns = scope.ns || (scope.ancestors.length ? '' : namespaceOf(children));
      const html = serializeChildren(children, { ...scope, ns, ops, nested: true }, []);
      return { html, ops, ns };
    };

    /**
     * Fill `unit`, a component's root or a row, so that it can be found, moved and removed as
     * a whole. Paths start at its element, or at what holds its range.
     */
    const fill = (unit: Unit, children: ParsedNode[], scope: Scope) => {
      // A space next to its only element can be one between words, unless it lays out the source or nothing shows it.
      const isLayout = ({ type, content = '' }: ParsedNode) => type === 'text' && !/\S/.test(content) && (/[\r\n]/.test(content) || rejectsText(scope.ancestors[scope.ancestors.length - 1]));
      const content = children.filter((c) => c.type !== 'comment' && !isLayout(c));
      const only = content.length === 1 && content[0].type === 'element' ? content[0] : null;
      const isComponent = !!only && components.includes(only.tag!);
      if (only && (only.builtIn || isSlotNode(only, scope.ancestors))) {
        // It is a range already.
        unit.html = serialize(only, scope, [0]);
      } else if (only && !(isComponent && !scope.nested)) {
        unit.root = isComponent ? 'component' : 'element';
        unit.html = serialize(only, scope, []);
      } else {
        // Also around a component's only component: each keeps its event handlers on its own root.
        unit.html = `<!--[-->${serializeChildren(children, scope, [], 1)}<!--]-->`;
      }
    };

    const textCode = ({ content = '', at }: ParsedNode, scope: Scope): string => {
      const kind = isOfRow(content, scope) ? undefined : bindings.get(content)?.kind;
      if (kind === 'function' || kind === 'selector') throw new SourceError(`${content} is a function. To show its result, write {${content}(${kind === 'function' ? '' : '…'})}`, at);
      return compileShown({ code: content, at }, scope);
    };

    /**
     * What is in a <textarea> or <title>. A comment between two texts would be text there, so
     * all of it is one text node.
     */
    const serializeText = (node: ParsedNode, scope: Scope, path: number[]): string => {
      for (const child of node.children!) {
        const tag = child.type === 'text' && !child.raw ? /<([A-Z][\w$]*|slot(?=[\s/>]))/.exec(child.content!)?.[1] : undefined;
        const isPart = tag && (['slot', 'List', 'Show'].includes(tag) || components.includes(tag));
        if (isPart || isSlot(child)) {
          throw new SourceError(`${isPart ? `<${tag}>` : `{${child.content}}`} cannot be in <${node.tag}>, which holds only text. Write the text itself, with {expressions} in it`, child.at ?? node.at);
        }
      }
      const parts = withConstants(node.children!, scope);
      if (parts.every(({ type }) => type === 'text')) return (parts[0]?.content ?? '').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      // The HTML parser drops a line break at the start.
      const code = parts.map((part, i) => (part.type === 'text' ? JSON.stringify(decodeEntities(i ? part.content! : part.content!.replace(/^\r?\n/, ''))) : `_$str(${textCode(part, scope)})`));
      scope.ops.push({ type: 'text', path: [...path, 0], ...(code.length > 1 ? { code: `"" + ${code.join(' + ')}`, joined: true } : { code: textCode(parts[0], scope) }) });
      return ' ';
    };

    const serialize = (node: ParsedNode, scope: Scope, path: number[]): string => {
      // Whitespace is kept exactly as parsed: compiler and browser must see the same nodes.
      if (node.type === 'text') {
        const text = node.content || '', parent = scope.ancestors[scope.ancestors.length - 1];
        // The build's own HTML parser repeats the text before an arrow such as "a --> b".
        return parent === 'script' || parent === 'style' ? text : text.replaceAll('-->', '--&gt;');
      }

      if (node.type === 'expression') {
        const content = node.content || '';
        if (isSlot(node)) {
          slots.add('');
          scope.ops.push({ type: 'slot', path });
          return RANGE;
        }
        const parent = scope.ancestors[scope.ancestors.length - 1];
        if (rejectsText(parent)) misplaced ||= new SourceError(`{${content.trim()}} cannot be directly in <${parent}>`, node.at);
        scope.ops.push({ type: 'text', path, code: textCode(node, scope) });
        // A space keeps a text node in the parsed markup for the binding to write to.
        return ' ';
      }

      const tagName = node.tag!;
      const children = node.children || [];
      if (node.builtIn === 'List') return serializeList(node, children, scope, path);
      if (node.builtIn === 'Show') return serializeShow(node, children, scope, path);
      if (components.includes(tagName)) return serializeComponent(node, children, scope, path);
      if (isSlotNode(node, scope.ancestors)) {
        // <slot>fallback</slot>: the fallback is a block, used when the parent passes nothing.
        const name = slotName(node, 'name');
        slots.add(name);
        scope.ops.push({ type: 'slot', path, fallback: children.length ? block(children, scope) : undefined, ...(name && { name }) });
        return RANGE;
      }
      return serializeElement(node, children, scope, path);
    };

    const serializeList = (node: ParsedNode, children: ParsedNode[], scope: Scope, path: number[]): string => {
      const each = expressionIn(node.attributes?.get('each'), node);
      const [as, index] = rowNames(node);
      for (const [attribute, name] of [['as', as], ['index', index]]) {
        if (!IDENTIFIER.test(name)) throw new SourceError(`<List ${attribute}="${name}"> must be an identifier.`, node.at);
        if (isCompilerName(name)) throw new SourceError(compilerName(name), node.at);
      }
      if (as === index && node.attributes!.has('index')) throw new SourceError(`as and index on this <List> are both ${as}. Give one of them another name`, node.at);
      const keyAttr = node.attributes?.get('key');
      const key = expressionIn(keyAttr, node);
      // key="id" (plain identifier) is shorthand for key={item.id}.
      if (key && !isExpression(keyAttr) && IDENTIFIER.test(key.code.trim())) {
        key.code = `${as}.${key.code.trim()}`;
      }
      const row: Row = { as, index, html: '', ops: [], root: 'range', context: false, outer: false, ns: scope.ns };
      const rowScope: Scope = { ...scope, ops: row.ops, nested: true, rows: [...scope.rows, row] };
      fill(row, children, rowScope);
      if (each) {
        const items = compileShown(each, scope);
        // The list itself can be anywhere in the expression: `each={user.tags}`.
        const isWrapped = !state?.followsInside || /^_\$in\([\w$.]+(\(\))?(, \d)?\)$/.test(items);
        scope.ops.push({ type: 'list', path, each: isWrapped ? items : `${INSIDE}(${items})`, key: key && compile(key, rowScope), row });
      }
      return RANGE;
    };

    const serializeShow = (node: ParsedNode, children: ParsedNode[], scope: Scope, path: number[]): string => {
      const when = expressionIn(node.attributes?.get('when'), node);
      const attr = node.attributes?.get('fallback');
      // fallback={expr} is an expression; fallback="text" a string literal.
      const fallback = attr === undefined ? undefined
        : isExpression(attr) ? compile(expressionIn(attr, node)!, scope) : JSON.stringify(decodeEntities(plain('fallback', attr as string, node, scope)));
      const branch = block(children, scope), otherwise = node.otherwise && block(node.otherwise, scope);
      if (when) scope.ops.push({ type: 'show', path, when: compile(when, scope), fallback, branch, otherwise, fresh: !node.places });
      return RANGE;
    };

    const serializeComponent = (node: ParsedNode, children: ParsedNode[], scope: Scope, path: number[]): string => {
      // String attributes are literals, {expr} attributes getters, so a child that reads
      // props.count inside an effect tracks the parent's signal.
      const props: Prop[] = [];
      node.attributes?.forEach((val, key) => {
        if (key.startsWith('bind:')) {
          throw new SourceError(`${key} on <${node.tag}>: bind: works on form fields. Pass the signal and its setter as props.`, node.at);
        }
        if (key === 'slot') return;
        givenProps.push({ tag: node.tag!, prop: key, at: node.places?.get(key)?.[0] ?? node.at });
        // The child puts the class on an element of its own, where rules of this component must reach it.
        const suffix = key === 'class' && scopeClass ? ` ${scopeClass}` : '';
        if (node.bare?.has(key) && key !== 'class') {
          // <Card featured /> is <Card featured={true} />.
          props.push({ name: key, code: 'true' });
        } else if (isExpression(val)) {
          const code = compile(expressionIn(val, node)!, scope, /^on[A-Z]/.test(key) ? 'callback' : 'value');
          const always = key === 'class' && node.classText ? decodeEntities(plain(key, node.classText, node, scope)) + suffix : '';
          props.push({ name: key, code, ...(always ? { also: always } : suffix && { scope: scopeClass }) });
        } else {
          props.push({ name: key, text: decodeEntities(plain(key, val as string, node, scope)) + suffix });
        }
      });
      // Where the child puts them is unknown here.
      const passed = (nodes: ParsedNode[]) => block(nodes, { ...scope, ancestors: [], ns: '', passed: { outermost: true } });
      const named = bySlot(children), others = named.get('') ?? [];
      named.delete('');
      for (const [name, nodes] of named) givenProps.push({ tag: node.tag!, slot: name, at: nodes.find(({ at }) => at !== undefined)?.at ?? node.at });
      // Between <h1 slot="title"> and <p slot="text"> is only space.
      const isEmpty = named.size ? others.every(({ type, content = '' }) => type === 'comment' || (type === 'text' && !/\S/.test(content))) : !others.length;
      if (!isEmpty) givenProps.push({ tag: node.tag!, slot: '', at: node.at });
      scope.ops.push({
        type: 'component', path, name: node.tag!, props,
        children: isEmpty ? undefined : passed(others),
        ...(named.size && { slots: [...named].map(([name, nodes]) => [name, passed(nodes)]) }),
      });
      return '<!---->';
    };

    const serializeElement = (node: ParsedNode, children: ParsedNode[], scope: Scope, path: number[]): string => {
      const tagName = node.tag!.toLowerCase(), before = references;
      const ns = tagName === 'svg' || tagName === 'math' ? tagName : scope.ns;
      const parent = misplacedIn(tagName, scope.ancestors);
      if (parent) {
        misplaced ||= new SourceError(`<${tagName}> cannot be inside <${parent}>`, node.at);
      }
      let attrs = '';
      // After its options, which can have a value of their own.
      let bound: Op | undefined;

      // Classes besides the element's own: for a static style="…", and the component's scope.
      const extra: string[] = [];
      const styleAttr = node.attributes?.get('style');
      const isStatic = styleAttr !== undefined && !isExpression(styleAttr), fixed = isStatic ? styleAttr as string : node.styleText;
      if (fixed) {
        // What style={…} sets goes before it.
        const sc = styleClass(declarations(decodeEntities(fixed)));
        if (sc) {
          extra.push(sc.cls);
          if (!styleRules.includes(sc.rule)) styleRules.push(sc.rule);
        }
      }
      if (scopeClass) extra.push(scopeClass);
      const added = extra.join(' ');
      if (added && node.attributes?.get('class') === undefined) attrs += ` class="${added}"`;

      node.attributes?.forEach((val, key) => {
        if (key === 'style' && isStatic) return;
        const expression = isExpression(val) ? expressionIn(val, node)! : null;

        if (key.startsWith('bind:')) {
          const signal = (expression?.code ?? val as string).trim(), name = key.slice(5);
          const binding = isOfRow(signal, scope) ? undefined : bindings.get(signal);
          // Which variables are state is found out from uses such as this one.
          const isLet = !usesSignals && (binding?.kind === 'value' || binding?.kind === 'function') && binding.from === 'let';
          const problem = bindProblem(tagName, key, node.attributes!)
            || (binding?.kind !== 'signal' && !isLet && `${binding?.kind === 'import' ? `{${signal}} is imported, and only state that a .soku file shares can be changed from here: export let ${signal} = …` : `it needs ${usesSignals ? 'a signal from createSignal' : 'a variable declared with let'}, and got {${signal}}`}. For anything else, set ${name}={…} and write it back in on${name === 'value' ? 'Input' : 'Change'}`);
          if (problem) throw new SourceError(`${key} on <${node.tag}>: ${problem}.`, expression?.at ?? node.at);
          shown.add(signal);
          uses.push({ name: signal, seen: true, write: true, isField: true });
          bound = { type: 'bind', path, name: name as 'value' | 'checked', get: signal, set: (binding as { setter: string }).setter };
          if (tagName !== 'select') scope.ops.push(bound);
          return;
        }
        if (key.startsWith('on')) {
          const meant = tagName.includes('-') ? undefined : meantEvent(key);
          if (meant) warnings.push(new SourceError(`${key} on <${node.tag}> never runs, because browsers have no such event. Did you mean ${meant}?`, node.at));
          // onClick={fn}, onClick={() => …} and onclick="fn()" all compile to a closure.
          attrs += handler(key.slice(2).toLowerCase(), expressionIn(val, node)!, scope);
          return;
        }
        if (expression) {
          const code = compileShown(expression, scope);
          const also = key !== 'class' ? '' : [node.classText && decodeEntities(plain(key, node.classText, node, scope)), added].filter(Boolean).join(' ');
          scope.ops.push({ type: 'attribute', path, name: key, code, ...(also && { also }), svg: ns !== '', as: writtenAs(tagName, key) });
          return;
        }
        plain(key, val as string, node, scope);
        if (key === 'class' && added) val = val ? `${val} ${added}` : added;
        attrs += ` ${key}="${(val as string).replaceAll('"', '&quot;')}"`;
      });

      if (tagName === 'table') children = withTableBody(children);
      const inner = holdsOnlyText(tagName, ns ? ['svg'] : []) ? serializeText(node, scope, path) : serializeChildren(children, {
        ...scope, ns: HTML_INSIDE.has(tagName) ? '' : ns, ancestors: [...scope.ancestors, tagName], passed: scope.passed && { outermost: false },
      }, path);
      if (scope.passed?.outermost && references > before) scope.ops.push({ type: 'owner', path });
      if (bound && tagName === 'select') scope.ops.push(bound);
      if (VOID_ELEMENTS.has(tagName) && children.length === 0) return `<${tagName}${attrs} />`;
      return `<${tagName}${attrs}>${inner}</${tagName}>`;
    };

    // <List> and <Show> are Sokudo's, also under another name, unless the script imports a component of that name.
    const markBuiltIn = (node: ParsedNode) => {
      const binding = bindings.get(node.tag!), name = binding?.kind === 'runtime' ? binding.api : binding?.kind !== 'import' && node.tag;
      // An `if` is always Sokudo's.
      node.builtIn ??= name === 'List' || name === 'Show' ? name : undefined;
      node.children?.forEach(markBuiltIn);
      node.otherwise?.forEach(markBuiltIn);
    };
    markBuiltIn(templateNode);
    const children = templateNode.children || [];
    const root: Unit = { html: '', ops: [], root: 'range', ns: namespaceOf(children) };
    fill(root, children, { ops: root.ops, rows: [], nested: false, ns: root.ns, ancestors: [] });
    if (misplaced) {
      const message = `${misplaced.message}. Browsers move or drop it`;
      // Without anything to fill in, the page only looks different.
      if (root.ops.length) throw new SourceError(`${message}, so the page would not match this component`, misplaced.at);
      warnings.push(new SourceError(message, misplaced.at));
    }
    return { ...root, warnings, handlers, events, eventsInRanges, styleRules, runtime, readProps, givenProps, slots, shown, handlerNames, changed, uses, expressions };
  }
}

/** Markup and what to do with its nodes. A path is child indexes from the block's root. */
export interface Block {
  html: string;
  ops: Op[];
  /** `svg` or `math` when the markup belongs inside one. */
  ns: string;
}

/** A block that is one thing on the page: an element, a range between two comments, or whatever another component renders. */
export interface Unit extends Block {
  root: 'element' | 'range' | 'component';
}

export interface Row extends Unit {
  /** The row variable, and what its index is called. */
  as: string;
  index: string;
  /** A handler inside reads the row (or an enclosing row), so the row element must carry it. */
  context: boolean;
  outer: boolean;
}

/** As an attribute, a URL that must not be `javascript:`, a form field's state, a property, or an option's value. */
export type WrittenAs = 'attribute' | 'word' | 'url' | 'field' | 'property' | 'option' | 'select';

/**
 * A component's prop: an expression, or literal text. For `class`, `also` are classes that are
 * always there, and `scope` is one that only goes with others: without any, the prop stays empty.
 */
export type Prop = { name: string; code: string; also?: string; scope?: string; text?: undefined } | { name: string; text: string; code?: undefined; also?: undefined; scope?: undefined };

export type Op =
  /** `joined`: several parts, which gives a string. */
  | { type: 'text'; path: number[]; code: string; joined?: boolean }
  /** `also`: classes that are always there. */
  | { type: 'attribute'; path: number[]; name: string; code: string; also?: string; svg: boolean; as: WrittenAs }
  | { type: 'bind'; path: number[]; name: 'value' | 'checked'; get: string; set: string }
  | { type: 'list'; path: number[]; each: string; key?: string; row: Row }
  /** `fresh`: written as `if={…}`, and not as a <Show>. */
  | { type: 'show'; path: number[]; when: string; fallback?: string; branch: Block; otherwise?: Block; fresh: boolean }
  | { type: 'component'; path: number[]; name: string; props: Prop[]; children?: Block; slots?: [name: string, content: Block][] }
  | { type: 'slot'; path: number[]; fallback?: Block; name?: string }
  /** An element with handlers, passed to another component: it says whose they are. */
  | { type: 'owner'; path: number[] };

export interface TransformedTemplate extends Unit {
  /** Event handler closures; the markup refers to them by index. */
  handlers: string[];
  /** Event types the template listens to. */
  events: Set<string>;
  /** A handler may belong to a component or row that is not one element. */
  eventsInRanges: boolean;
  styleRules: string[];
  /** Runtime functions it uses. */
  runtime: Set<string>;
  /** Props it reads by their name alone: `{title}`. */
  readProps: Set<string>;
  /** Props it gives to other components, and what it puts in their slots. */
  givenProps: { tag: string; prop?: string; slot?: string; at?: number }[];
  /** The names of its slots. '' is the one without a name. */
  slots: Set<string>;
  /** Names of the script whose value the page shows. */
  shown: Set<string>;
  /** Names of the script that handlers use. */
  handlerNames: Set<string>;
  /** Plain variables that a handler itself changes, with the place. */
  changed: Map<string, number>;
  /** What is allowed, and probably a mistake. */
  warnings: SourceError[];
  /** Every use of a name of the script. */
  uses: TemplateUse[];
  expressions: TemplateExpression[];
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
  /** In what is passed to a component. `outermost`: no element of it is around. */
  passed?: { outermost: boolean };
}

/** Whether a List around it gives this name. */
const isOfRow = (name: string, { rows }: Pick<Scope, 'rows'>) => rows.some((row) => row.as === name || row.index === name);

/** What a <List> calls its item and its index: `<List each={todos} as="todo" index="i">`. */
export function rowNames({ attributes }: ParsedNode): [as: string, index: string] {
  const name = (attribute: string, otherwise: string) => {
    const value = attributes?.get(attribute);
    return ((typeof value === 'string' ? value : value?.code) || otherwise).trim();
  };
  return [name('as', 'item'), name('index', 'index')];
}

/** The place of a List, a Show or a component's children: its nodes come between two comments. */
const RANGE = '<!--[--><!--]-->';
/** `<slot>`, for the children a parent passes. One with a name in a <template> is an element for a shadow root. */
const isSlotNode = (node: ParsedNode, ancestors: string[]) => node.tag === 'slot' && !(node.attributes?.has('name') && ancestors.includes('template'));

/** The name in `<slot name="title">`, or in `slot="title"`. */
function slotName(node: ParsedNode, attribute: 'name' | 'slot'): string {
  const name = node.attributes?.get(attribute);
  if (isExpression(name)) throw new SourceError(`${attribute} on <${node.tag}> has to be text, because the page is made before the value is known: ${attribute}="title"`, node.places?.get(attribute)?.[0] ?? node.at);
  return (name as string | undefined)?.trim() ?? '';
}

/**
 * What a component gets for each of its slots: `<h1 slot="title">`, and under '' what has no name. A
 * `<template slot="title">` is not there itself, so that a slot can get text, or several elements.
 */
function bySlot(children: ParsedNode[]): Map<string, ParsedNode[]> {
  const found = new Map<string, ParsedNode[]>();
  /** An `if` is around its element. */
  const nameOf = (node: ParsedNode): string => (node.builtIn === 'Show' && node.children?.[0] ? nameOf(node.children[0]) : node.type === 'element' ? slotName(node, 'slot') : '');
  const content = (node: ParsedNode): ParsedNode[] => {
    if (node.builtIn === 'Show') return [{ ...node, children: node.children!.flatMap(content), otherwise: node.otherwise?.flatMap(content) }];
    if (!node.attributes?.has('slot')) return [node];
    if (node.tag === 'template') return node.children!;
    return [{ ...node, attributes: new Map([...node.attributes].filter(([name]) => name !== 'slot')) }];
  };
  for (const child of children) {
    const name = nameOf(child);
    found.set(name, [...found.get(name) ?? [], ...(name ? content(child) : [child])]);
  }
  return found;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const VOID_ELEMENTS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

/** Decode the character references a static attribute value may contain (props are values, not markup). */
export function decodeEntities(s: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    if (named[e.toLowerCase()]) return named[e.toLowerCase()];
    // The other names, of which there are 2,000: the build has a DOM that knows them.
    const element = (globalThis as any).document?.createElement('i');
    if (!element) return m;
    element.innerHTML = m;
    return element.textContent;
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

/** Whether a browser would read a declaration as one, whatever its value means: it cannot reach what is after it. */
export function isDeclaration(text: string): boolean {
  if (!/^(--[-\w]|-?[a-z_])[-\w]*\s*:\s*[^\s!]/i.test(text)) return false;
  const open: string[] = [];
  // Strings, escaped characters and comments, then brackets, and what is left of a string or comment that does not end.
  for (const [part] of text.matchAll(/"(?:[^"\\\n]|\\[^])*"|'(?:[^'\\\n]|\\[^])*'|\\[^]|\/\*[^]*?\*\/|\/\*|[\\"'()[\]{};]/g)) {
    if (part === '(' || part === '[' || part === '{') open.push(part);
    else if (part === ')' || part === ']' || part === '}') {
      if (open.pop() !== { ')': '(', ']': '[', '}': '{' }[part]) return false;
    } else if (part.length === 1 ? part !== ';' || !open.length : part === '/*') return false;
  }
  return !open.length;
}

/** Matches every element, and counts as three ids. */
const AS_STRONG_AS_INLINE = ':not(#_#_#_)';

/**
 * A class and its rule in place of a `style` attribute (strict style-src CSP). Like an
 * inline style, the rule wins from other rules, and gives way to `!important`, animations
 * and a style set by a script. `prefix` is 'ps' for styles in the template, and 'pd' for
 * ones the server render produced (removed again when a style binding takes over).
 */
export function styleClass(css: string, prefix = 'ps'): { cls: string; rule: string } | null {
  const decls = splitDeclarations(css).filter((d) => d.includes(':'));
  if (!decls.length) return null;
  const body = decls.join(';');
  const cls = `${prefix}-${parseInt(createHash('sha256').update(body).digest('hex').slice(0, 10), 16).toString(36)}`;
  return { cls, rule: `.${cls}${AS_STRONG_AS_INLINE}{${body}}` };
}


/** The element of an event handler, in compiled code. */
const ELEMENT = '_$this';

/** `this` in a handler is its element, as in plain HTML. Functions and classes inside have their own. */
function elementReads(handler: any): Edit[] {
  const edits: Edit[] = [];
  walk(handler, {
    enter(node: any) {
      if (node.type === 'ThisExpression') edits.push({ start: node.start, end: node.end, text: ELEMENT });
      else if (/^(FunctionExpression|FunctionDeclaration|ClassBody)$/.test(node.type)) this.skip();
    },
  });
  return edits;
}

/** An expression, and where it is in the template: exactly, or `near` for one in quotes. */
export interface Source {
  code: string;
  at?: number;
  near?: number;
}

/** The expression in an attribute of `node`: {code}, "{code}", or the text itself. */
export function expressionIn(attr: string | { code: string; at?: number } | undefined, node: ParsedNode): Source | undefined {
  if (typeof attr !== 'string') return attr && { code: attr.code, at: attr.at };
  const text = attr.trim();
  // Between quotes it is HTML, where &quot; is a quote.
  return { code: decodeEntities(isExpression(text) ? text.slice(1, -1) : attr), near: node.at ?? 0 };
}

/** `name` used as an identifier: not a property (`x.name`), but a spread (`...name`) counts. */
export const IDENT_RE = (name: string) => new RegExp(`(^|[^\\w$.]|\\.\\.\\.)${name.replace(/\$/g, '\\$')}([^\\w$]|$)`);

const URL_ATTRIBUTES = new Set(['href', 'xlink:href', 'src', 'action', 'formaction', 'data']);
/** State that an attribute only sets at first. After that the page changes the property. */
const FIELDS: Record<string, string[]> = {
  value: ['input', 'textarea', 'select'], checked: ['input'], selected: ['option'], muted: ['video', 'audio'],
};

/** Attributes where true and false are words. In all others they mean present and absent. */
const WORDS = /^(aria-|data-|(contenteditable|draggable|spellcheck|writingsuggestions|focusable|preserveAlpha|autoReverse|externalResourcesRequired)$)/i;

function writtenAs(tag: string, name: string): WrittenAs {
  if (FIELDS[name]?.includes(tag)) return tag === 'select' ? 'select' : 'field';
  if (name === 'value' && tag === 'option') return 'option';
  if (name === 'indeterminate' && tag === 'input') return 'property';
  // Custom elements take rich values as properties.
  if (tag.includes('-') && (name === 'value' || name === 'checked')) return 'property';
  return URL_ATTRIBUTES.has(name.toLowerCase()) ? 'url' : WORDS.test(name) ? 'word' : 'attribute';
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
    if (!input || (type !== undefined && !isExpression(type) && type !== 'checkbox')) {
      return type === 'radio' ? 'a radio button is not told when another one is chosen. Set checked={…} and write the choice back in onChange'
        : 'it works on <input type="checkbox">';
    }
    return '';
  }
  return 'only bind:value and bind:checked exist';
}

export interface Handler {
  code: string;
  usesRow: boolean;
  usesOuterRows: boolean;
}

/**
 * An event handler as closure source: `(e)` at the top level, and `(e, item, index, $p)` in
 * a List row, where `item` is the innermost row variable and `$p` the rows around it,
 * outermost first. `event` is another name for `e`, and `row` for `item`, unless the
 * component or a row uses that name (`declared`).
 * The closure returns the expression's value. The runtime calls it with the event when it
 * is a function, so `onClick={save}` and `onClick={() => save(1)}` both work.
 * Trailing parameters the handler does not use are left out.
 */
export function compileHandler(code: string, rows: Pick<Row, 'as' | 'index'>[], declared: (name: string) => boolean = () => false): Handler {
  const isReturnBody = /^return\b/.test(code);
  const uses = (name: string) => IDENT_RE(name).test(code);
  const row = rows[rows.length - 1], names = new Set(row && [row.as, row.index]);
  const prelude: string[] = [];
  let usesOuterRows = false;
  // What the rows around it are called (innermost binding of a repeated name wins).
  for (let i = rows.length - 2; i >= 0; i--) {
    for (const [name, part] of [[rows[i].as, 'item'], [rows[i].index, 'index']]) {
      if (!names.has(name) && uses(name)) {
        prelude.push(`const ${name} = $p[${i}].${part};`);
        usesOuterRows = true;
      }
      names.add(name);
    }
  }
  const free = (name: string) => !names.has(name) && !declared(name) && uses(name);
  const event = names.has('e') || declared('e') ? '_$e' : 'e';
  if (uses(ELEMENT)) prelude.push(`const ${ELEMENT} = ${event}.currentTarget;`);
  if (free('event')) prelude.push(`const event = ${event};`);
  if (row && free('row')) prelude.push(`const row = ${row.as};`);

  const params = row ? [event, row.as, row.index === row.as ? '_$i' : row.index, '$p'] : [event];
  const pre = prelude.join(' ');
  const needed = (p: string) => (p === '$p' ? usesOuterRows : uses(p) || IDENT_RE(p).test(pre));
  while (params.length && !needed(params[params.length - 1])) params.pop();
  const head = `(${params.join(', ')}) =>`;
  const body = isReturnBody ? `{ ${pre} ${code}\n}` : pre ? `{ ${pre} return (${code}); }` : `(${code})`;
  return { code: `${head} ${body}`, usesRow: params.length > 1, usesOuterRows };
}
