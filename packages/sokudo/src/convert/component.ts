// ============================================================================
// FILE: src/convert/component.ts
// A component with signals, as it was written before v0.21, with plain state.
// ============================================================================
//
//   const [count, setCount] = createSignal(0);      let count = 0;
//   const double = createMemo(() => count() * 2);   const double = count * 2;
//   <b onClick={() => setCount(c => c + 1)}>        <b onClick={() => count++}>
//   <Show when={open()}><p>…</p></Show>             <p if={open}>…</p>
//
// Only what has to change does: comments, spaces and the rest stay as they were written. A component
// with one signal left works as before v0.21, all of it. So its script is converted whole or not at all.

import * as acorn from 'acorn';
import { walk } from 'estree-walker';
import { HTMLParser, isExpression, type ParsedNode } from '../bundler/compiler/html-parser';
import { splitSections, type Sections } from '../bundler/compiler/sections';
import { parseTypeScript, withoutTypes } from '../bundler/compiler/typescript';
import { applyEdits, declaredIn, isFunction, namesInside, outerReferences, parseExpression, runtimeApi, type Bindings, type Edit, type Reference } from '../server/scope';
import { isRuntime } from '../server/sokudo-plugin';
import { decodeEntities, expressionIn } from '../server/template-transformer';

/** Something to tell the author, and its line in the converted file. */
export interface Remark { message: string; line: number }
/** The same, with its place in the file as it was. */
interface Found { message: string; at: number }

export interface Converted {
  code: string;
  /** What works in another way now, or stays as it was. */
  remarks: Remark[];
  /** Why the script still has signals. */
  kept?: Remark;
}

/** What in the script cannot be written with plain state. */
class CannotConvert extends Error {
  constructor(message: string, readonly at: number) {
    super(message);
  }
}

interface Signal { kind: 'signal'; name: string; setter?: string; /** Only numbers are put in it. */ isNumber: boolean }
interface Selector { kind: 'selector'; source: any; params: string[] }
type Made = Signal | { kind: 'memo' } | Selector;

const CREATES = /^create(Signal|Memo|Selector)$/;
/** What `setCount` in an expression can be without parentheses around it. */
const TAKES_ASSIGNMENT = /^(ExpressionStatement|ArrowFunctionExpression|ArrayExpression|Property|ReturnStatement|ThrowStatement|SequenceExpression|ParenthesizedExpression|TemplateLiteral|IfStatement|WhileStatement|DoWhileStatement|SwitchStatement|YieldExpression)$/;
/** These bind less tightly than `===`. */
const LOOSE = /^(ConditionalExpression|LogicalExpression|AssignmentExpression|ArrowFunctionExpression|SequenceExpression|YieldExpression)$/;
/** They look at the page, or move what is on it. */
const LOOKS = /^(focus|blur|select|scrollIntoView|scrollTo|scrollBy|getBoundingClientRect|getClientRects|showModal|querySelector|querySelectorAll|getElementById|animate|offset(Width|Height|Top|Left)|client(Width|Height)|scroll(Width|Height|Top|Left))$/;

const bare = (node: any): any => (node?.type === 'ParenthesizedExpression' ? bare(node.expression) : node);
const isName = (node: any, name: string) => node?.type === 'Identifier' && node.name === name;

/** A script, or an expression in the template. Its edits are for places in `code`. */
class Piece {
  readonly edits: Edit[] = [];
  private readonly parents = new Map<any, any>();

  /** `rows` are the variables of the Lists around it. `isEvent`: what it gives is not used. */
  constructor(readonly code: string, readonly ast: any, readonly from: number, readonly rows: string[] = [], readonly isEvent = false) {
    walk(ast, { enter: (node: any, parent: any) => { if (parent) this.parents.set(node, parent); } });
  }

  references(): Reference[] {
    const result = bare(this.ast);
    return outerReferences(this.ast, this.isEvent ? (isFunction(result) ? result.body : this.ast) : undefined).filter(({ name }) => !this.rows.includes(name) && !(this.rows.length && name === 'index'));
  }

  parentOf(node: any): any {
    return this.parents.get(node);
  }

  text(node: any): string {
    return this.code.slice(node.start, node.end);
  }

  replace(start: number, end: number, text: string) {
    if (hasComment(this.code.slice(start, end))) throw new CannotConvert('there is a comment in the middle of this. Put it on a line of its own', this.from + start);
    this.edits.push({ start, end, text });
  }

  /** Another variable with this name, which is the one that `node` would mean. `except` declares nothing. */
  isHidden(name: string, node: any, except?: any): boolean {
    for (let at = this.parents.get(node); at; at = this.parents.get(at)) {
      if (at.type !== 'Program' && at !== except && namesInside(at)?.some((id) => id.name === name)) return true;
    }
    return this.rows.includes(name) || (this.rows.length > 0 && name === 'index');
  }

  fail(message: string, node: any): never {
    throw new CannotConvert(message, this.from + node.start);
  }
}

