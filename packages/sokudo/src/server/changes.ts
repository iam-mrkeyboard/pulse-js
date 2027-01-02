// ============================================================================
// FILE: src/server/changes.ts
// Where code can change something inside an object: `todo.done = true`, `todos.push(todo)`.
// ============================================================================
//
// The page is told after each of these places. Code that is not in this component can change
// anything, so every call of it counts, unless it is known not to. Where this file cannot know,
// the answer is "it can": that costs a look at the page, and the other mistake shows old data.

import { walk } from 'estree-walker';
import { RUNTIME, declaredIn, isFunction, runtimeApi, withoutComments, type Bindings, type Edit, type Reference } from './scope';

/** What a value surely is: a number, text or the like, with nothing inside to change, an array, or a Date, a Map and the like. */
export type Type = 'scalar' | 'list' | 'built-in' | undefined;

/** The names in a piece of code. */
export interface Names {
  /** A function of this component. Changes in it are found there. */
  isOwn(node: any): boolean;
  isGlobal(node: any): boolean;
  /** Declared in the code itself, and not around it. */
  isLocal(node: any): boolean;
  typeOf(name: string): Type;
  /** What an event handler gets. */
  events: Set<string>;
}

export interface Change {
  /**
   * `after`: what `node` does can have changed something. `start`: something can have changed before
   * the function, `catch` or body of a loop in `node`. `call`: `node` gives an event handler from elsewhere.
   */
  kind: 'after' | 'start' | 'call';
  node: any;
  /** The functions around it, outermost first. */
  around: any[];
  /** It can do something besides giving a value. */
  acts: boolean;
  /** The object that is changed, when that is plain to see: `form.tags` for `form.tags.push(1)`. */
  object?: any;
  /** Names that only this change uses: `log` in `log.push(text);`. */
  onlyChanged: any[];
  /** The name that a call out of sight starts with: `ids` in `ids.next()`. */
  caller?: any;
  /** Own functions that code elsewhere gets, and can call at any time. */
  passed?: string[];
  /** It only matters when another place in the component can change something. */
  isMaybe?: boolean;
}

const words = (text: string) => new Set(text.split(' '));
const SCALAR_CALLS = words('Number String Boolean BigInt Symbol parseInt parseFloat isNaN isFinite encodeURI encodeURIComponent decodeURI decodeURIComponent escape unescape atob btoa confirm prompt');
const SAFE_CALLS = new Set([...SCALAR_CALLS, ...words('structuredClone setTimeout setInterval clearTimeout clearInterval requestAnimationFrame cancelAnimationFrame requestIdleCallback cancelIdleCallback queueMicrotask fetch alert matchMedia getComputedStyle scrollTo scrollBy scroll open close print focus addEventListener removeEventListener')]);
/** They call what they get later. */
const TIMERS = words('setTimeout setInterval requestAnimationFrame requestIdleCallback queueMicrotask');
/** `new` of these runs no other code, and what it gives is new. */
const SAFE_NEW = words('Array Object Date Map Set WeakMap WeakSet WeakRef RegExp Error TypeError RangeError URL URLSearchParams Promise AbortController FormData Headers Request Response Blob File FileReader Image Audio Event CustomEvent TextEncoder TextDecoder IntersectionObserver ResizeObserver MutationObserver Intl');
const SAFE_METHODS: Record<string, RegExp> = {
  Math: /./, JSON: /./, Intl: /./, Number: /./, String: /./, Symbol: /./, Promise: /./, Date: /./, URL: /./, CSS: /./,
  Object: /^(keys|values|entries|fromEntries|groupBy|is|hasOwn|create|getPrototypeOf|getOwnPropertyNames|getOwnPropertyDescriptors?|isFrozen|isSealed)$/, Array: /./, Map: /^groupBy$/,
};
/** They belong to the browser. The page does not follow them. */
const BROWSER = words('document navigator history location localStorage sessionStorage performance crypto console caches indexedDB customElements screen');
/** Methods of what `fetch` gives. */
const ANSWER = words('json text blob bytes arrayBuffer formData clone');
const EVENT_METHODS = words('preventDefault stopPropagation stopImmediatePropagation composedPath');
/** Methods of arrays that change it. The first ones give a number or an item, and the others the array itself or a new one. */
const MUTATORS = words('push unshift pop shift splice sort reverse fill copyWithin');
/** They put something in, or take it out, and what they give says little: the new length, or whether it was there. */
const PUTS = words('push unshift add set delete clear');
/** Methods of arrays that give another array. */
const GIVES_LIST = words('filter map slice concat flat flatMap toSorted toReversed toSpliced with splice sort reverse fill copyWithin');
/** Methods of arrays, text, numbers, maps and dates that change nothing. Another object can have one with this name that does. */
const READERS = words('at concat entries every filter find findIndex findLast findLastIndex flat flatMap forEach formatRange formatRangeToParts get getAll getDate getDay getFullYear getHours getMilliseconds getMinutes getMonth getSeconds getTime getTimezoneOffset getUTCDate getUTCDay getUTCFullYear getUTCHours getUTCMilliseconds getUTCMinutes getUTCMonth getUTCSeconds getYear has includes indexOf join keys lastIndexOf map reduce reduceRight slice some toReversed toSorted toSpliced values with charAt charCodeAt codePointAt endsWith format formatToParts localeCompare match matchAll normalize padEnd padStart repeat replace replaceAll search split startsWith substring test toFixed toISOString toJSON toLocaleDateString toLocaleLowerCase toLocaleString toLocaleTimeString toLocaleUpperCase toLowerCase toPrecision toString toUpperCase trim trimEnd trimStart valueOf difference intersection isDisjointFrom isSubsetOf isSupersetOf isWellFormed substr symmetricDifference toDateString toExponential toTimeString toUTCString toWellFormed union');
/** Only text and numbers have these, or it gives text on anything. */
const GIVES_SCALAR = words('charAt charCodeAt codePointAt endsWith localeCompare padEnd padStart startsWith substring toFixed toISOString toLocaleDateString toLocaleLowerCase toLocaleString toLocaleTimeString toLocaleUpperCase toLowerCase toPrecision toString toUpperCase trim trimEnd trimStart toDateString toExponential toTimeString toUTCString');
const LIST_SCALAR = words('push unshift join indexOf lastIndexOf includes some every findIndex findLastIndex');

