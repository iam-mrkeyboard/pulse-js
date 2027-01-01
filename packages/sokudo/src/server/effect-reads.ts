// ============================================================================
// FILE: src/server/effect-reads.ts
// What an effect looks at: `state.room.id`, and not everything in `state`.
// ============================================================================
//
// After a change inside an object, everything that reads objects runs again. For the page that is
// right: only what differs is written. An effect does something each time, such as opening a
// connection, so it must run only when what it has read is different. The functions here become:
//
//   connect(state.room.id)   connect(_$see(_$g0))   function _$g0() { return _$in(state).room.id; }
//   this.items.length        _$see(_$g1, this)      function _$g1(o) { return _$in(o).items.length; }
//
// Such a function has no names of the code around it, so it can run at any time.

import { walk } from 'estree-walker';
import { FOR, WORK, bare, methodOf, type Change } from './changes';
import { AT_ONCE_METHOD } from './later';
import { INSIDE, applyEdits, isFunction, withoutComments, type Edit, type Reference } from './scope';

export const SEE = '_$see', STARTER = '_$starter';

const THEN = /^(then|catch|finally)$/;
const isParens = (node: any) => node?.type === 'ParenthesizedExpression' || node?.type === 'ChainExpression';

/**
 * The reads in functions, for effects that call these. `reads` are the edits so far. Gives the edits
 * to use in their place, and the functions that read.
 */
export function effectReads(ast: any, code: string, references: Reference[], reads: Edit[], changes: Change[]): { reads: Edit[]; getters: string } {
  const parents = new Map<any, any>(), selves: any[] = [], getters = new Map<string, string>();
  let depth = 0;
  walk(ast, {
    enter(node: any, parent: any) {
      parents.set(node, parent);
      if (isFunction(node)) depth++;
      else if (node.type === 'ThisExpression' && depth) selves.push(node);
    },
    leave(node: any) { if (isFunction(node)) depth--; },
  });

  /** From a name: the longest path in it that can be read again, and what is done with that. */
  const pathFrom = (name: any): { path: any; use: 'read' | 'call' | 'write' } => {
    // A part of `a?.b.c` cannot be taken out, only what comes before `?.` or all of it.
    const paths = [name];
    let at = name, isOpen = false;
    for (;;) {
      const up = parents.get(at);
      if (up.type === 'MemberExpression' && up.object === at && (up.computed ? up.property.type === 'Literal' : up.property.type === 'Identifier')) isOpen ||= up.optional;
      else if (!isParens(up)) break;
      else if (up.type === 'ChainExpression') isOpen = false;
      at = up;
      if (!isOpen) paths.push(at);
    }
    const up = parents.get(at), last = at === name ? null : bare(at), isCall = (/^(Call|New)Expression$/.test(up.type) && up.callee === at) || (up.type === 'TaggedTemplateExpression' && up.tag === at);
    const isWrite = (up.type === 'AssignmentExpression' && up.left === at) || (up.type === 'UpdateExpression') || (up.type === 'UnaryExpression' && up.operator === 'delete')
      || (/^For(In|Of)Statement$/.test(up.type) && up.left === at) || /Pattern$|^RestElement$/.test(up.type) || (up.type === 'Property' && parents.get(up).type === 'ObjectPattern');
    if (!isCall && !isWrite) return { path: paths.at(-1), use: 'read' };
    // `list` of `list.map(…)`, and `form.at` of `form.at.time = 1`.
    const inside = last && paths.filter((path) => path === name || (path.start >= last.object.start && path.end <= last.object.end));
    return { path: inside?.at(-1) ?? null, use: isCall ? 'call' : 'write' };
  };
  const getter = (text: string, param = '') => {
    const key = `(${param}) { return ${text}; }`;
    if (!getters.has(key)) getters.set(key, `_$g${getters.size}`);
    return `${SEE}(${getters.get(key)}${param ? ', this' : ''})`;
  };
  /** `const { query, page } = state` looks at these two. */
  const taken = (path: any): string[] | null => {
    const up = parents.get(path);
    if (up.type !== 'VariableDeclarator' || up.id.type !== 'ObjectPattern' || !up.id.properties.length) return null;
    return up.id.properties.every((p: any) => p.type === 'Property' && !p.computed && p.key.type === 'Identifier') ? up.id.properties.map((p: any) => p.key.name) : null;
  };

  const done: Edit[] = [], replaced = new Set<Edit>();
  /** What closes an assignment around a path is not part of it. */
  const names = reads.filter(({ start, end }) => end > start);
  for (const { node, around } of references) {
    const edit = around.length ? reads.find((e) => e.start === node.start && e.end >= node.end) : undefined;
    // A function that is called, or an object whose method is: not known what that reads.
    const [, label = '', own = ''] = /^(\w+: )?_\$in\((.*)\)$/s.exec(edit?.text ?? '') ?? [];
    if (!edit || !own || /, [23]$/.test(own)) continue;
    const { path, use } = pathFrom(node);
    if (use === 'write' || !path) {
      // What is written is not read.
      if (use === 'write') {
        replaced.add(edit);
        done.push({ ...edit, text: own.replace(/, 1$/, '') });
      }
      continue;
    }
    const keys = taken(path), text = applyEdits(code, names, path.start, path.end);
    // An object that stays the same needs no function: `within` gets it.
    if (!keys && path === node && !own.endsWith(', 1') && !own.endsWith('()')) continue;
    replaced.add(edit);
    done.push({ start: path.start, end: path.end, text: keys ? `(${keys.map((key) => getter(`${text}.${key}`)).join(', ')}, ${text.replace(edit.text, () => own.replace(/, 1$/, ''))})` : label + getter(text.slice(label.length)) });
  }
  const onlyChanged = new Set(changes.flatMap((change) => change.onlyChanged));
  for (const self of selves) {
    if (onlyChanged.has(self)) continue;
    const { path, use } = pathFrom(self), up = parents.get(self);
    if (use === 'write' || !path) continue;
    const keys = taken(path);
    if (keys) done.push({ start: path.end, end: path.end, text: ')', from: path.start }, { start: path.start, end: path.start, text: `(${keys.map((key) => getter(`${INSIDE}(o)${code.slice(self.end, path.end)}.${key}`, 'o')).join(', ')}, ` });
    else if (path !== self) done.push({ start: path.start, end: path.end, text: getter(`${INSIDE}(o)${code.slice(self.end, path.end)}`, 'o') });
    // `save(this)`
    else if (/^(Call|New)Expression$/.test(up.type) && up.callee !== self) done.push({ start: self.start, end: self.end, text: `${INSIDE}(this)` });
  }
  return {
    reads: [...reads.filter((edit) => !replaced.has(edit)), ...done],
    getters: [...getters].map(([text, name]) => `\nfunction ${name}${text}`).join(''),
  };
}