/** `follows` gives the names in a converted component that the compiler lets follow state. */
export function convertComponent(source: string, follows?: (code: string) => Set<string>): Converted {
  const sections = splitSections(source), edits: Edit[] = [], remarks: Found[] = [];
  const root = new HTMLParser().parse(sections.template, sections.isTypeScript);
  let kept: Found | undefined;
  try {
    const script = new ScriptConverter(sections, source, root, remarks);
    edits.push(...script.run());
    if (edits.length && follows) edits.push(...script.keepCopies(follows(applyEdits(source, edits))));
  } catch (error) {
    if (!(error instanceof CannotConvert)) throw error;
    kept = { message: error.message, at: error.at };
    edits.length = remarks.length = 0;
  }
  edits.push(...conditions(sections, source, root, edits, remarks));
  const told = ({ message, at }: Found): Remark => ({ message, line: applyEdits(source, edits, 0, at).split('\n').length });
  return { code: applyEdits(source, edits), remarks: remarks.sort((a, b) => a.at - b.at).map(told), kept: kept && told(kept) };
}

class ScriptConverter {
  private readonly script: Piece;
  private readonly pieces: Piece[];
  private readonly bindings: Bindings = new Map();
  private readonly made = new Map<string, Made>();
  /** The signal that a setter is for. */
  private readonly setters = new Map<string, Signal>();
  /** Calls of createSignal and the like that are converted. */
  private readonly done = new Set<any>();
  /** Selectors are written out at the end, when it is known how their source is written. */
  private readonly selectors: (() => void)[] = [];
  /** State that an effect sets. */
  private readonly setInEffects = new Set<string>();

  constructor(private readonly sections: Sections, private readonly source: string, private readonly root: ParsedNode, private readonly remarks: Found[]) {
    const { written, isTypeScript } = sections, from = written ? sections.offsetIn('script', 0) : 0;
    const ast = isTypeScript ? { type: 'Program', start: 0, end: written.length, body: parseTypeScript(written).body }
      : acorn.parse(written, { ecmaVersion: 'latest', sourceType: 'module', preserveParens: true });
    this.script = new Piece(written, ast, from);
    this.pieces = [this.script];
  }

  run(): Edit[] {
    this.readImports();
    if (!this.script.references().some(({ node }) => CREATES.test(runtimeApi(node, this.bindings) ?? ''))) {
      if (this.source.startsWith(this.script.code, this.script.from)) this.nameEffects();
      return this.edits();
    }
    if (!this.source.startsWith(this.script.code, this.script.from)) throw new CannotConvert('the script is in two parts of the file. Put all of it in the <script>', 0);
    this.readDeclarations();
    this.readTemplate(this.root, []);
    for (const piece of this.pieces) for (const reference of piece.references()) this.convert(piece, reference);
    this.selectors.forEach((write) => write());
    for (const piece of this.pieces) this.readsAfterEffects(piece);
    this.nameEffects();
    this.removeImports();
    return this.edits();
  }

  private edits(): Edit[] {
    return this.pieces.flatMap(({ edits, from }) => edits.map((edit) => ({ ...edit, start: from + edit.start, end: from + edit.end })));
  }

  /** `createEffect` is called `always` now. It keeps its name in a component that has an `always` of its own. */
  private nameEffects() {
    const binding = this.bindings.get('createEffect'), isOurs = !binding || (binding.kind === 'runtime' && binding.api === 'createEffect');
    const uses = this.pieces.flatMap((piece) => piece.references().filter(({ name }) => isOurs && name === 'createEffect').map((reference) => ({ piece, ...reference })));
    if (this.bindings.has('always') || uses.some(({ piece, node }) => piece.isHidden('always', node))) return;
    for (const { piece, node, shorthand } of uses) piece.replace(node.start, node.end, shorthand ? 'createEffect: always' : 'always');
    for (const node of this.statements) {
      if (node.type !== 'ImportDeclaration' || !isRuntime(node.source.value)) continue;
      for (const { imported } of node.specifiers) if (imported?.name === 'createEffect') this.script.replace(imported.start, imported.end, 'always');
    }
  }

  /**
   * `const first = count();` ran once, and `const first = count;` follows. So that becomes a `let`. And a
   * memo that would not follow cannot be a `const`: what it reads is in another file, which has signals.
   */
  keepCopies(follows: Set<string>): Edit[] {
    const { script } = this, edits: Edit[] = [], references = script.references();
    /** Names that are made from a signal here, also through a function. */
    const readsSignal = (from: any, seen = new Set<any>([from])): boolean => references.some(({ name, node }) => {
      if (node.start < from.start || node.end > from.end) return false;
      if (this.made.has(name)) return true;
      const own = this.functionHere(name);
      return !!own && !seen.has(own) && readsSignal(own, seen.add(own));
    });
    for (const statement of this.statements) {
      const node = statement.declaration ?? statement;
      if (node.type !== 'VariableDeclaration') continue;
      const names = (declaration: any) => declaredIn(declaration.id).map(({ name }) => name);
      for (const declaration of node.declarations) {
        const [name] = names(declaration), elsewhere = references.find((r) => r.node.start >= declaration.init?.start && r.node.end <= declaration.end && this.bindings.get(r.name)?.kind === 'import');
        if (this.made.get(name)?.kind === 'memo' && !follows.has(name) && elsewhere) script.fail(`${name} reads ${elsewhere.name} from another file, and a const does not follow signals there. Move that state to a .soku file that shares it`, declaration);
      }
      if (node.kind !== 'const' || !node.declarations.some((declaration: any) => names(declaration).some((name) => follows.has(name) && !this.made.has(name)) && declaration.init && readsSignal(declaration.init))) continue;
      if (node.declarations.some((declaration: any) => names(declaration).some((name) => this.made.has(name)))) script.fail('this declares state together with something else. Write a statement for each', node);
      const start = script.from + node.start;
      edits.push({ start, end: start + node.kind.length, text: 'let' });
    }
    return edits;
  }

