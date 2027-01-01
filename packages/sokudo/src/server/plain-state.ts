// ============================================================================
// FILE: src/server/plain-state.ts
// Which plain variables of a component are state.
// ============================================================================
//
// - A `let` that changes after the component started is state, unless only event handlers use it.
// - A `const` that is made from state follows it.
// - What reads an object follows changes inside objects, when something here can change one.
//
// A wrong "no" here shows old data, and a wrong "yes" costs a few bytes. So where this file cannot
// know, the answer is yes. What it cannot know is what other code does with a function it gets:
// `store.add(() => count)` can make `store.total()` read `count`.

import { walk } from 'estree-walker';
import { findChanges, givenBy, isFresh, namesIn, typeOf, type Change, type Names, type Type } from './changes';
import { callsThatGoOn } from './promises';
import { declaredIn, isFunction, isImported, isShared, runtimeApi, whenCalls, type Bindings, type Reference } from './scope';

export interface Declaration { declaration: any; kind: string }

/** A script name in the template. */
export interface TemplateUse {
  name: string;
  /** False when only an event handler of an element uses it, itself: `onClick={() => count++}`. */
  seen: boolean;
  write: boolean;
  /** `bind:value={name}`. */
  isField?: boolean;
  /** Another file uses it. */
  isShared?: boolean;
}

/** An expression of the template. */
export interface TemplateExpression {
  node: any;
  references: Reference[];
  /** A `callback` is what a component gets as `onSave={…}`. */
  use: 'value' | 'handler' | 'callback';
  /** Names that a handler gets, and `this`: the event, and the item of the row. */
  given: string[];
  /** It is text, an attribute or the items of a List. */
  isShown?: boolean;
}

export interface PlainState {
  /** Names of `let`s that are state. */
  state: Set<string>;
  /** Declarations of `const`s that follow state. */
  follows: Map<any, Follows>;
  /** Something can change inside an object, here or in what this component uses. So reads of objects follow that. */
  followsInside: boolean;
  /** Something here can do that. */
  isChanging: boolean;
  types: Map<string, Type>;
  /** Functions of the script that only event handlers run. What they read does not matter to the page. */
  onlyInHandlers: Set<string>;
  /** Changes in the script. */
  changes: Change[];
  /** Of these, calls in a `const` that can have started something that goes on. */
  goesOn: Set<Change>;
  /** Names that calls out of sight start with: `ids` in `ids.next()`. */
  callers: Set<any>;
}
/** How a `const` was made, for `createMade` in core.ts, which says what each one means. */
export const enum Made { Elsewhere = 1, Object = 2, Items = 4 }
export interface Follows {
  /** Its value is needed at once. */
  now: boolean;
  /** See `Made` in core.ts. */
  made: number;
}

/** The names in an expression of the template. */
export function templateNames({ references, given }: Pick<TemplateExpression, 'references' | 'given'>, bindings: Bindings, types: Map<string, Type>): Names {
  return namesIn(references, bindings, types, { events: new Set(given.filter((name) => name !== 'row')), local: (name) => given.includes(name) });
}

/** They start something. Another one for each change would leave the first running. */
const STARTS = new Set(['setTimeout', 'setInterval', 'requestAnimationFrame', 'requestIdleCallback', 'fetch']);
const WINDOW = new Set(['window', 'globalThis', 'self']);
/** `new` of these gives a value. Of others, such as `new Chart(canvas)`, it starts something. */
const VALUES = new Set(['Array', 'Object', 'Date', 'Map', 'Set', 'WeakMap', 'WeakSet', 'URL', 'URLSearchParams', 'RegExp', 'Error', 'Intl']);

