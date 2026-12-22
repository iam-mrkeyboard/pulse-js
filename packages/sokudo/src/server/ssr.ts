// ============================================================================
// FILE: src/server/ssr.ts - FIXED
// ============================================================================

import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { type SokudoConfig } from '../bundler/types';
import path from 'node:path';
import { type ComponentCompiler } from './component-compiler';
import { markRoot } from '../runtime/ssr-markers';
import { sokudoPlugin } from './sokudo-plugin';
import { styleClass } from './template-transformer';

/** Layout of Sokudo's wrapper elements (instead of style="display:contents" in extract mode). */
export const SOKUDO_BASE_CSS = 'pulse-list,pulse-show{display:contents}';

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

export function ensureSSRDom(): void {
  if (GlobalRegistrator.isRegistered) return;
  const saved: Record<string, unknown> = {};
  for (const k of KEEP_NATIVE) saved[k] = (globalThis as any)[k];
  GlobalRegistrator.register();
  for (const k of KEEP_NATIVE) {
    if (saved[k] !== undefined) (globalThis as any)[k] = saved[k];
  }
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

/** Run `render` with timers that never fire and requests that never answer. */
function withoutLater<T>(render: () => T): T {
  const g = globalThis as any, saved: Record<string, unknown> = {};
  for (const name of [...LATER, 'fetch']) {
    if (!(name in g)) continue;
    saved[name] = g[name];
    g[name] = name === 'fetch' ? () => new Promise(() => {}) : () => 0;
  }
  try {
    return render();
  } finally {
    Object.assign(g, saved);
  }
}

/** The page or a component of it could not be compiled. `reasons` name their places. */
export class PageBuildError extends Error {
  constructor(public reasons: string[]) {
    super(reasons.join('\n'));
  }
}

export class SSRRenderer {
  /** .pulse files compiled for the last rendered page (its component tree). */
  public lastFiles: string[] = [];
  /** Rules for inline styles the last render produced (extract mode). */
  public lastStyleRules: string[] = [];

  constructor(private config: SokudoConfig, private compiler: ComponentCompiler, private options: { extractStyles?: boolean } = {}) { }

  /**
   * Strict style-src CSP: move style attributes the render produced (style
   * bindings, runtime-set styles) into generated "pd-" classes.
   */
  private extractInlineStyles(root: Element): string[] {
    const rules: string[] = [];
    const els = [root, ...Array.from(root.querySelectorAll('[style]'))];
    for (const el of els) {
      const css = el.getAttribute('style');
      if (css === null) continue;
      el.removeAttribute('style');
      const sc = styleClass(css, 'pd');
      if (!sc) continue;
      el.classList.add(sc.cls);
      if (!rules.includes(sc.rule)) rules.push(sc.rule);
    }
    return rules;
  }

  /** Render a page to HTML (root element with hydration markers). Throws on failure. */
  async renderPageStrict(pagePath: string, props: Record<string, any> = {}): Promise<string> {
    const files: string[] = [];
    this.lastFiles = files;
    this.lastStyleRules = [];
    // 1. Bundle the page for the server (compile .pulse, resolve sokudo/runtime)
    let buildResult;
    try {
      buildResult = await Bun.build({
        entrypoints: [pagePath],
        target: 'bun',
        format: 'esm',
        external: ['bun:test', 'lightningcss', 'acorn', 'estree-walker'],
        sourcemap: 'none',
        plugins: [sokudoPlugin(this.compiler, (file) => files.push(file))],
      });
    } catch (error) {
      // "Bundle failed", with the reasons inside.
      if (error instanceof AggregateError && error.errors.length) throw new PageBuildError(error.errors.map((e) => e.message));
      throw error;
    }

    if (!buildResult.success) {
      throw new PageBuildError(buildResult.logs.map((l) => l.message));
    }

    // 2. Write to a per-page cache file (hash of the path avoids basename collisions)
    const cacheDir = path.join(this.config.root, '.sokudo/cache/ssr');
    const key = Bun.hash(pagePath).toString(36);
    const outFile = path.join(cacheDir, `${path.basename(pagePath)}.${key}.mjs`);
    await Bun.write(outFile, buildResult.outputs[0]);

    // 3. Import (cache-busted) and execute. __SOKUDO_SSR__ tells the runtime it is
    // rendering on the server (e.g. skip document-level event delegation).
    const g = globalThis as any;
    const prevFlag = g.__SOKUDO_SSR__;
    g.__SOKUDO_SSR__ = true;
    try {
      const module = await import(`${outFile}?t=${Date.now()}`);
      const Component = module.default;
      if (typeof Component !== 'function') {
        throw new Error(`Page ${pagePath} has no default component export`);
      }

      // 4. Render: component returns a (happy-dom) Node
      const rootNode = withoutLater(() => Component(props));
      if (rootNode instanceof Element) {
        markRoot(rootNode);
        writeFields(rootNode);
        if (this.options.extractStyles) this.lastStyleRules = this.extractInlineStyles(rootNode);
        return rootNode.outerHTML;
      }
      const holder = document.createElement('div');
      holder.appendChild(rootNode);
      writeFields(holder);
      if (this.options.extractStyles) {
        this.lastStyleRules = Array.from(holder.children).flatMap((c) => this.extractInlineStyles(c));
      }
      return holder.innerHTML;
    } finally {
      g.__SOKUDO_SSR__ = prevFlag;
    }
  }

  async renderPage(pagePath: string, props: Record<string, any> = {}): Promise<string> {
    try {
      return await this.renderPageStrict(pagePath, props);
    } catch (error: any) {
      console.error('SSR Error:', error);
      return `<div style="color:red">SSR Error: ${String(error?.message || error).replace(/</g, '&lt;')}</div>`;
    }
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
