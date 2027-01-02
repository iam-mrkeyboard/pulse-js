// ============================================================================
// FILE: src/check/component.ts
// A component as TypeScript. Only the type checker and the editor read it.
// ============================================================================
//
// It is the script as it was written, and then the template as code. An `if` on an element is an `if`,
// and a List is a loop, so TypeScript knows in the template what it knows in a script:
//
//   <p if={user}>{user.name}</p>        if (user) { (user.name); }
//
// What the author wrote is copied, and each copy knows its place in the file. The rest is ours, and an
// error in it is not shown. Only the file itself is read: an editor asks again when that changes.

import * as acorn from 'acorn';
import { walk } from 'estree-walker';
import { SourceError } from '../bundler/compiler/errors';
import { HTMLParser, isExpression, type ParsedNode } from '../bundler/compiler/html-parser';
import { splitSections, type Sections } from '../bundler/compiler/sections';
import { parseTypeScript, withoutTypes } from '../bundler/compiler/typescript';
import { isComponentFile } from '../bundler/component-files';
import { GLOBALS, ONLY_IN_SCRIPT, RUNTIME, TAKES_SIGNAL, declaredIn, isFunction, outerReferences, parseExpression, type Edit, type Reference } from '../server/scope';
import { isRuntime } from '../server/sokudo-plugin';
import { decodeEntities, expressionIn, rowNames, type Source } from '../server/template-transformer';
import { HELPERS, RUNTIME_TYPES } from './helpers';

/** Start and length in the code, and then in the file. 0 is a copy, and 1 is other text that stands for that place. */
export type Segment = [start: number, length: number, from: number, fromLength: number, kind: 0 | 1];

export interface CheckedFile {
  code: string;
  segments: Segment[];
  /** Why the file cannot be read, and where. */
  problem?: { message: string; at: number };
}

/** Code put together from copies and text of our own. */
class Code {
  text = '';
  readonly segments: Segment[] = [];

  constructor(private readonly source: string) {}

  add(text: string) {
    this.text += text;
  }

  copy(text: string, from: number) {
    if (!text) return;
    if (this.source.startsWith(text, from)) this.segments.push([this.text.length, text.length, from, text.length, 0]);
    this.text += text;
  }

  /** `text` in place of the `length` characters at `from`. */
  standFor(text: string, from: number, length: number) {
    this.segments.push([this.text.length, text.length, from, length, 1]);
    this.text += text;
  }

  append(other: Code) {
    for (const [start, ...rest] of other.segments) this.segments.push([this.text.length + start, ...rest]);
    this.text += other.text;
  }
}

/** What is true where something is on the page, and the names in it. */
interface Known { code: string; names: string[] }
/** `rows` are the variables of the Lists around it: the item and the index of each. */
interface Scope { known: Known[]; rows: string[] }

/** After its text, `stands` is for the character at `at`: an error in it is one there. */
type Change = Edit & { stands?: { text: string; at: number } };
interface Expression extends Source {
  ast: any;
  /** What it reads from outside, without the variables of Lists. */
  references: Reference[];
  edits: Change[];
}

const ANY = '(props: any) => Element';
const component = (type: string) => `\ndeclare const _$component: ${type};\nexport default _$component;\n`;
/** Code that asks again what is true here. In a function, TypeScript does not remember it. */
const asked = (known: Known[]) => known.map(({ code }) => `if (!(${code}\n)) throw 0; `).join('');
const bare = (node: any): any => (node.type === 'ParenthesizedExpression' ? bare(node.expression) : node);
const unique = <T>(list: T[]) => [...new Set(list)];

export function checkedFile(source: string): CheckedFile {
  const sections = splitSections(source), out = new Code(source);
  if (!sections.isTypeScript) return { code: withoutChecks(sections), segments: [] };
  try {
    if (sections.problem) throw sections.problem;
    writeComponent(sections, source, out);
    return { code: out.text, segments: out.segments };
  } catch (error: any) {
    // TypeScript stops asking after five answers without a result, so a mistake of our own is a problem of this file too.
    const isKnown = error instanceof SourceError, message = isKnown ? error.message.replace(/^Sokudo Error: /, '') : `sokudo check cannot read this file: ${error?.message}`;
    return { code: component(ANY), segments: [], problem: { message, at: isKnown ? sections.offsetIn(error.section, error.at ?? 0) : 0 } };
  }
}