/** `resolve` and `reject` of a promise. They do nothing to the page themselves. */
const SETTLES = { type: 'ArrowFunctionExpression' };
/** Methods of a promise. */
export const THEN = /^(then|catch|finally)$/;

/** Without the parentheses around it. */
export const bare = (node: any): any => {
  while (node?.type === 'ParenthesizedExpression' || node?.type === 'ChainExpression') node = node.expression;
  return node;
};
/** The object at the start, also through calls: `document.querySelector('p')!.style`. */
export const startOf = (node: any): any => {
  for (node = bare(node); node?.type === 'MemberExpression' || node?.type === 'CallExpression'; node = bare(node.object ?? node.callee));
  return node;
};
export const methodOf = (callee: any): string => callee?.type === 'MemberExpression' && !callee.computed ? callee.property.name ?? '' : '';
const both = (a: Type, b: Type): Type => (a === b ? a : undefined);

/** The type of an expression. */
export function typeOf(node: any, names: Names): Type {
  node = bare(node);
  switch (node?.type) {
    case 'Literal': return node.regex ? undefined : 'scalar';
    case 'TemplateLiteral': case 'UnaryExpression': case 'BinaryExpression': case 'UpdateExpression': return 'scalar';
    case 'LogicalExpression': return both(typeOf(node.left, names), typeOf(node.right, names));
    case 'ConditionalExpression': return both(typeOf(node.consequent, names), typeOf(node.alternate, names));
    case 'AssignmentExpression': return node.operator === '=' ? typeOf(node.right, names) : /^(\|\||&&|\?\?)/.test(node.operator) ? undefined : 'scalar';
    case 'ArrayExpression': return 'list';
    case 'NewExpression': return isBuiltIn(node, names) ? 'built-in' : undefined;
    case 'Identifier': return names.isGlobal(node) ? (/^(undefined|NaN|Infinity)$/.test(node.name) ? 'scalar' : undefined) : names.isLocal(node) ? undefined : names.typeOf(node.name);
    case 'MemberExpression': return !node.computed && node.property.name === 'length' ? 'scalar' : undefined;
    case 'CallExpression': {
      const callee = bare(node.callee), method = methodOf(callee), object = method ? bare(callee.object) : null;
      if (callee.type === 'Identifier') return names.isGlobal(callee) && SCALAR_CALLS.has(callee.name) ? 'scalar' : undefined;
      if (!method) return undefined;
      if (names.isGlobal(object)) {
        if (object.name === 'Math' || object.name === 'Number' || (object.name === 'String') || `${object.name}.${method}` === 'JSON.stringify' || /^(Date|performance)\.now$/.test(`${object.name}.${method}`)) return 'scalar';
        return /^(Array\.(from|of)|Object\.(keys|values|entries))$/.test(`${object.name}.${method}`) ? 'list' : undefined;
      }
      const type = typeOf(object, names);
      if (type === 'list') return GIVES_LIST.has(method) ? 'list' : LIST_SCALAR.has(method) ? 'scalar' : undefined;
      if (GIVES_SCALAR.has(method)) return 'scalar';
      return type === 'scalar' && method === 'split' ? 'list' : type === 'scalar' && /^(at|concat|includes|indexOf|lastIndexOf|repeat|replace|replaceAll|slice|search|normalize)$/.test(method) ? 'scalar' : undefined;
    }
    default: return undefined;
  }
}

