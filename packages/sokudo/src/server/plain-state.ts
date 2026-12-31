// ============================================================================
// FILE: src/server/plain-state.ts
// Which plain variables of a component are state.
// ============================================================================
//
// - A `let` that changes after the component started is state, unless only event handlers use it.
// - A `const` that is made from state follows it.
//
// A wrong "no" here shows old data, and a wrong "yes" costs a few bytes. So where this file cannot
// know, the answer is yes. What it cannot know is what other code does with a function it gets:
// `store.add(() => count)` can make `store.total()` read `count`.

import { walk } from 'estree-walker';
import { declaredIn, isFunction, runtimeApi, type Bindings, type Reference } from './scope';

export interface Declaration { declaration: any; kind: string }

/** A script name in the template. */
export interface TemplateUse {
  name: string;
  /** False when only an event handler of an element uses it, itself: `onClick={() => count++}`. */
  seen: boolean;
  write: boolean;
}

export interface PlainState {
  /** Names of `let`s that are state. */
  state: Set<string>;
  /** Declarations of `const`s that follow state, and whether their value is needed at once. */
  follows: Map<any, { now: boolean }>;
}

/** They start something. Another one for each change would leave the first running. */
const STARTS = new Set(['setTimeout', 'setInterval', 'requestAnimationFrame', 'requestIdleCallback', 'fetch']);
const WINDOW = new Set(['window', 'globalThis', 'self']);
/** `new` of these gives a value. Of others, such as `new Chart(canvas)`, it starts something. */
const VALUES = new Set(['Array', 'Object', 'Date', 'Map', 'Set', 'WeakMap', 'WeakSet', 'URL', 'URLSearchParams', 'RegExp', 'Error', 'Intl']);

