// ============================================================================
// FILE: src/server/ssr.ts - FIXED
// ============================================================================

import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { PropertySymbol } from 'happy-dom';
import { isComponentFile } from '../bundler/component-files';
import { bundleProblems } from '../bundler/compiler/errors';
import { type SokudoConfig } from '../bundler/types';
import fs from 'node:fs';
import path from 'node:path';
import { type ComponentCompiler } from './component-compiler';
import { isDataName } from './css-as-data';
import { CssFiles, joinCss } from './css-files';
import type { DevError } from './error-overlay';
import { misplacedIn, rejectsText } from './html-nesting';
import { sokudoPlugin } from './sokudo-plugin';
import { isDeclaration, splitDeclarations, styleClass } from './template-transformer';

/**
 * Register happy-dom DOM globals once for SSR, but keep Bun's own networking /
 * stream globals. happy-dom replaces Response/Request/Headers/fetch, which made
 * Bun.serve reject the dev server's responses ("Expected a Response object").
 */
const KEEP_NATIVE = [
  'Response', 'Request', 'Headers', 'fetch', 'FormData', 'Blob', 'File',
  'ReadableStream', 'WritableStream', 'TransformStream', 'WebSocket',
  'URL', 'URLSearchParams', 'AbortController', 'AbortSignal',
  'TextEncoder', 'TextDecoder',
] as const;

/**
 * happy-dom drops a style with a value it does not know, such as `oklch(…)` or `clamp(…)`.
 * Keep what the page writes, and leave it to the browser what it means.
 */
function keepStyles() {
  const styles = Object.getPrototypeOf(document.createElement('i').style), { set, get } = Object.getOwnPropertyDescriptor(styles, 'cssText')!, { setProperty, getPropertyValue } = styles;
  if (KEPT in styles) return;
  const starts = (name: string) => new RegExp(`^${RegExp.escape(name)}\\s*:`, 'i'), written = (el: Element) => splitDeclarations(el.getAttribute('style') ?? '');
  const write = (el: Element, declarations: string[]) => {
    const text = declarations.filter(isDeclaration).join('; ');
    if (text) el.setAttribute('style', text);
    else el.removeAttribute('style');
  };
  Object.defineProperties(styles, {
    [KEPT]: { value: true },
    cssText: { configurable: true, get, set(text) {
      const el = this[PropertySymbol.element];
      if (el) write(el, splitDeclarations(String(text)));
      else set!.call(this, text);
    } },
    setProperty: { configurable: true, writable: true, value(name: string, value: unknown, priority = '') {
      const el = this[PropertySymbol.element], text = String(value).trim(), start = starts(name);
      if (!el) return setProperty.call(this, name, value, priority);
      // It cannot add another property, and !important is only for `priority`.
      if (text && (!isDeclaration(`${name}: ${text}`) || /!\s*important$/i.test(text))) return;
      const others = written(el).filter((declaration) => !start.test(declaration));
      write(el, text ? [...others, `${name}: ${text}${priority && ' !important'}`] : others);
    } },
    getPropertyValue: { configurable: true, writable: true, value(name: string) {
      const el = this[PropertySymbol.element], found = el && written(el).find((declaration) => starts(name).test(declaration));
      return found ? found.replace(starts(name), '').replace(/\s*!\s*important$/i, '').trim() : getPropertyValue.call(this, name);
    } },
  });
}
const KEPT = Symbol('styles are kept as written');

/** There is nobody to answer while a page renders. Bun's own would wait for a key in the terminal. */
function askNobody() {
  Object.assign(globalThis, { alert() {}, confirm: () => false, prompt: () => null });
  // The one of happy-dom ends the build when the other server does not allow it.
  (navigator as any).sendBeacon = () => true;
}

export function ensureSSRDom(): void {
  askNobody();
  if (GlobalRegistrator.isRegistered) return keepStyles();
  const saved: Record<string, unknown> = {};
  for (const k of KEEP_NATIVE) saved[k] = (globalThis as any)[k];
  GlobalRegistrator.register();
  for (const k of KEEP_NATIVE) {
    if (saved[k] !== undefined) (globalThis as any)[k] = saved[k];
  }
  askNobody();
  keepStyles();
}

ensureSSRDom();

/**
 * What a form shows is kept in properties, which HTML text does not have. Write them as
 * attributes, so the page is right before its script runs, or without one.
 */
