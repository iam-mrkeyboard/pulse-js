// ============================================================================
// FILE: src/server/dev-server.ts - MERGED WITH COMPONENT COMPILATION
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import type { SokudoConfig } from '../bundler/types';
import { noPages } from '../bundler/out-dir';
import { HMRManager } from './hmr';
import { DependencyAnalyzer, isInteractive } from '../bundler/dependency-analyzer';
import { PageBuildError, PageRenderError, SSRRenderer, type Assets, type RenderedPage } from './ssr';
import { ErrorOverlay, OVERLAY_CLIENT_JS, type DevError } from './error-overlay';
import { FileWatcher } from './file-watcher';

import {
  ComponentPropsError,
  ComponentImportError,
} from '../bundler/compiler/errors';
import { SafeCompiler } from '../bundler/compiler/safe-compiler';
import { findComponent, isComponentFile, oldNames } from '../bundler/component-files';
import { CompilationError } from '../bundler/compiler/errors';

// Extracted modules
import { serveHMRClient, getHMRScript } from './hmr-client';
import { serve404, generateSuggestion } from './html-wrapper';
import { fileFor, isFile, isHidden } from './public-files';
import { addresses, listen, refusal, refused } from './hosts';
import { ComponentCompiler } from './component-compiler';
import { isData } from './css-as-data';
import { fileModule, isCode, isType, toJavaScript } from './file-imports';
import { importsIn } from './imports';
import { Packages, isPackage, resolveFile, rewriteRuntimeImports } from './packages';
import { isRuntime, runtimeFile } from './sokudo-plugin';
import { Spinner, formatTime, logError, logEvent, title } from '../terminal';

/** Where the browser finds the files outside the project. */
const OUTSIDE = '/__modules/@outside/';

export class DevServer {
  private hmr: HMRManager;
  private config: SokudoConfig;
  private ssr: SSRRenderer;
  private server?: any;
  private watcher: FileWatcher;
  private compiler?: ComponentCompiler; // Reusing existing name but now implies the class
  private safeCompiler?: SafeCompiler;
  private lastError?: DevError;
  /** Files that code this server sent imports. */
  private imported = new Set<string>();
  /** What code imports by name. */
  private packages: Packages;
  /** The code of files that were looked through for packages, and when they last changed. */
  private scanned = new Map<string, { time: number; code: string }>();
  /** The stylesheet of each page sent, by the page's path. `restyle` makes it again from changed files. */
  private styles = new Map<string, { css: string; restyle?: () => Promise<string> }>();
  /** Images, fonts and other files that code and CSS import, by URL: the file, or what is in it. No other file has one. */
  private files = new Map<string, string | Blob>();
  private assets: Assets = {
    folder: '/__sokudo/asset/',
    add: (name, content) => { this.files.set(this.assets.folder + name, content); },
    urlOf: (file) => {
      const url = `${this.assets.folder}${Bun.hash(file).toString(36)}/${encodeURIComponent(path.basename(file))}`;
      this.files.set(url, file);
      return url;
    },
  };
  /** The files outside the project that code imports, by their URL. */
  private outside = new Map<string, string>();
  /** The files outside the project that pages use, and their folders. */
  private watched = new Set<string>();
  /** The pages that are being rendered, for the spinner. */
  private rendering: string[] = [];
  private spinner = new Spinner();

  constructor(config: SokudoConfig) {
    this.config = config;
    this.hmr = new HMRManager();
    this.watcher = new FileWatcher();
    this.compiler = new ComponentCompiler(config, undefined, true);
    // SSR needs compiler
    this.ssr = new SSRRenderer(config, this.compiler, 'development', this.assets);
    this.safeCompiler = new SafeCompiler(this.compiler);
    this.packages = new Packages(this.compiler, this.assets, (name, problem) => logEvent(name, problem, 'error'));
  }