export function findState(ast: any, references: Reference[], bindings: Bindings, declarations: Declaration[], uses: TemplateUse[]): PlainState {
  const isPlain = (name: string) => bindings.get(name)?.kind === 'value' || bindings.get(name)?.kind === 'function';

  const changing = new Set<string>();
  for (const { declaration, kind } of declarations) if (kind === 'let') {
    for (const { name } of declaredIn(declaration.id)) {
      if (isPlain(name) && (references.some((r) => r.name === name && r.write && r.around.length) || uses.some((u) => u.name === name && u.write))) changing.add(name);
    }
  }

  /** The script's functions with a name. */
  const functions = new Map<string, any>(), names = new Map<any, string>();
  for (const statement of ast.body) {
    const node = statement.declaration ?? statement;
    if (node.type === 'FunctionDeclaration') functions.set(node.id.name, node);
    for (const { id, init } of node.declarations ?? []) if (id.type === 'Identifier' && init && isFunction(init)) functions.set(id.name, init);
  }
  functions.forEach((node, name) => names.set(node, name));
  const inside = (name: string) => references.filter((r) => r.around[0] === functions.get(name));

  const isCalled = (r: Reference) => r.parent?.type === 'CallExpression' && r.parent.callee === r.node;
  /** In a function that other code can get, and call at any time. */
  const isLoose = (r: Reference) => r.around.length > (names.has(r.around[0]) ? 1 : 0) || (functions.has(r.name) && !isCalled(r));

  // A `let` that only one effect changes is its own note, like the id of its timer.
  const effects = new Set<any>();
  walk(ast, { enter(node: any) {
    if (node.type === 'CallExpression' && /^create(Effect|Memo)$/.test(runtimeApi(node.callee, bindings) ?? '')) effects.add(node.arguments[0]);
  } });
  const isNote = (r: Reference) => changing.has(r.name) && r.around.some((fn) => effects.has(fn) && !uses.some((u) => u.name === r.name && u.write)
    && references.every((other) => other.name !== r.name || !other.write || !other.around.length || other.around.includes(fn)));

  /** Names that code other than event handlers can read. */
  const seen = new Set<string>();
  const see = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    if (functions.has(name)) for (const r of inside(name)) if (!isNote(r)) see(r.name);
  };
  for (const r of references) if ((isLoose(r) || !r.around.length) && !isNote(r)) see(r.name);
  for (const { name, seen: isSeen } of uses) if (isSeen) see(name);

  const state = new Set([...changing].filter((name) => seen.has(name)));

  // ---- const ----

  const moving = new Set(['props', ...state]);
  for (const [name, { kind }] of bindings) if (kind === 'prop') moving.add(name);

  /** `from` and what the functions in it read. */
  const reads = (from: Iterable<string>) => {
    const all = new Set(from);
    for (const name of all) if (functions.has(name)) for (const r of inside(name)) if (!r.write) all.add(r.name);
    return all;
  };
  /** What running `from` assigns, also in the functions that it calls. */
  const assigns = (from: Reference[], done = new Set<string>()): Set<string> => {
    for (const r of from) {
      if (r.write) done.add(r.name);
      else if (isCalled(r) && functions.has(r.name) && !done.has(`${r.name}()`)) {
        done.add(`${r.name}()`);
        assigns(inside(r.name).filter((other) => other.around.length === 1), done);
      }
    }
    return done;
  };
  const loose = reads(references.filter((r) => isLoose(r) && !r.write).map((r) => r.name));
  const simple = new Set(declarations.filter(({ declaration: { id, init } }) => id.type === 'Identifier' && isSimple(init) && ![...references, ...uses].some((r) => r.name === id.name && r.write)).map(({ declaration }) => declaration.id.name));
  /** An object or another file can have a function that reads state. */
  const canHold = (name: string) => (bindings.get(name)?.kind === 'value' || bindings.get(name)?.kind === 'import') && !simple.has(name);

  const follows: PlainState['follows'] = new Map();
  const rest = new Set(declarations.filter(({ declaration: { id, init }, kind }) => kind === 'const' && init && !startsSomething(init, bindings)
    && declaredIn(id).length && declaredIn(id).every(({ name }) => bindings.get(name)?.kind === 'value')).map(({ declaration }) => declaration));
  for (let before = -1; before !== follows.size;) {
    before = follows.size;
    const isHolding = [...loose].some((name) => moving.has(name));
    for (const declaration of rest) {
      const here = references.filter((r) => r.node.start >= declaration.start && r.node.end <= declaration.end);
      const direct = here.filter((r) => !r.around.length), runs = doesSomething(declaration);
      const read = reads((runs ? here : direct).filter((r) => !r.write).map((r) => r.name)), assigned = assigns(direct);
      if (![...read].some((name) => !assigned.has(name) && (moving.has(name) || (isHolding && canHold(name))))) continue;
      rest.delete(declaration);
      // Later it could do that at another moment, or read another value of a variable that is not state.
      follows.set(declaration, { now: runs || direct.some((r) => !moving.has(r.name) && references.some((other) => other.name === r.name && other.write)) });
      declaredIn(declaration.id).forEach(({ name }) => moving.add(name));
    }
  }
  return { state, follows };
}

/** Whether making it can do something, so it must happen in its place, as in JavaScript. */
function doesSomething(declaration: any): boolean {
  let found = false;
  walk(declaration, { enter(node: any) {
    if (isFunction(node)) this.skip();
    else if (/^(Call|New|Assignment|Update|TaggedTemplate|Import)Expression$/.test(node.type)) found = true;
  } });
  return found;
}

function startsSomething(init: any, bindings: Bindings): boolean {
  const { callee } = init, isGlobal = (node: any) => node?.type === 'Identifier' && !bindings.has(node.name);
  if (init.type === 'NewExpression') {
    const name = callee.type === 'MemberExpression' ? callee.object : callee;
    return !(isGlobal(name) && VALUES.has(name.name));
  }
  if (init.type !== 'CallExpression') return false;
  if (callee.type === 'MemberExpression') return isGlobal(callee.object) && WINDOW.has(callee.object.name) && STARTS.has(callee.property.name);
  return isGlobal(callee) && STARTS.has(callee.name);
}

/** It gives a number, a text or the like, and nothing can be in those. */
function isSimple(init: any): boolean {
  if (init?.type === 'LogicalExpression') return isSimple(init.left) && isSimple(init.right);
  if (init?.type === 'ConditionalExpression') return isSimple(init.consequent) && isSimple(init.alternate);
  return !init || (init.type === 'Literal' && !init.regex) || /^(TemplateLiteral|(Unary|Binary|Update)Expression)$/.test(init.type);
}
