// ============================================================================
// FILE: src/server/scope.ts
// Which names in a piece of JavaScript come from outside it, and what reading
// them means. Component scripts and template expressions share these rules.
// ============================================================================

import * as acorn from 'acorn';
import { walk } from 'estree-walker';
import { elementIn } from '../bundler/compiler/braces';
import { SourceError, type Section } from '../bundler/compiler/errors';
import type { Type } from './changes';

/** What a name declared at the top of a component's script is. */
export type Binding =
  /** `named` when the script gave the setter its name, and not the compiler. */
  | { kind: 'signal'; setter: string; named: boolean; plain?: false }
  /** A `let` that is state, and a `const` that follows state. Nobody writes these as calls. `shared` is from another file. */
  | { kind: 'signal'; setter: string; plain: true; shared?: boolean }
  | { kind: 'memo'; plain?: boolean; shared?: boolean; type?: Type }
  /** `from` is how a plain variable is declared. */
  | { kind: 'function' | 'value'; from?: 'let' | 'const' | 'var'; shared?: boolean }
  | { kind: 'selector' }
  | { kind: 'import'; type?: Type }
  /** From `const { label } = props`. */
  /** `isChecked`: a call of it says what is wrong when it holds no function. */
  | { kind: 'prop'; prop: string; isChecked?: boolean }
  /** Imported from sokudo/runtime. */
  | { kind: 'runtime'; api: string };
export type Bindings = Map<string, Binding>;

/** From another file, by the names in it. */
export const isShared = (binding?: Binding) => !!binding && 'shared' in binding;
export const isImported = (binding?: Binding) => binding?.kind === 'import' || isShared(binding);

/** Runtime functions that a component is written with. */
export const TAUGHT = ['when', 'always', 'onCleanup', 'untrack'];
/** Runtime functions that need no import. `createEffect` is what `always` was called before v0.21. */
export const RUNTIME = new Set([...TAUGHT, 'batch', 'createRoot', 'createSignal', 'createEffect', 'createMemo', 'createSelector']);
/**
 * They belong in a script, and when they run there. A component can have a prop with that name, and use it
 * in its template without declaring it.
 */
export const ONLY_IN_SCRIPT = new Map([['when', 'each time the value is different'], ['always', 'now, and again when something that it read is different']]);
/** They call their first argument, so a signal there is passed itself: `createSelector(count)`. */
export const TAKES_SIGNAL = new Set(['always', 'createEffect', 'createMemo', 'createSelector', 'untrack']);

/**
 * Names a template can use without declaring them. Window properties that are more often a
 * forgotten declaration (`name`, `status`, `open`, …) are not here: `window.name` works.
 */
export const GLOBALS = new Set((
  'undefined NaN Infinity globalThis arguments Object Function Array String Number Boolean Symbol BigInt Math Date RegExp JSON Intl '
  + 'Map Set WeakMap WeakSet WeakRef Promise Proxy Reflect Error TypeError RangeError SyntaxError AggregateError Iterator Temporal '
  + 'ArrayBuffer SharedArrayBuffer DataView Int8Array Uint8Array Uint8ClampedArray Int16Array Uint16Array Int32Array Uint32Array '
  + 'Float32Array Float64Array BigInt64Array BigUint64Array parseInt parseFloat isNaN isFinite encodeURI encodeURIComponent decodeURI '
  + 'decodeURIComponent escape unescape window document navigator location history localStorage sessionStorage console process '
  + 'fetch Headers Request Response URL URLSearchParams FormData Blob File FileReader Image Audio AbortController AbortSignal '
  + 'setTimeout clearTimeout setInterval clearInterval requestAnimationFrame cancelAnimationFrame requestIdleCallback queueMicrotask '
  + 'structuredClone alert confirm prompt matchMedia getComputedStyle scrollTo scrollBy crypto performance atob btoa TextEncoder '
  + 'TextDecoder Event CustomEvent EventTarget Node Element HTMLElement DOMParser IntersectionObserver ResizeObserver MutationObserver '
  + 'WebSocket EventSource Worker BroadcastChannel Notification indexedDB caches customElements CSS'
).split(' '));