/** `new Date()` and `new Intl.NumberFormat()`, and not a class of the project. */
function isBuiltIn({ callee }: any, names: Names): boolean {
  callee = bare(callee);
  if (callee.type === 'MemberExpression') callee = bare(callee.object);
  return names.isGlobal(callee) && SAFE_NEW.has(callee.name);
}

/** A piece of code with an assignment to a name: what the name then holds. `null` when that is not plain to see. */
export function givenBy({ node, parent }: Reference): any | null {
  if (parent?.type === 'UpdateExpression') return parent;
  return parent?.type === 'AssignmentExpression' && bare(parent.left) === node ? parent : null;
}

export function namesIn(references: Reference[], bindings: Bindings, types: Map<string, Type>, { events = new Set<string>(), local = () => false }: { events?: Set<string>; local?: (name: string) => boolean } = {}): Names {
  const outer = new Set(references.map((r) => r.node)), isOuter = (node: any) => node?.type === 'Identifier' && outer.has(node);
  return {
    isOwn: (node) => {
      const binding = isOuter(node) ? bindings.get(node.name) : undefined;
      return binding?.kind === 'function' && binding.from !== 'let';
    },
    isGlobal: (node) => isOuter(node) && !bindings.has(node.name) && node.name !== 'props' && !events.has(node.name) && !local(node.name),
    isLocal: (node) => !isOuter(node),
    typeOf: (name) => types.get(name),
    events,
  };
}

/** What `a.b[c].d` starts with, also `(a[b] ??= []).c`. */
function rootOf(node: any): any {
  for (node = bare(node); ; node = bare(node.type === 'MemberExpression' ? node.object : node.left)) {
    if (node?.type !== 'MemberExpression' && !(node?.type === 'AssignmentExpression' && /^(\|\||\?\?)=$/.test(node.operator))) return node;
  }
}

/** It can be read once more without doing anything: `form.rows[i]`. */
function isPath(node: any): boolean {
  node = bare(node);
  return node?.type === 'Identifier' || node?.type === 'ThisExpression'
    || (node?.type === 'MemberExpression' && node.object.type !== 'Super' && isPath(node.object) && (!node.computed || node.property.type === 'Literal' || isPath(node.property)));
}

/**
 * Places in `ast` where something can change inside an object. In an expression that gives a value, only
 * those in functions count. A `handler` of an element can also be a function from elsewhere.
 */
