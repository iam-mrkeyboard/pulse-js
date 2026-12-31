// ============================================================================
// FILE: src/server/compiler/component-compiler.ts
// Extracted from dev-server.ts - Component module compilation
// ============================================================================

import path from 'node:path';
import { createHash } from 'node:crypto';
import type { SokudoConfig } from '../bundler/types';
import { compileScript, type CompiledScript } from './script-compiler';
import { constantText } from './expression';
import { TemplateTransformer, type Block, type TransformedTemplate } from './template-transformer';
import { TemplateCodegen } from './template-codegen';
import { scopeCss, scopeDeclarations, type ScopedCss } from '../bundler/compiler/scope-css';
import { UnifiedParser } from '../bundler/compiler/unified-parser';
import { twinProblem, withoutEnding } from '../bundler/component-files';
import { SourceError } from '../bundler/compiler/errors';
import { CALLING, TOUCH } from './changes';
import { findState, type PlainState } from './plain-state';
import { INSIDE, OLD, TARGETS } from './scope';
import type { ComponentAST } from '../bundler/types/ast';
import * as acorn from 'acorn';

export class ComponentCompiler {
  private config: SokudoConfig;
  private templateTransformer: TemplateTransformer;
  private unifiedParser: UnifiedParser;
  /** The CSS of each compiled file, by its absolute path. It is not in the component's code. */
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

  /** `wrap` gives the expression to export for the component, which is the function `name`. */
  public async compile(filePath: string, content: string, wrap?: (name: string) => string): Promise<string> {
    const ast = this.unifiedParser.parse(content, filePath);
    try {
      const problem = twinProblem(filePath);
      if (problem) throw new SourceError(problem);
      return this.generate(filePath, content, ast, wrap);
    } catch (error) {
      throw ast.metadata.locate(error);
    }
  }

  private generate(filePath: string, content: string, ast: ComponentAST, wrap?: (name: string) => string): string {
    const baseName = withoutEnding(path.basename(filePath)).replace(/[^a-zA-Z0-9_$]/g, '_').replace(/^(?=\d)/, '_');
    const source = ast.script.type === 'valid' ? ast.script : { code: '', ast: { type: 'Program', start: 0, end: 0, body: [] } };
    let script = compileScript(source.code, source.ast);
    // Names the component in handlers and CSS: unique for same-named files in different
    // folders, and the same in every build of the same source.
    const tag = ComponentCompiler.scopeHash(filePath, content, this.config?.root);
    const scope = `s-${tag}`;
    const styles: ScopedCss = ast.styles.type === 'valid' ? scopeCss(ast.styles.code, scope) : { css: '', usesScope: false, keyframes: new Set(), warnings: [] };
    for (const warning of styles.warnings) this.warn(ast.metadata.locate(warning) as Error);

    const template = ({ bindings, components, usesSignals }: CompiledScript, plain?: PlainState) => this.templateTransformer.transform(ast.template.type === 'valid' ? ast.template.ast : { type: 'element', tag: 'root', children: [] }, {
      bindings, tag, components, usesSignals, plain,
      scope: styles.usesScope ? scope : '',
      declarations: (css) => scopeDeclarations(css, styles.keyframes, scope),
      // {title} means {props.title} in a component whose script declares nothing. Nothing passes props to a page.
      namesAreProps: !this.isPage(filePath) && [...bindings.values()].every(({ kind }) => kind === 'import' || kind === 'runtime'),
    });
    let compiled = template(script);
    // Which plain variables are state depends on what the template does with them.
    const plain = script.usesSignals ? null : findState(source.ast, script.references, script.bindings, script.declarations, compiled.uses, compiled.expressions, passesValues(compiled));
    if (plain?.state.size || plain?.follows.size || plain?.followsInside) {
      script = compileScript(source.code, source.ast, plain);
      compiled = template(script, plain);
    }
    const { bindings } = script;
    const { handlers, events, eventsInRanges, styleRules } = compiled;
    this.warnAboutStaleNames(ast, script, compiled);
    this.warnAboutPageTags(ast);
    for (const warning of [...(ast.template.type === 'valid' ? ast.template.warnings : []), ...compiled.warnings, ...script.warnings]) this.warn(ast.metadata.locate(warning) as Error);

    this.cssByFile.set(path.resolve(filePath), [styles.css, ...styleRules].filter(Boolean).join('\n'));

    // The template as code. Its server argument is the first node to hydrate.
    const named = (...kinds: string[]) => [...bindings].filter(([, { kind }]) => kinds.includes(kind)).map(([name]) => name);
    const codegen = new TemplateCodegen(new Set(named('signal', 'memo', 'selector')), named('prop'), plain?.followsInside);
    const root = codegen.root(compiled, '_$h');
    const code = [script.body, ...compiled.handlers, root.code, ...codegen.templates].join('\n');
    for (const helper of ['_$prop', '_$memo', '_$const', '_$made', '_$when', INSIDE, TOUCH, CALLING]) if (code.includes(`${helper}(`)) codegen.use(helper);

    // The page listens for these. Those that do not bubble are listed apart.
    const [bubbling, others] = [false, true].map((other) => JSON.stringify([...events].filter((event) => NOT_BUBBLING.has(event) === other)));
    const around = eventsInRanges ? `, ${codegen.use('_$around')}` : '';
    const delegate = events.size ? `${codegen.use('_$delegate')}(${bubbling}${others !== '[]' || around ? `, ${others}` : ''}${around});\n` : '';

    const runtime = new Set([...script.runtime, ...compiled.runtime]);
    const imports = [...(runtime.size ? [`import { ${[...runtime].join(', ')} } from 'sokudo/runtime';`] : []), ...script.imports];
    let name = baseName;
    while (runtime.has(name) || bindings.get(name)?.kind === 'import' || bindings.get(name)?.kind === 'runtime' || !isFunctionName(name)) name += '_';

    // Delegated events look handlers up here. The markup refers to them as "<tag>:<index>".
    const table = handlers.length ? `const _$x = { t: '${tag}', x: [${handlers.join(', ')}] };\n` : '';
    // What assignments to state inside a pattern or a larger expression need.
    const written = `${script.body}${table}${root.code}${codegen.templates.join('')}`;
    const targets = new Set(Array.from(written.matchAll(/_\$to\.([\w$]+)/g), (match) => match[1]));
    const helpers = `${written.includes(OLD) ? `let ${OLD};\n` : ''}${targets.size ? `const ${TARGETS} = { ${[...targets].map((target) => `set ${target}(_$v) { ${(bindings.get(target) as { setter: string }).setter}(_$v); }`).join(', ')} };\n` : ''}`;
    const onRoot = table && `${root.node}.__px = _$x;\n`;
    return `${imports.join('\n')}
${codegen.imports()}
${codegen.templates.join('')}${delegate}
${wrap ? '' : 'export default '}function ${name}(props) {
  props = props || {};
  const _$h = props._hydrationNode;
${helpers}${script.body.trim() ? `${script.body}\n;` : ''}${table}${root.code}${onRoot}  return ${root.result};
}
${wrap ? `export default ${wrap(name)};\n` : ''}`;
  }

