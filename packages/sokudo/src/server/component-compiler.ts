// ============================================================================
// FILE: src/server/compiler/component-compiler.ts
// Extracted from dev-server.ts - Component module compilation
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { SokudoConfig } from '../bundler/types';
import { compileScript, scriptFunctions, type CompiledScript, type OtherFiles } from './script-compiler';
import { constantText } from './expression';
import { TemplateTransformer, type Block, type TransformedTemplate } from './template-transformer';
import { TemplateCodegen } from './template-codegen';
import { templateMistakes } from './template-mistakes';
import { scopeCss, scopeDeclarations, type ScopedCss } from '../bundler/compiler/scope-css';
import { splitSections, stripRawContent } from '../bundler/compiler/sections';
import { UnifiedParser } from '../bundler/compiler/unified-parser';
import { isComponentFile, twinProblem, withoutEnding } from '../bundler/component-files';
import { SourceError, findLine, shownPath } from '../bundler/compiler/errors';
import { findState, type PlainState, type TemplateExpression, type TemplateUse } from './plain-state';
import { canRunLater } from './later';
import { resolveFile } from './packages';
import { PropsRead, propsIn } from './props-read';
import { CALLED, OLD, TARGETS, declaredIn, isImported, isShared, runtimeApi, type Bindings } from './scope';
import { sharedModule, sharedNames, usedOutside, type SharedFile } from './shared-state';
import { isRuntime } from './sokudo-plugin';
import type { ComponentAST } from '../bundler/types/ast';
import * as acorn from 'acorn';

export class ComponentCompiler {
  private config: SokudoConfig;
  private templateTransformer: TemplateTransformer;
  private unifiedParser: UnifiedParser;
  /** The CSS of each compiled file, by its absolute path. It is not in the component's code. */
  public readonly cssByFile = new Map<string, string>();
  /** Call `check` when the components of a page are compiled. */
  public readonly props = new PropsRead();
  /** Warnings already shown. A file is compiled for the server and for the browser. */
  private readonly warned = new Set<string>();
  /** What the files that others import from share, with the content that this is for. */
  private readonly shared = new Map<string, { content: string; names: SharedFile['names'] }>();

  /** `isDev`: what it compiles for the browser is not what visitors get, and can be larger to say more. */
  constructor(config: SokudoConfig, templateTransformer = new TemplateTransformer(), private readonly isDev = false) {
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

  /** `server` is given for a page that is rendered now, and not for the browser. */
  public async compile(filePath: string, content: string, server?: ServerCode): Promise<string> {
    const ast = this.unifiedParser.parse(content, filePath);
    try {
      const problem = twinProblem(filePath, this.config.root);
      if (problem) throw new SourceError(problem);
      return this.generate(filePath, content, ast, server);
    } catch (error) {
      throw ast.metadata.locate(error);
    }
  }

  private generate(filePath: string, content: string, ast: ComponentAST, server?: ServerCode): string {
    const baseName = withoutEnding(path.basename(filePath)).replace(/[^a-zA-Z0-9_$]/g, '_').replace(/^(?=\d)/, '_');
    const source = ast.script.type === 'valid' ? ast.script : { code: '', ast: { type: 'Program', start: 0, end: 0, body: [] } };
    const files: OtherFiles = { shares: sharedNames(ast), from: (statement) => this.sharedBy(statement, filePath), checksCalls: this.isDev || !!server };
    if (files.shares) return this.generateShared(filePath, ast, files, server);
    let script = compileScript(source.code, source.ast, undefined, files);
    const from = script.usesSignals && [...script.bindings].find(([, binding]) => isShared(binding));
    if (from) refuseSignals(script, `${from[0]} comes from a file that shares state. A component that uses it declares`);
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
      namesAreProps: !this.isPage(filePath) && [...bindings.values()].every((binding) => isImported(binding) || binding.kind === 'runtime'),
    });
    if (ast.template.type === 'valid') {
      // First, as they can be the reason for an error.
      const runtime = [...script.bindings].flatMap(([name, { kind }]) => (kind === 'runtime' ? name : []));
      for (const warning of [...ast.template.warnings, ...templateMistakes(ast.template.ast, ast.template.code, [...script.components, ...runtime], [...script.componentFiles.keys()].filter((name) => !script.components.includes(name)))]) this.warn(ast.metadata.locate(warning) as Error);
    }
    let compiled = template(script);
    // Which plain variables are state depends on what the template does with them.
    const plain = script.usesSignals ? null : findState(source.ast, script.references, script.bindings, script.declarations, compiled.uses, compiled.expressions, passesValues(compiled));
    if (plain?.state.size || plain?.follows.size || plain?.followsInside) {
      script = compileScript(source.code, source.ast, plain, files);
      compiled = template(script, plain);
    }
    const { bindings } = script;
    const { handlers, events, eventsInRanges, styleRules } = compiled;
    this.warnAboutStaleNames(ast, script, compiled);
    this.warnAboutPageTags(ast);
    for (const warning of [...compiled.warnings, ...script.warnings]) this.warn(ast.metadata.locate(warning) as Error);