  // ---- What the script declares ----

  private get statements(): any[] {
    return this.script.ast.body;
  }

  private readImports() {
    for (const node of this.statements) {
      if (node.type !== 'ImportDeclaration') {
        const { declarations = [], id, type } = node.declaration ?? node;
        for (const name of [...declarations.flatMap((d: any) => declaredIn(d.id)), ...(/^(Function|Class)Declaration$/.test(type) ? [id] : [])]) this.bindings.set(name.name, { kind: 'value' });
      } else for (const { local, imported } of node.specifiers) {
        this.bindings.set(local.name, isRuntime(node.source.value) && imported ? { kind: 'runtime', api: imported.name } : { kind: 'import' });
      }
    }
  }

  private readDeclarations() {
    for (const statement of this.statements) {
      const node = statement.declaration ?? statement;
      if (node.type !== 'VariableDeclaration') continue;
      const apis = node.declarations.map(({ init }: any) => (init?.type === 'CallExpression' ? runtimeApi(init.callee, this.bindings) ?? '' : ''));
      if (!apis.some((api: string) => CREATES.test(api))) continue;
      const word = (api: string) => (api === 'createSignal' ? 'let' : api === 'createMemo' ? 'const' : api === 'createSelector' ? '' : node.kind);
      if (apis.some((api: string) => word(api) !== word(apis[0]))) this.script.fail('this declares state together with something else. Write a statement for each', node);
      node.declarations.forEach((declaration: any, i: number) => {
        if (declaration.init.arguments.some(({ type }: any) => type === 'SpreadElement')) this.script.fail(`what ${apis[i]} gets is not written here`, declaration.init);
        if (apis[i] === 'createSignal') this.signal(declaration);
        else if (apis[i] === 'createMemo') this.memo(declaration);
        else this.selector(declaration);
        this.done.add(declaration.init.callee);
      });
      if (word(apis[0])) this.script.replace(node.start, node.start + node.kind.length, word(apis[0]));
      else this.removeStatement(statement);
    }
  }

  private signal({ id, init, end }: any) {
    const { script } = this, [value, options] = init.arguments;
    if (id.type !== 'ArrayPattern') script.fail(`${script.text(id)} is both parts of a signal. Write const [value, setValue] = createSignal(…) first`, id);
    const [name, setter] = id.elements;
    if (name?.type !== 'Identifier' || id.elements.length > 2 || (setter && setter.type !== 'Identifier')) script.fail('only const [value, setValue] = createSignal(…) can be converted', id);
    if (options) script.fail('createSignal takes only the first value', options);
    const signal: Signal = { kind: 'signal', name: name.name, setter: setter?.name, isNumber: isNumber(value) };
    this.made.set(name.name, signal);
    if (setter) this.setters.set(setter.name, signal);
    const type = init.typeArguments?.params[0], start = `${name.name}${type ? `: ${script.text(type)}` : ''}`;
    if (!value) return script.replace(id.start, end, start);
    const inner = unwrapped(value);
    this.replaceAround(id.start, inner, end, `${start} = `);
  }

  private memo({ id, init, end }: any) {
    const { script } = this, [get, ...more] = init.arguments;
    if (id.type !== 'Identifier' || !get) script.fail('only const value = createMemo(() => …) can be converted', id);
    if (more.length) script.fail('createMemo gets a second argument here, and a const has no such thing', more[0]);
    this.made.set(id.name, { kind: 'memo' });
    const type = init.typeArguments?.params[0];
    if (type) script.replace(id.end, id.end, `: ${script.text(type)}`);
    if (!isFunction(get)) {
      // `createMemo(total)`: a signal there gives its value, and a function is called.
      this.replaceAround(init.start, get, end, '', isName(get, get.name) && this.made.has(get.name) ? '' : '()');
      return;
    }
    if (get.params.length) script.fail('this createMemo uses the value it had before. Keep that in a let, and change it where the rest changes', get.params[0]);
    if (get.async || get.generator) script.fail('an async function gives a promise, and not a value', get);
    const only = get.body.type === 'BlockStatement' && get.body.body.length === 1 && get.body.body[0].type === 'ReturnStatement' ? get.body.body[0].argument : null;
    const value = get.body.type === 'BlockStatement' ? only : get.body;
    if (value && !hasComment(script.code.slice(init.start, value.start) + script.code.slice(value.end, end))) this.replaceAround(init.start, unwrapped(value), end, '');
    else this.replaceAround(init.start, get, end, '(', ')()');
  }

  private selector({ id, init }: any) {
    const { script } = this, [get, equals] = init.arguments;
    if (id.type !== 'Identifier' || !get) script.fail('only const isSelected = createSelector(selected) can be converted', id);
    if (equals) script.fail('this createSelector compares in its own way. Write a function that compares', equals);
    const source = !isFunction(get) ? get : get.body.type !== 'BlockStatement' && !get.params.length ? bare(get.body) : script.fail('only createSelector(() => value) can be converted', get);
    if (!isFunction(get) && !isName(get, get.name)) script.fail('only createSelector(() => value) can be converted', get);
    this.made.set(id.name, { kind: 'selector', source, params: outerReferences({ type: 'ExpressionStatement', expression: source }).map(({ name }) => name) });
  }