function writeFields(root: Element) {
  const toggle = (el: any, name: string) => { if (el[name] !== el.hasAttribute(name)) el.toggleAttribute(name, el[name]); };
  for (const el of root.querySelectorAll<any>('input, textarea, select, video, audio')) {
    if (el.localName === 'textarea') {
      // The HTML parser drops a first line break.
      if (el.value !== el.textContent) el.textContent = el.value.replace(/^\n/, '\n\n');
    } else if (el.localName === 'select') {
      // The first option is chosen without an attribute. (happy-dom has no selectedIndex in a cloned select.)
      const options: any[] = Array.from(el.options);
      if (options.some((option, i) => (i && option.selected) || option.hasAttribute('selected'))) options.forEach((option) => toggle(option, 'selected'));
    } else if (el.localName !== 'input') toggle(el, 'muted');
    else if (el.type === 'checkbox' || el.type === 'radio') toggle(el, 'checked');
    else if (el.type !== 'file' && el.value !== valueOf(el.getAttributeNames(), el)) el.setAttribute('value', el.value);
  }
}

/** The value of an input with only these attributes: a range without one is at its middle. */
function valueOf(attributes: string[], input: Element): string {
  const plain = document.createElement('input');
  for (const name of attributes) plain.setAttribute(name, input.getAttribute(name)!);
  return plain.value;
}

/**
 * What only matters after the HTML is written. A timer would keep the build running, and
 * the answer to a request comes too late. The browser runs the same code again.
 */
const LATER = ['setTimeout', 'setInterval', 'setImmediate', 'requestAnimationFrame', 'requestIdleCallback'];

/** A connection, a request or another thread that never opens. `states` are the names of its `readyState`. */
const closed = (methods: string, states = '', about = 'url') => {
  class Closed extends EventTarget {
    readyState = 0;
    constructor(first?: unknown) {
      super();
      (this as any)[about] = String(first);
    }
  }
  for (const name of methods.split(' ')) (Closed.prototype as any)[name] = () => {};
  states.split(' ').forEach((name, i) => { if (name) (Closed as any)[name] = (Closed.prototype as any)[name] = i; });
  return Closed;
};
const Port = closed('start postMessage close');
/**
 * What a page opens while it renders stays closed for the same reason. It would also be open for as long
 * as the build or `sokudo dev` runs, once for each time a page was rendered.
 */
const CLOSED = {
  WebSocket: closed('send close', 'CONNECTING OPEN CLOSING CLOSED'),
  EventSource: closed('close', 'CONNECTING OPEN CLOSED'),
  XMLHttpRequest: closed('open setRequestHeader overrideMimeType send abort getResponseHeader getAllResponseHeaders', 'UNSENT OPENED HEADERS_RECEIVED LOADING DONE'),
  BroadcastChannel: closed('postMessage close', '', 'name'),
  Worker: closed('postMessage terminate'),
  SharedWorker: class extends Port { port = new Port(); },
};

/**
 * Run `render` with timers that never fire, requests that never answer and connections that never open.
 * Microtasks run before it returns: what the script changed after something was rendered belongs in the HTML.
 */
function withoutLater<T>(render: () => T): T {
  const g = globalThis as any, saved: Record<string, unknown> = { queueMicrotask: g.queueMicrotask }, tasks: (() => void)[] = [];
  g.queueMicrotask = (task: () => void) => { tasks.push(task); };
  const others: Record<string, unknown> = { ...CLOSED, fetch: () => new Promise(() => {}) }, added: string[] = [];
  for (const name of [...LATER, ...Object.keys(others)]) {
    if (name in g) saved[name] = g[name];
    else added.push(name);
    g[name] = others[name] ?? (() => 0);
  }
  try {
    const result = render();
    for (const task of tasks) {
      try { task(); } catch (error) { console.error(error); }
    }
    return result;
  } finally {
    Object.assign(g, saved);
    for (const name of added) delete g[name];
  }
}

/**
 * A prop is its value, so `value()` calls what is in it. Bun then shows compiled code: "within(value(), 2)
 * is not a function. (In '…', 'within(value(), 2)' is 1)". `code` is the page, and says which names are props.
 */
function explain(error: unknown, code: string): unknown {
  const [, name, holds] = (error instanceof TypeError && /^(?:[\w$]+\()?([\w$]+)\(\)(?:, \d\))? is not a function.* is ([^]*)\)$/.exec(error.message)) || [];
  const isProp = name && new RegExp(`[\\s,]${name.replace(/\$/g, '\\$&')} = (?:\\(\\) => props\\[|[\\w$]+\\(props, )`).test(code);
  return isProp ? `${name} is a prop, and holds ${holds}, not a function. Write ${name}, without ()` : error;
}