export interface Reference {
  name: string;
  node: any;
  parent: any;
  /** Assigned to: `x = 1`, `x++`, `[x] = pair`. */
  write: boolean;
  /** Assigned to, or something in it is: `x.count++`. In a function, so after the component is set up. */
  changesLater: boolean;
  /** The functions around it, outermost first. */
  around: any[];
  /** Nobody uses the value of the assignment or update it is in. */
  unused: boolean;
  /** Short for `name: name`, also with a default. */
  shorthand: boolean;
  /** `name.run()`, and not `name()`. */
  isCallee: boolean;
  /** `name.Scene` in `new name.Scene()`. */
  made?: any;
}

/** The identifiers a pattern declares: `{ a, b: [c], ...d }` declares a, c and d. */
export function declaredIn(pattern: any): any[] {
  switch (pattern?.type) {
    case 'Identifier': return [pattern];
    case 'ObjectPattern': return pattern.properties.flatMap((p: any) => declaredIn(p.type === 'Property' ? p.value : p));
    case 'ArrayPattern': return pattern.elements.flatMap((e: any) => declaredIn(e));
    case 'AssignmentPattern': return declaredIn(pattern.left);
    case 'RestElement': return declaredIn(pattern.argument);
    default: return [];
  }
}

export const isFunction = (node: any) => /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(node.type);

/** What the statements of one block declare in it. */
function blockNames(statements: any[]): any[] {
  return statements.flatMap((s) => (s?.type === 'VariableDeclaration' && s.kind !== 'var' ? s.declarations.flatMap((d: any) => declaredIn(d.id))
    : s?.type === 'FunctionDeclaration' || s?.type === 'ClassDeclaration' ? [s.id] : []));
}

/** Every `var` in a function belongs to the whole function. */
export function varNames(body: any): any[] {
  const found: any[] = [];
  walk(body, {
    enter(node: any) {
      if (isFunction(node)) this.skip();
      else if (node.type === 'VariableDeclaration' && node.kind === 'var') found.push(...node.declarations.flatMap((d: any) => declaredIn(d.id)));
    },
  });
  return found;
}

/** The names a node declares for what is inside it. */
export function namesInside(node: any): any[] | null {
  if (isFunction(node)) {
    return [...node.params.flatMap(declaredIn), ...(node.type === 'FunctionExpression' && node.id ? [node.id] : []), ...varNames(node.body)];
  }
  switch (node.type) {
    case 'BlockStatement': case 'StaticBlock': return blockNames(node.body);
    case 'ForStatement': return blockNames([node.init]);
    case 'ForInStatement': case 'ForOfStatement': return blockNames([node.left]);
    case 'SwitchStatement': return blockNames(node.cases.flatMap((c: any) => c.consequent));
    case 'CatchClause': return declaredIn(node.param);
    case 'ClassExpression': return node.id ? [node.id] : null;
    default: return null;
  }
}

/**
 * Uses of names that `ast` does not declare in an inner scope. For a program, that includes its own
 * top-level names. `result` is an expression in it whose value nobody uses.
 */
