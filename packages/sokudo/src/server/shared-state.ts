// ============================================================================
// FILE: src/server/shared-state.ts
// A file with only a <script> that exports: state for several components.
// ============================================================================
//
// It becomes an ordinary module, which runs once for each page and before the components.
// A component that imports from it must know what each name is, because state is read with a
// call and a function is not. So the compiler looks in the file, and does not need to compile it.
// The module has its names with `_$` in front. Code that is not compiled cannot use them by mistake.

import type { ComponentAST } from '../bundler/types/ast';
import { SourceError } from '../bundler/compiler/errors';
import { typeOf, type Type } from './changes';
import { declaredIn, isFunction, varNames, type Binding, type Bindings } from './scope';
import type { TemplateUse } from './plain-state';

/** What other files get by a name. */
export interface SharedName {
  /** Its name in the file itself. */
  own: string;
  /** A `let`, a `const`, a function, or what is always the same: a number, a text or a class. */
  is: 'state' | 'value' | 'function' | 'constant';
  type: Type;
}
export type SharedNames = Map<string, SharedName>;

/** Another file, as an import sees it. */
export interface SharedFile {
  path: string;
  /** Without its folder, for messages. */
  name: string;
  /** Null for a component, which has only itself to give. */
  names: SharedNames | null;
}

const outside = (name: string) => `_$${name}`;
const setterOf = (name: string) => `_$set_${name}`;

/** What a file shares. Null when it is a component. Throws a `SourceError` for an export that cannot work. */
export function sharedNames(ast: ComponentAST): SharedNames | null {
  const body: any[] = ast.script.type === 'valid' ? (ast.script.ast as any).body : [];
  if (!body.some(({ type }) => /^Export/.test(type)) || ast.template.type !== 'empty') return null;
  const fail = (message: string, node: any): never => { throw new SourceError(message, node.start, 'script'); };

  const imported = new Set<string>(), old = new Set<string>(varNames((ast.script as any).ast).map(({ name }) => name));
  const own = new Map<string, SharedName>(), shared: SharedNames = new Map();
  /** In what starts a variable, other names of the file can hold anything. */
  const names = { isOwn: () => false, isGlobal: ({ name }: any) => !own.has(name) && !imported.has(name) && !old.has(name), isLocal: () => false, typeOf: () => undefined, events: new Set<string>() };
  for (const statement of body) if (statement.type === 'ImportDeclaration') statement.specifiers.forEach((s: any) => imported.add(s.local.name));
  const declarations = body.map((statement) => statement.declaration ?? statement);
  const add = ({ name }: any, is: SharedName['is']) => own.set(name, { own: name, is, type: undefined });
  for (const node of declarations) {
    if (/^(Function|Class)Declaration$/.test(node.type) && node.id) add(node.id, node.type === 'ClassDeclaration' ? 'constant' : 'function');
    if (node.type !== 'VariableDeclaration' || node.kind === 'var') continue;
    for (const { id, init } of node.declarations) for (const name of declaredIn(id)) {
      add(name, node.kind === 'let' ? 'state' : id !== name || !init ? 'value' : isFunction(init) ? 'function' : isConstant(init) ? 'constant' : 'value');
    }
  }
  // Now that every name is known: a file can have its own `Number`. Another file can put anything in a `let`.
  for (const { declarations: all = [], kind } of declarations) if (kind === 'const') {
    for (const { id, init } of all) if (id.type === 'Identifier') own.get(id.name)!.type = typeOf(init, names);
  }

  const share = (name: string, id: any) => {
    if (imported.has(id.name)) fail(`${id.name} comes from another file. Import it from there where it is needed`, id);
    if (old.has(id.name)) fail(`declare ${id.name} with let, and not with var, so that others follow it`, id);
    shared.set(name, own.get(id.name)!);
  };
  for (const statement of body) {
    const { type, declaration, specifiers, source } = statement;
    if (!/^Export/.test(type)) continue;
    if (type === 'ExportDefaultDeclaration') fail('a file that shares state has no default. Write export before each name that other files need: export let user = null', statement);
    if (source) fail('a file that shares state gives only its own names. Import the others from where they are', statement);
    for (const id of declaration ? (declaration.declarations ?? [declaration]).flatMap(({ id }: any) => declaredIn(id)) : []) share(id.name, id);
    for (const { local, exported } of specifiers) {
      if (exported.type !== 'Identifier' || exported.name === 'default') fail('write a name after as: export { user as person }', exported);
      share(exported.name, local);
    }
  }
  return shared;
}