/** `123`, `'save'` or `{ a: 1 }`: code that does nothing when an event runs it. `count++` and `save()` are values too, and do something. */
function isOnlyValue(ast: any): boolean {
  if (!/^(Literal|TemplateLiteral|ObjectExpression|ArrayExpression|UnaryExpression|BinaryExpression)$/.test(ast.type)) return false;
  let acts = false;
  walk(ast, { enter(node: any) {
    if (isFunction(node)) this.skip();
    else if (/^(Call|New|Assignment|Update|Await|Import|TaggedTemplate)Expression$/.test(node.type) || node.operator === 'delete') acts = true;
  } });
  return !acts;
}

/** A file without `lang="ts"`: what others import from it can be anything. */
function withoutChecks({ script, template }: Sections): string {
  let names: string[] = [];
  try {
    const { body } = acorn.parse(script, { ecmaVersion: 'latest', sourceType: 'module' }) as any;
    names = body.flatMap(({ type, declaration: node, specifiers }: any) => (type !== 'ExportNamedDeclaration' ? []
      : node ? (node.declarations ?? [node]).flatMap(({ id }: any) => declaredIn(id).map(({ name }) => name)) : specifiers.map(({ exported }: any) => exported.name)));
  } catch { /* The build says what is wrong with it. */ }
  return names.length && !template.trim() ? `${names.map((name) => `export let ${name}: any;`).join('\n')}\n` : component(ANY);
}

function writeComponent(sections: Sections, source: string, out: Code) {
  const { written } = sections, { body } = parseTypeScript(written);
  const script = readScript(body, written), { imports, declared } = script;
  const template = new TemplateCode(new Code(source), sections, script);
  template.writeAll();

  const isOurs = (name: string) => !declared.has(name) && !imports.has(name);
  out.add(HELPERS);
  for (const [name, type] of Object.entries(RUNTIME_TYPES)) if (isOurs(name)) out.add(`declare function ${name}${type};\n`);

  const references = outerReferences({ type: 'Program', body });
  const isShared = !sections.template.trim() && body.some(({ type }: any) => /^Export/.test(type));
  // Without a type, `props` can be anything. A component that does not read it takes none.
  const given = script.props ?? { type: template.names.size || /\bprops\b/.test(source) ? 'any' : '{}' }, whole = ' & { children?: any }';
  if (!isShared) out.add(`declare const props: ${given.inside ?? given.type}${whole};\n`);

  const { edits, typed } = scriptEdits(body, new Set([...template.written, ...references.filter(({ write }) => write).map(({ name }) => name)]));
  // A script can read a signal without a call too.
  for (const { name, node, parent, write, shorthand } of references) {
    if (!script.signals.includes(name) || write || (parent?.type === 'CallExpression' && (parent.callee === node || (parent.arguments[0] === node && TAKES_SIGNAL.has(parent.callee.name))))) continue;
    edits.push({ start: node.end, end: node.end, text: shorthand ? `: ${name}()` : '()' });
  }
  let at = 0;
  for (const edit of [...edits.sort((a, b) => a.start - b.start), { start: written.length, end: written.length, text: '' }]) {
    // The script can be in two parts of the file, and then it has no one place.
    for (const line of written.slice(at, edit.start).split(/(?<=\n)/)) out.copy(line, sections.offsetIn('script', at)), at += line.length;
    out.add(edit.text);
    at = edit.end;
  }
  // A `let` that something changes later has its whole type in functions, and the template is one.
  out.add(`\n;() => { ${typed.map((name) => `${name} = _$any; `).join('')}};\n`);
  if (isShared) return;

  for (const [i, name] of script.signals.entries()) out.add(`const _$${i} = ${name};\n`);
  out.add(';() => {\n');
  // In a component that declares nothing, {title} is {props.title}. What `Props` does not have is an unknown name.
  const names = template.namesAreProps && script.props?.names;
  if (names) out.add(`const { ${names.join(', ')} } = props;\n`);
  else for (const [name, place] of template.names) {
    out.add('const { ');
    if (place === undefined) out.add(name);
    else out.copy(name, place);
    out.add(' } = props;\n');
  }
  for (const [i, name] of script.signals.entries()) out.add(`let ${name} = _$${i}();\n`);
  out.append(template.code);
  out.add(`};${component(`${given.generic ?? ''}(props: ${given.type}${whole}) => Element`)}`);
}

