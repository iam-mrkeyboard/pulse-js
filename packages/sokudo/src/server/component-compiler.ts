// ============================================================================
// FILE: src/server/compiler/component-compiler.ts
// Extracted from dev-server.ts - Component module compilation
// ============================================================================

import path from 'node:path';
import { createHash } from 'node:crypto';
import type { SokudoConfig } from '../bundler/types';
import { ScriptParser } from './script-parser';
import { TemplateTransformer } from './template-transformer';
import { TemplateCodegen } from './template-codegen';
import { CSSScoper } from '../bundler/compiler/css-scoper';
import { UnifiedParser } from '../bundler/compiler/unified-parser';
import { type ParsedNode } from '../bundler/compiler/html-parser';
import * as acorn from 'acorn';
import { walk } from 'estree-walker';

export class ComponentCompiler {
  private config: SokudoConfig;
  private scriptParser: ScriptParser;
  private templateTransformer: TemplateTransformer;
  private unifiedParser: UnifiedParser;
  /**
   * Extract mode (strict style-src CSP): each file's scoped CSS and generated
   * style classes, by absolute file path, instead of <style> in the markup.
   */
  public readonly cssByFile = new Map<string, string>();

  constructor(config: SokudoConfig, scriptParser: ScriptParser, templateTransformer: TemplateTransformer) {
    this.config = config;
    this.scriptParser = scriptParser;
    this.templateTransformer = templateTransformer;
    this.unifiedParser = new UnifiedParser();
  }

  
  /** Base36 hash of (root-relative path, content) used for the component scope id. */
  static scopeHash(filePath: string, content: string, root?: string): string {
    const rel = path.relative(root || process.cwd(), path.resolve(filePath)).split(path.sep).join('/');
    const hex = createHash('sha256').update(rel).update('\0').update(content).digest('hex');
    return parseInt(hex.slice(0, 10), 16).toString(36);
  }