  /** `text` in place of what is between `start` and `inner`, and `after` in place of what follows it up to `end`. */
  private replaceAround(start: number, inner: any, end: number, text: string, after = '') {
    this.script.replace(start, inner.start, text);
    this.script.replace(inner.end, end, after);
  }

  /** With the line it is on. */
  private removeStatement({ start, end }: any) {
    const { code } = this.script, before = /(^|\n)[ \t]*$/.exec(code.slice(0, start)), after = /^[ \t]*(\n|$)/.exec(code.slice(end));
    if (before && after) this.script.replace(before.index + before[1].length, end + after[0].length, '');
    else this.script.replace(start, end + /^[ \t]*/.exec(code.slice(end))![0].length, '');
  }

  // ---- The template ----

  private readTemplate(node: ParsedNode, rows: string[]) {
    if (node.type === 'expression') this.expression(node.content!, node.at, node.at!, rows);
    if (node.type !== 'element') return;
    const { attributes = new Map(), children = [] } = node, isList = node.tag === 'List' && !this.isImported('List');
    const as = attributes.get('as'), item = isList ? ((typeof as === 'string' ? as : as?.code) || 'item').trim() : '', inside = isList ? [...rows, item] : rows;
    for (const [name, value] of attributes) {
      const isHandler = /^on/i.test(name), isField = name.startsWith('bind:');
      if (!isExpression(value) && !(isHandler && /^[a-z]/.test(node.tag!)) && !isField) continue;
      if (isList && name === 'as') continue;
      const { code, at, near = node.at! } = expressionIn(value, node)!;
      this.expression(code, at ?? this.placeOf(node, name, code), near, name === 'key' ? inside : rows, isHandler && /^[a-z]/.test(node.tag!));
      if (isField) for (const signal of [this.made.get(code.trim())]) if (signal?.kind === 'signal') signal.isNumber = false;
    }
    for (const child of [...children, ...(node.otherwise ?? [])]) this.readTemplate(child, inside);
  }

  private isImported(name: string) {
    const binding = this.bindings.get(name);
    return !!binding && binding.kind !== 'runtime';
  }

  /** Where the code of a value in quotes is, when it is there as it is. */
  private placeOf(node: ParsedNode, name: string, code: string): number | undefined {
    const text = node.attributes!.get(name) as string, at = text.indexOf(code);
    return at < 0 ? undefined : node.places!.get(name)![1] + at;
  }

  private expression(code: string, at: number | undefined, near: number, rows: string[], isEvent = false) {
    const isBody = isEvent && /^\s*return\b/.test(code), plain = this.sections.isTypeScript ? withoutTypes(code, { isExpression: true }).code : code;
    const ast = isBody ? acorn.parse(plain, { ecmaVersion: 'latest', allowReturnOutsideFunction: true, preserveParens: true }) : parseExpression(plain.replace(/[;\s]+$/, ''), at ?? near);
    const piece = new Piece(code, ast, this.sections.offsetIn('template', at ?? near), rows, isEvent && !isBody);
    if (at !== undefined) this.pieces.push(piece);
    else if (piece.references().some(({ name }) => this.made.has(name) || this.setters.has(name))) {
      throw new CannotConvert('this is in quotes and has character references such as &quot;. Write it in braces: onClick={…}', piece.from);
    }
  }

  // ---- Uses ----

  private convert(piece: Piece, reference: Reference) {
    const { name, node, parent, shorthand } = reference, made = this.made.get(name), setter = this.setters.get(name);
    const call = parent?.type === 'CallExpression' && parent.callee === node ? parent : null;
    const api = runtimeApi(node, this.bindings);
    if (api && CREATES.test(api) && !this.done.has(node)) {
      piece.fail(reference.around.length ? `${api} is called in a function here. State is a let at the top of a script, or something in an object: the page follows both` : `this ${api} has no name of its own. Write const … = ${api}(…)`, node);
    }
    if (piece === this.script && this.isDeclaredBy(node)) return;
    if (api === 'batch' && call) return this.batch(piece, call, reference);
    if (setter) return call ? this.set(piece, reference, call, setter) : this.giveSetter(piece, reference, setter);
    if (made?.kind === 'selector') return call ? this.select(piece, call, made) : this.giveSelector(piece, reference, made);
    if (!made) return;
    if (call) return piece.replace(node.end, call.end, '');
    // `untrack(count)` gets the signal itself.
    const outer = parent?.type === 'CallExpression' && parent.arguments[0] === node ? runtimeApi(parent.callee, this.bindings) : null;
    if (/^(untrack|always)$/.test(outer ?? '')) piece.replace(node.start, node.end, `() => ${name}`);
    else if (reference.write) piece.fail(`${name} is assigned here, and it is a signal`, node);
    else if (shorthand) return;
  }