    this.cssByFile.set(path.resolve(filePath), [styles.css, ...styleRules].filter(Boolean).join('\n'));
    if (server) this.noteProps(filePath, ast, script, compiled);

    // The template as code. Its server argument is the first node to hydrate.
    const named = (...kinds: string[]) => [...bindings].filter(([, { kind }]) => kinds.includes(kind)).map(([name]) => name);
    const codegen = new TemplateCodegen(new Set(named('signal', 'memo', 'selector')), named('prop'), plain?.followsInside);
    const root = codegen.root(compiled, '_$h');
    const code = [script.body, ...compiled.handlers, root.code, ...codegen.templates].join('\n');
    const start = codegen.useIn(code);

    // The page listens for these.
    const around = eventsInRanges ? `, ${codegen.use('_$around')}` : '';
    const delegate = events.size ? `${codegen.use('_$delegate')}(${JSON.stringify([...events])}${around});\n` : '';

    const runtime = new Set([...script.runtime, ...compiled.runtime]);
    const imports = [...(runtime.size ? [`import { ${[...runtime].join(', ')} } from 'sokudo/runtime';`] : []), ...script.imports];
    let name = baseName;
    while (runtime.has(name) || isImported(bindings.get(name)) || bindings.get(name)?.kind === 'runtime' || !isFunctionName(name)) name += '_';