/** It never changes, and nothing can be in it: `20`, `-1`, `'en'`. */
function isConstant(node: any): boolean {
  if (node.type === 'UnaryExpression') return isConstant(node.argument);
  return (node.type === 'Literal' && !node.regex) || (node.type === 'TemplateLiteral' && !node.expressions.length);
}

/** What the template is for a component: other files can read these names, and change the state. */
export const usedOutside = (names: SharedNames): TemplateUse[] => [...names.values()].map(({ own, is }) => ({ name: own, seen: true, write: is === 'state', isShared: true }));

/**
 * An import from a file that shares state: the code for it, and what its names are. Undefined when
 * it only asks for a component.
 */
export function importShared({ specifiers, source }: any, { name: file, names }: SharedFile): { code: string; bindings: [id: any, binding: Binding][] } | undefined {
  const fail = (message: string, node: any): never => { throw new SourceError(message, node.start, 'script'); };
  const parts: string[] = [], bindings: [any, Binding][] = [];
  if (!specifiers.length || (!names && specifiers.every((s: any) => s.type !== 'ImportSpecifier'))) return;
  for (const { type, local, imported } of specifiers) {
    if (names && type !== 'ImportSpecifier') {
      const [first = 'user'] = names.keys();
      fail(`${file} shares state and is not a component. Import the names that you need: import { ${[...names.keys()].slice(0, 3).join(', ') || first} } from '${source.value}'`, local);
    }
    if (type !== 'ImportSpecifier') {
      parts.push(`default as ${local.name}`);
      bindings.push([local, { kind: 'import' }]);
      continue;
    }
    const wanted = imported.name ?? imported.value;
    if (!names) fail(`${file} is a component, so ${wanted} cannot be imported from it. Move it to a .soku file with only a <script>, and export it there`, local);
    const found = names!.get(wanted);
    if (!found) fail(`${file} does not export ${wanted}. It exports ${[...names!.keys()].join(', ') || 'nothing'}`, local);
    const { is, type: holds } = found!;
    parts.push(`${outside(wanted)} as ${local.name}`);
    if (is === 'state') parts.push(`${setterOf(wanted)} as ${setterOf(local.name)}`);
    bindings.push([local, is === 'state' ? { kind: 'signal', setter: setterOf(local.name), plain: true, shared: true }
      : is === 'value' ? { kind: 'memo', plain: true, shared: true, type: holds }
        : is === 'function' ? { kind: 'function', shared: true } : { kind: 'import', type: holds }]);
  }
  return { code: `import { ${parts.join(', ')} } from ${source.raw};`, bindings };
}

/**
 * The module of a file that shares state. `body` declares its names. On the server `start` runs that,
 * without timers and requests, as it does with a component.
 */
export function sharedModule(names: SharedNames, bindings: Bindings, body: string, start?: string): string {
  const given = new Set<string>(), getters: string[] = [], exported: string[] = [];
  for (const [name, { own, is }] of names) {
    given.add(own);
    // A const that does not follow state is the value itself, and other files cannot know that.
    const isValue = is === 'value' && bindings.get(own)?.kind !== 'memo', getter = `_$get_${own}`;
    if (isValue && !getters.some((code) => code.startsWith(`const ${getter} `))) getters.push(`const ${getter} = () => ${own};\n`);
    exported.push(`${isValue ? getter : own} as ${outside(name)}`);
    if (is !== 'state') continue;
    given.add(setterOf(own));
    exported.push(`${setterOf(own)} as ${setterOf(name)}`);
  }
  const all = [...given].join(', ');
  return `${start ? `const { ${all} } = ${start}(() => {\n${body}\nreturn { ${all} };\n});` : body}\n${getters.join('')}export { ${exported.join(', ')} };\n`;
}