export function outerReferences(ast: any, result?: any): Reference[] {
  const found: Reference[] = [], unused = new Set<any>([result]), parents: any[] = [];
  const scopes: Set<string>[] = [], opened = new Set<any>();
  const declarations = new Set<any>(), written = new Set<any>(), changed = new Set<any>();
  /** `list` in `list[0].done = true`. */
  const change = (target: any) => {
    if (target.type !== 'MemberExpression') return;
    while (target.type === 'MemberExpression') target = target.object;
    changed.add(target);
  };
  /** For the name that is at the start of it, what `new` makes. */
  const madeOf = () => {
    let i = parents.length - 1;
    while (parents[i - 1]?.type === 'MemberExpression' && parents[i - 1].object === parents[i]) i--;
    return parents[i - 1]?.type === 'NewExpression' && parents[i - 1].callee === parents[i] ? parents[i] : undefined;
  };
  let around: any[] = [];
  walk(ast, {
    enter(node: any, parent: any, key: any) {
      if (node.type === 'ImportDeclaration') return this.skip();
      parents.push(node);
      if (node.type === 'VariableDeclarator') declaredIn(node.id).forEach((id) => declarations.add(id));
      if ((isFunction(node) || /^Class/.test(node.type)) && node.id) declarations.add(node.id);
      if (isFunction(node)) {
        around = [...around, node];
        node.params.flatMap(declaredIn).forEach((id: any) => declarations.add(id));
      }
      if (node.type === 'CatchClause') declaredIn(node.param).forEach((id) => declarations.add(id));
      if (node.type === 'ExpressionStatement') unused.add(node.expression);
      if (node.type === 'ForStatement') unused.add(node.init).add(node.update);
      if (node.type === 'SequenceExpression') node.expressions.forEach((e: any, i: number) => { if (i < node.expressions.length - 1 || unused.has(node)) unused.add(e); });
      if (node.type === 'AssignmentExpression') {
        declaredIn(node.left).forEach((id) => written.add(id));
        change(node.left);
      }
      if (node.type === 'UpdateExpression') {
        written.add(node.argument);
        change(node.argument);
      }
      if (/^For(In|Of)Statement$/.test(node.type)) declaredIn(node.left).forEach((id) => written.add(id));

      const names = namesInside(node);
      if (names) {
        scopes.push(new Set(names.map((id) => id.name)));
        opened.add(node);
      }
      if (node.type !== 'Identifier' || declarations.has(node)) return;
      // A property name or a label is not a use.
      if ((key === 'property' || key === 'key') && !parent.computed) return;
      if (key === 'label' || parent?.type === 'MetaProperty') return;
      if (scopes.some((scope) => scope.has(node.name))) return;
      const write = written.has(node);
      const property = parent?.type === 'AssignmentPattern' && key === 'left' ? parents.at(-3) : parent;
      found.push({
        name: node.name, node, parent, write, around, unused: unused.has(parent),
        changesLater: around.length > 0 && (write || changed.has(node)), shorthand: property?.type === 'Property' && property.shorthand,
        isCallee: parent?.type === 'MemberExpression' && parents.at(-3)?.type === 'CallExpression' && parents.at(-3).callee === parent,
        made: madeOf(),
      });
    },
    leave(node: any) {
      parents.pop();
      if (isFunction(node)) around = around.slice(0, -1);
      if (opened.has(node)) scopes.pop();
    },
  });
  return found;
}

/** `from`: it closes what opened there. Where several close together, the inner one goes first. */
export interface Edit { start: number; end: number; text: string; from?: number }

/** What is only added goes before what is replaced at the same place. */
const byPlace = (a: Edit, b: Edit) => a.start - b.start || Number(a.end > a.start) - Number(b.end > b.start) || (b.from ?? 0) - (a.from ?? 0) || b.end - a.end;

/** `code` from `start` to `end`, with the edits in that range. An edit inside a larger one is dropped. */
export function applyEdits(code: string, edits: Edit[], start = 0, end = code.length): string {
  let out = '', at = start;
  for (const edit of edits.filter((e) => e.start >= start && e.end <= end).sort(byPlace)) {
    if (edit.start < at) continue;
    out += code.slice(at, edit.start) + edit.text;
    at = edit.end;
  }
  return out + code.slice(at, end);
}

/** The runtime function a call uses, when it is one. `createEffect` is `always` here, because they are the same. */
export function runtimeApi(callee: any, bindings: Bindings): string | null {
  if (callee?.type !== 'Identifier') return null;
  const binding = bindings.get(callee.name);
  const api = binding ? (binding.kind === 'runtime' ? binding.api : null) : RUNTIME.has(callee.name) ? callee.name : null;
  return api === 'createEffect' ? 'always' : api;
}

/** Code in a message. */
export const shorten = (code: string) => { const text = code.trim().replace(/\s+/g, ' '); return text.length > 60 ? `${text.slice(0, 60)}…` : text; };

/** The calls of `when(value, (value) => { … })` in a script. */
export function whenCalls(ast: any, bindings: Bindings): any[] {
  const found: any[] = [];
  walk(ast, { enter(node: any) {
    if (node.type === 'CallExpression' && runtimeApi(node.callee, bindings) === 'when') found.push(node);
  } });
  return found;
}