/** Errors that do not stop the page go to the terminal. */
function withClearErrors<T>(code: string, run: () => T): T {
  const print = console.error;
  console.error = (...said) => print(...said.map((part) => explain(part, code)));
  try { return run(); } finally { console.error = print; }
}

/** The page or a component of it could not be compiled. `reasons` name their places. */
export class PageBuildError extends Error {
  constructor(public reasons: string[]) {
    super(reasons.join('\n'));
  }

  /** For the error page: the first reason that names a place, with the code there. */
  toDevError(root: string, page: string): DevError {
    for (const reason of this.reasons) {
      const [, message, name, line, column] = /^([^]*) \((.+?):(\d+):(\d+)\)$/.exec(reason) ?? [];
      const file = name && [path.resolve(name), path.resolve(root, name)].find((found) => fs.existsSync(found));
      if (!file) continue;
      const others = this.reasons.filter((other) => other !== reason);
      return { type: 'compile', message: [message, ...others].join('\n'), file: path.relative(root, file), line: Number(line), column: Number(column), code: fs.readFileSync(file, 'utf8') };
    }
    return { type: 'compile', message: this.message, file: page };
  }
}

/** A page threw while it rendered. A build and `sokudo dev` treat it the same. */
export class PageRenderError extends Error {
  /** The page can be sent empty, for its script to fill. Without a script, nothing ever would. */
  readonly accepted: boolean;
  private readonly reason: string;
  private readonly hint?: string;

  /** `file` is the page, from the project's root. */
  constructor(cause: any, private readonly file: string, hasScript: boolean, { build }: SokudoConfig) {
    const accepted = hasScript && build.ssrErrors === 'warn';
    const reason = `server rendering failed: ${String(cause?.message || cause).split('\n')[0]}`;
    const hint = accepted ? 'The page is empty until its script runs.' : hasScript ? "If the page can only run in a browser, set build.ssrErrors to 'warn'." : undefined;
    super(hint ? `${reason}. ${hint}` : reason, { cause });
    this.accepted = accepted;
    this.reason = reason;
    this.hint = hint;
    this.stack = cause?.stack;
  }

  /** For the error page. */
  toDevError(): DevError {
    return { type: 'runtime', message: this.reason, file: this.file, stack: this.stack, suggestion: this.hint };
  }
}

/**
 * Components inside each other. Deeper than this, they have no end: a browser does not nest
 * elements further than 512 either. An import alone says nothing: a comment can render its replies.
 */
const DEEPEST = 500, open: string[] = [];
/** The files that go around, once they were found. */
const endless: string[] = [];
(globalThis as any).__SOKUDO_COMPONENT__ = (Component: (props: any) => Node, file: string) => Object.defineProperty((props: any) => {
  if (open.length === DEEPEST && !endless.length) endless.push(...open.slice(open.lastIndexOf(file)), file);
  // Nothing more, also not beside it: two of them in each component would never finish.
  if (endless.length) return document.createComment('');
  open.push(file);
  try {
    return Component(props);
  } finally {
    open.pop();
  }
}, 'name', { value: Component.name });

/** A file that shares state runs when the page is imported, which is before it is rendered. */
(globalThis as any).__SOKUDO_SHARED__ = <T>(run: () => T): T => onServer(() => withoutLater(run));

/**
 * Run `fn` with the flag that tells the runtime it is on the server. Nothing in it waits: the dev
 * server can render several pages at a time, and they share this flag.
 */
function onServer<T>(fn: () => T): T {
  const g = globalThis as any, before = g.__SOKUDO_SSR__;
  g.__SOKUDO_SSR__ = true;
  try {
    return fn();
  } finally {
    g.__SOKUDO_SSR__ = before;
  }
}

/** The files a bundle was made of, each after the files it imports. */
function importOrder(meta: { inputs: Record<string, { imports: { path: string }[] }> }, entry: string): string[] {
  const inputs = new Map(Object.entries(meta.inputs).map(([file, { imports }]) => [path.resolve(file), imports.filter((found) => !isDataName(found.path))]));
  const order = new Set<string>(), seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const { path: imported } of inputs.get(file) ?? []) visit(path.resolve(imported));
    order.add(file);
  };
  visit(path.resolve(entry));
  return [...order];
}

/**
 * What a browser would move or drop when it parses this page. The compiler finds these in a
 * component. This finds a component in the wrong place, such as a <div> in a <p>.
 */