    // Delegated events look handlers up here. The markup refers to them as "<tag>:<index>".
    const table = handlers.length ? `const _$x = { t: '${tag}', x: [${handlers.join(', ')}] };\n` : '';
    const helpers = assignHelpers(`${script.body}${table}${root.code}${codegen.templates.join('')}`, bindings);
    const onRoot = table && `${root.node}.__px = _$x;\n`;
    return `${imports.join('\n')}
${codegen.imports()}
${codegen.templates.join('')}${start}${delegate}
${server ? '' : 'export default '}function ${name}(props) {
  props = props || {};
  const _$h = props._hydrationNode;
${helpers}${script.body.trim() ? `${script.body}\n;` : ''}${table}${root.code}${onRoot}  return ${root.result};
}
${server ? `export default ${server.component(name)};\n` : ''}`;
  }

  /** Whether something in this file can happen after its script ran, without an event of the page. */
  public canRunLater(filePath: string, content: string): boolean {
    const { script: setup, template: markup } = splitSections(content);
    // Reading the markup takes most of the time, and it only matters when a function can come from it.
    if (markup && !/=>|\bfunction\b/.test(markup)) {
      const program: any = acorn.parse(setup, { ecmaVersion: 'latest', sourceType: 'module' });
      const wordsIn = (text: string) => new Set(text.match(/(?<![\w$.])[A-Za-z_$][\w$]*/g));
      // `<Card run={go} />`: a component gets the function. In `{go()}` it runs now.
      const given = wordsIn(markup.replace(/[\w$]+\s*\(/g, ''));
      if (!scriptFunctions(program).some(([name]) => given.has(name))) {
        const named = wordsIn((stripRawContent(markup).match(/\{[^{}]*\}/g) ?? []).join('\n').replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, ''));
        const script = compileScript(setup, program, undefined, { shares: null, from: (statement) => this.sharedBy(statement, filePath) });
        if (!script.usesSignals && !canRunLater(program, script, findState(program, script.references, script.bindings, script.declarations, [], [], true), [], named)) return false;
      }
    }
    const found = this.read(filePath, content);
    if (!found) return false;
    const { program, script, expressions } = found;
    return script.usesSignals || canRunLater(program, script, findState(program, script.references, script.bindings, script.declarations, found.uses, expressions, true), expressions);
  }

  /** The names in a script that follow state or props, for `sokudo convert`. */
  public namesThatFollow(filePath: string, content: string): Set<string> {
    const found = this.read(filePath, content);
    if (!found) return new Set();
    const { program, script, expressions } = found, uses = [...found.uses, ...[...script.bindings.keys()].map((name) => ({ name, seen: true, write: false }))];
    const { follows } = findState(program, script.references, script.bindings, script.declarations, uses, expressions, true);
    return new Set([...follows.keys()].flatMap(({ id }) => declaredIn(id).map(({ name }) => name)));
  }

  /** What `findState` needs to know about a file. */
  private read(filePath: string, content: string): { program: any; script: CompiledScript; uses: TemplateUse[]; expressions: TemplateExpression[] } | undefined {
    const ast = this.unifiedParser.parse(content, filePath);
    if (ast.script.type !== 'valid') return;
    const { code, ast: program } = ast.script, files: OtherFiles = { shares: sharedNames(ast), from: (statement) => this.sharedBy(statement, filePath) };
    const script = compileScript(code, program, undefined, files), { bindings, components, usesSignals } = script;
    if (usesSignals) return { program, script, uses: [], expressions: [] };
    if (files.shares) return { program, script, uses: usedOutside(files.shares), expressions: [] };
    const { uses, expressions } = this.templateTransformer.transform(ast.template.type === 'valid' ? ast.template.ast : { type: 'element', tag: 'root', children: [] }, {
      bindings, tag: '', components, usesSignals, scope: '', declarations: (css) => css, namesAreProps: false,
    });
    return { program, script, uses, expressions };
  }

  /** What a component reads of its props, and what it gives to others. */
  private noteProps(filePath: string, ast: ComponentAST, script: CompiledScript, { expressions, readProps, givenProps, slots }: TransformedTemplate) {
    const reads = propsIn([...script.references, ...expressions.flatMap(({ references }) => references)]);
    if ([...script.bindings.values()].some((binding) => binding.kind === 'prop' && binding.prop === 'children') || reads?.has('children')) slots.add('');
    this.props.add(path.resolve(filePath), { props: reads && new Set([...reads, ...readProps]), slots }, givenProps.flatMap(({ at, ...given }) => {
      const to = script.componentFiles.get(given.tag);
      return to ? { ...given, to, warn: (message: string) => this.warn(ast.metadata.locate(new SourceError(message, at)) as Error) } : [];
    }));
  }

  /** The module of a file with only a <script> that shares state. */
  private generateShared(filePath: string, ast: ComponentAST, files: OtherFiles, server?: ServerCode): string {
    const { code, ast: program } = ast.script as { code: string; ast: any }, shares = files.shares!;
    if (this.isPage(filePath)) throw new SourceError(`this file shares state, so it is not a page. Move it out of ${this.config.pages.dir}, or add what the page shows`);
    if (ast.styles.type === 'valid') throw new SourceError('this file shares state and has no elements, so there is nothing to style here. Move the <style> to a component');
    let script = compileScript(code, program, undefined, files);
    if (script.usesSignals) refuseSignals(script, 'a file that shares state declares');
    const plain = findState(program, script.references, script.bindings, script.declarations, usedOutside(shares), [], true);
    script = compileScript(code, program, plain, files);
    for (const warning of script.warnings) this.warn(ast.metadata.locate(warning) as Error);
    this.cssByFile.set(path.resolve(filePath), '');

    const codegen = new TemplateCodegen();
    const start = codegen.useIn(script.body), imports = [...(script.runtime.size ? [`import { ${[...script.runtime].join(', ')} } from 'sokudo/runtime';`] : []), ...script.imports];
    return `${imports.join('\n')}\n${codegen.imports()}${start}${sharedModule(shares, script.bindings, assignHelpers(script.body, script.bindings) + script.body, server?.shared)}`;
  }

  /** The file that an import takes names from, when it is a component or shares state. */
  private sharedBy({ source }: any, from: string): SharedFile | undefined {
    return !isRuntime(source.value) ? this.sharedFile(source.value, path.dirname(path.resolve(from))) : undefined;
  }

  /** Where the file is that an import means, when that shares state. Throws when it cannot be imported like this. */
  public sharedPath(name: string, importer: string, folder: string, isLate: boolean): string | undefined {
    const shared = this.sharedFile(name, folder);
    if (!shared?.names) return;
    if (isComponentFile(importer) && !isLate) return fs.realpathSync(shared.path);
    const at = findLine(importer, name), place = at ? ` (${shownPath(importer)}:${at.line}:${at.column})` : '';
    throw new Error(`${isLate ? `${shared.name} shares state, so it cannot be loaded later. Import it at the top of the script: import { ${[...shared.names.keys()][0]} } from '${name}'`
      : `${path.basename(importer)} cannot import from ${shared.name}, because a page only follows state in .soku files. Put this code in a .soku file too, in a <script>`}${place}`);
  }

  private sharedFile(name: string, folder: string): SharedFile | undefined {
    const file = /^\.\.?\//.test(name) ? path.resolve(folder, name) : resolveFile(name, folder, path.resolve(this.config.root));
    if (!file || !isComponentFile(file) || !fs.existsSync(file)) return;
    const content = fs.readFileSync(file, 'utf8');
    let known = this.shared.get(file);
    if (known?.content !== content) {
      let names: SharedFile['names'] = null;
      // Its own mistakes are shown when it is compiled itself.
      if (/\bexport\b/.test(content)) try { names = sharedNames(this.unifiedParser.parse(content, file)); } catch { return; }
      this.shared.set(file, known = { content, names });
    }
    return { path: file, name: path.basename(file), names: known.names };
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

/** Code with signals does not follow what changes inside an object, so the page would show old data. */
function refuseSignals({ references, bindings }: CompiledScript, why: string): never {
  const { name, node } = references.find(({ node }) => /^create(Signal|Memo|Selector)$/.test(runtimeApi(node, bindings) ?? ''))!;
  throw new SourceError(`${why} its own state with let, and not with ${name}: let count = 0. A const that is made from it follows it`, node.start, 'script');
}

/** How the server runs the code of a file. */
export interface ServerCode {
  /** The expression to export for a component, which is the function `name`. */
  component(name: string): string;
  /** The function that runs a file with shared state. */
  shared: string;
}

/** A prop is its value, so `value()` calls what is in it (#273). The error of a browser would show compiled code. */
const CHECK = `const ${CALLED} = (_$v, _$p) => {
  if (typeof _$v === 'function') return _$v;
  const _$h = _$v == null ? _$v : typeof _$v === 'string' ? JSON.stringify(_$v.length > 40 ? _$v.slice(0, 40) + '…' : _$v) : Array.isArray(_$v) ? 'a list' : typeof _$v === 'object' ? 'an object' : String(_$v);
  throw new TypeError(_$p + ' is a prop, and holds ' + _$h + ', not a function. ' + (_$v == null ? 'If it does not have to be passed, write ' + _$p + '?.()' : 'Write ' + _$p + ', without ()'));
};
`;

/** What calls of props, and assignments to state inside a pattern or a larger expression, need. */
function assignHelpers(code: string, bindings: Bindings): string {
  const targets = new Set(Array.from(code.matchAll(/_\$to\.([\w$]+)/g), (match) => match[1]!));
  const setters = [...targets].map((target) => `set ${target}(_$v) { ${(bindings.get(target) as { setter: string }).setter}(_$v); }`);
  return `${code.includes(`${CALLED}(`) ? CHECK : ''}${code.includes(OLD) ? `let ${OLD};\n` : ''}${setters.length ? `const ${TARGETS} = { ${setters.join(', ')} };\n` : ''}`;
}

/** Whether the template gives a component something that could be an object, or markup, which can show one. */
function passesValues({ ops }: Block): boolean {
  return ops.some((op) => (op.type === 'component' && (!!op.children || !!op.slots || op.props.some(({ code }) => code && !constantText(code))))
    || (op.type === 'list' && passesValues(op.row)) || (op.type === 'show' && (passesValues(op.branch) || (!!op.otherwise && passesValues(op.otherwise))))
    || (op.type === 'slot' && !!op.fallback && passesValues(op.fallback)));
}

/** Whether a function can have this name: a page can be called new.soku. */
function isFunctionName(name: string): boolean {
  try {
    acorn.parse(`function ${name}() {}`, { ecmaVersion: 'latest', sourceType: 'module' });
    return true;
  } catch {
    return false;
  }
}