export function findChanges(ast: any, names: Names, bindings: Bindings, use: 'script' | 'value' | 'callback' | 'handler'): Change[] {
  const changes: Change[] = [], stack: any[] = [], done = new Set<any>();
  let around: any[] = [];
  /** What the names in each function around were made with. Null for one that can be anything. */
  const scopes: Map<string, { init: any; isConst: boolean } | null>[] = [], given = new Map<any, any>();
  const localOf = (name: string) => [...scopes].reverse().find((scope) => scope.has(name))?.get(name);

  /** What a handler gets, and in the template also `this`, its element. */
  const isEvent = (node: any) => (node?.type === 'Identifier' && names.events.has(node.name)) || (node?.type === 'ThisExpression' && names.events.has('this'));
  /** Part of the page or of the browser, which the page does not follow. What somebody put in an event is not. */
  const isBrowsers = (node: any) => {
    const start = startOf(node), path: string[] = [];
    for (let at = bare(node); at?.type === 'MemberExpression'; at = bare(at.object)) path.unshift(at.computed ? 'detail' : at.property.name);
    if (isEvent(start)) return !path.includes('detail');
    return names.isGlobal(start) && (BROWSER.has(start.name) || (start.name === 'window' && path.length > 1 && BROWSER.has(path[0]!)));
  };
  /** From `fetch`, up to the answer: `(await fetch(url)).json()`. What waits for it does not wait for other code. */
  const isAnswer = (node: any, isCalled = false): boolean => {
    node = bare(node);
    if (node?.type === 'AwaitExpression') return isAnswer(node.argument, isCalled);
    if (node?.type === 'CallExpression') {
      const callee = bare(node.callee), method = methodOf(callee), [then] = node.arguments;
      // `.then((answer) => answer.json())`. Another function can wait for something else.
      const isPlain = method !== 'then' || (isFunction(then) && then.params[0]?.type === 'Identifier' && ANSWER.has(methodOf(bare(bare(then.body).callee))) && bare(bare(then.body).callee.object).name === then.params[0].name);
      return method === 'then' || ANSWER.has(method) ? isPlain && isAnswer(callee.object, true) : isAnswer(callee, true);
    }
    if (node?.type !== 'Identifier') return false;
    // Not again for the same name: `const a = b, b = a`.
    const local = names.isLocal(node) ? localOf(node.name) : null, scope = scopes.find((s) => s.get(node.name) === local);
    if (!local?.isConst) return isCalled && names.isGlobal(node) && node.name === 'fetch';
    scope!.set(node.name, null);
    const found = isAnswer(local.init);
    scope!.set(node.name, local);
    return found;
  };
  const runtimeName = (node: any) => {
    const binding = node.type === 'Identifier' && !names.isLocal(node) ? bindings.get(node.name) : undefined;
    return binding ? binding.kind === 'runtime' : names.isGlobal(node) && RUNTIME.has(node.name);
  };
  /** A function that is declared in a function: `const done = () => { … }`. */
  const localFunction = (node: any) => {
    const local = node?.type === 'Identifier' && names.isLocal(node) ? localOf(node.name) : null;
    return local?.isConst && isFunction(bare(local.init) ?? {}) ? local : null;
  };
  /** It cannot bring in a function from elsewhere. */
  const isHarmless = (node: any): boolean => {
    node = bare(node);
    return isFunction(node) || !!localFunction(node) || names.isOwn(node) || !!typeOf(node, names) || node.type === 'ArrayExpression' || node.type === 'ObjectExpression'
      || (names.isGlobal(node) && SAFE_CALLS.has(node.name)) || (!!methodOf(node) && isSafeMethod(bare(node.object), methodOf(node)));
  };
  /** `Math.max`, `console.log`. */
  const isSafeMethod = (object: any, method: string) => names.isGlobal(object) && (SAFE_METHODS[object.name]?.test(method) || BROWSER.has(object.name) || (object.name === 'window' && SAFE_CALLS.has(method)));

  /**
   * Nobody uses what the node at `place` in the stack gives: `log.push(1);`, `isOn && log.push(1);` and
   * `words.forEach((word) => log.push(word))`. A function that gives back what `log.push(1)` gives does not
   * look at `log` either, as one with `count++` does not look at `count`.
   */
  const isIgnored = (place: number, method: string): boolean => {
    const node = stack[place], parent = stack[place - 1];
    switch (parent?.type) {
      case 'ExpressionStatement': return true;
      case 'ParenthesizedExpression': case 'ChainExpression': case 'AwaitExpression': case 'UnaryExpression': return isIgnored(place - 1, method);
      case 'LogicalExpression': return parent.right === node && isIgnored(place - 1, method);
      case 'ConditionalExpression': return parent.test !== node && isIgnored(place - 1, method);
      case 'SequenceExpression': return parent.expressions.at(-1) !== node || isIgnored(place - 1, method);
      case 'ReturnStatement': return PUTS.has(method);
      case 'ArrowFunctionExpression': return effects.has(parent) || PUTS.has(method) || (stack[place - 2]?.type === 'CallExpression' && methodOf(bare(stack[place - 2].callee)) === 'forEach');
      default: return false;
    }
  };
  const add = (kind: Change['kind'], node: any, acts: boolean, { objects = [], caller, passed, isMaybe }: { objects?: any[] } & Pick<Change, 'caller' | 'passed' | 'isMaybe'> = {}) => {
    // Parentheses in the middle of `a?.b.c()` would end its chain, so it is marked as a whole.
    let place = stack.length - 1;
    if (kind === 'after') for (let i = place, at = node; i >= 0; i--) {
      const parent = stack[i];
      if (parent === at) continue;
      if (parent.type === 'ChainExpression') { node = parent; place = i; break; }
      if (!((parent.type === 'MemberExpression' && parent.object === at) || (parent.type === 'CallExpression' && parent.callee === at))) break;
      at = parent;
    }
    if (!around.length && kind !== 'start' && use !== 'script' && use !== 'handler') return;
    const onlyChanged = objects.length && isIgnored(place, methodOf(bare(bare(node).callee))) ? objects.map(rootOf).filter((root) => root?.type === 'Identifier' || root?.type === 'ThisExpression') : [];
    const object = objects.length === 1 && isPath(objects[0]) ? objects[0] : undefined;
    const before = done.has(node) && changes.find((change) => change.node === node && change.kind === kind);
    if (before) {
      before.acts ||= acts;
      before.object = undefined;
      before.onlyChanged.push(...onlyChanged);
      return;
    }
    done.add(node);
    changes.push({ kind, node, around, acts, object, onlyChanged, caller, passed, isMaybe });
  };
  /** Functions in `args` that code elsewhere now has. */
  const giveAway = (args: any[]): string[] => {
    const passed: string[] = [];
    const give = (node: any) => {
      node = bare(node);
      const local = localFunction(node);
      if (isFunction(node)) add('start', node, false);
      else if (local && local.init !== SETTLES) add('start', bare(local.init), false);
      else if (names.isOwn(node)) passed.push(node.name);
      else if (node?.type === 'ObjectExpression') node.properties.forEach((p: any) => p.value && give(p.value));
      else if (node?.type === 'ArrayExpression') node.elements.forEach((e: any) => e && give(e));
    };
    args.forEach(give);
    return passed;
  };
  /** `setTimeout(refresh)` calls a function that is not in sight. */
  const callLater = (fn: any) => {
    if (fn && fn.type !== 'SpreadElement' && !isHarmless(fn)) add('call', fn, true);
  };
  /** In an object that this function made. */
  const isOwnWork = (node: any) => {
    const root = rootOf(node);
    return root?.type === 'Identifier' && names.isLocal(root) && isNew(localOf(root.name)?.init, names);
  };

  /** Functions that `always` and `when` get. What they give is not used, unless it is a function. */
  const effects = new Set<any>();
  /** Calls of own functions. */
  const ownCalls: any[] = [];

  const call = (node: any) => {
    const callee = bare(node.callee), args = node.arguments;
    if (runtimeName(callee)) {
      const isWhen = runtimeApi(callee, bindings) === 'when', run = args[isWhen ? 1 : 0];
      effects.add(run);
      // `when(query, store.search)`
      if (isWhen) callLater(run);
    }
    // `list.reduce((sums, item) => …, {})` works on the object it starts with.
    if (/^reduce(Right)?$/.test(methodOf(callee)) && isFunction(args[0]) && args[1]) given.set(args[0].params[0], args[1]);
    if (names.isOwn(callee)) ownCalls.push(node);
    if (isFunction(callee) || names.isOwn(callee) || runtimeName(callee)) return;
    if (node.type === 'NewExpression') {
      if (!isBuiltIn(node, names)) add('after', node, true, { caller: startOf(callee), passed: giveAway(args) });
      else if (/Observer$/.test(callee.name)) {
        giveAway(args);
        callLater(args[0]);
      } else if (callee.name === 'Promise' && isFunction(args[0] ?? {})) args[0].params.forEach((param: any) => given.set(param, SETTLES));
      return;
    }
    if (callee.type === 'Identifier') {
      const isSafe = names.isGlobal(callee) && SAFE_CALLS.has(callee.name);
      if (isSafe && callee.name === 'addEventListener') giveAway(args);
      if (isSafe && TIMERS.has(callee.name)) callLater(args[0]);
      if (!isSafe) add('after', node, true, { caller: callee, passed: giveAway(args) });
      return;
    }
    const method = methodOf(callee), object = method ? bare(callee.object) : null;
    if (!method || object.type === 'Super') return add('after', node, true, { caller: startOf(callee), passed: giveAway(args) });
    if (names.isGlobal(object) && (SAFE_METHODS[object.name]?.test(method) || (object.name === 'window' && SAFE_CALLS.has(method)))) {
      if (method === 'addEventListener') giveAway(args);
      if (object.name === 'window' && TIMERS.has(method)) callLater(args[0]);
      return;
    }
    if (EVENT_METHODS.has(method)) return;
    if (isBrowsers(object) && !/^(dispatchEvent|click|submit|requestSubmit)$/.test(method)) {
      giveAway(args);
      return;
    }
    if (THEN.test(method)) {
      // A promise calls them later, when other code has run.
      if (!isAnswer(object)) giveAway(args);
      else for (const arg of args) if (isFunction(arg)) given.set(arg.params[0], object);
      // `load().then(store.set)`
      if (!args.every(isHarmless)) add('after', node, true);
      return;
    }
    if (isAnswer(node)) return;
    const type = typeOf(object, names), isPlain = args.every((arg: any) => arg.type !== 'SpreadElement' ? isHarmless(arg) : true);
    if (type !== 'scalar' && MUTATORS.has(method)) {
      // Nobody has a new array yet: `[...list].sort()`.
      const isPure = method !== 'sort' || isPlain, passed = method === 'sort' ? [] : giveAway(args);
      if (!(type === 'list' && isPure && isNew(object, names))) add('after', node, !isPure || !isOwnWork(object), { objects: [object], passed });
    } else if (READERS.has(method)) {
      // Only an array or text surely has this one, and the functions that it gets can do anything.
      // `files.forEach(upload)` and `ids.map(load)` can start something for each one.
      if (/^(forEach|map)$/.test(method) && args.length === 1) callLater(args[0]);
      if (!type || !isPlain) add('after', node, !isPlain, { passed: isPlain ? undefined : giveAway(args) });
    } else {
      add('after', node, true, { objects: [object], caller: startOf(callee), passed: giveAway(args) });
    }
  };
  const write = (nodes: any[], node: any, kind: 'after' | 'start' = 'after') => {
    const targets = nodes.map(bare).filter((n) => n?.type === 'MemberExpression' && !isBrowsers(n));
    if (targets.length) add(kind, node, targets.some((target) => !isOwnWork(target)), { objects: targets.map((target) => target.object) });
  };

  walk(ast, {
    enter(node: any) {
      if (node.type === 'ImportDeclaration') return this.skip();
      stack.push(node);
      if (isFunction(node)) {
        around = [...around, node];
        scopes.push(new Map(node.params.flatMap(declaredIn).map((id: any) => [id.name, given.has(id) ? { init: given.get(id), isConst: true } : null])));
        // Code above it can use it too.
        for (const inner of node.body.type === 'BlockStatement' ? node.body.body : []) {
          for (const { id, init } of inner.type === 'FunctionDeclaration' ? [{ id: inner.id, init: inner }] : inner.kind === 'const' ? inner.declarations : []) if (id.type === 'Identifier') scopes.at(-1)!.set(id.name, { init, isConst: true });
        }
      }
      switch (node.type) {
        case 'VariableDeclarator': if (around.length) declaredIn(node.id).forEach((id) => scopes.at(-1)!.set(id.name, id === node.id ? { init: node.init, isConst: stack.at(-2).kind === 'const' } : null)); break;
        case 'AssignmentExpression':
          write(membersIn(bare(node.left)), node);
          if (bare(node.left).type === 'MemberExpression' && !names.isLocal(rootOf(node.left))) giveAway([node.right]);
          break;
        case 'UpdateExpression': write([node.argument], node); break;
        case 'UnaryExpression': if (node.operator === 'delete') write([node.argument], node); break;
        case 'ForInStatement': case 'ForOfStatement': if (node.left.type !== 'VariableDeclaration') write(membersIn(node.left), node.body, 'start'); break;
        case 'CallExpression': case 'NewExpression': call(node); break;
        case 'TaggedTemplateExpression': if (!names.isOwn(bare(node.tag)) && !(methodOf(bare(node.tag)) === 'raw')) add('after', node, true); break;
        // Other code runs while it waits.
        case 'AwaitExpression': case 'YieldExpression': if (!isAnswer(node.argument)) add('after', node, true); break;
      }
    },
    leave(node: any) {
      stack.pop();
      if (isFunction(node)) {
        around = around.slice(0, -1);
        scopes.pop();
      }
      // Code that failed halfway can have changed something, and nothing after it was reached.
      if (node.type === 'TryStatement') {
        const isIn = (inner: any) => inner.start >= node.block.start && inner.end <= node.block.end, isChanging = changes.some((change) => change.kind === 'after' && isIn(change.node));
        if (isChanging || ownCalls.some(isIn)) for (const block of [node.handler?.body, node.finalizer]) if (block) add('start', block, false, { isMaybe: !isChanging });
      }
    },
  });
  if (use !== 'handler') return changes;

  /** What the handler gives can be a function that is not in sight. The page calls it. */
  const givesFunction = (node: any): boolean => {
    node = bare(node);
    switch (node.type) {
      case 'ConditionalExpression': return givesFunction(node.consequent) || givesFunction(node.alternate);
      case 'LogicalExpression': return givesFunction(node.left) || givesFunction(node.right);
      case 'SequenceExpression': return givesFunction(node.expressions.at(-1));
      case 'AssignmentExpression': return givesFunction(node.right);
      case 'CallExpression': return !names.isOwn(bare(node.callee)) && !typeOf(node, names) && changes.some((change) => bare(change.node) === node);
      case 'MemberExpression': return !isBrowsers(node);
      case 'Identifier': return !isHarmless(node);
      default: return false;
    }
  };
  if (!givesFunction(ast)) return changes;
  return [{ kind: 'call', node: ast, around: [], acts: true, onlyChanged: [] }, ...changes.filter((change) => bare(change.node) !== bare(ast))];
}

