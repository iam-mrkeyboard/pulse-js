// ============================================================================
// FILE: src/server/later.ts
// Whether something in a component can happen after its script ran, without an event of the page.
// ============================================================================
//
// The server ran the script, and a page without JavaScript keeps showing what it gave. That is right
// unless something can still happen:
// - Other code has a function that changes something: `subscribe((n) => { count = n; })`,
//   `socket.onmessage = …`, `load().then(…)`. An async function goes on later too.
// - Code of another file runs for what it does, and not for a value: `track('view')`, `setInterval(refresh, 5000)`.
//
// A wrong "no" here gives a page that never changes, and a wrong "yes" one with JavaScript that it does
// not need. So the answer is yes when this file cannot know, except where nearly every static page would
// get it: see AT_ONCE_METHOD and `counts`.

import { walk } from 'estree-walker';
import { isComponentFile } from '../bundler/component-files';
import { THEN, bare, findChanges, methodOf, startOf, type Change } from './changes';
import { templateNames, type PlainState, type TemplateExpression } from './plain-state';
import { isFunction, isShared, runtimeApi, type Reference } from './scope';
import { scriptFunctions, type CompiledScript } from './script-compiler';

/** Methods that call the function they get before they return. Something that is not an array can have one that does not. */
export const AT_ONCE_METHOD = /^(every|filter|find|findIndex|findLast|findLastIndex|flatMap|forEach|from|groupBy|map|parse|reduce|reduceRight|replace|replaceAll|some|sort|stringify|toSorted)$/;
/** Known from libraries, as a method or by itself: `sortBy(posts, …)`. */
const AT_ONCE_CALL = /^(\w+By|mapValues|partition)$/;
/** What an object or a class in the script is made of. */
const PARTS = /^(Property|ObjectExpression|ArrayExpression|ParenthesizedExpression|MethodDefinition|PropertyDefinition|ClassBody|ClassExpression)$/;