/** `new THREE.Scene()` with a call in place of `THREE`: without these parentheses, `new` takes that call. */
export const newEdits = ({ made }: Reference): Edit[] => (made ? [{ start: made.start, end: made.start, text: '(' }, { start: made.end, end: made.end, text: ')', from: made.start }] : []);

/** How to change a signal, memo or prop, for an error about assigning to it. */
function howToWrite(name: string, binding: Binding): string {
  if (binding.kind === 'memo' && binding.plain) return `${name} is a const, so it cannot be assigned. For a value that can change, use let`;
  if (binding.kind === 'signal' && !binding.plain) {
    return `${name} is a signal. Change it with ${binding.named ? `${binding.setter}(…)` : `its setter: const [${name}, set${name[0].toUpperCase()}${name.slice(1)}] = createSignal(…)`}`;
  }
  if (binding.kind === 'memo') return `${name} is computed by createMemo, so it cannot be assigned`;
  return `${name} is a prop, so it cannot be assigned. For a copy that can change, use let instead of const`;
}

/** Holds the old value of `count++` where that is used. */
export const OLD = '_$old';
/** Reads something that can change inside. */
export const INSIDE = '_$in';
/** Gives the function in a prop that is called, or says that there is none. */
export const CALLED = '_$called';
/** Assigning to a property of it sets the state with that name, in patterns such as `[a, b] = [b, a]`. */
export const TARGETS = '_$to';

/** Whether it stops for a promise, outside of functions in it. */
function waits(node: any): boolean {
  let found = false;
  walk(node, { enter(n: any) {
    if (isFunction(n)) this.skip();
    else if (/^(Await|Yield)Expression$/.test(n.type)) found = true;
  } });
  return found;
}

/** Code in which comments are spaces, so what is found in it is code. */
export const withoutComments = (code: string) => code.replace(/\/\*[^]*?\*\/|\/\/.*/g, (comment) => comment.replace(/[^\n]/g, ' '));

/** `count = 1`, `count += 2` and `count++` for a plain `let` that is state. */
function assignEdits({ name, node, parent, unused, shorthand }: Reference, setter: string, code: string): Edit[] {
  if (parent?.type === 'UpdateExpression') {
    const change = parent.prefix || unused ? `${setter}((_$v) => ${parent.operator}_$v, 1)` : `(${setter}((_$v) => (${OLD} = _$v${parent.operator}, _$v), 1), ${OLD})`;
    return [{ start: parent.start, end: parent.end, text: change }];
  }
  if (parent?.type !== 'AssignmentExpression' || parent.left !== node) {
    return [{ start: node.start, end: node.end, text: `${shorthand ? `${name}: ` : ''}${TARGETS}.${name}` }];
  }
  const operator = parent.operator.slice(0, -1);
  const [before, after] = !operator ? ['', ')'] : waits(parent.right) ? [`${name}() ${operator} (`, '))'] : [`(_$v) => _$v ${operator} (`, '), 1)'];
  // Up to the operator: what follows can start with a parenthesis.
  const between = withoutComments(code.slice(node.end, parent.right.start));
  return [
    { start: parent.start, end: node.end + between.indexOf(parent.operator) + parent.operator.length, text: `${setter}(${before}` },
    { start: parent.end, end: parent.end, text: after, from: parent.start },
  ];
}

/**
 * Turn reads of state, signals, memos and destructured props into calls: `count + 1` becomes
 * `count() + 1`. A call the author wrote (`count()`) stays, except on a plain variable: that calls
 * the function in it. Assignments to state call its setter. `followsInside` says which reads also follow
 * changes inside the object, and how. `comparedWith` gives the code of what a state is only compared
 * with, if it is.
 */