interface Script {
  /** Names of its imports, and what they are in the other file. */
  imports: Map<string, { name: string; from: string }>;
  /** Every other name at the top of it, apart from types. */
  declared: Set<string>;
  /** Made by createSignal or createMemo. The template reads these without a call. */
  signals: string[];
  /** The type of `props`, with the names in it when they are all written here. `Props<T>` is `inside` the component `Props<any>`. */
  props?: { type: string; names?: string[]; generic?: string; inside?: string };
}

function readScript(body: any[], written: string): Script {
  const script: Script = { imports: new Map(), declared: new Set(), signals: [] };
  let given: any;
  for (const statement of body) {
    const node = statement.declaration ?? statement;
    if (node.type === 'ImportDeclaration') {
      for (const { local, imported } of node.specifiers) {
        script.imports.set(local.name, { name: imported?.name ?? 'default', from: node.source.value });
        if (local.name === 'Props') script.props = { type: 'Props' };
      }
    } else if (node.type === 'VariableDeclaration') {
      for (const { id, init } of node.declarations) {
        const names = declaredIn(id).map(({ name }) => name);
        names.forEach((name) => script.declared.add(name));
        if (init?.type === 'CallExpression' && /^(createSignal|createMemo)$/.test(init.callee.name) && names.length) script.signals.push(names[0]!);
        if (init?.name === 'props') given ??= id.typeAnnotation?.typeAnnotation;
      }
    } else if (/^TS(Interface|TypeAlias)Declaration$/.test(node.type)) {
      if (node.id.name !== 'Props') continue;
      const members: any[] | undefined = node.extends?.length ? undefined : node.body?.body ?? node.typeAnnotation.members;
      const generic = node.typeParameters, take = (name: (param: any) => string) => `Props<${generic.params.map(name).join(', ')}>`;
      const types = generic ? { type: take(({ name }) => name.name ?? name), inside: take(() => 'any'), generic: written.slice(generic.start, generic.end) } : { type: 'Props' };
      script.props = { ...types, names: members?.flatMap(({ key }) => (key?.type === 'Identifier' ? [key.name] : [])) };
    } else if (/^(Function|Class)Declaration$/.test(node.type) && node.id) script.declared.add(node.id.name);
  }
  // Without `Props`, as in `const { label }: { label: string } = props`.
  if (given) script.props ??= { type: `(${written.slice(given.start, given.end)})` };
  return script;
}

/**
 * What a script needs so that TypeScript reads it as Sokudo runs it. `assigned` are names that something
 * assigns to. `typed` are variables with a type of their own: `let user: User | null = null`.
 */
function scriptEdits(body: any[], assigned: Set<string>): { edits: Edit[]; typed: string[] } {
  const edits: Edit[] = [], typed: string[] = [];
  const insert = (at: number, text: string) => edits.push({ start: at, end: at, text });
  body.forEach((statement, i) => {
    const node = statement.declaration ?? statement;
    if (node.type === 'ImportDeclaration') {
      // State that another file shares can be changed from here. TypeScript lets nobody assign to an import.
      const changed = !isComponentFile(node.source.value) ? [] : node.specifiers.filter((s: any) => s.type === 'ImportSpecifier' && assigned.has(s.local.name));
      for (const { imported, local } of changed) edits.push({ start: imported.end, end: local.end, text: ` as _$${local.name}` });
      if (changed.length) insert(node.end, `;let ${changed.map(({ local: { name } }: any) => `${name}!: typeof _$${name}`).join(', ')};`);
      typed.push(...changed.map(({ local }: any) => local.name));
      return;
    }
    // A const follows the `let` in it, and `when` looks at it again. So there it can be all that its type says.
    const call = node.type === 'ExpressionStatement' && node.expression.callee?.name === 'when' ? [node.expression.arguments[0]] : [];
    const again = node.type === 'VariableDeclaration' && node.kind === 'const' ? node.declarations.map(({ init }: any) => init) : call;
    const names = again.filter((value: any) => value && !isFunction(value)).flatMap((value: any) => outerReferences(value)).filter(({ name }: Reference) => typed.includes(name));
    // After the statement before it, so that a comment stays with what it is about. An `if`, because a variable without a value still has none.
    if (names.length) insert(body[i - 1].end, `;if (_$any) { ${unique(names.map(({ name }: Reference) => `${name} = _$any;`)).join(' ')} }`);
    if (node.type === 'VariableDeclaration' && node.kind !== 'const') for (const { id } of node.declarations) if (id.typeAnnotation) typed.push(...declaredIn(id).map(({ name }) => name));
  });
  return { edits, typed };
}