function misplaced(root: Element): string[] {
  const found = new Set<string>(), ancestors: string[] = [];
  const visit = (node: Node) => {
    const parent = ancestors[ancestors.length - 1];
    if (node.nodeType === 3 && rejectsText(parent) && /\S/.test((node as Text).data)) found.add(`the text "${(node as Text).data.trim().slice(0, 40)}" cannot be directly in <${parent}>`);
    if (node.nodeType !== 1) return;
    const tag = (node as Element).localName.toLowerCase(), wrong = misplacedIn(tag, ancestors);
    if (wrong) found.add(`<${tag}> cannot be inside <${wrong}>${tag === 'tr' && wrong === 'table' ? '. Write the <tbody> around it' : ''}`);
    ancestors.push(tag);
    node.childNodes.forEach(visit);
    ancestors.pop();
  };
  root.childNodes.forEach(visit);
  return [...found];
}

/** What a value without a text of its own gives: `{user}`, or a promise that nobody waited for. */
const NO_TEXT = /\[object (\w+)\]/;

/** Where the page shows one of those, and what to write instead. */
function withoutText(root: Element): string[] {
  const found = new Set<string>();
  const check = (text: string, where: string) => {
    const [shown, type] = NO_TEXT.exec(text) ?? [];
    if (shown) found.add(`${where} ${shown}. ${type === 'Promise' ? 'A promise has no value yet. Wait for it: load().then((answer) => { name = answer; })' : 'Show something in it, as in {user.name}'}`);
  };
  for (const el of root.querySelectorAll('*')) {
    for (const { name, value } of el.attributes) check(value, `${name} of <${el.localName}> is`);
    for (const node of el.childNodes) if (node.nodeType === 3) check((node as Text).data, `<${el.localName}> shows`);
  }
  return [...found];
}

/** What the page's script finds its nodes by. Without a script, it is only something to load. */
function removeMarkers(root: Node) {
  for (const node of [...root.childNodes]) {
    if (node.nodeType === 8 && /^(\[1?|\])?$/.test((node as Comment).data)) node.remove();
    else removeMarkers(node);
  }
  if (root.nodeType === 1) (root as Element).removeAttribute('data-p-key');
}

export interface RenderedPage {
  /** The page's markup, with hydration markers when it has a script. */
  html: string;
  /**
   * Its stylesheet. A page's own CSS comes after that of its components, so it wins when
   * both say something about an element.
   */
  css: string;
  /** The stylesheet again, when the page has imported CSS files, which can change. */
  restyle?: () => Promise<string>;
  /** Elements that a browser would put elsewhere, so the page's script would not find them. */
  misplaced?: string[];
  /** Places that show `[object Object]`. */
  withoutText?: string[];
}

/** The images, fonts and other files that pages use. */
export interface Assets {
  /** Where the browser finds the ones that code imports. Bun gives each a name with a hash. */
  folder: string;
  add(name: string, content: Blob): void;
  /** The URL of a file that imported CSS uses. */
  urlOf(file: string): string;
}

export class SSRRenderer {
  /**
   * `mode` is what a page reads from process.env.NODE_ENV, as in the browser. Bun's own choice
   * depends on its version. `done` keeps the code of each component, for a build: no file changes
   * in one, and most components are on many pages.
   */
  constructor(private config: SokudoConfig, private compiler: ComponentCompiler, private mode: 'development' | 'production' = 'production', private assets: Assets = { folder: '/assets/', add() {}, urlOf: (file) => file }, private done?: Map<string, Promise<string>>) {
    this.cssFiles = new CssFiles(path.resolve(config.root), (file) => assets.urlOf(file), (message) => {
      if (this.warned.has(message)) return;
      this.warned.add(message);
      console.warn(`⚠ ${message}`);
    });
  }

  private cssFiles: CssFiles;
  private warned = new Set<string>();

  /**
   * Strict style-src CSP: move style attributes the render produced (style
   * bindings, runtime-set styles) into generated "pd-" classes.
   */
  private extractInlineStyles(root: Element): string[] {
    const rules: string[] = [];
    for (const el of root.querySelectorAll('[style]')) {
      const css = el.getAttribute('style')!;
      el.removeAttribute('style');
      const sc = styleClass(css, 'pd');
      if (!sc) continue;
      el.classList.add(sc.cls);
      if (!rules.includes(sc.rule)) rules.push(sc.rule);
    }
    return rules;
  }

