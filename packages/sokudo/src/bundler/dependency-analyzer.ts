// ============================================================================
// FILE: src/bundler/analyzer/dependency-analyzer.ts - FULLY FIXED
// ============================================================================

import { isRuntime } from '../server/sokudo-plugin';
import path from 'node:path';
import * as acorn from 'acorn';
import { walk } from 'estree-walker';
import { existsSync } from 'node:fs';
import type {
  DependencyGraph,
  ComponentNode,
  ImportDeclaration,
  SokudoConfig,
  ReactivityInfo,
} from './types';

import { PropsAnalyzer } from './compiler/props-analyzer';
import { splitSections } from './compiler/sections';
import { isComponentFile, twinOf, withoutEnding } from './component-files';
import { findLine } from './compiler/errors';
import { resolveFile } from '../server/packages';

/** Reactive / client-only APIs: calling any of them means the component must hydrate. */
const REACTIVE_CALLS = new Set([
  'createSignal', 'createMemo', 'createEffect', 'createSelector', 'createRoot', 'onCleanup', 'batch', 'untrack',
]);
/** Browser globals whose use in a component script is a client-side side effect. */
const CLIENT_GLOBALS = new Set([
  'window', 'document', 'localStorage', 'sessionStorage', 'navigator', 'location', 'history',
  'setTimeout', 'setInterval', 'requestAnimationFrame', 'fetch', 'addEventListener',
  'IntersectionObserver', 'ResizeObserver', 'MutationObserver',
]);

/**
 * True when a component script uses reactivity or client side effects. Scans
 * tokens (not raw text), so words inside strings/comments don't count.
 */
export function usesReactiveScript(code: string): boolean {
  let tokens: any[];
  try {
    tokens = Array.from(acorn.tokenizer(code, { ecmaVersion: 'latest', sourceType: 'module' }) as any);
  } catch {
    return true; // unparsable: be safe and hydrate
  }
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type.label !== 'name') continue;
    const prev = tokens[i - 1];
    const next = tokens[i + 1];
    const isMember = prev && prev.type.label === '.';
    if (isMember) continue;
    // Imported names (import { createSignal } …) are declarations, not uses.
    if (REACTIVE_CALLS.has(t.value) && next && next.type.label === '(') return true;
    if (CLIENT_GLOBALS.has(t.value)) return true;
  }
  return false;
}

/**
 * True when a script runs imported code for its effect: `import './analytics.js'`, or
 * `track('view')` as a statement with `track` from another file. What that code does is
 * unknown here, so it runs in the browser too.
 */