  private isPage(filePath: string): boolean {
    const { root, pages } = this.config;
    return !!pages?.dir && path.resolve(filePath).startsWith(path.resolve(root || '.', pages.dir) + path.sep);
  }

  /** `{count}` that keeps showing the first value: what changes is not state. */
  private warnAboutStaleNames(ast: ComponentAST, script: CompiledScript, template: TransformedTemplate) {
    const { bindings } = script;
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
      const { from } = bindings.get(name) as { from?: string };
      const message = script.usesSignals ? `${name} changes here, but it is not a signal, so the page keeps showing the first value. Use const [${name}, set${name[0].toUpperCase()}${name.slice(1)}] = createSignal(…), or write the whole component without createSignal, createMemo and createSelector: then every let is state`
        : `${name} changes here, but it is declared with ${from ?? 'function'}, so the page keeps showing the first value. Use let`;
      this.warn(ast.metadata.locate(new SourceError(message, at, section)) as Error);
    }
  }

  /** The parser keeps what is in a <body>, and not the tag. */
  private warnAboutPageTags(ast: ComponentAST) {
    const tags = ast.template.type === 'valid' ? ast.template.pageTags.sort((a, b) => a.at! - b.at!) : [];
    if (!tags.length) return;
    const names = tags.map(({ tag }) => `<${tag!.toLowerCase()}>`);
    const lost = tags.flatMap(({ attributes }, i) => attributes!.size ? [`${[...attributes!.keys()].join(' and ')} on ${names[i]}`] : []);
    const left = names.length > 1 ? 'the ones here are left out' : `the ${names[0]} here is left out`;
    const message = `Sokudo writes <html>, <head> and <body> itself, so ${left}${lost.length ? `, with ${lost.join(' and ')}` : ''}. A page is only what goes inside <body>`;
    this.warn(ast.metadata.locate(new SourceError(message, tags[0].at)) as Error);
  }

  private warn({ message }: Error) {
    if (this.warned.has(message)) return;
    this.warned.add(message);
    console.warn(`⚠ ${message.replace('Sokudo Error: ', '')}`);
  }
}

/** Whether the template gives a component something that could be an object, or markup, which can show one. */
function passesValues({ ops }: Block): boolean {
  return ops.some((op) => (op.type === 'component' && (!!op.children || op.props.some(({ code }) => code && !constantText(code))))
    || (op.type === 'list' && passesValues(op.row)) || (op.type === 'show' && (passesValues(op.branch) || (!!op.otherwise && passesValues(op.otherwise))))
    || (op.type === 'slot' && !!op.fallback && passesValues(op.fallback)));
}

/** Events that stay on their own element. */
const NOT_BUBBLING = new Set(['focus', 'blur', 'mouseenter', 'mouseleave', 'pointerenter', 'pointerleave', 'load', 'error', 'scroll', 'toggle', 'invalid']);

/** Whether a function can have this name: a page can be called new.soku. */
function isFunctionName(name: string): boolean {
  try {
    acorn.parse(`function ${name}() {}`, { ecmaVersion: 'latest', sourceType: 'module' });
    return true;
  } catch {
    return false;
  }
}