  /**
   * Render a page. Throws on failure. A `page` passed in then still gets the CSS, if the page compiles.
   * Nothing takes over one that `isStatic`, so its HTML has no markers for that.
   */
  async renderPageStrict(pagePath: string, props: Record<string, any> = {}, page: RenderedPage = { html: '', css: '' }, isStatic = false): Promise<RenderedPage> {
    // 1. Bundle the page for the server (compile components, resolve sokudo/runtime)
    let buildResult;
    try {
      buildResult = await Bun.build({
        entrypoints: [pagePath],
        target: 'bun',
        format: 'esm',
        external: ['bun:test', 'lightningcss', 'acorn', 'estree-walker'],
        sourcemap: 'none',
        // The same URLs as in the page's script.
        publicPath: this.assets.folder,
        define: { 'process.env.NODE_ENV': JSON.stringify(this.mode) },
        metafile: true,
        plugins: [sokudoPlugin(this.compiler, (file) => ({
          component: (name) => `globalThis.__SOKUDO_COMPONENT__(${name}, ${JSON.stringify(path.relative(this.config.root, file))})`,
          shared: 'globalThis.__SOKUDO_SHARED__',
        }), {}, this.done)],
      });
    } catch (error) {
      // "Bundle failed", with the reasons inside.
      if (error instanceof AggregateError && error.errors.length) throw new PageBuildError(bundleProblems(error.errors, this.config.root).map(({ message }) => message));
      throw error;
    }

    if (!buildResult.success) {
      throw new PageBuildError(buildResult.logs.map((l) => l.message));
    }

    this.compiler.props.check();
    const files = importOrder(buildResult.metafile!, pagePath).filter((file) => isComponentFile(file) || file.endsWith('.css'));
    const rules = files.map((file) => this.compiler.cssByFile.get(file) ?? '');
    const stylesheet = async () => {
      const read = await Promise.all(files.map((file) => (file.endsWith('.css') ? this.cssFiles.read(file) : ''))).catch((error) => { throw new PageBuildError([error.message]); });
      return joinCss(rules.map((css, i) => css || read[i] || ''));
    };
    if (files.some((file) => file.endsWith('.css'))) page.restyle = stylesheet;
    page.css = await stylesheet();

    // 2. Write to a file for this render only. Two renders of a page can overlap, such as those of two
    // tabs after a save: one would read what the other is still writing. A ? in a name would start a query.
    const name = `${path.basename(pagePath).replace(/[^\w.-]/g, '_')}.${crypto.randomUUID()}.mjs`;
    const outFile = path.join(this.config.root, '.sokudo/cache/ssr', name);
    let code = '';
    for (const output of buildResult.outputs) {
      if (output.kind === 'entry-point') code = await output.text();
      if (output.kind === 'asset') this.assets.add(path.basename(output.path), output);
      else await Bun.write(outFile, output);
    }

    // 3. Import. Each render needs fresh code, as each visit in a browser has, and Bun keeps
    // every module it imports: a big build would run out of memory.
    const file = fs.realpathSync(outFile);
    let Component;
    try {
      Component = (await import(file)).default;
    } finally {
      delete require.cache[file];
      fs.rmSync(file);
    }
    if (typeof Component !== 'function') {
      throw new Error(`Page ${pagePath} has no default component export`);
    }

    // 4. Render.
    open.length = endless.length = 0;
    onServer(() => {
      const holder = document.createElement('div');
      holder.appendChild(withClearErrors(code, () => withoutLater(() => Component(props))));
      if (endless.length) throw new PageBuildError([`${endless.join(' → ')}: ${endless.length === 2 ? 'this component renders itself' : 'these components render each other'} without end. Put the inner one in a <Show> or <List> that is empty at some point`]);
      writeFields(holder);
      rules.push(...this.extractInlineStyles(holder));
      if (isStatic) removeMarkers(holder);
      page.html = holder.innerHTML;
      page.misplaced = misplaced(holder);
      if (NO_TEXT.test(page.html)) page.withoutText = withoutText(holder);
    });
    // A page can also be about that text.
    if (page.withoutText && (await Promise.all(files.map((file) => Bun.file(file).text()))).some((source) => NO_TEXT.test(source))) page.withoutText = undefined;
    page.css = await stylesheet();
    return page;
  }

  // Helper to wrap HTML with proper document structure
  wrapHTML(content: string, title = 'Sokudo App', head = ''): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  ${head}
</head>
<body>
  ${content}
</body>
</html>`;
  }
}
