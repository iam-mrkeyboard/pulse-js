// ============================================================================
// FILE: src/bundler/compiler/unified-parser.ts
// Splits a component file into its sections
// ============================================================================

import * as acorn from 'acorn';
import { HTMLParser } from './html-parser';
import { splitSections } from './sections';
import { withoutTypes } from './typescript';
import { declaredIn } from '../../server/scope';
import {
  type ComponentAST,
  type ScriptAST,
  type TemplateAST,
  type StylesAST,
  type Import,
  type Signal,
  type FunctionDef,
  type ComponentMetadata,
  type ComponentUsage,
  type Binding
} from '../types/ast';
import { withoutEnding } from '../component-files';
import { SourceError, locateError } from './errors';

/** Whether `code`, which is not JavaScript, is TypeScript. */
function hasTypes(code: string): boolean {
  try {
    return !!withoutTypes(code);
  } catch {
    return false;
  }
}

// ----------------------------------------------------------------------------
// UNIFIED PARSER
// ----------------------------------------------------------------------------

export class UnifiedParser {
  private htmlParser = new HTMLParser();

  parse(source: string, filePath: string): ComponentAST {
    // Step 1: Split sections
    const sections = splitSections(source);

    /** An error at an offset in a section, as one at a line of the file. */
    const locate = (error: unknown) => locateError(error, filePath, source, sections.offsetIn);

    // Step 2: Parse each section
    let script: ScriptAST, template: TemplateAST;
    try {
      if (sections.problem) throw sections.problem;
      script = this.parseScript(sections.script);
      template = this.parseTemplate(sections.template, sections.isTypeScript);
    } catch (error) {
      throw locate(error);
    }
    const styles = this.parseStyles(sections.styles);

    // Metadata
    const metadata: ComponentMetadata = {
      name: this.extractName(filePath),
      location: { file: filePath, source },
      locate
    };

    return {
      script,
      template,
      styles,
      metadata
    };
  }

  private extractName(filePath: string): string {
    const parts = filePath.split('/');
    const filename = parts[parts.length - 1];
    return withoutEnding(filename);
  }

  private parseScript(code: string): ScriptAST {
    if (!code || !code.trim()) return { type: 'empty' };

    let ast: any;
    try {
      ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true, ranges: true });
    } catch (error: any) {
      const message = String(error.message).replace(/ \(\d+:\d+\)$/, '');
      throw new SourceError(`the script is not valid JavaScript: ${message}${hasTypes(code) ? '. This is TypeScript: put it in <script lang="ts">' : ''}`, error.pos, 'script');
    }

    const imports: Import[] = [];
    const signals: Signal[] = [];
    const declarations: string[] = [];
    const functions: FunctionDef[] = [];
    for (const node of ast.body) {
      if (node.type === 'VariableDeclaration') {
        for (const { id, init } of node.declarations) {
          const names = declaredIn(id).map((name) => name.name);
          declarations.push(...names);
          if (names.length && init?.type === 'CallExpression' && init.callee.name === 'createSignal') {
            signals.push({ name: names[0], initialValue: { type: 'other', raw: 'unknown' }, setter: names[1] ?? 'unknown', type: { kind: 'unknown' }, usages: [] });
          }
        }
      } else if (node.type === 'FunctionDeclaration') {
        declarations.push(node.id.name);
        functions.push({ name: node.id.name, params: node.params.map((p: any) => p.name), isAsync: node.async });
      } else if (node.type === 'ClassDeclaration') {
        declarations.push(node.id.name);
      } else if (node.type === 'ImportDeclaration') {
        const specifiers = node.specifiers.map((s: any) => ({ imported: s.imported?.name || 'default', local: s.local.name }));
        imports.push({ source: node.source.value, specifiers, isTypeOnly: false });
        specifiers.forEach((s: any) => declarations.push(s.local));
      }
    }
    return { type: 'valid', ast, code, imports, exports: [], signals, effects: [], computed: [], functions, declarations };
  }

  private parseTemplate(code: string, isTypeScript: boolean): TemplateAST {
    if (!code || !code.trim()) return { type: 'empty' };

    const ast = this.htmlParser.parse(code, isTypeScript);

    const components: ComponentUsage[] = [];
    const bindings: Binding[] = [];

    const visit = (node: any) => {
      if (node.type === 'element') {
        if (node.tag && /^[A-Z]/.test(node.tag) && !node.builtIn) {
          components.push({ name: node.tag, props: {}, children: [] });
        }
        node.children?.forEach(visit);
        node.otherwise?.forEach(visit);
      }
    };
    if (ast.children) ast.children.forEach(visit);

    return {
      type: 'valid',
      ast,
      code,
      pageTags: this.htmlParser.pageTags,
      warnings: this.htmlParser.warnings,
      components,
      bindings,
      events: [],
      slots: []
    };
  }

  private parseStyles(code: string): StylesAST {
    if (!code || !code.trim()) return { type: 'empty' };

    // Checked when it is compiled, which reads it anyway.
    return { type: 'valid', code, scoped: false, classes: [] };
  }
}