/** `passesValues`: the template gives a component something that it could change. */
export function findState(ast: any, references: Reference[], bindings: Bindings, declarations: Declaration[], uses: TemplateUse[], expressions: TemplateExpression[] = [], passesValues = false): PlainState {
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

  /** What `when` runs is like an event handler: nothing follows what it reads. It follows what it watches, wherever it is. */
  const whens = whenCalls(ast, bindings), runs = new Set(whens.map(({ arguments: [, run] }) => run));
  const isWatched = ({ node }: Reference) => whens.some(({ arguments: [watch] }) => node.start >= watch.start && node.end <= watch.end);
  const isCalled = (r: Reference) => r.parent?.type === 'CallExpression' && r.parent.callee === r.node;
  /** In a function that other code can get, and call at any time. */
  const isLoose = (r: Reference) => isWatched(r) || !runs.has(r.node) && (r.around.length > (names.has(r.around[0]) || runs.has(r.around[0]) ? 1 : 0) || (functions.has(r.name) && !isCalled(r)));

  // A `let` that only one effect changes is its own note, like the id of its timer.
  const effects = new Set<any>();
  walk(ast, { enter(node: any) {
    if (node.type === 'CallExpression' && /^(always|createMemo)$/.test(runtimeApi(node.callee, bindings) ?? '')) effects.add(node.arguments[0]);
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
  for (const r of references) if ((isLoose(r) || (!r.around.length && !runs.has(r.node))) && !isNote(r)) see(r.name);
  for (const { name, seen: isSeen } of uses) if (isSeen) see(name);

  const state = new Set([...changing].filter((name) => seen.has(name)));

  // ---- Changes inside objects ----

  const types = findTypes(references, bindings, declarations, uses, expressions);
  const own = namesIn(references, bindings, types);
  const changes = findChanges(ast, own, bindings, 'script');
  const all = [...changes, ...expressions.flatMap((expression) => findChanges(expression.node, templateNames(expression, bindings, types), bindings, expression.use))];
  // Other code can call these, after it did something of its own.
  for (const name of new Set(all.flatMap(({ passed = [] }) => passed))) {
    const node = functions.get(name);
    if (node && !changes.some((change) => change.kind === 'start' && change.node === node)) changes.push({ kind: 'start', node, around: [node], acts: false, onlyChanged: [] });
  }
  // What is in another file can do the first half of a change, and fail.
  const isChanging = all.some(({ isMaybe }) => !isMaybe || [...bindings.values()].some(isShared));
  /** Another component can change something in what this one imports. */
  const followsInside = isChanging || passesValues || [...seen].some((name) => isImported(bindings.get(name)));
  /** Something in it can change. */
  const canChange = (name: string) => followsInside && /^(value|import)$/.test(bindings.get(name)?.kind ?? '') && types.get(name) !== 'scalar';

  // ---- const ----

  const moving = new Set(['props', ...state]);
  // A function of another file can read state there.
  for (const [name, binding] of bindings) if (binding.kind === 'prop' || isShared(binding)) moving.add(name);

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
  const callers = new Set(changes.map(({ caller }) => caller));
  /** Functions that do something out of sight. */
  const acting = new Set(changes.filter(({ acts, around }) => acts && around.length).map(({ around }) => names.get(around[0])));
  /** A function that other code can get reads something that can change inside. */
  const isHoldingObjects = [...loose].some(canChange);
  for (let before = -1; before !== follows.size;) {
    before = follows.size;
    const isHolding = [...loose].some((name) => moving.has(name));
    for (const declaration of rest) {
      const here = references.filter((r) => r.node.start >= declaration.start && r.node.end <= declaration.end);
      const direct = here.filter((r) => !r.around.length), runs = doesSomething(declaration);
      const read = reads((runs ? here : direct).filter((r) => !r.write).map((r) => r.name)), assigned = assigns(direct);
      const { id, init } = declaration;
      /** Making it runs code that is not in sight. */
      const acts = [...read].some((name) => acting.has(name) || (isShared(bindings.get(name)) && bindings.get(name)!.kind === 'function')) || changes.some(({ acts, node, around }) => acts && !around.length && node.start >= declaration.start && node.end <= declaration.end);
      /** It reads something that can change inside. Not `ids` in `ids.next()`: that would give another id after every change. */
      const isLive = [...(runs ? here : direct), ...[...read].flatMap((name) => (functions.has(name) ? inside(name) : []))]
        .some((r) => !r.write && !assigned.has(r.name) && !callers.has(r.node) && types.get(r.name) !== 'scalar' && canChange(r.name));
      if (!isLive && ![...read].some((name) => !assigned.has(name) && (moving.has(name) || ((isHolding || isHoldingObjects) && canHold(name))))) continue;
      rest.delete(declaration);
      const isOwn = (path: null[]) => id.type === 'Identifier' && isFresh(init, path, own, (node) => (own.isOwn(node) ? functions.get(node.name) : null));
      follows.set(declaration, {
        // Later it could do that at another moment, or read another value of a variable that is not state.
        now: runs || direct.some((r) => !moving.has(r.name) && references.some((other) => other.name === r.name && other.write)),
        made: !followsInside ? 0 : (acts ? Made.Elsewhere : 0) | (isOwn([]) ? Made.Object : 0) | (isOwn([null]) ? Made.Items : 0),
      });
      declaredIn(declaration.id).forEach(({ name }) => moving.add(name));
    }
  }
  const onlyInHandlers = new Set([...functions.keys()].filter((name) => !seen.has(name)));
  const inConsts = changes.filter(({ node, around }) => !around.length && [...follows.keys()].some(({ start, end }) => node.start >= start && node.end <= end));
  const goesOn = inConsts.length ? callsThatGoOn(inConsts, { node: ast, references, names: own }, expressions.map((expression) => ({ ...expression, names: templateNames(expression, bindings, types) }))) : new Set<Change>();
  return { state, follows, followsInside, isChanging, types, onlyInHandlers, changes: isChanging ? changes : [], goesOn, callers };
}

/**
 * How a use of this name follows changes inside objects, for `within` in core.ts: 1 for what other code
 * can replace, and 2 for what a call out of sight starts with. Null when it does not have to.
 */
export function followsInside({ followsInside, types, changes, callers }: PlainState, bindings: Bindings, more: Change[] = []): (reference: Reference) => number | null {
  if (!followsInside) return () => null;
  const onlyChanged = new Set([...changes, ...more].flatMap((change) => change.onlyChanged));
  return ({ name, node, write }) => {
    if (write || onlyChanged.has(node) || types.get(name) === 'scalar') return null;
    const binding = bindings.get(name);
    // A class of the script has no `from`.
    const canChange = !binding ? name === 'props' : /^(signal|memo|prop|import)$/.test(binding.kind) || (binding.kind === 'value' && !!binding.from);
    return canChange ? (binding?.kind === 'import' ? 1 : 0) + (callers.has(node) ? 2 : 0) : null;
  };
}

/** What the variables of the script surely hold, whatever is assigned to them. */
function findTypes(references: Reference[], bindings: Bindings, declarations: Declaration[], uses: TemplateUse[], expressions: TemplateExpression[]): Map<string, Type> {
  const types = new Map<string, Type>([...bindings].flatMap(([name, binding]) => ('type' in binding && binding.type ? [[name, binding.type] as const] : [])));
  const places = [{ references, given: [] as string[] }, ...expressions];
  for (let before = -1; before !== types.size;) {
    before = types.size;
    const names = places.map((place) => templateNames(place, bindings, types));
    for (const { declaration: { id, init }, kind } of declarations) {
      if (id.type !== 'Identifier' || types.has(id.name) || bindings.get(id.name)?.kind !== 'value') continue;
      // Another file can put anything in it.
      if (kind !== 'const' && uses.some((use) => use.name === id.name && use.isShared)) continue;
      let type: Type = init ? typeOf(init, names[0]!) : 'scalar';
      // A field gives text, a number or a boolean.
      if (kind !== 'const' && uses.some((use) => use.name === id.name && use.isField) && type !== 'scalar') type = undefined;
      places.forEach((place, i) => {
        for (const r of place.references) if (r.name === id.name && r.write) {
          const given = givenBy(r);
          if (!given || typeOf(given, names[i]!) !== type) type = undefined;
        }
      });
      if (type) types.set(id.name, type);
    }
  }
  return types;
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