/** `named` is given instead of the expressions when the markup was not read: names that are surely in them. Then a "no" is sure, and a "yes" is not. */
export function canRunLater(ast: any, { references: inScript, bindings, declarations }: CompiledScript, { types, changes: scriptChanges }: PlainState, expressions: TemplateExpression[], named?: Set<string>): boolean {
  const parents = new Map<any, any>(), functions: any[] = [], calls: any[] = [];
  // `import './analytics.js'`. A component runs where it is a tag, and a file with shared state is looked at itself.
  let importsCode = ast.body.some(({ type, specifiers, source }: any) => type === 'ImportDeclaration' && !specifiers.length && !isComponentFile(source.value) && !source.value.endsWith('.css'));
  for (const root of [ast, ...expressions.map(({ node }) => node)]) walk(root, { enter(node: any, parent: any) {
    if (node.type === 'ImportDeclaration') return this.skip();
    parents.set(node, parent);
    if (isFunction(node)) functions.push(node);
    else if (/^(Call|New)Expression$/.test(node.type)) calls.push(node);
    else if (node.type === 'ImportExpression') importsCode = true;
  } });
  if (importsCode) return true;

  const references = [...inScript, ...expressions.flatMap((expression) => expression.references)].filter(({ parent }) => parent?.type !== 'ExportSpecifier');
  const changes = [...scriptChanges, ...expressions.flatMap((expression) => findChanges(expression.node, templateNames(expression, bindings, types), bindings, expression.use))];
  const usesOf = (name: string) => references.filter((r) => r.name === name && !r.write);
  const isIn = (node: any, place: any) => { while (node && node !== place) node = parents.get(node); return !!node; };
  /** What is around it, without parentheses. */
  const above = (node: any) => { do node = parents.get(node); while (/^(Parenthesized|Chain)Expression$/.test(node?.type)); return node; };
  const isExported = (name: string) => ast.body.some((s: any) => s.type === 'ExportNamedDeclaration' && ((s.declaration && [s.declaration, ...(s.declaration.declarations ?? [])].some(({ id }) => id?.name === name)) || s.specifiers.some((p: any) => p.local.name === name)));

  const isOfPromise = (call: any) => call?.type === 'CallExpression' && startOf(call.callee)?.name === 'Promise';
  /** Nobody uses what it gives: `track('view')`, `isIn && track('view')`, and `const stop = track('view')` when nothing uses `stop`. */
  const isUnused = (node: any): boolean => {
    const parent = above(node);
    switch (parent?.type) {
      case 'ExpressionStatement': return true;
      case 'AwaitExpression': case 'UnaryExpression': return isUnused(parent);
      case 'LogicalExpression': return bare(parent.right) === node && isUnused(parent);
      case 'ConditionalExpression': return bare(parent.test) !== node && isUnused(parent);
      case 'SequenceExpression': return bare(parent.expressions.at(-1)) !== node || isUnused(parent);
      // `Promise.all([load(1), load(2)])`
      case 'ArrayExpression': return isOfPromise(above(parent)) && isUnused(above(parent));
      case 'CallExpression': return isOfPromise(parent) && isUnused(parent);
      case 'VariableDeclarator': return parent.id.type === 'Identifier' && isTop(parent) && !usesOf(parent.id.name).length && !named?.has(parent.id.name) && !isExported(parent.id.name);
      default: return false;
    }
  };
  /** At the top of the script. */
  const isTop = (declarator: any) => declarations.some(({ declaration }) => declaration === declarator);
  /** It calls the functions that it gets now. */
  const isAtOnce = ({ callee }: any) => {
    callee = bare(callee);
    const isMethod = callee.type === 'MemberExpression' && !callee.computed, name = isMethod ? callee.property.name : callee.name;
    return AT_ONCE_CALL.test(name) || (isMethod && AT_ONCE_METHOD.test(name));
  };
  const functionOf = new Map(scriptFunctions(ast)), nameOf = new Map([...functionOf].map(([name, node]) => [node, name]));
  /** These do not run by themselves: `when` does it after a change, and this is about what can make the first one. */
  const waiting = [
    ...calls.filter(({ callee }) => runtimeApi(bare(callee), bindings) === 'when').map(({ arguments: [, run] }) => run),
    ...[...functionOf].filter(([name]) => !named && !usesOf(name).length && !isExported(name)).map(([, node]) => node),
  ];
  const isWaiting = (node: any) => waiting.some((fn) => isIn(node, fn));

  // ---- Code of other files ----

  const imported = new Set(references.filter((r) => bindings.get(r.name)?.kind === 'import').map((r) => r.node));
  if (calls.some((node) => imported.has(startOf(node.callee)) && !isAtOnce(node) && isUnused(node) && !isWaiting(node))) return true;

  // ---- What the page shows ----

  const shown = new Set<string>(), read = new Set<Reference>();
  const show = (r: Reference) => {
    if (read.has(r)) return;
    read.add(r);
    const own = functionOf.get(r.name), { declaration } = declarations.find(({ declaration: { id } }) => id.name === r.name) ?? {};
    // `format(date)` shows what it gives.
    if (r.parent?.type !== 'CallExpression' || r.parent.callee !== r.node) shown.add(r.name);
    for (const other of inScript) if (own ? isIn(other.node, own) : declaration?.init && !other.around.length && isIn(other.node, declaration.init)) show(other);
  };
  expressions.forEach((expression) => expression.references.forEach(show));
  /** With what comes from the same file: `add(item)` can change `cart`. */
  const files: string[][] = ast.body.filter((s: any) => s.type === 'ImportDeclaration').map((s: any) => s.specifiers.map(({ local }: any) => local.name));
  const isShown = (name: string) => !!named || shown.has(name) || files.some((names) => names.includes(name) && names.some((other) => shown.has(other)));

  // `setInterval(refresh, 5000)` and `files.forEach(send)` run it for what it does. `posts.map(yearOf)` gives a value.
  if (changes.some(({ kind, node }) => {
    if (kind !== 'call' || isWaiting(node)) return false;
    const call = above(node);
    return !isAtOnce(call) || methodOf(bare(call.callee)) === 'forEach' || isUnused(call);
  })) return true;
  // `load().then(save)`
  if (calls.some((node) => THEN.test(methodOf(bare(node.callee))) && !isWaiting(node)
    && node.arguments.some((fn: any) => imported.has(startOf(fn)) && (isUnused(node) || isShown(startOf(fn).name))))) return true;

  // ---- Functions that change something ----

  /** A call of code out of sight counts when it can change what the page shows. Many give a value: `groupBy(posts, (post) => yearOf(post.date))`. */
  const counts = ({ kind, node, acts, caller }: Change) => {
    node = bare(node);
    if (kind !== 'after' || /^(Await|Yield)Expression$/.test(node.type)) return false;
    if (!caller && node.type !== 'TaggedTemplateExpression') return acts;
    return isUnused(node) || [caller, ...(node.arguments ?? []).map(startOf)].some((start) => start?.type === 'Identifier' && (start.name === 'props' || bindings.get(start.name)?.kind === 'prop' || isShown(start.name)));
  };
  const acts = (fn: any, seen = new Set<any>()): boolean => {
    if (seen.has(fn)) return false;
    seen.add(fn);
    return changes.some((change) => isIn(change.node, fn) && counts(change)) || references.some((r) => isIn(r.node, fn) && bindings.has(r.name)
      && (r.write || (isShared(bindings.get(r.name)) && bindings.get(r.name)!.kind === 'function') || (functionOf.has(r.name) && acts(functionOf.get(r.name), seen))));
  };

  // ---- When they run ----

  /** The function in `node` runs now, when what is around it does. */
  const isNow = (node: any): boolean => {
    const call = above(node);
    if (call?.type === 'NewExpression') return bare(call.callee).name === 'Promise';
    return call?.type === 'CallExpression' && (bare(call.callee) === node || isAtOnce(call) || runtimeApi(bare(call.callee), bindings) === 'when');
  };
  /** The script keeps it in an object or class of its own, and gives nobody that object: `const cart = { add(item) { … } }`. */
  const isKept = (fn: any): boolean => {
    let node = parents.get(fn), key: string | undefined;
    if (node?.kind === 'constructor') return true;
    for (; PARTS.test(node?.type); node = parents.get(node)) key ??= node.computed ? undefined : node.key?.name;
    if (!key || !(node?.type === 'ClassDeclaration' || (node?.type === 'VariableDeclarator' && node.id.type === 'Identifier' && isTop(node)))) return false;
    const names = new Set<string>([node.id.name]);
    for (const name of names) for (const r of references) {
      if (r.name !== name) continue;
      const { parent } = r;
      if (parent?.type === 'MemberExpression' && parent.object === r.node && !parent.computed && (r.isCallee || parent.property.name !== key)) continue;
      const made = parent?.type === 'NewExpression' && parent.callee === r.node && above(parent);
      if (made?.type === 'VariableDeclarator' && made.id.type === 'Identifier' && isTop(made)) names.add(made.id.name);
      // Another component that gets it is looked at itself.
      else if (inScript.includes(r)) return false;
    }
    return true;
  };
  return functions.some((fn) => {
    if (isWaiting(fn)) return false;
    const name = nameOf.get(fn), uses = name ? usesOf(name) : [];
    const isLate = fn.async || fn.generator ? !name || !!named || uses.length > 0 || isExported(name) : name ? !uses.every((r) => isNow(r.node)) : !isNow(fn) && !isKept(fn);
    return isLate && acts(fn);
  });
}