/** `a.b` in `[a.b, c] = pair`. */
function membersIn(pattern: any): any[] {
  switch (pattern?.type) {
    case 'MemberExpression': return [pattern];
    case 'ObjectPattern': return pattern.properties.flatMap((p: any) => membersIn(p.type === 'Property' ? p.value : p.argument));
    case 'ArrayPattern': return pattern.elements.flatMap((e: any) => membersIn(e));
    case 'AssignmentPattern': return membersIn(pattern.left);
    case 'RestElement': return membersIn(pattern.argument);
    default: return [];
  }
}

/** Whether the expression surely makes a new object. */
function isNew(node: any, names: Names): boolean {
  node = bare(node);
  if (node?.type === 'ArrayExpression' || node?.type === 'ObjectExpression') return true;
  if (node?.type === 'NewExpression') return isBuiltIn(node, names);
  const callee = node?.type === 'CallExpression' ? bare(node.callee) : null, method = methodOf(callee), object = method && bare(callee.object);
  if (!method) return false;
  if (names.isGlobal(object)) return typeOf(node, names) === 'list' || /^Object\.(fromEntries|groupBy)$/.test(`${object.name}.${method}`);
  return (typeOf(object, names) === 'list' && /^(filter|map|slice|concat|flat|flatMap|toSorted|toReversed|toSpliced|with|splice)$/.test(method)) || (/^(sort|reverse|fill|copyWithin)$/.test(method) && isNew(object, names));
}

