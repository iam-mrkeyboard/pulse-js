// ============================================================================
// FILE: src/server/script-compiler.ts
// A component's script as the code of its setup function. Every statement stays,
// in order. Only imports move out, and reads of signals become calls.
// ============================================================================

import { walk } from 'estree-walker';
import { SourceError } from '../bundler/compiler/errors';
import { changeEdits } from './changes';
import { effectReads, laterWork, starterEdits, workEdits } from './effect-reads';
import { followsInside, type Declaration, type PlainState } from './plain-state';
import { importShared, type SharedFile, type SharedNames } from './shared-state';
import { isRuntime } from './sokudo-plugin';
import { RUNTIME, TAUGHT, applyEdits, compilerName, declaredIn, findCompilerName, isShared, outerReferences, readEdits, runtimeApi, shorten, varNames, whenCalls, type Binding, type Bindings, type Edit, type Reference } from './scope';

export interface CompiledScript {
  /** Import statements, as written. */
  imports: string[];
  /** Imported names that can be used as tags. */
  components: string[];
  /** The component files it imports, by the name it gives them. */
  componentFiles: Map<string, string>;
  /** What each top-level name is. */
  bindings: Bindings;
  /** The setup code. */
  body: string;
  /** Runtime functions it uses without importing them. */
  runtime: Set<string>;
  /** The top-level functions. */
  functions: Map<string, ScriptFunction>;
  /** It calls createSignal, createMemo or createSelector itself. Then it works as before v0.21, and nothing plain in it is state. */
  usesSignals: boolean;
  /** What `findState` needs. */
  references: Reference[];
  declarations: Declaration[];
  warnings: SourceError[];
}

export interface ScriptFunction {
  /** Other names it uses. */
  uses: Set<string>;
  /** Plain variables and objects that it changes, with the place. The page does not follow them. */
  changes: Map<string, number>;
}

const isFunctionNode = (node: any) => node?.type === 'ArrowFunctionExpression' || node?.type === 'FunctionExpression';
/** Known from other frameworks. */
const MISSING = new Set(['onMount', 'createStore', 'createResource', 'createDerived']);
/** const props = { label: { type: String, default: 'x' } } */
const declaresProps = ({ id, init }: any) => id.name === 'props' && init?.type === 'ObjectExpression';

/** Other files, for a script that shares or imports state. */
export interface OtherFiles {
  /** What this file shares. Null for a component. */
  shares: SharedNames | null;
  /** The file that an import is from, when that is a component or shares state. */
  from(statement: any): SharedFile | undefined;
  /** For a page that is rendered now, and for `sokudo dev`: a prop that is called says so when it is not a function. */
  checksCalls?: boolean;
}

