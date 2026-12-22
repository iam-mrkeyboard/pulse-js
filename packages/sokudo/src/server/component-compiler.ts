// ============================================================================
// FILE: src/server/compiler/component-compiler.ts
// Extracted from dev-server.ts - Component module compilation
// ============================================================================

import path from 'node:path';
import { createHash } from 'node:crypto';
import type { SokudoConfig } from '../bundler/types';
import { compileScript, type CompiledScript } from './script-compiler';
import { TemplateTransformer, type TransformedTemplate } from './template-transformer';
import { TemplateCodegen } from './template-codegen';
import { CSSScoper } from '../bundler/compiler/css-scoper';
import { UnifiedParser } from '../bundler/compiler/unified-parser';
import { SourceError } from '../bundler/compiler/errors';
import type { ComponentAST } from '../bundler/types/ast';
import * as acorn from 'acorn';

export class ComponentCompiler {
  private config: SokudoConfig;
  private templateTransformer: TemplateTransformer;
  private unifiedParser: UnifiedParser;
  /**
   * Extract mode (strict style-src CSP): each file's scoped CSS and generated
   * style classes, by absolute file path, instead of <style> in the markup.
   */
  public readonly cssByFile = new Map<string, string>();
  /** Warnings already shown. A file is compiled for the server and for the browser. */
  private readonly warned = new Set<string>();

  constructor(config: SokudoConfig, templateTransformer = new TemplateTransformer()) {
    this.config = config;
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
    const ast = this.unifiedParser.parse(content, filePath);
    try {
      return this.generate(filePath, content, ast);
    } catch (error) {
      throw ast.metadata.locate(error);
    }
  }

  private generate(filePath: string, content: string, ast: ComponentAST): string {
    const baseName = path.basename(filePath, '.pulse').replace(/[^a-zA-Z0-9_$]/g, '_').replace(/^(?=\d)/, '_');
    const script: CompiledScript = ast.script.type === 'valid' ? compileScript(ast.script.code, ast.script.ast)
      : { imports: [], components: [], bindings: new Map(), body: '', runtime: new Set(), functions: new Map() };
    const { bindings } = script;
    const template = ast.template.type === 'valid' ? ast.template.code : '';
    const styles = ast.styles.type === 'valid' ? ast.styles.code.trim() : '';

    // Scope id (CSS scope class + expression tag): hash of the file's path relative
    // to the project root plus its content. Unique for same-named components in
    // different folders, stable across builds of the same source.
    const scopeId = `data-v-${ComponentCompiler.scopeHash(filePath, content, this.config?.root)}`;
    const scopedStyles = styles ? new CSSScoper().scope(styles, scopeId, template) : '';

    const tag = scopeId.slice('data-v-'.length);
    const compiled = this.templateTransformer.transform(ast.template.type === 'valid' ? ast.template.ast : { type: 'element', tag: 'root', children: [] }, {
      bindings, tag, components: script.components,
      // {title} means {props.title} in a component whose script declares nothing. Nothing passes props to a page.
      namesAreProps: !this.isPage(filePath) && [...bindings.values()].every(({ kind }) => kind === 'import' || kind === 'runtime'),
    });
    const { handlers, events, styleRules } = compiled;
    this.warnAboutStaleNames(ast, script, compiled);

    const extract = this.templateTransformer.extractStyles;
    if (extract) this.cssByFile.set(path.resolve(filePath), [scopedStyles, ...styleRules].filter(Boolean).join('\n'));
    // Without extraction the scoped CSS goes inside the root element, after the
    // content (paths index from the start). It used to be a sibling of the root,
    // which the component never returned: the CSS was silently dropped.
    const css = scopedStyles && !extract ? `<style>${scopedStyles}</style>` : '';
    const html = `<div class="${scopeId} pulse-component-${baseName.toLowerCase()}">${compiled.html}${css}</div>`;

    // The template as code. Its server argument is the element to hydrate.
    const named = (...kinds: string[]) => [...bindings].filter(([, { kind }]) => kinds.includes(kind)).map(([name]) => name);
    const codegen = new TemplateCodegen(tag, new Set(named('signal', 'memo', 'selector')), named('prop'));
    const root = codegen.root({ ...compiled, html }, '_$h');
    if (script.body.includes('_$prop(')) codegen.use('_$prop');
    if (script.body.includes('_$memo(')) codegen.use('_$memo');

    // Event types beyond the runtime's default delegated set.
    const DEFAULT_EVENTS = new Set(['click', 'input', 'change', 'submit', 'keydown', 'keyup', 'focus', 'blur']);
    const extraEvents = [...events].filter((event) => !DEFAULT_EVENTS.has(event));
    const delegate = extraEvents.length ? `${codegen.use('_$delegate')}(${JSON.stringify(extraEvents)});\n` : '';

    const runtime = new Set([...script.runtime, ...compiled.runtime]);
    const imports = [...(runtime.size ? [`import { ${[...runtime].join(', ')} } from 'sokudo/runtime';`] : []), ...script.imports];
    let name = baseName;
    while (runtime.has(name) || bindings.get(name)?.kind === 'import' || bindings.get(name)?.kind === 'runtime' || !isFunctionName(name)) name += '_';

    const table = [
      // Delegated events look handlers up here. The markup refers to them as "<tag>:<index>".
      handlers.length ? `${root.node}.__px = { t: '${tag}', x: [${handlers.join(', ')}] };\n` : '',
      compiled.namedHandlers ? `${root.node}.__pulseHandlers = { ${named('function').join(', ')} };\n` : '',
    ].join('');
    return `${imports.join('\n')}
${codegen.imports()}
${codegen.templates.join('')}${delegate}
export default function ${name}(props) {
  props = props || {};
  const _$h = props._hydrationNode;
${script.body.trim() ? `${script.body}\n;` : ''}${root.code}${table}  return ${root.node};
}
`;
  }

  private isPage(filePath: string): boolean {
    const { root, pages } = this.config;
    return !!pages?.dir && path.resolve(filePath).startsWith(path.resolve(root || '.', pages.dir) + path.sep);
  }

  /** `{count}` with `let count = 0` and a button that does `count++` keeps showing 0. */
  private warnAboutStaleNames(ast: ComponentAST, script: CompiledScript, template: TransformedTemplate) {
    const stale: [name: string, at: number, section: 'script' | 'template'][] = [...template.changed].map(([name, at]) => [name, at, 'template']);
    // The functions that event handlers call, and what those call. The set grows while it is read.
    const called = new Set(template.handlerNames);
    for (const name of called) {
      const { uses, changes } = script.functions.get(name) ?? {};
      uses?.forEach((used) => called.add(used));
      changes?.forEach((at, changed) => stale.push([changed, at, 'script']));
    }
    for (const [name, at, section] of stale) {
      if (!template.shown.has(name)) continue;
      const message = `${name} changes here, but it is not a signal, so the page keeps showing the first value. Use const [${name}, set${name[0].toUpperCase()}${name.slice(1)}] = createSignal(…)`;
      const error = ast.metadata.locate(new SourceError(message, at, section)) as Error;
      if (this.warned.has(error.message)) continue;
      this.warned.add(error.message);
      console.warn(`⚠ ${error.message.replace('Sokudo Error: ', '')}`);
    }
  }
}

/** Whether a function can have this name: a page can be called new.pulse. */
function isFunctionName(name: string): boolean {
  try {
    acorn.parse(`function ${name}() {}`, { ecmaVersion: 'latest', sourceType: 'module' });
    return true;
  } catch {
    return false;
  }
}