export function runsImportedCode(code: string): boolean {
  const imported = new Set<string>();
  let body: any[];
  try {
    body = (acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' }) as any).body;
  } catch {
    return true;
  }
  for (const node of body) {
    if (node.type !== 'ImportDeclaration' || isComponentFile(node.source.value) || node.source.value.endsWith('.css')) continue;
    if (!node.specifiers.length) return true;
    if (!isRuntime(node.source.value)) node.specifiers.forEach((s: any) => imported.add(s.local.name));
  }
  return body.some((node) => {
    let called = node.type === 'ExpressionStatement' && node.expression.type === 'CallExpression' ? node.expression.callee : null;
    while (called?.type === 'MemberExpression' || called?.type === 'CallExpression') called = called.object ?? called.callee;
    return called?.type === 'Identifier' && imported.has(called.name);
  });
}

/** Drop the contents of `is:raw` elements (literal code samples) before scanning markup. */
function stripRawContent(template: string): string {
  return template.replace(/<([A-Za-z][\w-]*)([^>]*\sis:raw\b[^>]*)>[\s\S]*?<\/\1>/g, '<$1$2></$1>');
}

/** A page needs a script if it or any component it imports is interactive. */
export function isInteractive(graph: DependencyGraph, file: string, seen = new Set<string>()): boolean {
  if (seen.has(file)) return false;
  seen.add(file);
  const node = graph.nodes.get(file);
  return !!node && (!node.isStatic || [...node.dependencies].some((dep) => isInteractive(graph, dep, seen)));
}

export class DependencyAnalyzer {
  private graph: DependencyGraph;
  private visited = new Set<string>();
  private processing = new Set<string>();
  private propsAnalyzer: PropsAnalyzer; // ADD THIS

  constructor(private config: SokudoConfig) {
    this.graph = {
      nodes: new Map(),
      edges: new Map(),
      entryPoints: new Set(),
      staticPages: new Set(),
    };
    this.propsAnalyzer = new PropsAnalyzer(); // ADD THIS
  }

  async analyze(entryPoint: string): Promise<DependencyGraph> {
    await this.analyzeFile(entryPoint, true);
    this.markStaticPages();
    return this.graph;
  }

  private async analyzeFile(
    filePath: string,
    isEntry = false,
  ): Promise<ComponentNode> {
    const absPath = path.resolve(this.config.root, filePath);

    if (this.visited.has(absPath)) {
      return this.graph.nodes.get(absPath)!;
    }

    if (this.processing.has(absPath)) {
      throw new Error(`Circular dependency detected: ${filePath}`);
    }

    this.processing.add(absPath);

    try {
      const content = await Bun.file(absPath).text();
      const node = await this.parseComponent(absPath, content);

      if (isEntry) {
        this.graph.entryPoints.add(absPath);
      }

      this.graph.nodes.set(absPath, node);
      this.visited.add(absPath);

      for (const imp of node.imports) {
        const depPath = this.componentFile(absPath, imp);
        if (depPath) {
          const depNode = await this.analyzeFile(depPath);

          if (!this.graph.edges.has(absPath)) {
            this.graph.edges.set(absPath, new Set());
          }
          this.graph.edges.get(absPath)!.add(depPath);
          node.dependencies.add(depPath);
        }
      }

      return node;
    } finally {
      this.processing.delete(absPath);
    }
  }

  private async parseComponent(
    filePath: string,
    content: string,
  ): Promise<ComponentNode> {
    const node: ComponentNode = {
      id: this.generateId(filePath),
      path: filePath,
      name: withoutEnding(path.basename(filePath)),
      hash: this.hash(content),
      imports: [],
      exports: [],
      isStatic: true,
      usesState: false,
      primitives: new Set(),
      dependencies: new Set(),
      reactivity: {
        signals: new Map(),
        computed: new Map(),
        effects: new Set(),
        dependencies: new Map(),
        isFullyStatic: true,
      },
      size: {
        original: Buffer.byteLength(content),
        compiled: 0,
        gzipped: 0,
      },
      props: new Map(), // ADD THIS
      slots: new Map(), // ADD THIS
      children: undefined,
    };

    const sections = splitSections(content);
    const logic = sections.script.trim();
    const template = sections.template;
    if (sections.styles.trim()) node.styles = sections.styles.trim();

    if (logic) {
      node.imports = this.extractImports(logic);
      node.props = this.propsAnalyzer.analyzeProps(logic); // ADD THIS
    }

    if (template) {
      node.slots = this.propsAnalyzer.analyzeSlots(template); // ADD THIS
    }

    // A component needs client JS only if something can change or react after
    // load: signals/state/effects, browser side effects in the script, or event
    // handlers / two-way bindings in the template. Plain `let`/`const` data, and
    // List/Show over that data, render completely on the server.
    if (logic && (usesReactiveScript(logic) || runsImportedCode(logic))) {
      node.usesState = true;
      node.isStatic = false;
      node.reactivity = this.analyzeReactivity(logic);
    }

    const primitives: Array<
      'List' | 'Show' | 'Portal' | 'Suspense' | 'ErrorBoundary'
    > = ['List', 'Show', 'Portal', 'Suspense', 'ErrorBoundary'];

    const liveMarkup = stripRawContent(template);
    for (const prim of primitives) {
      if (liveMarkup.includes(`<${prim}`) || liveMarkup.includes(`{${prim}(`)) {
        node.primitives.add(prim);
      }
    }

    // Any case: onClick and onclick both compile to a handler. Not `one === 1` or `once => …`.
    if (/\son\w+\s*=(?![=>])|\s(bind|on):[\w-]+\s*=/i.test(liveMarkup)) {
      node.isStatic = false;
    }

    return node;
  }

  private extractImports(code: string): ImportDeclaration[] {
    const imports: ImportDeclaration[] = [];
    try {
      const ast = acorn.parse(code, {
        ecmaVersion: 'latest',
        sourceType: 'module',
      });

      walk(ast as any, {
        enter(node: any) {
          if (node.type === 'ImportDeclaration') {
            const source = node.source.value as string;
            const isComponent = isComponentFile(source);
            const isRuntimeImport = isRuntime(source);
            const specifiers: Array<{ imported: string; local: string }> = [];

            node.specifiers.forEach((spec: any) => {
              if (spec.type === 'ImportDefaultSpecifier') {
                specifiers.push({
                  imported: 'default',
                  local: spec.local.name,
                });
              } else if (spec.type === 'ImportNamespaceSpecifier') {
                specifiers.push({
                  imported: '*',
                  local: spec.local.name,
                });
              } else if (spec.type === 'ImportSpecifier') {
                specifiers.push({
                  imported: spec.imported.name,
                  local: spec.local.name,
                });
              }
            });

            imports.push({
              source,
              specifiers,
              isComponent,
              isRuntime: isRuntimeImport,
            });
          }
        },
      });
    } catch { /* The compiler reads the script next, and says what is wrong and where. */ }

    return imports;
  }

  private analyzeReactivity(code: string): ReactivityInfo {
    const info: ReactivityInfo = {
      signals: new Map(),
      computed: new Map(),
      effects: new Set(),
      dependencies: new Map(),
      isFullyStatic: false,
    };

    try {
      const ast = acorn.parse(code, {
        ecmaVersion: 'latest',
        sourceType: 'module',
      });

      const self = this;
      let effectId = 0;

      walk(ast as any, {
        enter(node: any) {
          // 1. Detect const [count, setCount] = createSignal(0)
          if (node.type === 'VariableDeclaration') {
            for (const decl of node.declarations) {
              if (decl.init && decl.init.type === 'CallExpression') {
                const callee = decl.init.callee.name;

                // Handle Signals
                if (callee === 'createSignal' && decl.id.type === 'ArrayPattern') {
                  const [id, setter] = decl.id.elements;
                  const initSource = code.slice(decl.init.start, decl.init.end);

                  if (id && id.type === 'Identifier') {
                    // Store getter
                    info.signals.set(id.name, {
                      key: id.name,
                      initialValue: `${initSource}[0]`,
                      isConst: true,
                      usedIn: new Set(),
                    });
                  }

                  if (setter && setter.type === 'Identifier') {
                    // Store setter
                    info.signals.set(setter.name, {
                      key: setter.name,
                      initialValue: `${initSource}[1]`,
                      isConst: true,
                      usedIn: new Set(),
                    });
                  }
                }

                // Handle Memos: const doubled = createMemo(...)
                if (callee === 'createMemo' && decl.id.type === 'Identifier') {
                  const name = decl.id.name;
                  const fn = decl.init.arguments[0];

                  if (fn) {
                    const deps = self.dependenciesOf(fn, info);

                    info.computed.set(name, {
                      key: name,
                      dependencies: deps,
                      canMemoize: true,
                      purity: 'pure', // Assume pure for memos
                    });
                  }
                }
              }
            }
          }

          // 2. Detect effects: createEffect(() => { ... })
          if (
            node.type === 'CallExpression' &&
            node.callee.name === 'createEffect'
          ) {
            const effectBody = node.arguments[0];
            if (effectBody) {
              const deps = self.dependenciesOf(effectBody, info);

              const bodyCode = code.slice(effectBody.start, effectBody.end);

              info.effects.add({
                id: `effect_${effectId++}`,
                dependencies: deps,
                cleanup: bodyCode.includes('onCleanup'),
              });
            }
          }
        },
      });
    } catch { /* As above. */ }

    return info;
  }

  /** Signals and memos that code inside `node` names. */
  private dependenciesOf(node: any, info: ReactivityInfo): Set<string> {
    const found = new Set<string>();
    walk(node, {
      enter(n: any) {
        if (n.type === 'Identifier' && (info.signals.has(n.name) || info.computed.has(n.name))) found.add(n.name);
      },
    });
    return found;
  }

  private markStaticPages(): void {
    for (const [nodePath, node] of this.graph.nodes) {
      if (this.graph.entryPoints.has(nodePath) && node.isStatic) {
        this.graph.staticPages.add(nodePath);
      }
    }
  }

  /** The file of an imported component. Its name does not need the ending when it is an alias or from a package. */
  private componentFile(from: string, { source, isComponent, isRuntime }: ImportDeclaration): string | undefined {
    if (isRuntime) return;
    const folder = path.dirname(from), root = path.resolve(this.config.root);
    const file = /^\.\.?\//.test(source) ? path.resolve(folder, source) : resolveFile(source, folder, root);
    if (!isComponent) return file && isComponentFile(file) ? file : undefined;
    if (file && existsSync(file)) return file;
    const name = path.relative(root, from), at = findLine(from, source), twin = file && twinOf(file);
    throw Object.assign(new Error(`there is no ${source}${twin ? `, but there is ${path.basename(twin)}` : ''}${at ? ` (${name}:${at.line}:${at.column})` : ''}`), { file: name });
  }

  private generateId(filePath: string): string {
    return withoutEnding(path.relative(this.config.root, filePath)).replace(/[/\\]/g, '_');
  }

  private hash(content: string): string {
    let hash = 0;
    for (let i = 0; i < content.length; i++) {
      const char = content.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash;
    }
    return Math.abs(hash).toString(36);
  }

  getComponentByPath(filePath: string): ComponentNode | undefined {
    return this.graph.nodes.get(path.resolve(this.config.root, filePath));
  }

  getDependents(filePath: string): Set<string> {
    const dependents = new Set<string>();
    const absPath = path.resolve(this.config.root, filePath);

    for (const [nodePath, deps] of this.graph.edges) {
      if (deps.has(absPath)) {
        dependents.add(nodePath);
      }
    }

    return dependents;
  }

  getStaticPages(): ComponentNode[] {
    return Array.from(this.graph.staticPages)
      .map((nodePath: string) => this.graph.nodes.get(nodePath))
      .filter((node): node is ComponentNode => node !== undefined);
  }

  printGraph(): void {
    console.log('\n📊 Dependency Graph:');
    console.log('━'.repeat(60));
    console.log(`Total Components: ${this.graph.nodes.size}`);
    console.log(`Entry Points: ${this.graph.entryPoints.size}`);
    console.log(`Static Pages: ${this.graph.staticPages.size}`);
    console.log('━'.repeat(60));

    for (const [nodePath, node] of this.graph.nodes) {
      const type = `${node.isStatic ? 'Static' : 'Interactive'} ${this.graph.entryPoints.has(nodePath) ? 'page' : 'component'}`;

      console.log(`\n${type}: ${node.name}`);
      console.log(`  Path: ${path.relative(this.config.root, nodePath)}`);
      console.log(`  Size: ${node.size.original} bytes`);
      console.log(
        `  Primitives: ${Array.from(node.primitives).join(', ') || 'none'}`,
      );
      console.log(`  Dependencies: ${node.dependencies.size}`);

      if (node.reactivity.signals.size > 0) {
        console.log(
          `  Signals: ${Array.from(node.reactivity.signals.keys()).join(', ')}`,
        );
      }
      if (node.reactivity.computed.size > 0) {
        console.log(
          `  Computed: ${Array.from(node.reactivity.computed.keys()).join(', ')}`,
        );
      }
    }
    console.log('\n' + '━'.repeat(60) + '\n');
  }
}
