// ============================================================================
// FILE: src/server/dev-server.ts - MERGED WITH COMPONENT COMPILATION
// ============================================================================

import path from 'node:path';
import type { SokudoConfig } from '../bundler/types';
import { HMRManager } from './hmr';
import { SSRRenderer } from './ssr';
import { ErrorOverlay, OVERLAY_CLIENT_JS, type DevError } from './error-overlay';
import { FileWatcher } from './file-watcher';

import {
  ComponentPropsError,
  ComponentImportError,
} from '../bundler/compiler/errors';
import { SafeCompiler } from '../bundler/compiler/safe-compiler';
import { CompilationError } from '../bundler/compiler/errors';

// Extracted modules
import { serveHMRClient, getHMRScript } from './hmr-client';
import { serve404, generateSuggestion } from './html-wrapper';
import { fileFor, isFile, isHidden } from './public-files';
import { addresses, refusal, refused } from './hosts';
import { TemplateTransformer } from './template-transformer';
import { ComponentCompiler } from './component-compiler';
import { VERSION } from '../version';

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
  private templateTransformer: TemplateTransformer;

  constructor(config: SokudoConfig) {
    this.config = config;
    this.hmr = new HMRManager();
    this.watcher = new FileWatcher();
    this.templateTransformer = new TemplateTransformer();
    this.compiler = new ComponentCompiler(config, this.templateTransformer);
    // SSR needs compiler
    this.ssr = new SSRRenderer(config, this.compiler);
    this.safeCompiler = new SafeCompiler(this.compiler);
  }

  async start() {
    const port = this.config.devServer.port;

    this.server = Bun.serve({
      port,
      hostname: this.config.devServer.host ?? 'localhost',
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

        // Serve runtime files
        if (url.pathname.startsWith('/runtime/')) {
          return await this.serveRuntime(url.pathname);
        }

        // Serve compiled modules
        if (url.pathname.startsWith('/__modules/')) {
          return await this.serveModule(url.pathname);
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
    });

    // Start file watching
    this.startFileWatcher();

    console.log(`\n⚡ Sokudo v${VERSION} Dev Server running\n`);
    console.log(addresses(this.config.devServer.host, port));
    console.log(
      `  HMR:      ${this.config.devServer.hmr ? '✓ Enabled' : '✗ Disabled'}`,
    );
    console.log(`  Cache:    ✓ Enabled`);
    console.log(`\n  Ready in ${Math.round(process.uptime() * 1000)}ms\n`);
  }

  private async servePage(pathname: string): Promise<Response> {
    try {
      // Clear previous error
      if (this.lastError) {
        this.lastError = undefined;
        this.hmr.clearError();
      }

      const pagesDir = path.resolve(this.config.root, this.config.pages.dir);
      let pagePath: string;

      if (pathname === '/') {
        pagePath = path.join(pagesDir, 'index.pulse');
      } else {
        const cleanPath = pathname.slice(1);
        if (cleanPath.endsWith('/')) {
          pagePath = path.join(pagesDir, cleanPath.slice(0, -1) + '.pulse');
        } else {
          pagePath = path.join(pagesDir, cleanPath + '.pulse');
        }

        // Try index file
        const indexPath = path.join(pagesDir, cleanPath, 'index.pulse');
        const indexFile = Bun.file(indexPath);
        if (await indexFile.exists()) {
          pagePath = indexPath;
        }
      }

      const file = Bun.file(pagePath);
      if (!(await file.exists())) {
        const asset = fileFor(path.resolve(this.config.root, this.config.publicDir), pathname);
        return asset ? new Response(Bun.file(asset), { headers: { 'Cache-Control': 'no-cache' } }) : serve404(pathname);
      }

      // SSR Render
      console.log(`🔨 SSR Compiling: ${path.basename(pagePath)}`);
      const ssrHtml = await this.ssr.renderPage(pagePath);

      // Client Hydration Script
      // We request the page as a module using ?type=module query
      // and import 'hydrate' from runtime.
      const pageBasename = path.basename(pagePath);
      const relativePageUrl = pathname === '/' ? '/index.pulse' : pathname + (pathname.endsWith('.pulse') ? '' : '.pulse');
      // For hydration, we need the matching module.
      // If pathname is /about, we want /pages/about.pulse?type=module ?? 
      // serveModule handles /__modules/, serveComponent handles /components/.
      // We can serve it via /__modules/ ? OR just explicit path?
      // DevServer maps /components/ to src?
      // Let's use a reliable path relative to root?
      // serveModule logic: /__modules/path/to/file.pulse
      // pagePath is absolute.
      const relativePath = path.relative(this.config.root, pagePath);

      // No inline scripts, so `sokudo dev` works under a strict script-src 'self'
      // CSP: the hydration entry is an external module, and instead of an inline
      // import map the served modules import the runtime by URL (see
      // rewriteRuntimeImports).
      const clientScript = `<script type="module" src="${DevServer.hydrateEntryUrl(relativePath)}"></script>`;
      // Both are imported by the entry above. Named here, they load at the same time as it.
      const imported = [DevServer.moduleUrl(relativePath), '/runtime/hydration.js'];
      const head = imported.map((url) => `<link rel="modulepreload" href="${url}">\n`).join('') + getHMRScript(this.config);

      const fullHtml = this.ssr.wrapHTML(`
        <div id="app">${ssrHtml}</div>
        ${clientScript}
      `, 'Sokudo App', head);

      return new Response(fullHtml, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'X-Sokudo-Page': pageBasename,
          'Cache-Control': 'no-cache, no-store, must-revalidate',
        },
      });

    } catch (error: any) {
      console.error('❌ Error serving page:', error.message);

      if (error instanceof ComponentPropsError || error instanceof ComponentImportError) {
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

  /** URL of a source file as a browser module (path relative to the project root). */
  private static moduleUrl(relativePath: string): string {
    return '/__modules/' + relativePath.split(path.sep).map(encodeURIComponent).join('/');
  }

  private serveHydrateEntry(page: string | null): Response {
    const root = path.resolve(this.config.root);
    const abs = page ? path.resolve(root, page) : '';
    if (!page || !page.endsWith('.pulse') || !abs.startsWith(root + path.sep)) {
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

  private async serveRuntime(pathname: string): Promise<Response> {
    const runtimePath = pathname.replace('/runtime/', '');

    // Implement robust path finding for runtime
    let frameworkRuntimeDir = path.resolve(import.meta.dir, '../runtime');

    // Check if core.ts exists here (Source mode)
    const coreCheck = Bun.file(path.join(frameworkRuntimeDir, 'core.ts'));
    if (!(await coreCheck.exists())) {
      // If not, we might be in dist/cli, try ../../src/runtime
      frameworkRuntimeDir = path.resolve(import.meta.dir, '../../src/runtime');
    }


    // Common helper to serve TS files from src/runtime
    const serveTsFile = async (fileName: string) => {
      const filePath = path.join(frameworkRuntimeDir, fileName);
      const file = Bun.file(filePath);

      if (await file.exists()) {
        const content = await file.text();
        const transpiler = new Bun.Transpiler({ loader: 'ts', define: { 'process.env.NODE_ENV': '"development"' } });
        const js = await transpiler.transform(content);
        return new Response(js, {
          headers: {
            'Content-Type': 'application/javascript',
            'Cache-Control': 'no-cache, no-store, must-revalidate'
          },
        });
      }
      return new Response(`console.error("Runtime file ${fileName} not found")`, { status: 404 });
    };

    // Core runtime
    if (runtimePath === 'core.js') {
      return await serveTsFile('core.ts');
    }

    // Primitives
    if (runtimePath === 'primitives/list.js') {
      return await serveTsFile('primitives/list.ts');
    }
    if (runtimePath === 'primitives/show.js') {
      return await serveTsFile('primitives/show.ts');
    }

    // DOM Runtime
    if (runtimePath === 'dom.js') {
      return await serveTsFile('dom.ts');
    }

    // Hydration + SSR markers (browser resolves relative imports from these modules)
    if (runtimePath === 'hydration.js') {
      return await serveTsFile('hydration.ts');
    }
    if (runtimePath === 'ssr-markers.js') {
      return await serveTsFile('ssr-markers.ts');
    }

    // Generic fallback: /runtime/foo/bar.js → foo/bar.ts under the runtime dir
    if (runtimePath.endsWith('.js')) {
      const tsName = runtimePath.replace(/\.js$/, '.ts');
      const candidate = await serveTsFile(tsName);
      if (candidate.status !== 404) return candidate;
    }

    return new Response('console.error("Runtime file not found")', { status: 404 });
  }

  /** A source file as JavaScript. Other files of the project are not for the browser. */
  private async serveModule(pathname: string): Promise<Response> {
    const srcPath = this.sourceFile(pathname.slice('/__modules/'.length));
    if (!srcPath) return new Response('console.error("Module not found")', { status: 404, headers: { 'Content-Type': 'application/javascript' } });
    const content = await Bun.file(srcPath).text();

    if (srcPath.endsWith('.pulse')) {
      const result = await this.safeCompiler!.compile(content, srcPath);
      if (result.isOk()) return this.javascript(result.value.code, srcPath);
      const err = result.error as CompilationError;
      console.error('Module compilation error:', err);
      return new Response(`console.error(${JSON.stringify(`Module compilation error: ${err.message}`)})`, {
        status: 500,
        headers: { 'Content-Type': 'application/javascript' }
      });
    }
    if (srcPath.endsWith('.json')) return this.javascript(`export default ${content};`);
    const transpiler = new Bun.Transpiler({ loader: 'ts', define: { 'process.env.NODE_ENV': '"development"' } });
    return this.javascript(await transpiler.transform(content), srcPath);
  }

  /** The file a module URL names: code in srcDir or the pages folder, or a file that such code imports. */
  private sourceFile(url: string): string | undefined {
    const root = path.resolve(this.config.root);
    let names: string[];
    try { names = decodeURIComponent(url).split(/[\\/]/); } catch { return; } // malformed URL
    if (names.includes('..')) return;
    const file = withExtension(path.join(root, ...names));
    if (!file) return;
    if (this.imported.has(file)) return file;
    const inSource = [this.config.srcDir, this.config.pages.dir].some((dir) => file.startsWith(path.resolve(root, dir) + path.sep));
    // Data can be private. It is sent when code that runs in the browser imports it.
    return inSource && !file.endsWith('.json') && !names.some(isHidden) ? file : undefined;
  }

  /** Send code. What the file `from` imports by path can be asked for next. */
  private javascript(code: string, from?: string): Response {
    if (from) {
      for (const { path: name } of new Bun.Transpiler({ loader: 'js' }).scanImports(code)) {
        const file = /^\.\.?\//.test(name) && withExtension(path.resolve(path.dirname(from), name));
        if (file) this.imported.add(file);
      }
      code = rewriteRuntimeImports(code);
    }
    return new Response(code, { headers: { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-cache, no-store, must-revalidate' } });
  }

  private startFileWatcher(): void {
    this.watcher.watch(
      this.config.root,
      {
        recursive: true,
        ignored: ['**/node_modules/**', '**/.git/**', '**/dist/**'],
        extensions: ['.pulse', '.ts', '.css', '.js']
      },
      (event) => {
        const filePath = event.file;
        console.log(`📝 File ${event.type}: ${path.basename(filePath)}`);

        // Handle HMR
        if (this.config.devServer.hmr) {
          if (filePath.endsWith('.css')) {
            this.hmr.broadcast({ type: 'css-update', path: '/' + path.relative(this.config.root, filePath) });
          } else {
            this.hmr.broadcast({ type: 'full-reload' });
          }
        }
      }
    );
  }

  private handleClientMessage(ws: any, data: any): void {
    if (data.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
    }
  }


  stop(): void {
    this.watcher.close();
    this.server?.stop();
    console.log('\n👋 Dev server stopped\n');
  }
}

/** The code file at a path: import './format' means format.ts, format.js or format/index.ts, as in a build. */
function withExtension(file: string): string | undefined {
  const ends = ['', '.ts', '.js', '.mjs', '.json', '/index.ts', '/index.js'];
  return ends.map((end) => path.normalize(file + end)).find((name) => /\.(pulse|json|[mc]?[jt]s)$/.test(name) && isFile(name));
}

const RUNTIME_URLS: Record<string, string> = {
  '': '/runtime/core.js',
  '/dom': '/runtime/dom.js',
  '/list': '/runtime/primitives/list.js',
  '/show': '/runtime/primitives/show.js',
  '/hydration': '/runtime/hydration.js',
};

/**
 * Point `sokudo/runtime*` (and legacy `pulse/runtime*` / `pulse-framework/runtime*`)
 * imports of a compiled module at the dev server's /runtime/ URLs.
 */
export function rewriteRuntimeImports(code: string): string {
  return code.replace(
    /(\bfrom\s*|\bimport\s*\(?\s*)(['"])(?:sokudo|pulse|pulse-framework)\/runtime(\/(?:dom|list|show|hydration))?\2/g,
    (m, lead: string, q: string, sub: string | undefined) => {
      const url = RUNTIME_URLS[sub || ''];
      return url ? `${lead}${q}${url}${q}` : m;
    },
  );
}