  /** Without `exactPort`, a port that is taken becomes the next free one. */
  async start({ exactPort = true } = {}) {
    this.server = await listen({
      fetch: async (req, server) => {
        const reason = refusal(req, this.config.devServer);
        if (reason) return refused(reason);
        const url = new URL(req.url);

        // WebSocket upgrade for HMR
        if (url.pathname === '/__sokudo_hmr') {
          const upgraded = server.upgrade(req);
          if (upgraded) return undefined as any;
          return new Response('Upgrade failed', { status: 500 });
        }

        // Serve HMR client script
        if (url.pathname === '/__sokudo_client.js') {
          return serveHMRClient();
        }

        // Error page reload client (external; no inline script)
        if (url.pathname === '/__sokudo/overlay.js') {
          return new Response(OVERLAY_CLIENT_JS, {
            headers: { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-cache' },
          });
        }

        // Hydration entry of a page (external module; no inline script)
        if (url.pathname === '/__sokudo/hydrate.js') {
          return this.serveHydrateEntry(url.searchParams.get('page'));
        }

        // Stylesheet of a page, as in a build: the page works under a strict style-src CSP too
        if (url.pathname === '/__sokudo/page.css') {
          const page = this.styles.get(url.searchParams.get('page') ?? '');
          // With a mistake in a file, the page keeps the styles it has.
          if (page?.restyle) await page.restyle().then((css) => { page.css = css; }, (error) => logEvent('page.css', error.message, 'error'));
          const css = page?.css;
          return new Response(css, { status: css === undefined ? 404 : 200, headers: { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' } });
        }

        // Images, fonts and other files that code and CSS import
        if (url.pathname.startsWith(this.assets.folder)) {
          const file = this.files.get(url.pathname);
          return file && (typeof file !== 'string' || isFile(file)) ? new Response(typeof file === 'string' ? Bun.file(file) : file, { headers: { 'Cache-Control': 'no-cache' } }) : new Response('Not found', { status: 404 });
        }

        // Serve runtime files
        if (url.pathname.startsWith('/runtime/')) {
          return await this.serveRuntime(url.pathname);
        }

        // Packages that code imports by name. The URL changes with the code.
        if (url.pathname.startsWith('/__sokudo/npm/')) {
          const code = this.packages.serve(url.pathname);
          return new Response(code ?? 'console.error("Package not found")', { status: code === undefined ? 404 : 200, headers: { 'Content-Type': 'application/javascript', 'Cache-Control': code === undefined ? 'no-store' : 'public, max-age=31536000, immutable' } });
        }

        // Serve compiled modules
        if (url.pathname.startsWith('/__modules/')) {
          const type = url.searchParams.get('type');
          return await this.serveModule(url.pathname, isType(type) ? type : undefined);
        }

        // Serve pages, then files from public/
        return await this.servePage(url.pathname);
      },

      websocket: {
        open: (ws) => this.hmr.addClient(ws),
        message: (ws, message) => {
          try {
            const data = JSON.parse(message.toString());
            this.handleClientMessage(ws, data);
          } catch (error) {
            // Ignore invalid messages
          }
        },
        close: (ws) => this.hmr.removeClient(ws),
      },
    }, this.config.devServer.host ?? 'localhost', this.config.devServer.port, exactPort);

    // Start file watching
    this.startFileWatcher();

    const { host, hmr } = this.config.devServer;
    console.log(`${title(`dev      ${pc.dim('Ready in')} ${formatTime(process.uptime() * 1000)}`)}\n${addresses(host, this.server.port!)}`);
    console.log(`\n  ${pc.dim(`${hmr ? '' : 'Pages do not reload by themselves (devServer.hmr). '}Press Ctrl+C to stop`)}\n`);
    const missing = noPages(this.config);
    if (missing) logEvent('Config', missing, 'error');
    const old = await oldNames(this.config);
    if (old) logEvent(old.file, old.message, 'warning');
  }

  /** Render a page. The terminal shows which one while it takes long, and how long it took. */
  private async render(url: string, file: string): Promise<RenderedPage> {
    const since = performance.now();
    this.rendering.push(url);
    this.spinner.show(`Rendering ${url}`);
    try {
      const page: RenderedPage = { html: '', css: '' };
      try {
        await this.ssr.renderPageStrict(file, {}, page);
        logEvent(url, `rendered in ${formatTime(performance.now() - since)}`);
      } catch (error) {
        if (error instanceof PageBuildError) throw error;
        const problem = new PageRenderError(error, path.relative(this.config.root, file), isInteractive(await new DependencyAnalyzer(this.config).analyze(file), file), this.config);
        if (!problem.accepted) throw problem;
        logEvent(url, problem.message, 'warning');
      }
      return page;
    } finally {
      this.rendering.splice(this.rendering.indexOf(url), 1);
      if (this.rendering.length) this.spinner.change(`Rendering ${this.rendering[0]}`);
      else this.spinner.hide();
    }
  }

  private async servePage(url: string): Promise<Response> {
    // As in a build, the page of /caf%C3%A9 is café.soku.
    let pathname: string;
    try { pathname = decodeURIComponent(url); } catch { return serve404(url); }
    if (pathname.split(/[\\/]/).some((name) => isHidden(name) || name.includes('\0'))) return serve404(url);
    try {
      // Clear previous error
      if (this.lastError) {
        this.lastError = undefined;
        this.hmr.clearError();
      }

      const pagesDir = path.resolve(this.config.root, this.config.pages.dir);
      const name = pathname.slice(1).replace(/\/$/, '');
      let pagePath = findComponent(path.join(pagesDir, name || 'index'));
      const indexPath = name && findComponent(path.join(pagesDir, name, 'index'));
      if (indexPath) {
        if (pagePath) {
          const [hidden, shown] = [pagePath, indexPath].map((file) => path.relative(this.config.root, file));
          logEvent(pathname, `${hidden} is not shown, because ${shown} has the same address. Rename one of them.`, 'error');
        }
        pagePath = indexPath;
      }

      if (!pagePath) {
        const asset = fileFor(path.resolve(this.config.root, this.config.publicDir), url);
        return asset ? new Response(Bun.file(asset), { headers: { 'Cache-Control': 'no-cache' } }) : serve404(pathname);
      }

      // Before the browser asks for the first module: one that is found later would change the URL of all.
      const [{ html: ssrHtml, css, restyle, misplaced = [], withoutText = [] }] = await Promise.all([this.render(pathname, pagePath), this.findPackages(pagePath)]).finally(() => this.ssr.cssSources.forEach((file) => this.watchOutside(file)));
      for (const problem of misplaced) logEvent(pathname, `${problem}. Browsers move or drop it, and a build of a page with a script fails.`, 'error');
      for (const problem of withoutText) logEvent(pathname, problem, 'warning');

      const pageBasename = path.basename(pagePath);
      const relativePath = path.relative(this.config.root, pagePath);

      // No inline scripts, so `sokudo dev` works under a strict script-src 'self'
      // CSP: the hydration entry is an external module, and instead of an inline
      // import map the served modules import the runtime by URL (see
      // rewriteRuntimeImports).
      const clientScript = `<script type="module" src="${DevServer.hydrateEntryUrl(relativePath)}"></script>`;
      // Both are imported by the entry above. Named here, they load at the same time as it.
      const imported = [DevServer.moduleUrl(relativePath), '/runtime/hydration.js'];
      this.styles.set(relativePath, { css, restyle });
      const head = ((css || restyle) ? `<link rel="stylesheet" href="/__sokudo/page.css?page=${encodeURIComponent(relativePath)}">\n` : '')
        + imported.map((url) => `<link rel="modulepreload" href="${url}">\n`).join('') + getHMRScript(this.config);

      const fullHtml = this.ssr.wrapHTML(`
        <div id="app">${ssrHtml}</div>
        ${clientScript}
      `, 'Sokudo App', head);

      return new Response(fullHtml, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'X-Sokudo-Page': encodeURIComponent(pageBasename),
          'Cache-Control': 'no-cache, no-store, must-revalidate',
        },
      });

    } catch (error: any) {
      logError(pathname, error);

      if (error instanceof ComponentPropsError || error instanceof ComponentImportError) {
        this.lastError = error.toDevError();
      } else if (error instanceof PageBuildError) {
        this.lastError = error.toDevError(path.resolve(this.config.root), pathname);
      } else if (error instanceof PageRenderError) {
        this.lastError = error.toDevError();
      } else {
        this.lastError = {
          type: 'compile',
          file: pathname,
          message: error.message,
          stack: error.stack,
          suggestion: generateSuggestion(error),
        } as DevError;
      }

      const devError = this.lastError;
      this.hmr.error(devError);

      return new Response(ErrorOverlay.generateHTML(devError), {
        status: 500,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }
  }

  /** URL of the external hydration entry for a page (path relative to the project root). */
  static hydrateEntryUrl(relativePagePath: string): string {
    return `/__sokudo/hydrate.js?page=${encodeURIComponent(relativePagePath.split(path.sep).join('/'))}`;
  }

  /** The URL of a file that code imports. One outside the project, as in a monorepo, has no path that a URL can say. */
  private urlOf(file: string): string {
    const root = path.resolve(this.config.root);
    if (file.startsWith(root + path.sep)) return DevServer.moduleUrl(path.relative(root, file));
    const url = `${OUTSIDE}${Bun.hash(file).toString(36)}/${encodeURIComponent(path.basename(file))}`;
    this.outside.set(url, file);
    return url;
  }

  /** URL of a source file as a browser module (path relative to the project root). */
  private static moduleUrl(relativePath: string): string {
    return '/__modules/' + relativePath.split(path.sep).map(encodeURIComponent).join('/');
  }

  private serveHydrateEntry(page: string | null): Response {
    const root = path.resolve(this.config.root);
    const abs = page ? path.resolve(root, page) : '';
    if (!page || !isComponentFile(page) || !abs.startsWith(root + path.sep)) {
      return new Response('console.error("Sokudo: invalid page for hydration")', {
        status: 400,
        headers: { 'Content-Type': 'application/javascript' },
      });
    }
    const moduleUrl = DevServer.moduleUrl(path.relative(root, abs));
    const js =
      `import Page from ${JSON.stringify(moduleUrl)};\n` +
      `import { hydrate } from '/runtime/hydration.js';\n` +
      `hydrate(Page, document.getElementById('app'));\n`;
    return new Response(js, {
      headers: {
        'Content-Type': 'application/javascript',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
    });
  }

  /** /runtime/dom.js: a file of the runtime, compiled from TypeScript. */
  private async serveRuntime(pathname: string): Promise<Response> {
    const file = runtimeFile(pathname);
    if (!file || !(await Bun.file(file).exists())) return new Response('console.error("Runtime file not found")', { status: 404 });
    const transpiler = new Bun.Transpiler({ loader: 'ts', define: { 'process.env.NODE_ENV': '"development"' } });
    return new Response(await transpiler.transform(await Bun.file(file).text()), {
      headers: { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-cache, no-store, must-revalidate' },
    });
  }

  /** A source file as JavaScript. Other files of the project are not for the browser. */
  private async serveModule(pathname: string, type?: string): Promise<Response> {
    const srcPath = pathname.startsWith(OUTSIDE) ? this.outside.get(pathname) : this.sourceFile(pathname.slice('/__modules/'.length));
    if (!srcPath) return new Response('console.error("Module not found")', { status: 404, headers: { 'Content-Type': 'application/javascript' } });
    const { code, problem } = await this.moduleCode(srcPath, type);
    if (problem === undefined) return this.javascript(code, !type && isCode(srcPath) ? srcPath : undefined);
    logEvent(path.relative(this.config.root, srcPath), problem, 'error');
    return new Response(`console.error(${JSON.stringify(`Module compilation error: ${problem}`)})`, {
      status: 500,
      headers: { 'Content-Type': 'application/javascript' }
    });
  }

  private async moduleCode(file: string, type?: string): Promise<{ code: string; problem?: string }> {
    if (type || !isCode(file)) {
      return fileModule(file, type, this.assets).then((code) => ({ code }), (error) => ({ code: '', problem: error.message }));
    }
    const content = await Bun.file(file).text();
    if (isComponentFile(file)) {
      const result = await this.safeCompiler!.compile(content, file);
      return result.isOk() ? { code: result.value.code } : { code: '', problem: (result.error as CompilationError).message };
    }
    return { code: toJavaScript(content) };
  }

  /** Find the packages of a page, in it and in every file of the project that it imports. */
  private async findPackages(page: string): Promise<void> {
    this.packages.refresh();
    const files = new Set([page]);
    for (const file of files) {
      this.watchOutside(file);
      if (!isCode(file)) continue;
      try {
        const time = fs.statSync(file).mtimeMs;
        let known = this.scanned.get(file);
        if (known?.time !== time) this.scanned.set(file, known = { time, code: (await this.moduleCode(file)).code });
        const { code } = known;
        this.packages.add(code, file);
        for (const { file: next } of this.importedFiles(code, file)) files.add(next);
      } catch { /* Shown when the browser asks for it. */ }
    }
  }

  /** The files of the project that `code` imports, by path or by an alias in tsconfig.json. */
  private importedFiles(code: string, from: string): { name: string; file: string }[] {
    const folder = path.dirname(from), root = path.resolve(this.config.root);
    // Other CSS is in the page's stylesheet.
    const css = code.includes('.css') ? importsIn(code).filter(({ type }) => isData(type?.is)).map(({ name }) => name) : [];
    return new Bun.Transpiler({ loader: 'js' }).scanImports(code).flatMap(({ path: name }) => {
      const byPath = /^\.\.?\//.test(name);
      if (!byPath && (/^(?:\/|[a-z]+:)/.test(name) || isRuntime(name) || isPackage(name, folder))) return [];
      const target = byPath ? path.resolve(folder, name) : resolveFile(name, folder, root);
      const file = target && withExtension(target, css.includes(name));
      return file ? [{ name, file }] : [];
    });
  }

  /** The file a module URL names: code in srcDir or the pages folder, or a file that such code imports. */
  private sourceFile(url: string): string | undefined {
    const root = path.resolve(this.config.root);
    let names: string[];
    try { names = decodeURIComponent(url).split(/[\\/]/); } catch { return; } // malformed URL
    if (names.includes('..')) return;
    const file = withExtension(path.join(root, ...names), true);
    if (!file) return;
    if (this.imported.has(file)) return file;
    const inSource = [this.config.srcDir, this.config.pages.dir].some((dir) => file.startsWith(path.resolve(root, dir) + path.sep));
    // Data can be private. It is sent when code that runs in the browser imports it.
    return inSource && isCode(file) && !names.some(isHidden) ? file : undefined;
  }

  /** Send the code of the file `from`, if there is one. What it imports from the project can be asked for next. */
  private async javascript(code: string, from?: string): Promise<Response> {
    if (from) {
      // One URL for each file: with './format' in one place and './format.ts' in another, it would run twice.
      const urls = new Map<string, string>();
      for (const { name, file } of this.importedFiles(code, from)) {
        this.imported.add(file);
        urls.set(name, this.urlOf(file));
      }
      code = rewriteRuntimeImports(await this.packages.rewrite(code, from, urls));
    }
    return new Response(code, { headers: { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-cache, no-store, must-revalidate' } });
  }

  private startFileWatcher(): void {
    // What is installed, and what a build writes, is not the user's code.
    const outDir = path.relative(this.config.root, path.resolve(this.config.root, this.config.outDir)) + path.sep;
    const ignored = (file: string) => file.startsWith(outDir) || file.split(path.sep).some((name) => ['node_modules', '.git', '.sokudo'].includes(name));
    this.watcher.watch(
      this.config.root,
      {
        recursive: true,
        ignored,
        wanted: (file) => isComponentFile(file) || /\.(?:ts|css|js)$/.test(file) || this.imported.has(path.resolve(this.config.root, file)),
      },
      (event) => this.changed(event.file),
    );
  }

  /** Watch a file, if it is outside the project. Not all that is in its folder, which can be very much. */
  private watchOutside(file: string): void {
    const folder = path.dirname(file);
    if (file.startsWith(path.resolve(this.config.root) + path.sep) || file.split(path.sep).includes('node_modules')) return;
    this.watched.add(file);
    if (this.watched.has(folder)) return;
    this.watched.add(folder);
    this.watcher.watch(folder, { recursive: false, wanted: (name) => this.watched.has(path.join(folder, name)) }, (event) => this.changed(event.file));
  }

  private changed(filePath: string): void {
    const { hmr } = this.config.devServer, isCss = filePath.endsWith('.css') && !this.imported.has(path.resolve(this.config.root, filePath));
    logEvent(path.relative(this.config.root, filePath), !hmr ? 'changed' : isCss ? 'changed, the styles update' : 'changed, the page reloads', 'change');
    if (!hmr) return;
    if (isCss) this.hmr.broadcast({ type: 'css-update', path: '/' + path.relative(this.config.root, filePath) });
    else this.hmr.broadcast({ type: 'full-reload' });
  }

  private handleClientMessage(ws: any, data: any): void {
    if (data.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
    }
  }


  /** The port it listens on, which is not the one in the config when that was in use, or 0 for any free one. */
  get port(): number {
    return this.server?.port ?? this.config.devServer.port;
  }

  stop(): void {
    this.watcher.close();
    this.server?.stop();
  }
}

/** The file at a path: import './format' means format.ts, format.js or format/index.ts, as in a build. `css` is whether it can be CSS. */
function withExtension(file: string, css = false): string | undefined {
  const ends = ['', '.ts', '.js', '.mjs', '.json', '/index.ts', '/index.js'];
  return ends.map((end) => path.normalize(file + end)).find((name) => (css || !name.endsWith('.css')) && isFile(name));
}