  /** The names in `const [count, setCount]` and `createMemo(count)` are converted with the declaration. */
  private isDeclaredBy(node: any): boolean {
    const parent = this.script.parentOf(node);
    return parent?.type === 'CallExpression' && this.done.has(parent.callee) && parent.arguments[0] === node;
  }

  private needsName(piece: Piece, name: string, node: any, except?: any) {
    if (piece.isHidden(name, node, except)) piece.fail(`${name} is another variable here, so this cannot change the state with that name. Give one of them another name`, node);
  }

  private set(piece: Piece, { node, around }: Reference, call: any, signal: Signal) {
    const [value, ...more] = call.arguments, { name } = signal;
    if (more.length || value?.type === 'SpreadElement') piece.fail(`${node.name} takes one value`, call);
    this.needsName(piece, name, call);
    this.looksAtPage(piece, call);
    if (around.some((fn) => this.isInEffect(piece, fn))) this.setInEffects.add(name);
    const parent = piece.parentOf(call), isFree = !parent || TAKES_ASSIGNMENT.test(parent.type) || (parent.type === 'CallExpression' && parent.callee !== call);
    // What a handler gives is called when it is a function, and an effect calls it later. A setter gave nothing.
    const isGiven = parent?.type === 'ArrowFunctionExpression' && parent.body === call, user = isGiven && piece.parentOf(parent);
    const isCalled = isGiven && ((piece.isEvent && !user && storesFunction(value)) || this.isInEffect(piece, parent));
    const [open, close] = isCalled ? ['{ ', '; }'] : isFree ? ['', ''] : ['(', ')'], put = (inner: any, before: string, after = '') => {
      piece.replace(call.start, inner.start, `${open}${before}`);
      piece.replace(inner.end, call.end, `${after}${close}`);
    };
    if (!value) return piece.replace(call.start, call.end, `${open}${name} = undefined${close}`);

    let result = value, old = (_node: any) => false;
    if (isFunction(value)) {
      const param = value.params[0], inner = value.body.type === 'BlockStatement' ? null : this.withState(piece, value, name);
      // Its own function, called with the value of now.
      if (!inner) return put(value, `${name} = (`, `)(${param ? name : ''})`);
      for (const { node: id, shorthand } of inner) piece.replace(id.start, id.end, shorthand ? `${id.name}: ${name}` : name);
      const places = new Set(inner.map((reference) => reference.node));
      old = (id) => places.has(id);
      result = value.body;
    } else if (this.getsFunction(value, around)) {
      piece.fail(`${value.name} is a function in some calls, and ${node.name} called that with the old value. Write ${node.name}((old) => ${value.name}(old)), and give it a function in all of them`, value);
    } else if (value.type === 'Identifier' && this.isFunctionHere(piece, value)) return put(value, `${name} = `, `(${name})`);

    const sum = bare(result), isOld = (id: any) => old(id) || (isName(id, name) && !piece.isHidden(name, id)) || (id?.type === 'CallExpression' && isName(id.callee, name) && !id.arguments.length);
    if (sum.type === 'BinaryExpression' && /^([-+*/%]|\*\*)$/.test(sum.operator) && isOld(sum.left)) {
      const isOne = sum.right.type === 'Literal' && sum.right.value === 1;
      if (isOne && (sum.operator === '-' || (sum.operator === '+' && signal.isNumber && this.isCounter(signal)))) return piece.replace(call.start, call.end, `${open}${name}${sum.operator.repeat(2)}${close}`);
      return put(bare(sum.right), `${name} ${sum.operator}= `);
    }
    put(unwrapped(result), `${name} = `);
  }

  /** `c` in `(c) => c + 1`, when the state can stand in its place. */
  private withState(piece: Piece, fn: any, name: string): Reference[] | null {
    const [param, ...more] = fn.params;
    if (fn.async || fn.type !== 'ArrowFunctionExpression' || more.length || (param && param.type !== 'Identifier')) return null;
    if (!param) return [];
    const uses = outerReferences({ type: 'ExpressionStatement', expression: fn.body }).filter((reference) => reference.name === param.name);
    const isAtOnce = ({ around }: Reference) => around.every((inner) => {
      // `list.map((item) => …)` runs now. Another function can run later, when the state is something else.
      const user = piece.parentOf(inner);
      return user?.type === 'CallExpression' && user.callee !== inner && bare(user.callee).type === 'MemberExpression';
    });
    return uses.every((reference) => !reference.write && isAtOnce(reference) && !piece.isHidden(name, reference.node, fn)) ? uses : null;
  }

  /** `next` in `const change = (next) => setList(next)`, when there is a `change((list) => …)`. */
  private getsFunction(value: any, around: any[]): boolean {
    const isIt = (param: any) => isName(param, value.name), fn = value.type === 'Identifier' && around.filter(({ params }) => params.some(isIt)).pop();
    return !!fn && this.pieces.some((piece) => piece.references().some(({ name, node, parent }) => {
      const given = parent?.type === 'CallExpression' && parent.callee === node && this.functionHere(name) === fn && bare(parent.arguments[fn.params.findIndex(isIt)]);
      return !!given && isFunction(given);
    }));
  }

  /** Whether a name is a function that the script declares. */
  private isFunctionHere(piece: Piece, node: any): boolean {
    return !piece.isHidden(node.name, node) && !!this.functionHere(node.name);
  }

