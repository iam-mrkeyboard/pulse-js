// ============================================================================
// FILE: src/bundler/compiler/typescript.ts
// Takes the types out of `<script lang="ts">` and of the expressions in its template.
// ============================================================================
//
// Types become spaces. So each character stays where it was, errors need no source map, and the rest of
// the compiler sees plain JavaScript. What makes code of its own, such as `enum`, is not accepted.
//
// A space is not always enough. A line without a semicolon can join the next one when its type is gone:
//
//   const list = all as Item[]
//   (first ?? list).push(item)
//
// Each such case has a comment below. `;` and `)` then take the place of a character of the type.

import * as acorn from 'acorn';
import { tsPlugin } from '@sveltejs/acorn-typescript';
import { walk } from 'estree-walker';

const { arrow, colon } = acorn.tokTypes;
const OPTIONS = { ecmaVersion: 'latest', sourceType: 'module' } as const;

/** `a ? (`, with what can stand in between. */
const AFTER_QUESTION = /\?(?:[\s(]|\/\*[^]*?\*\/|\/\/.*\n)*$/;

class TypeScriptParser extends (acorn.Parser.extend(tsPlugin() as any) as any) {
  /** `a ? (b) : c => d` is not the function `(b): c => d`. As in TypeScript, it only is when another `:` follows. */
  shouldParseArrow(inParens: any[]): boolean {
    const [{ start } = { start: 0 }] = inParens;
    if (this.type !== colon || !AFTER_QUESTION.test(this.input.slice(Math.max(0, start - 200), start))) return super.shouldParseArrow(inParens);
    let isFunction = false;
    this.tryParse((stop: () => void) => {
      if (super.shouldParseArrow(inParens) && this.eat(arrow)) {
        this.parseParenArrowList(this.start, this.startLoc, [], false);
        isFunction = this.type === colon;
      }
      stop();
    });
    return isFunction && super.shouldParseArrow(inParens);
  }
  /** `method<const T>(…)` in an interface. */
  tsTryParseTypeParameters(modifiers = this.tsParseConstModifier): any {
    return super.tsTryParseTypeParameters(modifiers);
  }
}

/** The syntax tree of a script, with its types. */
export const parseTypeScript = (code: string): any => (TypeScriptParser as any).parse(code, OPTIONS);

/** TypeScript that is more than types. `pos` is where, as in the errors of acorn. */
export class NotOnlyTypes extends SyntaxError {
  constructor(message: string, readonly pos: number) {
    super(message);
  }
}

/** What to write instead. */
const MAKES_CODE: Record<string, string> = {
  TSEnumDeclaration: "an enum is more than a type. Write a const object, or a type such as 'open' | 'closed'",
  TSModuleDeclaration: 'a namespace is more than a type. Put what is in it in a file of its own',
  TSParameterProperty: 'public, private, protected and readonly are for fields. Write the field in the class, and set it in the constructor',
  TSExportAssignment: 'export = is for CommonJS. Write export default',
  TSImportEqualsDeclaration: 'import = is for CommonJS. Write import … from',
  TSTypeAssertion: 'write `value as Type` and not `<Type>value`',
  Decorator: 'decorators are not supported',
};
/** Statements and members of a class that are only there for the types. */
const ONLY_TYPES = /^TS(InterfaceDeclaration|TypeAliasDeclaration|DeclareFunction|DeclareMethod|IndexSignature|NamespaceExportDeclaration|Abstract\w+)$/;
const TYPES = /^TSType(Annotation|ParameterDeclaration|ParameterInstantiation)$/;
/** `value as Type`, `value satisfies Type`, `make<Type>`. */
const WITH_TYPE = /^TS(As|Satisfies|Instantiation)Expression$/;
/** They can end without a semicolon. */
const STATEMENT = /^(VariableDeclaration|ExpressionStatement|ReturnStatement|ThrowStatement|ExportDefaultDeclaration|PropertyDefinition)$/;
const MODIFIERS = /^(public|private|protected|override|readonly|abstract)$/;

export interface PlainCode {
  code: string;
  /** Names that are used as values. */
  values: Set<string>;
}

/**
 * An import that is only used as a type goes, because at run time there may be nothing with that name.
 * `isUsed` says whether the template uses it.
 */
export function withoutTypes(code: string, { isExpression = false, isUsed = (_name: string): boolean => false } = {}): PlainCode {
  // `onClick={return save()}` is the body of a function.
  const ast = !isExpression ? parseTypeScript(code) : /^\s*return\b/.test(code) ? (TypeScriptParser as any).parse(code, { ...OPTIONS, allowReturnOutsideFunction: true })
    : (TypeScriptParser as any).parseExpressionAt(code, 0, OPTIONS);
  const out = code.split(''), values = new Set<string>(), typeNames = new Set<string>(), imports: any[] = [], exported: any[] = [];

  const clear = (start: number, end: number) => { for (let i = start; i < end; i++) if (out[i] !== '\n' && out[i] !== '\r') out[i] = ' '; };
  /** A statement leaves a semicolon, so that the lines around it do not join. */
  const clearStatement = ({ start, end }: any) => { clear(start, end); out[start] = ';'; };
  /** The next character that is not a space or in a comment. */
  const skip = (at: number): number => {
    for (;;) {
      const space = /\s*(?:\/\/.*|\/\*[^]*?\*\/)?/y;
      space.lastIndex = at;
      if (!space.exec(code)![0]) return at;
      at = space.lastIndex;
    }
  };
  /** After the parentheses that close around what ends at `at`. */
  const afterParens = (at: number): number => { for (let next = skip(at); code[next] === ')'; next = skip(at)) at = next + 1; return at; };
  const clearNext = (at: number, char: string) => { at = skip(at); if (code[at] === char) clear(at, at + 1); };
  const hasLines = ({ start, end }: any) => code.slice(start, end).includes('\n');

  /** Where statements end. With a semicolon, that is after the type. */
  const openEnds = new Set<number>();
  const clearAfter = (value: any, { end }: any) => {
    const start = afterParens(value.end);
    clear(start, end);
    if (openEnds.has(end)) out[skip(start)] = ';'; // `const a = b as C`, and then a line that starts with "(" or "[".
  };

  const member = (node: any) => {
    // `private ["a"] = 1` after `b = 2`. The words can stand in any order, and after `static`.
    for (let at = node.start; at < node.key.start; at = skip(at)) {
      const word = /[\w$]+|[^]/y;
      word.lastIndex = at;
      const [text] = word.exec(code)!;
      if (MODIFIERS.test(text)) {
        clear(at, at + text.length);
        if (at === node.start) out[at] = ';';
      }
      at += text.length;
    }
    const after = node.computed ? skip(afterParens(node.key.end)) + 1 : node.key.end;
    if (node.optional) clearNext(after, '?');
    if (node.definite) clearNext(after, '!');
  };

  const functionParts = (node: any) => {
    for (const param of node.params) {
      if (param.name === 'this') {
        const next = skip(param.end);
        clear(param.start, code[next] === ',' ? next + 1 : param.end);
      } else if (param.optional) clearNext(param.start + param.name.length, '?');
    }
    if (node.type !== 'ArrowFunctionExpression') return;
    // `return <T,⏎>(x: T) => x`: a line must not end between `return` or `async` and "(".
    const { typeParameters: generic, returnType } = node;
    if (generic && hasLines(generic)) {
      clear(generic.start, skip(generic.end) + 1);
      out[generic.start] = '(';
    }
    // `(a): {⏎ b: string;⏎} => …`: nor between ")" and "=>".
    if (returnType && hasLines(returnType)) {
      clear(code.lastIndexOf(')', returnType.start), returnType.end);
      out[returnType.end - 1] = ')';
    }
  };

  walk(ast, {
    enter(node: any, parent: any, key: any) {
      const { type } = node;
      // `clearAfter` has taken care of the type.
      if (WITH_TYPE.test(parent?.type) && key !== 'expression') return this.skip();
      if (type === 'TSTypeAnnotation' && parent.type === 'PropertyDefinition' && !parent.value) {
        // A field named `get` must not join the method on the next line.
        clear(node.start, node.end);
        out[node.start] = ';';
        return this.skip();
      }
      if (TYPES.test(type)) {
        // With lines in it, the function has already taken care of these.
        if (!(parent.type === 'ArrowFunctionExpression' && /^(typeParameters|returnType)$/.test(key) && hasLines(node))) clear(node.start, node.end);
        return this.skip();
      }
      if (node.declare || ONLY_TYPES.test(type) || (/^(MethodDefinition|PropertyDefinition)$/.test(type) && (node.abstract || node.value?.type === 'TSDeclareMethod'))) {
        if (node.id) typeNames.add(node.id.name);
        clearStatement(/^Export/.test(parent?.type) ? parent : node);
        return this.skip();
      }
      if (MAKES_CODE[type]) throw new NotOnlyTypes(MAKES_CODE[type], node.start);
      if (STATEMENT.test(type) && !/^For/.test(parent?.type)) openEnds.add(node.end);

      if (WITH_TYPE.test(type)) return clearAfter(node.expression, node);
      switch (type) {
        case 'Identifier':
          if (!(parent?.type === 'MemberExpression' && key === 'property' && !parent.computed) && !(key === 'key' && !parent.computed && !parent.shorthand)) values.add(node.name);
          return;
        case 'TSNonNullExpression': clear(node.end - 1, node.end); return;
        case 'VariableDeclarator': if (node.definite) clearNext(node.id.start + node.id.name.length, '!'); return;
        case 'PropertyDefinition': case 'MethodDefinition': member(node); return;
        case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression': functionParts(node); return;
        case 'ClassDeclaration': case 'ClassExpression':
          if (node.abstract) clear(node.start, node.start + 'abstract'.length);
          if (node.implements?.length) {
            clear(node.superClass ? afterParens(node.superClass.end) : node.id?.end ?? node.start + 'class'.length, node.body.start);
            node.implements = []; // So that its names are not values.
          }
          return;
        case 'ImportDeclaration': imports.push(node); return this.skip();
        case 'ExportAllDeclaration': if (node.exportKind === 'type') clearStatement(node); return;
        case 'ExportNamedDeclaration':
          if (node.declaration) return;
          if (node.exportKind === 'type') clearStatement(node);
          else exported.push(node);
          return this.skip();
      }
      // Something new in TypeScript must not end up in the page.
      if (type.startsWith('TS')) throw new NotOnlyTypes('this TypeScript is not supported', node.start);
    },
  });

  /** Takes names out of `{ a, type B }`, each with its comma. */
  const clearNames = (names: any[]) => names.forEach(({ start, end }) => {
    const next = skip(end);
    clear(start, code[next] === ',' ? next + 1 : end);
  });
  for (const node of exported) {
    // An interface can have the same name as a const.
    const isType = ({ exportKind, local }: any) => exportKind === 'type' || (!node.source && typeNames.has(local.name) && !values.has(local.name));
    const types = node.specifiers.filter(isType);
    clearNames(types);
    if (!node.source) for (const name of node.specifiers) if (!types.includes(name)) values.add(name.local.name);
  }
  for (const node of imports) {
    const names: any[] = node.specifiers, isType = ({ importKind, local }: any) => importKind === 'type' || !(values.has(local.name) || isUsed(local.name));
    if (node.importKind !== 'type' && !names.length) continue; // `import './setup'`
    if (node.importKind === 'type' || names.every(isType)) {
      clearStatement(node);
      continue;
    }
    clearNames(names.filter(isType));
    // `import Card, * as types from './Card'` leaves `import Card, from`.
    const last = names.at(-1);
    if (last.type === 'ImportNamespaceSpecifier' && names.length > 1 && isType(last)) clear(names[0].end, last.end);
  }
  return { code: out.join(''), values };
}