export function readEdits(references: Reference[], bindings: Bindings, section: Section, code: string, offset = 0,
  followsInside: (reference: Reference) => number | null = () => null, comparedWith: (reference: Reference) => string = () => ''): Edit[] {
  const outer = new Set(references.map((r) => r.node));
  const edits: Edit[] = [];
  for (const reference of references) {
    const { name, node, parent, write, shorthand } = reference, binding = bindings.get(name);
    const how = followsInside(reference), inside = (text: string) => (how === null ? text : `${INSIDE}(${text}${how ? `, ${how}` : ''})`);
    if (binding?.kind !== 'signal' && binding?.kind !== 'memo' && binding?.kind !== 'prop') {
      if (write || (parent?.type === 'NewExpression' && parent.callee === node)) continue;
      // `props.item` can be another object. A function in it is called on `props`.
      const member = name === 'props' && !binding && parent?.type === 'MemberExpression' && parent.object === node && !parent.computed && !parent.optional && !reference.isCallee ? parent : node;
      const text = code.slice(member.start, member.end), given = inside(text);
      if (given !== text) edits.push(...newEdits(reference), { start: member.start, end: member.end, text: shorthand ? `${name}: ${given}` : given });
      continue;
    }
    if (write && binding.kind === 'signal' && binding.plain) {
      edits.push(...assignEdits(reference, binding.setter, code));
      continue;
    }
    if (write) throw new SourceError(howToWrite(name, binding), offset + node.start, section);
    if (parent?.type === 'CallExpression') {
      // A prop's value can be a function: onPick(id) calls it.
      if (parent.callee === node && binding.kind !== 'prop' && !binding.plain) continue;
      if (parent.arguments[0] === node && outer.has(parent.callee) && TAKES_SIGNAL.has(runtimeApi(parent.callee, bindings)!)) continue;
    }
    const key = binding.kind === 'signal' && binding.plain ? comparedWith(reference) : '';
    const isCalled = binding.kind === 'prop' && binding.isChecked && parent?.type === 'CallExpression' && parent.callee === node && !parent.optional;
    const read = key ? `${name}(${key})` : inside(`${name}()`);
    edits.push(...newEdits(reference), { start: node.start, end: node.end, text: `${shorthand ? `${name}: ` : ''}${isCalled ? `${CALLED}(${read}, '${name}')` : read}` });
  }
  return edits;
}

/** Names that start with `_$` are for compiled code. One of the component could hide what that needs, also in a function. */
export const isCompilerName = (name: string): boolean => /^_\$./.test(name);
export const compilerName = (name: string): string => `names that start with _$ are for the code that Sokudo makes. Call ${name} something else`;

/** The first name in this code that is for compiled code. Properties and the names of another file can be anything. */
export function findCompilerName(ast: any): any {
  let found: any;
  walk(ast, { enter(node: any, parent: any) {
    if (found) return this.skip();
    if (node.type !== 'Identifier' || !isCompilerName(node.name)) return;
    const isProperty = (parent?.type === 'MemberExpression' && parent.property === node && !parent.computed) || (/^(Property|MethodDefinition|PropertyDefinition)$/.test(parent?.type) && parent.key === node && !parent.computed && !parent.shorthand);
    const isOfOther = (parent?.type === 'ImportSpecifier' && parent.local !== node) || (parent?.type === 'ExportSpecifier' && parent.exported === node && parent.local !== node);
    if (!isProperty && !isOfOther) found = node;
  } });
  return found;
}

/** Parse one JavaScript expression, or throw an error that shows it as `shown`. */
export function parseExpression(code: string, at?: number, shown = code): any {
  const options = { ecmaVersion: 'latest', sourceType: 'module', preserveParens: true } as const;
  try {
    const node: any = acorn.parseExpressionAt(code, 0, options);
    // Comments may follow.
    const next = acorn.tokenizer(code.slice(node.end), options).getToken();
    if (next.type !== acorn.tokTypes.eof) throw Object.assign(new Error(`unexpected "${code.slice(node.end).trim().slice(0, 20)}"`), { pos: node.end });
    return node;
  } catch (error: any) {
    const element = elementIn(code), message = element?.message ?? String(error.message).replace(/ \(\d+:\d+\)$/, '');
    throw new SourceError(`cannot compile template expression {${shown}}: ${message}`, at === undefined ? at : at + (element?.at ?? error.pos ?? 0));
  }
}