/** The template as statements. */
class TemplateCode {
  /** Names that something in the template assigns to. */
  readonly written = new Set<string>();
  /** Names that are props, and where the first use is. */
  readonly names = new Map<string, number | undefined>();
  readonly namesAreProps: boolean;

  constructor(readonly code: Code, private readonly sections: Sections, private readonly script: Script) {
    this.namesAreProps = !script.declared.size;
  }

  writeAll() {
    const root = new HTMLParser().parse(this.sections.template);
    root.children!.forEach((node) => this.node(node, { known: [], rows: [] }));
  }

  private place(at: number) {
    return this.sections.offsetIn('template', at);
  }

  private isOurs(name: string) {
    return !this.script.declared.has(name) && !this.script.imports.has(name);
  }

  /** An expression, and how to change it. */
  private read(source: Source, { known, rows }: Scope, isHandler = false): Expression {
    const isBody = isHandler && /^\s*return\b/.test(source.code), { at, near } = source;
    const code = source.code.replace(/[;\s]+$/, '');
    let plain = code;
    if (at !== undefined) try {
      plain = withoutTypes(code, { isExpression: true }).code;
    } catch (error: any) {
      throw new SourceError(`cannot compile template expression {${code}}: ${String(error.message).replace(/ \(\d+:\d+\)$/, '')}`, at + (error.pos ?? 0));
    }
    let ast: any;
    try {
      ast = isBody ? (acorn.parse(plain, { ecmaVersion: 'latest', allowReturnOutsideFunction: true }) as any) : parseExpression(plain, at ?? 0, code);
    } catch (error: any) {
      throw at === undefined ? new SourceError(error.message, near) : error;
    }
    const references = outerReferences(ast).filter(({ name }) => !rows.includes(name));
    const edits: Change[] = [];
    for (const { name, node, parent, write } of references) {
      if (write) this.written.add(name);
      // `count()` and `count` are the same here.
      if (this.script.signals.includes(name) && parent?.type === 'CallExpression' && parent.callee === node) edits.push({ start: node.end, end: parent.end, text: '' });
      const isGiven = isHandler && /^(e|event|row)$/.test(name);
      if (this.namesAreProps && !write && name !== 'props' && !isGiven && this.isOurs(name) && !GLOBALS.has(name) && (!RUNTIME.has(name) || ONLY_IN_SCRIPT.has(name)) && !(parent?.type === 'UnaryExpression' && parent.operator === 'typeof') && !this.names.has(name)) this.names.set(name, at === undefined ? undefined : this.place(at + node.start));
    }
    if (known.length) edits.push(...this.functions(ast, plain, known));
    return { code, at, near, ast, references, edits: edits.sort((a, b) => a.start - b.start) };
  }

  /** In `<button if={user} onClick={() => user.leave()}>`, `user` is there when the function runs. */
  private functions(ast: any, plain: string, known: Known[]): Change[] {
    const edits: Change[] = [], own: string[][] = [];
    walk(ast, {
      enter(node: any) {
        if (!isFunction(node)) return;
        own.push(node.params.flatMap(declaredIn).map(({ name }: any) => name));
        const ask = asked(known.filter(({ names }) => !own.flat().some((name) => names.includes(name)))), { body } = node;
        if (body.type === 'BlockStatement') edits.push({ start: body.start + 1, end: body.start + 1, text: ` ${ask}` });
        else {
          const at = plain.indexOf('=>', node.params.at(-1)?.end ?? node.start) + 2;
          edits.push({ start: at, end: at, text: ` { ${ask}`, stands: { text: 'return (', at: body.start } }, { start: node.end, end: node.end, text: '\n); }' });
        }
      },
      leave(node: any) {
        if (isFunction(node)) own.pop();
      },
    });
    return edits;
  }