  public async compile(filePath: string, content: string): Promise<string> {
    let componentName = path.basename(filePath, '.pulse');
    // Sanitize to valid JS identifier
    componentName = componentName.replace(/[^a-zA-Z0-9_$]/g, '_');
    if (/^[0-9]/.test(componentName)) componentName = '_' + componentName;

    // Parse (Unified AST)
    const ast = this.unifiedParser.parse(content, filePath);

    let styles = '';
    let scriptContent = '';
    let template = '';
    let templateNode: ParsedNode; // Strict typing

    if (ast.styles.type === 'valid') styles = ast.styles.code;
    if (ast.script.type === 'valid') scriptContent = ast.script.code;

    if (ast.template.type === 'valid') {
      template = ast.template.code;
      templateNode = ast.template.ast;
    } else {
      templateNode = { type: 'element', tag: 'root', children: [] } as any;
    }

    styles = styles.trim();
    scriptContent = scriptContent.trim();
    template = template.trim();

    // We need to identify declarations vs state.
    const { stateVars, computedVars, functions, declarations, statements, imports } = this.scriptParser.parse(scriptContent);

    if (this.config.debug) {
      console.log(`[ComponentCompiler] ${componentName} - StateVars found:`, stateVars.map(v => v.name));
    }

    // Build module code
    // Extra core APIs the user script calls directly (createMemo, batch, …) unless imported.
    const importedNames = new Set(imports.flatMap((i) => i.names));
    const extraCore = ['createMemo', 'batch', 'onCleanup', 'untrack', 'createSelector', 'createRoot']
      .filter((name) => !importedNames.has(name) && new RegExp(`\\b${name}\\s*\\(`).test(scriptContent));
    const coreImports = ['createSignal', 'createEffect', ...extraCore].join(', ');

    let moduleCode = `
import { ${coreImports} } from 'sokudo/runtime';
${imports.map(i => {
      // reconstruct import statement
      if (i.isDefault) {
        return `import ${i.names[0]} from '${i.source}';`;
      } else {
        return `import { ${i.names.join(', ')} } from '${i.source}';`;
      }
    }).join('\n')}

`;

    // State detection

    // Create sets for fast lookup
    const stateNames = new Set(stateVars.map(s => s.name));
    const computedNames = new Set(computedVars.map(c => c.name));
    const allStateNames = new Set([...stateNames, ...computedNames]);

    // Helper to transform user code (unwrap signals)
    const transformUserCode = (codeFragment: string) => {
      if (allStateNames.size === 0) return codeFragment;
      try {
        const ast = acorn.parse(codeFragment, { ecmaVersion: 2022, sourceType: 'module' });
        // Use estree-walker to find identifiers
        let magicString = codeFragment;
        const replacements: { start: number, end: number, value: string }[] = [];

        const scopeStack: Set<string>[] = [new Set()];
        const isLocal = (name: string) => {
          for (let i = scopeStack.length - 1; i >= 0; i--) {
            if (scopeStack[i].has(name)) return true;
          }
          return false;
        };
        const addParams = (params: any[]) => {
          for (const p of params || []) {
            if (p.type === 'Identifier') scopeStack[scopeStack.length - 1].add(p.name);
            else if (p.type === 'AssignmentPattern' && p.left?.type === 'Identifier') {
              scopeStack[scopeStack.length - 1].add(p.left.name);
            } else if (p.type === 'RestElement' && p.argument?.type === 'Identifier') {
              scopeStack[scopeStack.length - 1].add(p.argument.name);
            }
          }
        };
        const isFn = (n: any) =>
          n && (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression');

        walk(ast as any, {
          enter(node: any, parent: any) {
            if (isFn(node)) {
              if (node.type === 'FunctionDeclaration' && node.id?.name) {
                scopeStack[scopeStack.length - 1].add(node.id.name);
              }
              scopeStack.push(new Set());
              if (node.id?.name && node.type !== 'FunctionDeclaration') {
                scopeStack[scopeStack.length - 1].add(node.id.name);
              }
              addParams(node.params);
            } else if (node.type === 'BlockStatement' && !isFn(parent)) {
              scopeStack.push(new Set());
            } else if (node.type === 'VariableDeclarator' && node.id?.type === 'Identifier') {
              scopeStack[scopeStack.length - 1].add(node.id.name);
            }

            if (node.type === 'Identifier') {
              if (allStateNames.has(node.name)) {
                if (isLocal(node.name)) return;
                // Avoid replacing definition key or property access
                if (parent && (
                  (parent.type === 'Property' && parent.key === node && !parent.computed) ||
                  (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) ||
                  (parent.type === 'VariableDeclarator' && parent.id === node) ||
                  (parent.type === 'FunctionDeclaration' && parent.id === node) ||
                  (parent.type === 'FunctionExpression' && parent.id === node) ||
                  // Don't unwrap if it's the declaration we are transforming!
                  (parent.type === 'AssignmentPattern' && parent.left === node)
                )) return;

                let replacement;
                if (stateNames.has(node.name)) {
                  // Reads unwrap the signal (count -> get_count()). Writes keep the
                  // accessor name so an assignment is not turned into invalid syntax.
                  const isWrite = parent && (
                    (parent.type === 'AssignmentExpression' && parent.left === node) ||
                    parent.type === 'UpdateExpression'
                  );
                  // Explicit accessor calls (count()) keep their call: count() -> get_count().
                  const isCallee = parent && parent.type === 'CallExpression' && parent.callee === node;
                  replacement = isWrite || isCallee ? 'get_' + node.name : 'get_' + node.name + '()';
                } else {
                  // Computed: just use name (it's the function name)
                  replacement = node.name;
                }

                replacements.push({
                  start: node.start,
                  end: node.end,
                  value: replacement
                });
              }
            }
          },
          leave(node: any, parent: any) {
            if (isFn(node)) {
              scopeStack.pop();
            } else if (node.type === 'BlockStatement' && !isFn(parent)) {
              scopeStack.pop();
            }
          }
        });

        replacements.sort((a, b) => b.start - a.start);
        for (const rep of replacements) {
          magicString = magicString.slice(0, rep.start) + rep.value + magicString.slice(rep.end);
        }
        return magicString;
      } catch (e) {
        // console.error('Transform error', e);
        // If parse fails (e.g. partial code), return original for now, but usually code fragments are full statements.
        // Or rethrow if it's our error.
        if (e instanceof Error && e.message.startsWith('Sokudo Error')) throw e;
        return codeFragment;
      }
    };

    const hasState = stateVars.length > 0 || computedVars.length > 0;

    // Scope id (CSS scope class + expression tag): hash of the file's path relative
    // to the project root plus its content. Unique for same-named components in
    // different folders, stable across builds of the same source.
    const scopeId = `data-v-${ComponentCompiler.scopeHash(filePath, content, this.config?.root)}`;

    // Prepare styles and template ONCE
    // Scope CSS
    let scopedStyles = '';
    if (styles) {
      const cssScoper = new CSSScoper();
      scopedStyles = cssScoper.scope(styles, scopeId, template);
      // Remove caching issues by NOT re-scoping every render
    }

    const components = imports.flatMap((i) => i.names).filter((n) => /^[A-Z]/.test(n));
    // {title} means {props.title} in a component whose script declares nothing and uses no components.
    if (!hasState && !functions.length && !declarations.length && !components.length) templateNode = expandProps(templateNode, new Set(imports.flatMap((i) => i.names)));

    const exprTag = scopeId.slice('data-v-'.length);
    const compiled = this.templateTransformer.transform(templateNode, [...stateVars, ...computedVars], components, declarations, exprTag);
    const { handlers, events, styleRules } = compiled;
    const extract = this.templateTransformer.extractStyles;
    if (extract) this.cssByFile.set(path.resolve(filePath), [scopedStyles, ...styleRules].filter(Boolean).join('\n'));
    // Without extraction the scoped CSS goes inside the root element, after the
    // content (paths index from the start). It used to be a sibling of the root,
    // which the component never returned: the CSS was silently dropped.
    const css = scopedStyles && !extract ? `<style>${scopedStyles}</style>` : '';
    const html = `<div class="${scopeId} pulse-component-${componentName.toLowerCase()}">${compiled.html}${css}</div>`;

    // The template as code. Its server argument is the element to hydrate.
    const codegen = new TemplateCodegen(exprTag, new Set([
      ...stateVars.map((s) => s.name), ...computedVars.map((c) => c.name),
      ...declarations.filter((d) => /^\s*createSelector\s*\(/.test(d.value)).map((d) => d.name),
    ]));
    const root = codegen.root({ ...compiled, html }, '_$h');

    // Event types beyond the runtime's default delegated set.
    const DEFAULT_EVENTS = new Set(['click', 'input', 'change', 'submit', 'keydown', 'keyup', 'focus', 'blur']);
    const extraEvents = [...events].filter((event) => !DEFAULT_EVENTS.has(event));
    const delegate = extraEvents.length ? `${codegen.use('_$delegate')}(${JSON.stringify(extraEvents)});\n` : '';

    moduleCode += `${codegen.imports()}
${codegen.templates.join('')}${delegate}
export default function ${componentName}(props) {
  props = props || {};
  const _$h = props._hydrationNode;
`;

    const declared = new Set([...computedVars, ...declarations, ...functions].map((d) => d.name));
    // In the order of the file, so a statement can use everything above it. The properties
    // of a state object are not statements of their own and go first.
    const properties = stateVars.filter((s) => !statements.includes(s));
    for (const statement of [...properties, ...statements]) {
      if ('code' in statement) {
        moduleCode += `  ${transformUserCode(statement.code)}\n`;
        continue;
      }
      const { name, value, setterName } = statement;
      moduleCode += `  const [get_${name}, ${setterName || `set_${name}`}] = createSignal(${value});\n`;
      // Template bindings call state as `name()`.
      if (!declared.has(name) && /^[A-Za-z_$][\w$]*$/.test(name)) moduleCode += `  const ${name} = get_${name};\n`;
    }

    // `state.x` reads and writes signals, for components written with a state object.
    if (/\bstate\b/.test(scriptContent + template)) {
      const accessors = [
        ...stateVars.map(({ name, setterName }) =>
          `    get ${name}() { return get_${name}(); },\n    set ${name}(v) { ${setterName || `set_${name}`}(v); },\n`),
        ...computedVars.map(({ name }) => `    get ${name}() { return ${name}(); },\n`),
      ];
      moduleCode += `  const state = {\n${accessors.join('')}  };\n\n`;
    }

    moduleCode += root.code;
    // Delegated events look handlers up here. The markup refers to them as "<tag>:<index>".
    if (handlers.length) moduleCode += `${root.node}.__px = { t: '${exprTag}', x: [${handlers.join(', ')}] };\n`;
    if (compiled.namedHandlers) moduleCode += `${root.node}.__pulseHandlers = { ${functions.map((f) => f.name).join(', ')} };\n`;
    moduleCode += `  return ${root.node};\n}\n`;

    return moduleCode;
  }
}

/** Rewrite {name} to {props.name} in text and attributes, except names that mean something else there. */
function expandProps(node: ParsedNode, known: Set<string>): ParsedNode {
  const expand = (code: string) => {
    const name = code.trim();
    return /^[A-Za-z_$][\w$]*$/.test(name) && !known.has(name) && !/^(true|false|null|undefined|NaN|Infinity|props|index)$/.test(name) ? `props.${name}` : code;
  };
  const attributes = node.attributes && new Map([...node.attributes].map(([key, value]) =>
    [key, typeof value === 'string' ? value : { ...value, code: expand(value.code) }]));
  const as = node.tag === 'List' ? node.attributes?.get('as') ?? 'item' : null;
  const inside = as ? new Set([...known, typeof as === 'string' ? as : as.code]) : known;
  return {
    ...node,
    ...(node.type === 'expression' && { content: expand(node.content || '') }),
    ...(attributes && { attributes }),
    ...(node.children && { children: node.children.map((child) => expandProps(child, inside)) }),
  };
}