/**
 * For what a function does after an `await` or in `.then(…)`, that function. What started it does not
 * run again for those changes. Another callback is not part of its work: a message that arrives is new.
 */
export function laterWork(ast: any, isLeftOut: (fn: any) => boolean): (place: { node: any; around: any[]; parent?: any }) => any {
  const given = new Map<any, 'later' | 'at once'>();
  walk(ast, { enter(node: any) {
    if (node.type !== 'CallExpression') return;
    const callee = bare(node.callee), method = methodOf(callee), isAtOnce = AT_ONCE_METHOD.test(method);
    if (isFunction(callee)) given.set(callee, 'at once');
    if (isAtOnce || THEN.test(method)) for (const arg of node.arguments) given.set(bare(arg), isAtOnce ? 'at once' : 'later');
  } });
  return ({ node, around, parent }) => {
    // `socket.on('message', add)`
    if (parent && parent.callee !== node && !given.has(node)) return undefined;
    let isLate = given.get(node) === 'later', fn: any;
    // A callback starts in itself.
    for (const at of [...around, ...(isFunction(node) ? [node] : [])].reverse()) {
      isLate ||= at.async || given.get(at) === 'later';
      if (given.has(at)) continue;
      fn = at;
      break;
    }
    return isLate && fn && !isLeftOut(around[0]) && node.start >= fn.body.start ? fn : undefined;
  };
}

/**
 * Functions of the component that later work calls, or gives to `.then(…)`, do part of that work:
 * `done(await load())` becomes `_$work(_$for, done, await load())`.
 */
export const workEdits = (calls: Reference[], code: string): Edit[] => calls.map(({ node, parent }) => {
  // Up to the parenthesis of the call. There can be others around its first argument, and around the name.
  const opening = withoutComments(code.slice(node.end, parent.end)).split('(')[0]!;
  if (parent.callee !== node || opening.includes(')')) return { start: node.start, end: node.end, text: `(...a) => ${WORK}(${FOR}, ${node.name}, ...a)` };
  return { start: node.start, end: node.end + opening.length + 1, text: `${WORK}(${FOR}, ${node.name}${parent.arguments.length ? ', ' : ''}${opening.replace(/[^\n]/g, '')}` };
});

/** `const _$for = _$starter();` at the start of `fn`. An arrow without braces gets them. */
export function starterEdits(fn: any, code: string): Edit[] {
  const { body, params } = fn, text = ` const ${FOR} = ${STARTER}();`;
  if (body.type === 'BlockStatement') return [{ start: body.start + 1, end: body.start + 1, text, from: Infinity }];
  // From the arrow on, because there can be parentheses around the body.
  const at = code.indexOf('=>', params.at(-1)?.end ?? fn.start) + 2;
  return [{ start: at, end: at, text: ` {${text} return (` }, { start: fn.end, end: fn.end, text: '); }', from: at }];
}