  private write({ code, at, near, edits }: Expression) {
    let from = 0;
    for (const edit of [...edits, { start: code.length, end: code.length, text: '' }]) {
      const text = code.slice(from, edit.start);
      if (at !== undefined) this.code.copy(text, this.place(at + from));
      // Of a value in quotes, only the element is known.
      else if (text) this.code.standFor(text, this.place(near ?? 0), 1);
      this.code.add(edit.text);
      if (edit.stands) this.code.standFor(edit.stands.text, this.place(at === undefined ? near ?? 0 : at + edit.stands.at), 1);
      from = edit.end;
    }
  }

  /** An expression as a statement. */
  private value(source: Source | undefined, scope: Scope, before = '(', after = '\n);\n') {
    if (!source) return;
    const expression = this.read(source, scope);
    this.code.add(before);
    this.write(expression);
    this.code.add(after);
    return expression;
  }

  private node(node: ParsedNode, scope: Scope): void {
    if (node.type === 'expression') this.value({ code: node.content!, at: node.at }, scope);
    if (node.type !== 'element') return;
    const tag = node.tag!, imported = this.script.imports.get(tag);
    // As in the compiler: they are Sokudo's, unless the script has a component with that name.
    const name = imported ? isRuntime(imported.from) && imported.name : tag;
    if (name && imported) {
      // So that it is not an import that nothing uses.
      this.code.add('(');
      this.code.copy(tag, this.place(node.at! + 1));
      this.code.add(');\n');
    }
    if (node.builtIn === 'Show' || name === 'Show') return this.show(node, scope);
    if (name === 'List') return this.list(node, scope);
    if (/^[A-Z]/.test(tag)) this.component(node, scope);
    else this.attributes(node, scope);
    node.children!.forEach((child) => this.node(child, scope));
  }

  private show(node: ParsedNode, scope: Scope) {
    const fallback = node.attributes!.get('fallback'), inside = (nodes: ParsedNode[] = [], known: Known[] = []) => nodes.forEach((child) => this.node(child, { ...scope, known: [...scope.known, ...known] }));
    if (isExpression(fallback)) this.value(expressionIn(fallback, node), scope);
    const condition = this.value(expressionIn(node.attributes!.get('when'), node), scope, 'if (', '\n) {\n');
    if (!condition) return inside(node.children);
    const code = withEdits(condition), names = condition.references.map(({ name }) => name);
    inside(node.children, [{ code, names }]);
    this.code.add('} else {\n');
    inside(node.otherwise, [{ code: `!(${code}\n)`, names }]);
    this.code.add('}\n');
  }

  private list(node: ParsedNode, scope: Scope) {
    const attributes = node.attributes!, [item, index] = rowNames(node);
    const name = (attribute: string, text: string) => {
      const value = attributes.get(attribute);
      if (value) this.code.copy(text, this.place(typeof value === 'string' ? this.textAt(node, attribute) : value.at!));
      else this.code.add(text);
    };
    this.code.add('for (const [');
    name('as', item);
    if (index !== item) {
      this.code.add(', ');
      name('index', index);
    }
    this.code.add('] of _$each(');
    this.value(expressionIn(attributes.get('each'), node) ?? { code: '[]' }, scope, '', '\n)) {\n');
    // Another variable with the same name is hidden here, so nothing is known about it.
    const inside = { rows: [...scope.rows, item, index], known: scope.known.filter(({ names }) => !names.includes(item) && !names.includes(index)) };
    const key = attributes.get('key');
    if (typeof key === 'string' && /^[\w$]+$/.test(key.trim())) {
      // key="id" is short for key={item.id}.
      this.code.add(`(${item}.`);
      this.code.copy(key.trim(), this.place(this.textAt(node, 'key')));
      this.code.add(');\n');
    } else this.value(expressionIn(key, node), inside);
    node.children!.forEach((child) => this.node(child, inside));
    this.code.add('}\n');
  }