  private functionHere(name: string): any {
    for (const statement of this.statements) {
      const node = statement.declaration ?? statement;
      if (node.type === 'FunctionDeclaration' && node.id.name === name) return node;
      for (const { id, init } of node.declarations ?? []) if (isName(id, name) && init && isFunction(bare(init))) return bare(init);
    }
  }

  /** Only numbers are put in it, so `count++` is `count + 1`. With text it would not be. */
  private isCounter(signal: Signal): boolean {
    return this.pieces.every((piece) => piece.references().every(({ name, node, parent }) => {
      if (name !== signal.setter) return true;
      const value = parent?.type === 'CallExpression' && parent.callee === node ? parent.arguments[0] : undefined, given = value && isFunction(value) ? value.body : value;
      const sum = bare(given), reads = (id: any) => id?.type === 'Identifier' ? id.name === signal.name || id.name === value.params?.[0]?.name : isName(id?.callee, signal.name);
      return isNumber(sum) || (sum?.type === 'BinaryExpression' && (/^([-*/%]|\*\*)$/.test(sum.operator) || (sum.operator === '+' && reads(sum.left) && isNumber(sum.right))));
    }));
  }

  /** `onInput={setText}`, `.then(setItems)` */
  private giveSetter(piece: Piece, { node, shorthand, write }: Reference, { name }: Signal) {
    if (write) piece.fail(`${node.name} is assigned here`, node);
    this.needsName(piece, name, node);
    const value = name === 'value' ? 'next' : 'value', parent = piece.parentOf(node);
    piece.replace(node.start, node.end, `${shorthand ? `${node.name}: ` : ''}(${value}) => { ${name} = ${value}; }`);
    const isCalledWithValue = piece.isEvent || (parent?.type === 'CallExpression' && parent.callee.property?.name === 'then');
    if (!isCalledWithValue) this.remark(piece, node, `other code gets ${node.name} here. If that calls it with a function, such as ${node.name}((${name}) => …), it has to give the new value itself now`);
  }

  private select(piece: Piece, call: any, selector: Selector) {
    const [key] = call.arguments;
    if (call.arguments.length !== 1 || key.type === 'SpreadElement') piece.fail('a selector takes one value', call);
    for (const name of selector.params) this.needsName(piece, name, call);
    const parent = piece.parentOf(call), isNot = parent?.type === 'UnaryExpression' && parent.operator === '!', whole = isNot ? parent : call, around = piece.parentOf(whole);
    const isTight = around && (/^(Binary|Unary|Await)Expression$/.test(around.type) || (around.type === 'MemberExpression' && around.object === whole) || (around.type === 'CallExpression' && around.callee === whole));
    const [open, close] = isTight ? ['(', ')'] : ['', ''], [from, to] = isLoose(key) ? ['(', ')'] : ['', ''];
    this.selectors.push(() => {
      piece.replace(whole.start, key.start, `${open}${from}`);
      piece.replace(key.end, whole.end, `${to} ${isNot ? '!==' : '==='} ${this.sourceOf(selector)}${close}`);
    });
  }

  private giveSelector(piece: Piece, { node, shorthand, write }: Reference, selector: Selector) {
    if (write) piece.fail(`${node.name} is assigned here`, node);
    for (const name of selector.params) this.needsName(piece, name, node);
    const key = selector.params.includes('key') ? 'value' : 'key';
    this.selectors.push(() => piece.replace(node.start, node.end, `${shorthand ? `${node.name}: ` : ''}(${key}) => ${key} === ${this.sourceOf(selector)}`));
  }

  private sourceOf({ source }: Selector): string {
    const text = applyEdits(this.script.code, this.script.edits, source.start, source.end);
    return isLoose(source) ? `(${text})` : text;
  }

  /** One event is one change, so nothing has to keep changes together. */
  private batch(piece: Piece, call: any, { unused }: Reference) {
    const [fn, ...more] = call.arguments, parent = piece.parentOf(call), { code } = piece;
    if (more.length || !fn || !isFunction(fn) || fn.async || fn.params.length || hasComment(code.slice(call.start, fn.body.start))) return;
    const isBody = parent?.type === 'ArrowFunctionExpression' && parent.body === call;
    if (fn.body.type !== 'BlockStatement') {
      if (unused) this.replaceIn(piece, call, unwrapped(fn.body));
      // `a = 1` has an answer, and batch has none.
      else if (isBody) this.replaceIn(piece, call, fn.body, '{ ', '; }');
      return;
    }
    if (isBody) return this.replaceIn(piece, call, fn.body);
    const { body } = fn.body;
    if (!unused || parent?.type !== 'ExpressionStatement' || !body.length || /^(For|While|If|Do)/.test(piece.parentOf(parent)?.type ?? '')) return;
    if (body.some((statement: any) => /Declaration$/.test(statement.type)) || returns(fn.body)) return;
    const [first, last] = [fn.body.start + 1, fn.body.end - 1], inside = code.slice(first, last), lines = /^[ \t]*\n([ \t]*)/.exec(inside);
    const indent = /[ \t]*$/.exec(code.slice(0, parent.start))![0], after = code.slice(call.end, parent.end);
    piece.replace(parent.start, lines ? first + lines[0].length : first + inside.search(/\S/), '');
    piece.replace(first + inside.trimEnd().length, call.end + after.length, '');
    if (lines && lines[1].startsWith(indent) && !hasLongText(inside)) dedent(piece, first + lines[0].length, last, lines[1].length - indent.length);
  }

