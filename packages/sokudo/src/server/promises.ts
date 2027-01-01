// ============================================================================
// FILE: src/server/promises.ts
// Whether a call in a `const` can have started something that goes on: `const ready = load(user)`.
// ============================================================================
//
// When that ends, something can have changed, so the page looks again. Most calls only give a value,
// and looking again costs a simple page 0.7 KB (gzip). So a call is left out when somebody uses what
// it gives as something that a promise is not: `{label}` or `label.length`.

import { walk } from 'estree-walker';
import { THEN, bare, methodOf, startOf, typeOf, type Change, type Names } from './changes';
import type { Reference } from './scope';

/** The script, or an expression of the template. */
export interface Place {
  node: any;
  references: Reference[];
  names: Names;
  /** What it gives is text, an attribute or the items of a List. */
  isShown?: boolean;
}
type Use = 'as a promise' | 'as another value' | 'not known';

/** Calls of functions out of sight, outside of functions, that can give a promise. */
export function callsThatGoOn(changes: Change[], script: Place, template: Place[]): Set<Change> {
  const parents = new Map<any, any>();
  for (const { node } of [script, ...template]) walk(node, { enter(inner: any, parent: any) { parents.set(inner, parent); } });

  /** How the code around `node` uses it. `names` are those that hold it: `if (ready)` says nothing about one, and `if (load())` does. */
  const useOf = (node: any, place: Place, names: string[] = []): Use => {
    const isCall = !names.length, sure = (isSure: boolean): Use => (isSure ? 'as another value' : 'not known');
    for (let at = node; ; at = parents.get(at)) {
      if (at === place.node) return sure(!!place.isShown);
      const up = parents.get(at);
      switch (up.type) {
        case 'ParenthesizedExpression': case 'ChainExpression': continue;
        // `{work && 'Loading…'}` does not show `work`.
        case 'LogicalExpression': if (up.operator === '&&' && up.left === at) return sure(isCall); continue;
        case 'ConditionalExpression': if (up.test === at) return sure(isCall); continue;
        case 'SequenceExpression': if (up.expressions.at(-1) !== at) return 'not known'; continue;
        case 'AwaitExpression': return 'as a promise';
        case 'MemberExpression': return up.object === at && THEN.test(methodOf(up)) ? 'as a promise' : 'as another value';
        case 'SpreadElement': case 'ForOfStatement': return 'as another value';
        case 'TemplateLiteral': return sure(parents.get(up)?.type !== 'TaggedTemplateExpression');
        case 'BinaryExpression': return sure(isCall || /^([-+*/%<>]|\*\*|[<>]=)$/.test(up.operator));
        case 'UnaryExpression': return sure(isCall ? up.operator !== 'void' : /^[-+~]$/.test(up.operator));
        // `String(price(n))`
        case 'CallExpression': case 'NewExpression': return sure(up.callee === at || (place.names.isGlobal(startOf(up.callee)) && !!typeOf(up, place.names)));
        // At the top of the script, or in a function, where its uses are not in `references`.
        case 'VariableDeclarator': return up.id.type !== 'Identifier' ? 'as another value' : /^(Program|Export)/.test(parents.get(parents.get(up)).type) ? usesOf(up.id.name, names) : 'not known';
        default: return 'not known';
      }
    }
  };
  const usesOf = (name: string, names: string[]): Use => {
    if (names.includes(name)) return 'not known';
    const uses = [script, ...template].flatMap((place) => place.references.filter((r) => r.name === name).map((r) => useOf(r.node, place, [...names, name])));
    return uses.find((use) => use === 'as a promise') ?? uses.find((use) => use === 'as another value') ?? 'not known';
  };
  return new Set(changes.filter(({ kind, node, caller }) => {
    // Of `ids.map(load)`, only the array is known. In `Promise.all(ids.map(load))` those are promises.
    if (kind === 'call') return startOf(parents.get(parents.get(node))?.callee)?.name === 'Promise';
    const call = bare(node);
    return call.type !== 'NewExpression' && (caller || call.type === 'TaggedTemplateExpression' || THEN.test(methodOf(bare(call.callee)))) && useOf(node, script) !== 'as another value';
  }));
}