  private component(node: ParsedNode, scope: Scope) {
    const tag = node.tag!, at = this.place(node.at! + 1);
    this.code.copy(tag, at);
    this.code.add('(');
    // A prop that is missing is reported at the tag.
    this.code.standFor('{', at, tag.length);
    for (const [name, value] of node.attributes!) {
      const from = this.place(node.places!.get(name)![0]);
      this.code.add(' ');
      if (/^[A-Za-z_$][\w$]*$/.test(name)) this.code.copy(name, from);
      else this.code.standFor(JSON.stringify(name), from, name.length);
      this.code.add(': ');
      if (node.bare!.has(name) && name !== 'class') this.code.add('true');
      else if (isExpression(value)) this.value(expressionIn(value, node), scope, '(', '\n)');
      else this.code.add(JSON.stringify(decodeEntities(value as string)));
      this.code.add(',');
    }
    this.code.add(`${node.children!.length ? ' children: _$any' : ''} });\n`);
  }

  private attributes(node: ParsedNode, scope: Scope) {
    for (const [name, value] of node.attributes!) {
      if (name.startsWith('bind:')) this.field(node, name, value, scope);
      else if (/^on/i.test(name)) this.handler(node, name, expressionIn(value, node)!, scope);
      else if (isExpression(value)) this.value(expressionIn(value, node), scope);
    }
  }

  /** `bind:value={text}` writes what the field holds to `text`. */
  private field(node: ParsedNode, name: string, value: string | Source, scope: Scope) {
    const source = typeof value === 'string' ? { code: value.trim(), at: this.textAt(node, name) } : value, type = node.attributes!.get('type');
    const expression = this.read(source, scope);
    expression.references.forEach((reference) => this.written.add(reference.name));
    // What a <select> gives are the values of its options, and a type in braces can be any.
    const holds = node.tag === 'select' || isExpression(type) ? 'any' : name === 'bind:checked' ? 'boolean' : /^(number|range)$/.test(String(type)) ? 'number' : 'string';
    // The page shows it too. Without that, it could be reported as never read.
    this.code.add(`(${withEdits(expression)}); `);
    this.write(expression);
    this.code.add(` = _$field.${holds};\n`);
  }

  private handler(node: ParsedNode, name: string, source: Source, scope: Scope) {
    const expression = this.read(source, scope, true), { ast, code, references } = expression, direct = bare(ast);
    const event = `${JSON.stringify(name.slice(2).toLowerCase())}, ${JSON.stringify(node.tag)}, `;
    const given = ['e', 'event', ...(scope.rows.length ? ['row'] : [])].filter((own) => this.isOurs(own) && references.some((reference) => reference.name === own));
    if (!given.length && !/\bthis\b/.test(code) && (isFunction(direct) || /^(Identifier|MemberExpression)$/.test(direct.type) || isOnlyValue(direct))) {
      this.code.add(`_$on(${event}`);
      this.write(expression);
      this.code.add('\n);\n');
      return;
    }
    // It runs when the event does, and what it gives is called when that is a function.
    const names = given.map((own) => `const ${own} = ${own === 'row' ? scope.rows.at(-2) : '_$e'}; `).join('');
    this.code.add(`_$run(${event}function (_$e) { ${names}${asked(scope.known)}${ast.type === 'Program' ? '' : 'return ('}`);
    this.write(expression);
    this.code.add(ast.type === 'Program' ? '\n});\n' : '\n); });\n');
  }

  /** Where the text of an attribute is, as in `as="item"`. */
  private textAt(node: ParsedNode, name: string): number {
    const text = node.attributes!.get(name) as string;
    return node.places!.get(name)![1] + text.length - text.trimStart().length;
  }
}

/** The text of an expression with its edits. */
function withEdits({ code, edits }: Expression): string {
  let out = '', at = 0;
  for (const { start, end, text, stands } of edits) {
    out += code.slice(at, start) + text + (stands?.text ?? '');
    at = end;
  }
  return out + code.slice(at);
}