  private replaceIn(piece: Piece, call: any, inner: any, before = '', after = '') {
    piece.replace(call.start, inner.start, before);
    piece.replace(inner.end, call.end, after);
  }

  private isInEffect(piece: Piece, fn: any): boolean {
    const user = piece.parentOf(fn);
    return user?.type === 'CallExpression' && user.arguments[0] === fn && runtimeApi(user.callee, this.bindings) === 'always';
  }

  /** An effect ran in the middle of a function that set what it reads. Now it does when the event ends. */
  private readsAfterEffects(piece: Piece) {
    if (!this.setInEffects.size) return;
    const references = piece.references(), sets = references.filter(({ name }) => this.setters.has(name));
    for (const { name, node, around } of references) {
      if (!this.setInEffects.has(name) || !around.length || around.some((fn) => this.isInEffect(piece, fn))) continue;
      if (sets.some((set) => set.around[0] === around[0] && piece.parentOf(set.node).end < node.start)) {
        this.remark(piece, node, `an effect sets ${name} too, and effects run when this function has ended, not in the middle of it. So this is ${name} as it was before the effect`);
      }
    }
  }

  /** After `setOpen(true)` the page had changed at once. Now it does when the event ends. */
  private looksAtPage(piece: Piece, call: any) {
    let fn = piece.parentOf(call);
    while (fn && !isFunction(fn) && fn.type !== 'Program') fn = piece.parentOf(fn);
    if (!fn || fn.type === 'Program') return;
    let found: any;
    walk(fn.body, { enter(node: any) {
      if (isFunction(node)) return this.skip();
      if (!found && node.start > call.end && node.type === 'MemberExpression' && !node.computed && LOOKS.test(node.property.name)) found = node;
    } });
    if (!found || this.remarks.some(({ at }) => at === piece.from + found.start)) return;
    this.remark(piece, found, `the page changes when this function ends, and not at each change, so ${found.property.name} finds it as it was before. To use it after the change, write when(…, () => { … }) in the script`);
  }

  private remark(piece: Piece, { start }: any, message: string) {
    this.remarks.push({ message, at: piece.from + start });
  }

  // ---- Imports ----

  /** What nothing uses any more. */
  private removeImports() {
    const left = new Set<string>();
    for (const piece of this.pieces) {
      const gone = piece.edits.filter(({ start, end }) => end > start), isGone = (node: any) => gone.some(({ start, end }) => node.start >= start && node.end <= end);
      for (const { name, node } of piece.references()) if (!isGone(node)) left.add(name);
    }
    for (const node of this.statements) {
      if (node.type !== 'ImportDeclaration' || !isRuntime(node.source.value)) continue;
      const unused = node.specifiers.filter(({ local, imported }: any) => imported && /^(create(Signal|Memo|Selector)|batch)$/.test(imported.name) && !left.has(local.name));
      if (!unused.length) continue;
      if (unused.length === node.specifiers.length) this.removeStatement(node);
      else for (const specifier of unused) removeName(this.script, node.specifiers, specifier, unused);
    }
  }
}

/** Takes a name out of `{ a, b }`, with the comma that belongs to it. */
function removeName({ code, edits }: Piece, names: any[], name: any, gone: any[]) {
  const i = names.indexOf(name), next = names[i + 1], isLast = names.slice(i).every((other) => gone.includes(other));
  const [start, end] = isLast && i > 0 ? [names[i - 1].end, name.end] : [name.start, next ? next.start : name.end];
  if (!hasComment(code.slice(start, end))) edits.push({ start, end, text: '' });
}