/**
 * Whether the expression can make a new object each time, at the end of `path` in it. `functionOf` finds
 * an own function. One is looked at once: a second time adds nothing, and it can call itself.
 */
export function isFresh(node: any, path: null[], names: Names, functionOf: (node: any) => any = () => null, seen = new Set<string>()): boolean {
  const is = (inner: any, rest = path) => isFresh(inner, rest, names, functionOf, seen);
  /** What a function gives. */
  const gives = (fn: any, rest: null[]) => {
    if (fn.body.type !== 'BlockStatement') return is(fn.body, rest);
    let found = false;
    const made = new Map<string, any>();
    walk(fn.body, { enter(inner: any) {
      if (isFunction(inner)) this.skip();
      else if (inner.type === 'VariableDeclarator' && inner.id.type === 'Identifier') made.set(inner.id.name, inner.init);
      else if (inner.type === 'ReturnStatement') found ||= is(inner.argument?.type === 'Identifier' && names.isLocal(inner.argument) ? made.get(inner.argument.name) : inner.argument, rest);
    } });
    return found;
  };
  node = bare(node);
  const rest = path.slice(1);
  switch (node?.type) {
    case 'ConditionalExpression': return is(node.consequent) || is(node.alternate);
    case 'LogicalExpression': return is(node.left) || is(node.right);
    case 'NewExpression': return !path.length;
    case 'ArrayExpression': return !path.length || node.elements.some((e: any) => e && e.type !== 'SpreadElement' && is(e, rest));
    case 'ObjectExpression': return !path.length || node.properties.some((p: any) => p.type === 'Property' && is(p.value, rest));
    case 'CallExpression': {
      const callee = bare(node.callee), method = methodOf(callee), object = method && bare(callee.object), own = functionOf(callee);
      if (own) {
        const key = `${own.start} ${path.length}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return gives(own, path);
      }
      if (callee.type === 'Identifier') return !path.length && names.isGlobal(callee) && callee.name === 'structuredClone';
      if (!method) return false;
      if (names.isGlobal(object)) return !path.length && (object.name === 'Array' || /^(keys|values|entries|fromEntries|groupBy)$/.test(method));
      if (/^reduce(Right)?$/.test(method)) return !path.length && is(node.arguments[1]);
      if (!GIVES_LIST.has(method) && method !== 'split') return false;
      // `todos.map((todo) => ({ ...todo }))` has new items. The others have the items of the array.
      const [each] = node.arguments;
      if (path.length) return /^(map|flatMap)$/.test(method) ? isFunction(each) && gives(each, rest) : is(object);
      return !/^(sort|reverse|fill|copyWithin)$/.test(method) || is(object);
    }
    default: return false;
  }
}

export const TOUCH = '_$touch', CALLING = '_$calling';
/** Holds what started the work of a function. */
export const FOR = '_$for', WORK = '_$work';
/** It can go into a function of its own: `await` cannot. */
function isMovable(node: any): boolean {
  let found = true;
  walk(node, { enter(inner: any) {
    if (isFunction(inner)) this.skip();
    else if (/^(Await|Yield)Expression$/.test(inner.type)) found = false;
  } });
  return found;
}

/**
 * The code for changes. `source` gives the code of a node, with reads of state as calls, and
 * `isLater` says which changes come after their function gave back control. Those say who started it.
 */
export function changeEdits(changes: Change[], source: (node: any) => string, isLater: (change: Change) => boolean = () => false): Edit[] {
  const edits: Edit[] = [];
  const add = (at: number, text: string, from?: number) => edits.push({ start: at, end: at, text, from });
  // Where several open together, the outer one goes first.
  for (const change of [...changes].sort((a, b) => b.node.end - a.node.end)) {
    const { kind, node, object } = change, by = isLater(change), at = by ? `${TOUCH}(void 0, void 0, ${FOR})` : `${TOUCH}()`;
    if (kind === 'after' || kind === 'call') {
      // A method of an object can be code of the component too. In `cart.set(await load())` only `cart.set` can go into a function.
      const isWork = by && bare(node).type === 'CallExpression', isWhole = isWork && isMovable(node);
      const isMethod = isWork && !isWhole && node.type === 'CallExpression' && isMovable(node.callee);
      add(node.start, `${kind === 'call' ? CALLING : TOUCH}(${isWhole || isMethod ? `${WORK}(${FOR}, (${isMethod ? '...a' : ''}) => ` : ''}`);
      if (isMethod) {
        // The parenthesis of the call. There can be others around its first argument.
        const { callee, arguments: [first] } = node, open = callee.end + withoutComments(source({ start: callee.end, end: first.start })).indexOf('(');
        edits.push({ start: open, end: open + 1, text: '(...a), ' });
      }
      add(node.end, `${isWhole ? ')' : ''}${object ? `, ${source(object)}` : by ? ', void 0' : ''}${by ? `, ${FOR}` : ''})`, node.start);
      continue;
    }
    const body = isFunction(node) ? node.body : node;
    if (body.type === 'BlockStatement') add(body.start + 1, ` ${at};`);
    else {
      add(body.start, isFunction(node) ? `(${at}, ` : `{ ${at}; `);
      add(body.end, isFunction(node) ? ')' : ' }', body.start);
    }
  }
  return edits;
}