/** `plain` says which plain variables are state. Without it, none are. */
export function compileScript(code: string, ast: any, plain?: PlainState, files: OtherFiles = { shares: null, from: () => undefined }): CompiledScript {
  const imports: string[] = [], components: string[] = [], componentFiles = new Map<string, string>(), edits: Edit[] = [];
  const bindings: Bindings = new Map(), warnings: SourceError[] = [];
  const fail = (message: string, node: any): never => { throw new SourceError(message, node.start, 'script'); };
  const declare = (id: any, binding: Binding = { kind: 'value' }) => {
    if (id.name === 'props') fail('props already holds what the parent passed. Use another name', id);
    bindings.set(id.name, binding);
  };

  const taken = code.includes('_$') && findCompilerName(ast);
  if (taken) fail(compilerName(taken.name), taken);

  // Names first: a function can use what is declared below it.
  const declarations: Declaration[] = [];
  for (const statement of ast.body) {
    if (statement.type === 'ImportDeclaration') {
      edits.push({ start: statement.start, end: statement.end, text: '' });
      const file = files.from(statement), shared = file && importShared(statement, file);
      if (shared) {
        imports.push(shared.code);
        for (const [id, binding] of shared.bindings) declare(id, binding);
        continue;
      }
      if (file && !file.names && !statement.specifiers.length) {
        warnings.push(new SourceError(`this does not run the script of ${file.name}, which is a component: that runs where it is used as a tag. To run it once for the page, write export {} in it`, statement.start, 'script'));
      }
      imports.push(code.slice(statement.start, statement.end));
      const fromRuntime = isRuntime(statement.source.value);
      for (const s of statement.specifiers) {
        declare(s.local, fromRuntime && s.imported ? { kind: 'runtime', api: s.imported.name } : { kind: 'import' });
        if (/^[A-Z]/.test(s.local.name)) components.push(s.local.name);
        if (file && s.type === 'ImportDefaultSpecifier') componentFiles.set(s.local.name, file.path);
      }
      continue;
    }
    let node = statement;
    if (/^Export/.test(node.type)) {
      if (files.shares && !node.declaration) {
        edits.push({ start: node.start, end: node.end, text: '' });
        continue;
      }
      if (!node.declaration || node.type !== 'ExportNamedDeclaration') fail('a component\'s script cannot export. Move what other files need to a .soku file with only a <script>', node);
      // The module says at its end what it exports. Nothing can import from a component.
      edits.push({ start: node.start, end: node.declaration.start, text: '' });
      node = node.declaration;
    }
    if (node.type === 'VariableDeclaration') {
      for (const declaration of node.declarations) {
        declarations.push({ declaration, kind: node.kind });
        if (!declaresProps(declaration)) declaredIn(declaration.id).forEach((id) => declare(id, { kind: 'value', from: node.kind }));
      }
    } else if (node.type === 'FunctionDeclaration') declare(node.id, { kind: 'function' });
    else if (node.type === 'ClassDeclaration') declare(node.id);
  }
  // A var in an if or a loop belongs to the whole script.
  for (const id of varNames(ast)) if (!bindings.has(id.name) && id.name !== 'props') declare(id, { kind: 'value', from: 'var' });

  // Then what they are. `runtimeApi` needs to know which names the script declares itself.
  const fromProps: any[] = [];
  for (const { declaration, kind } of declarations) {
    const { id, init } = declaration;
    if (declaresProps(declaration)) {
      fromProps.push(declaration);
      for (const p of init.properties) if (p.type === 'Property' && !p.computed) bindings.set(keyOf(p), { kind: 'prop', prop: keyOf(p), isChecked: files.checksCalls });
      continue;
    }
    if (id.type === 'ObjectPattern' && init?.type === 'Identifier' && init.name === 'props' && kind === 'const') {
      fromProps.push(declaration);
      for (const p of id.properties) {
        const target = p.value?.left ?? p.value;
        for (const name of declaredIn(p.value ?? p)) declare(name, { kind: 'prop', prop: name === target && !p.computed ? keyOf(p) : '', isChecked: files.checksCalls });
      }
      continue;
    }
    if (kind === 'let') for (const { name } of declaredIn(id)) if (plain?.state.has(name)) bindings.set(name, { kind: 'signal', setter: `_$set_${name}`, plain: true });
    if (plain?.follows.has(declaration)) for (const { name } of declaredIn(id)) bindings.set(name, { kind: 'memo', plain: true });
    if (declaredIn(id).some(({ name }) => (bindings.get(name) as { plain?: boolean }).plain)) continue;
    if (id.type === 'Identifier' && isFunctionNode(init)) declare(id, { kind: 'function', from: kind as 'let' });
    const api = init?.type === 'CallExpression' ? runtimeApi(init.callee, bindings) : null;
    if (api === 'createSignal' && id.type === 'ArrayPattern' && id.elements[0]?.type === 'Identifier') {
      const [value, setter] = id.elements;
      const named = setter?.type === 'Identifier';
      if (id.elements.length > 1 && !named) fail('write a signal as const [value, setValue] = createSignal(…)', id);
      // bind:value needs the setter.
      if (!named) edits.push({ start: value.end, end: value.end, text: `, _$set_${value.name}` });
      declare(value, { kind: 'signal', setter: named ? setter.name : `_$set_${value.name}`, named });
    } else if (id.type === 'Identifier' && (api === 'createMemo' || api === 'createSelector')) {
      declare(id, { kind: api === 'createMemo' ? 'memo' : 'selector' });
    }
  }

  const references = outerReferences(ast);
  const missing = references.find((r) => MISSING.has(r.name) && !bindings.has(r.name));
  const props = files.shares && (references.find(({ name }) => name === 'props')?.node ?? fromProps[0]);
  if (props) fail('props is what a parent gives to a component, and this file is not a component. Give what a function needs to that function', props);
  if (missing) fail(`${missing.name} does not exist. Sokudo has ${TAUGHT.join(', ')}, and runs the script once, when the component starts`, missing.node);
  const runtime = new Set(references.map((r) => r.name).filter((name) => RUNTIME.has(name) && !bindings.has(name)));
  /** Uses of a name in the pattern that declares it, as in `{ a, b = a }`. There it is an ordinary variable. */
  const inPattern = new Set<Reference>();
  declarations.forEach(({ declaration }, i) => {
    const { id, init, start, end } = declaration, names = declaredIn(id), add = (at: number, text: string) => edits.push({ start: at, end: at, text });
    const own = () => references.filter((r) => r.node.start >= id.start && r.node.end <= id.end && names.some(({ name }) => name === r.name));
    const now = plain?.follows.get(declaration);
    if (now) {
      if (id.type === 'Identifier') {
        // Up to the end of the declaration: there can be parentheses around `init`.
        add(init.start, now.made ? `_$made(${now.made}, () => (` : '_$const(() => (');
        add(end, `))${now.now ? `, _$now${i} = ${id.name}()` : ''}`);
        return;
      }
      own().forEach((r) => inPattern.add(r));
      add(start, `_$all${i} = ${now.made ? `_$made(${now.made}, ` : '_$const('}() => { const `);
      add(end, `; return { ${names.map(({ name }) => name).join(', ')} }; })${names.map(({ name }) => `, ${name} = _$const(() => _$all${i}().${name})`).join('')}${now.now ? `, _$now${i} = _$all${i}()` : ''}`);
    }
    const state = names.filter(({ name }) => plain?.state.has(name) && bindings.get(name)?.kind === 'signal');
    if (!state.length) return;
    runtime.add('createState as _$state');
    if (id.type === 'Identifier') {
      edits.push({ start, end: id.end, text: `[${id.name}, _$set_${id.name}]${init ? '' : ' = _$state(undefined)'}` });
      if (init) {
        // `let a = (1, 2)` has one value.
        const several = init.type === 'SequenceExpression';
        add(init.start, several ? '_$state((' : '_$state(');
        add(end, several ? '))' : ')');
      }
      return;
    }
    // `[a, b] = pair` with a as state: `[_$new_a, b] = pair, [a, _$set_a] = _$state(_$new_a)`.
    const isState = (name: string) => state.some((s) => s.name === name), shorthand = shorthandIn(id);
    for (const { name, start: at, end: to } of state) edits.push({ start: at, end: to, text: `${shorthand.has(at) ? `${name}: ` : ''}_$new_${name}` });
    for (const r of own()) {
      inPattern.add(r);
      if (isState(r.name)) edits.push({ start: r.node.start, end: r.node.end, text: `${r.shorthand ? `${r.name}: ` : ''}_$new_${r.name}` });
    }
    add(end, state.map(({ name }) => `, [${name}, _$set_${name}] = _$state(_$new_${name})`).join(''));
  });
  const whens = whenCalls(ast, bindings), isIn = (node: any, place: any) => node.start >= place.start && node.end <= place.end;
  for (const { name, node, parent } of references) if (runtimeApi(node, bindings) === 'when') {
    const [watch, run, ...more] = parent.type === 'CallExpression' && parent.callee === node ? parent.arguments : [], example = 'when(query, (text) => { … })';
    if (!run || more.length || /^Spread/.test(watch.type + run.type)) fail(`write ${example}: first what to watch, then what to do when it is different`, node);
    if (isFunctionNode(watch)) fail(`when watches a value, and not a function. Write ${example}, without () => around the first part`, watch);
    if (watch.type === 'Identifier' && (scriptFunctions(ast).some(([own]) => own === watch.name) || (isShared(bindings.get(watch.name)) && bindings.get(watch.name)!.kind === 'function'))) fail(`when watches a value, and ${watch.name} is a function. Write when(${watch.name}(), …)`, watch);
    edits.push({ start: node.start, end: node.end, text: '_$when' }, { start: watch.start, end: watch.start, text: '() => (' }, { start: watch.end, end: watch.end, text: ')', from: watch.start });
    runtime.delete(name);
  }
  const isMadeAgain = (at: number) => [...(plain?.follows.keys() ?? [])].some(({ start, end }) => at >= start && at < end);
  const isInside = plain && followsInside(plain, bindings);
  const functionNames = new Map(scriptFunctions(ast).map(([name, node]) => [node, name]));
  /** What runs only once, in an event or in `when` does not follow anything. */
  const follows = ({ node, around }: Reference) => {
    if (whens.some(({ arguments: [watch] }) => isIn(node, watch))) return true;
    if (whens.some(({ arguments: [, run] }) => isIn(node, run))) return false;
    return around.length ? !plain?.onlyInHandlers.has(functionNames.get(around[0])!) : isMadeAgain(node.start);
  };
  const effects = plain?.followsInside ? references.filter(({ node }) => runtimeApi(node, bindings) === 'always') : [];
  const plainReads = readEdits(references.filter((r) => !inPattern.has(r)), bindings, 'script', code, 0, (r) => (follows(r) ? isInside?.(r) ?? null : null));
  // An effect elsewhere can call the functions of a file that shares state.
  const { reads, getters } = effects.length || (files.shares && plain?.followsInside) ? effectReads(ast, code, references, plainReads, plain!.changes) : { reads: plainReads, getters: '' };
  edits.push(...reads);
  const isFixed = ({ name, node, parent }: Reference) => name !== 'props' && (bindings.get(name)?.kind ?? 'value') === 'value' && !(bindings.has(name) && parent.type === 'CallExpression' && parent.callee === node);
  warnings.push(...whens.filter(({ arguments: [watch] }) => !reads.some((read) => isIn(read, watch)) && references.every((r) => !isIn(r.node, watch) || isFixed(r))).map(({ arguments: [watch] }) => (
    new SourceError(`this when never runs: ${shorten(code.slice(watch.start, watch.end))} is not state, and is not made from state`, watch.start, 'script'))));
  if (plain) {
    // What a const does while it is made is part of what it gives.
    const changes = plain.changes.filter((change) => change.around.length || change.kind === 'start' || !isMadeAgain(change.node.start) || plain.goesOn.has(change));
    const later = laterWork(ast, (fn) => plain.onlyInHandlers.has(functionNames.get(fn)!));
    const calls = plain.isChanging ? references.filter((r) => bindings.get(r.name)?.kind === 'function' && !r.write && r.parent.type === 'CallExpression' && later(r)) : [];
    edits.push(...[...new Set([...changes, ...calls].map(later))].flatMap((fn) => (fn ? starterEdits(fn, code) : [])));
    edits.push(...changeEdits(changes, (node) => applyEdits(code, reads, node.start, node.end), (change) => !!later(change)), ...workEdits(calls, code));
  }
  for (const { name, node, shorthand } of effects) {
    edits.push({ start: node.start, end: node.end, text: shorthand ? `${name}: _$written` : '_$written' });
    runtime.delete(name);
  }
  const usesSignals = references.some(({ node }) => /^create(Signal|Memo|Selector)$/.test(runtimeApi(node, bindings) ?? ''));
  for (const declaration of fromProps) {
    /** Code inside the declaration. The names in `inside` are ordinary variables there. */
    const source = (node: any, inside: string[] = []) => applyEdits(code, edits.filter((e) => !inside.includes(code.slice(e.start, e.end))), node.start, node.end);
    edits.push({ start: declaration.start, end: declaration.end, text: liveProps(declaration, source, usesSignals ? '_$memo' : '_$const') || '_$none = 0' });
  }
  noTopLevelAwait(ast);
  return { imports, components, componentFiles, bindings, body: applyEdits(code, edits) + getters, runtime, functions: topLevelFunctions(ast, references, bindings, usesSignals), references, declarations, usesSignals, warnings };
}

/**
 * Destructured props as functions, so they stay live: `{ label, size = 1 } = props` becomes
 * `label = () => props["label"], size = _$prop(props, "size", () => (1))`.
 */
function liveProps({ id, init }: any, source: (node: any, inside?: string[]) => string, memo: string): string {
  const live = (name: string, key: string, fallback?: any) => {
    if (!fallback) return `${name} = () => props[${JSON.stringify(key)}]`;
    const get = `() => (${source(fallback)})`;
    // A new array or object each time would look like a change.
    return `${name} = _$prop(props, ${JSON.stringify(key)}, ${fallback.type === 'Literal' ? get : `${memo}(${get})`})`;
  };
  if (id.type === 'Identifier') {
    return init.properties.filter((p: any) => p.type === 'Property' && !p.computed).map((p: any) => {
      const options = p.value.type === 'ObjectExpression' ? p.value.properties : [];
      return live(keyOf(p), keyOf(p), options.find((o: any) => o.type === 'Property' && keyOf(o) === 'default')?.value);
    }).join(', ');
  }
  const taken: string[] = [];
  return id.properties.map((p: any) => {
    if (p.type === 'RestElement') {
      const { name } = p.argument;
      const others = [...taken, '_hydrationNode', '$slots'].map((key, i) => `${JSON.stringify(key)}: _$${i}, `).join('');
      return `${name} = () => { const { ${others}...${name} } = props; return ${name}; }`;
    }
    const fallback = p.value.type === 'AssignmentPattern' ? p.value.right : undefined, target = fallback ? p.value.left : p.value;
    if (!p.computed) taken.push(keyOf(p));
    if (!p.computed && target.type === 'Identifier') return live(target.name, keyOf(p), fallback);
    // A pattern inside, as in { user: { name } }.
    const names = declaredIn(p.value).map((inside) => inside.name);
    return names.map((name) => `${name} = () => { const { ${source(p, names)} } = props; return ${name}; }`).join(', ');
  }).filter(Boolean).join(', ');
}

/** Where names stand for a property and a variable at once: `{ a, b: { c = 1 } }` has a and c. */
function shorthandIn(pattern: any): Set<number> {
  const found = new Set<number>();
  walk(pattern, { enter(node: any) {
    if (node.type === 'Property' && node.shorthand) found.add(node.start);
  } });
  return found;
}

const keyOf = (property: any) => String(property.key.name ?? property.key.value);

function topLevelFunctions(ast: any, references: Reference[], bindings: Bindings, usesSignals: boolean): Map<string, ScriptFunction> {
  const functions = new Map<string, ScriptFunction>();
  const add = (name: string, { start, end }: any) => {
    const inside = references.filter(({ node }) => node.start >= start && node.end <= end);
    // Without signals, the page follows what is in an object.
    const changes = inside.filter((r) => (usesSignals ? r.changesLater : r.write && r.around.length) && bindings.get(r.name)?.kind === 'value').reverse();
    functions.set(name, { uses: new Set(inside.map((r) => r.name)), changes: new Map(changes.map((r) => [r.name, r.node.start])) });
  };
  for (const [name, node] of scriptFunctions(ast)) add(name, node);
  return functions;
}

/** The script's functions with a name. */
export function scriptFunctions(ast: any): [name: string, node: any][] {
  return ast.body.flatMap((statement: any) => {
    const node = statement.declaration ?? statement;
    if (node.type === 'FunctionDeclaration') return [[node.id.name, node]];
    return (node.declarations ?? []).filter(({ id, init }: any) => isFunctionNode(init) && id.type === 'Identifier').map(({ id, init }: any) => [id.name, init]);
  });
}

/** The setup function is not async: the page needs its nodes at once. */
function noTopLevelAwait(ast: any) {
  walk(ast, {
    enter(node: any) {
      if (/Function/.test(node.type)) this.skip();
      else if (node.type === 'AwaitExpression' || (node.type === 'ForOfStatement' && node.await)) {
        throw new SourceError('await works only in an async function here. For data that comes later, use promise.then(setItems)', node.start, 'script');
      }
    },
  });
}