/** `<Show when={open}><p>…</p></Show>` is `<p if={open}>…</p>`. `edits` are those of the expressions in it. */
function conditions(sections: Sections, source: string, root: ParsedNode, edits: Edit[], remarks: Found[]): Edit[] {
  const found: Edit[] = [], place = (at: number) => sections.offsetIn('template', at);
  const { body } = (sections.isTypeScript ? parseTypeScript(sections.written) : acorn.parse(sections.written, { ecmaVersion: 'latest', sourceType: 'module' })) as any;
  const imported = body.find((node: any) => node.type === 'ImportDeclaration' && node.specifiers.some(({ local }: any) => local.name === 'Show'));
  // A component of the project can have this name.
  if (imported && !isRuntime(imported.source.value)) return [];
  const read = (node: ParsedNode) => {
    for (const child of [...node.children ?? [], ...node.otherwise ?? []]) read(child);
    if (node.tag !== 'Show' || !node.places) return;
    const at = place(node.at!), stays = (why: string) => { remarks.push({ message: `this <Show> stays as it is, because ${why}. <Show> still works in v0.21`, at }); };
    const when = node.attributes!.get('when'), fallback = node.attributes!.get('fallback'), { ends } = node;
    const [child, ...more] = node.children!.filter(({ type, content }) => type !== 'text' || content!.trim());
    if (child?.type !== 'element' || more.length) return stays('it has more than one element in it, or text. Put them in one element, with if={…} on that');
    if (child.tag === 'Show' || !child.places) return stays('what is in it has a condition of its own');
    if (typeof when !== 'object' || when.at === undefined) return stays('when has no value in braces');
    // Comments in it are for the author.
    if (/<!--|\{\s*\/\*/.test(source.slice(place(ends!.from), place(child.at!)) + source.slice(place(child.ends!.at), place(ends!.to)))) return stays('there is a comment in it');
    const textOf = (code: string, from: number) => applyEdits(source, edits, place(from), place(from) + code.length).trim(), test = textOf(when.code, when.at);
    let after = '';
    if (fallback !== undefined) {
      const given = typeof fallback === 'object' ? textOf(fallback.code, fallback.at!) : isExpression(fallback) ? null : quoted(decodeEntities(fallback).replace(/\s*\n\s*/g, ' '));
      if (given === null) return stays('its fallback is in quotes. Write it in braces');
      const shown = typeof fallback === 'object' && isLoose(parseExpression(given)) ? `(${given})` : given;
      after = `{${negated(test)} && ${shown}}`;
    }
    const tagEnd = place(child.at!) + 1 + child.tag!.length, from = place(child.at!), to = place(child.ends!.at);
    found.push({ start: at, end: from, text: '' }, { start: tagEnd, end: tagEnd, text: ` if={${test}}` }, { start: to, end: place(ends!.at), text: after });
    if (keeps(child)) remarks.push({ message: `what this if hides starts again when it shows, where <Show> kept it. To keep it, put it in an element with hidden={${negated(test)}} instead`, at });
    const inside = source.slice(from, to), indentOf = (end: number) => /(?:^|\n)([ \t]*)$/.exec(source.slice(0, end))?.[1];
    const [outer, inner] = [indentOf(at), indentOf(from)];
    if (outer !== undefined && inner?.startsWith(outer) && !/<pre|<textarea|is:raw/i.test(inside) && !hasLongText(inside)) dedentText(source, found, from, to, inner.length - outer.length);
  };
  read(root);
  return found;
}

const negated = (test: string) => (isPath(parseExpression(test)) ? `!${test}` : `!(${test})`);

/** Whether something in it has a state of its own: a component, or what a visitor fills in, opens or plays. */
function keeps(node: ParsedNode): boolean {
  return (node.type === 'element' && (/^(?!(?:List|Show)$)[A-Z]|^(?:input|textarea|select|details|dialog|audio|video|canvas|iframe)$|-/.test(node.tag!) || !!node.attributes?.has('contenteditable')))
    || [...node.children ?? [], ...node.otherwise ?? []].some(keeps);
}

const dedent = ({ code, edits }: Piece, from: number, to: number, size: number) => dedentText(code, edits, from, to, size);

/** Moves the lines that start between `from` and `to` to the left. */
function dedentText(code: string, edits: Edit[], from: number, to: number, size: number) {
  if (size < 1) return;
  for (let at = code.indexOf('\n', from) + 1; at > 0 && at < to; at = code.indexOf('\n', at) + 1) {
    // A line in two of them moves twice.
    let moved = edits.find(({ start, end, text }) => start === at && !text && !code.slice(start, end).trim());
    if (!moved) edits.push(moved = { start: at, end: at, text: '' });
    moved.end += /^[ \t]*/.exec(code.slice(moved.end, moved.end + size))![0].length;
  }
}

/** Text as code. */
function quoted(text: string): string {
  const quote = text.includes("'") && !text.includes('"') ? '"' : "'";
  return `${quote}${text.replace(/\\/g, '\\\\').replaceAll(quote, `\\${quote}`)}${quote}`;
}

/** Text in backticks over several lines, where the spaces belong to the text. */
const hasLongText = (code: string) => {
  const parts = code.split('`');
  return parts.length % 2 === 0 || parts.some((part, i) => i % 2 === 1 && part.includes('\n'));
};
const hasComment = (code: string) => /\/\/|\/\*/.test(code);
const isNumber = (node: any): boolean => (node?.type === 'Literal' && typeof node.value === 'number') || (node?.type === 'UnaryExpression' && node.operator === '-' && isNumber(node.argument));
const isLoose = (node: any): boolean => LOOSE.test(node.type) || (node.type === 'BinaryExpression' && /^([=!]==?|[&|^])$/.test(node.operator));
/** `user`, `user.name` and `user.isNew()`. */
const isPath = (node: any): boolean => node.type === 'Identifier' || (node.type === 'MemberExpression' && isPath(node.object)) || (node.type === 'CallExpression' && isPath(node.callee));

/** `({ a: 1 })` without its parentheses, which an arrow function needs and an assignment does not. */
const unwrapped = (node: any): any => (node.type === 'ParenthesizedExpression' && bare(node).type !== 'SequenceExpression' ? bare(node) : node);

/** `setView(() => Settings)`: a function in a signal needed another one around it. */
function storesFunction(value: any): boolean {
  if (!value || !isFunction(value)) return false;
  const given = bare(value.body);
  return !value.params.length || isFunction(given) || /^(Identifier|MemberExpression)$/.test(given.type);
}

/** Whether a function can end before its last line. */
function returns(body: any): boolean {
  let found = false;
  walk(body, { enter(node: any) {
    if (isFunction(node)) this.skip();
    else if (node.type === 'ReturnStatement') found = true;
  } });
  return found;
}
