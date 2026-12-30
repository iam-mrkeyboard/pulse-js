// ============================================================================
// FILE: src/bundler/index.ts - FULLY INTEGRATED
// Main bundler orchestrator - combines all phases
// ============================================================================

import path from 'node:path';
import { $, Glob } from 'bun';
import fs from 'node:fs';
import { DependencyAnalyzer } from './dependency-analyzer';
import { ComponentCompiler as ServerComponentCompiler } from '../server/component-compiler';
import { PageBuildError, SSRRenderer, type RenderedPage } from '../server/ssr';
import { bundleProblems } from './compiler/errors';
import { BROWSERS } from './compiler/scope-css';
import { publicFiles } from '../server/public-files';
import { sokudoPlugin } from '../server/sokudo-plugin';
import { Compressor } from './compressor';
import type { Progress } from '../terminal';
import { HEADERS_MARKER, MAX_HEADER_RULES, allowStyles, headersFile, inlineCssOptions, keepLinkedReason, styleHash } from './inline-css';
import type {
  SokudoConfig,
  BuildManifest,
  BuildResult,
  CompilationContext,
  PageManifest,
} from './types';
import { OUTPUT_RECORD, copiedFiles, isPublicDir, noPages, ownFilesIn } from './out-dir';
import { VERSION } from '../version';

/** A page's CSS: a linked file, or text for a <style> element and its CSP hash. */
type PageCss = { url: string; inline?: undefined; hash?: undefined } | { url?: undefined; inline: string; hash: string }
  /** The page has no CSS. */
  | { url?: undefined; inline?: undefined; hash?: undefined };

/** The URL of the folder for everything that has a hash in its name. */
const ASSETS = '/assets/';

const SILENT: Progress = { start() {}, update() {}, done() {} };
const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`;

export class SokudoBundler {
  private ctx: CompilationContext;
  private compressor: Compressor;
  /** What a user may want to know, and does not have to act on. */
  private notes: string[] = [];

  constructor(config: SokudoConfig, private readonly progress: Progress = SILENT) {
    this.ctx = {
      config,
      graph: {
        nodes: new Map(),
        edges: new Map(),
        entryPoints: new Set(),
        staticPages: new Set(),
      },
      output: {
        pages: new Map(),
        scripts: [],
        stats: { totalSize: 0, jsSize: 0, cssSize: 0, htmlSize: 0, staticPages: 0, interactivePages: 0 },
      },
    };

    this.compressor = new Compressor();
  }

  /** Output directory, resolved against the project root (not the process cwd). */
  private outDir(): string {
    return path.resolve(this.ctx.config.root, this.ctx.config.outDir);
  }

  async build(): Promise<BuildResult> {
    const startTime = Date.now();
    const errors: any[] = [];
    const warnings: any[] = [];

    const { outDir } = this.ctx.config, own = ownFilesIn(this.ctx.config);
    if (own) {
      errors.push({ file: 'Config', message: `outDir is ${this.outDir()}, which holds ${own}, so nothing was built. Use a folder of its own, such as ./dist.` });
      return { success: false, manifest: this.ctx.output, errors, warnings, notes: this.notes, duration: 0 };
    }
    const missing = noPages(this.ctx.config);
    if (missing) return { success: false, manifest: this.ctx.output, errors: [{ file: 'Config', message: missing }], warnings, notes: this.notes, duration: 0 };
    if (isPublicDir(this.ctx.config)) {
      warnings.push({ file: 'Config', message: `outDir and publicDir are both ${outDir}, so the build can overwrite your files there. Set publicDir to another folder, such as ./static.` });
    }

    try {
      this.progress.start('Reading components');
      const analyzer = new DependencyAnalyzer(this.ctx.config);

      const pagesDir = path.resolve(
        this.ctx.config.root,
        this.ctx.config.pages.dir,
      );
      const allPages = await this.findPulseFiles(pagesDir);
      // docs.pulse and docs/index.pulse are both /docs. The dev server shows the second.
      const pageFiles = allPages.filter((file) => {
        const other = path.join(file.replace(/\.pulse$/, ''), 'index.pulse');
        if (!allPages.includes(other)) return true;
        // index.pulse is /, and index/index.pulse is /index.
        if (this.routeFor(pagesDir, file) !== this.routeFor(pagesDir, other)) return true;
        const [from, to] = [file, other].map((name) => path.relative(this.ctx.config.root, name));
        warnings.push({ file: from, message: `this page is not built, because ${to} has the same address, /${this.routeFor(pagesDir, file)}. Rename one of them.` });
        return false;
      });

      for (const pageFile of pageFiles) {
        this.ctx.graph = await analyzer.analyze(pageFile);
      }

      if (this.ctx.config.debug) analyzer.printGraph();

      // Phase 2: Classify pages (static pages ship no JS)
      const pages = pageFiles.map((file) => ({
        file,
        route: this.routeFor(pagesDir, file),
        node: this.ctx.graph.nodes.get(file)!,
        interactive: this.isInteractive(file),
      }));
      this.ctx.graph.staticPages.clear();
      for (const page of pages) {
        if (!page.interactive) this.ctx.graph.staticPages.add(page.file);
      }
      this.progress.done(`Read ${count(pages.length, 'page')} and ${count(this.ctx.graph.nodes.size - pages.length, 'component')}`);

      // Shared compiler for SSR and client bundles (same output as the dev server)
      const compiler = new ServerComponentCompiler(this.ctx.config);

      // One script per interactive page, and shared chunks.
      const interactive = pages.filter((p) => p.interactive);
      this.progress.start('Bundling scripts');
      const clientEntries = await this.buildClientBundles(interactive, compiler);
      this.progress.done(interactive.length ? `Bundled the scripts of ${count(interactive.length, 'page')}` : 'No page needs a script');

      this.progress.start('Rendering pages');
      const ssr = new SSRRenderer(this.ctx.config, compiler, 'production', { folder: ASSETS, add: (name, content) => this.assets.set(name, content), urlOf: (file) => this.asset(file) });

      // Every page, before any is written: a build that fails leaves the old pages alone.
      const rendered: { page: (typeof pages)[number]; body: string; css: string }[] = [];
      for (const [i, page] of pages.entries()) {
        this.progress.update(i, pages.length);
        const result: RenderedPage = { html: '', css: '' };
        try {
          await ssr.renderPageStrict(page.file, {}, result);
          rendered.push({ page, body: result.html, css: result.css });
          for (const problem of result.misplaced ?? []) {
            const message = `${problem}. Browsers move or drop it`, file = path.relative(this.ctx.config.root, page.file);
            // A page without a script only looks different. In others, the script would not find its elements.
            if (page.interactive) errors.push({ file, message: `${message}, so the page would not match its components.` });
            else warnings.push({ file, message: `${message}.` });
          }
        } catch (error: any) {
          const file = path.relative(this.ctx.config.root, page.file);
          if (error instanceof PageBuildError) {
            for (const message of error.reasons) if (!errors.some((e) => e.message === message)) errors.push({ file, message });
            continue;
          }
          const message = `server rendering failed: ${String(error?.message || error).split('\n')[0]}`;
          // Without a script, nothing would ever fill the page.
          if (page.interactive && this.ctx.config.build.ssrErrors === 'warn') {
            warnings.push({ file, message: `${message}. The page is empty until its script runs.` });
            rendered.push({ page, body: '', css: result.css });
          } else {
            const hint = page.interactive ? ". If the page can only run in a browser, set build.ssrErrors to 'warn'." : '';
            errors.push({ file, message: message + hint, stack: error?.stack });
          }
        }
      }
      if (errors.length) return { success: false, manifest: this.ctx.output, errors, warnings, notes: this.notes, duration: Date.now() - startTime };
      this.progress.done(`Rendered ${count(pages.length, 'page')}`);

      this.progress.start('Writing files');
      for (const [name, file] of this.assets) {
        const to = path.join(this.outDir(), 'assets', name);
        await Bun.write(to, typeof file === 'string' ? Bun.file(file) : file);
        this.track(to);
      }
      for (const { page, body, css: source } of rendered) {
        const css = await this.writePageCss(page.route, source);
        const pageManifest = await this.generatePage(
          page.node,
          page.route,
          body,
          clientEntries.get(page.file),
          !page.interactive,
          css,
        );
        this.ctx.output.pages.set(page.node.id, pageManifest);
      }

      this.calculateStats();

      for (const message of this.copyPublicFiles()) {
        warnings.push({ file: this.ctx.config.publicDir, message });
      }

      const headerWarning = await this.writeHeaders();
      if (headerWarning) warnings.push({ file: '_headers', message: headerWarning });

      await this.writeManifest();

      // Remove outputs of earlier builds this build did not produce again
      // (old hashed assets, pages that no longer exist). Only files a
      // build wrote are ever deleted.
      await this.removeStaleOutputs();

      this.progress.done(`Wrote ${count(this.written.size, 'file')} to ${path.relative(this.ctx.config.root, this.outDir()) || '.'}`);

      const duration = Date.now() - startTime;

      return {
        success: true,
        manifest: this.ctx.output,
        errors,
        warnings,
        notes: this.notes,
        duration,
      };
    } catch (error: any) {
      // Bun.build reports "Bundle failed" and has the reasons inside.
      if (error instanceof AggregateError && error.errors.length) {
        for (const { file = 'build', message } of bundleProblems(error.errors, this.ctx.config.root)) errors.push({ file, message });
      } else errors.push({ file: error.file ?? 'build', message: error.message, stack: error.stack });

      return {
        success: false,
        manifest: this.ctx.output,
        errors,
        warnings,
        notes: this.notes,
        duration: Date.now() - startTime,
      };
    }
  }

  private async findPulseFiles(dir: string): Promise<string[]> {
    const files: string[] = [];
    const glob = new Glob('**/*.pulse');

    for await (const file of glob.scan(dir)) {
      files.push(path.join(dir, file));
    }

    return files;
  }

  /** URL route for a page file: pages/index.pulse -> '', pages/blog/v0.16.pulse -> 'blog/v0.16'. */
  private routeFor(pagesDir: string, file: string): string {
    const rel = path.relative(pagesDir, file).replace(/\\/g, '/').replace(/\.pulse$/, '');
    if (rel === 'index') return '';
    return rel.endsWith('/index') ? rel.slice(0, -'/index'.length) : rel;
  }

  /** A page needs client JS if it or any component it imports is interactive. */
  private isInteractive(file: string, seen = new Set<string>()): boolean {
    if (seen.has(file)) return false;
    seen.add(file);
    const node = this.ctx.graph.nodes.get(file);
    if (!node) return false;
    if (!node.isStatic) return true;
    for (const dep of node.dependencies) {
      if (this.isInteractive(dep, seen)) return true;
    }
    return false;
  }

  /**
   * Bundle one hydration entry per interactive page for the browser.
   * Each entry imports the compiled page and calls hydrate() on #app, which adopts
   * the server-rendered DOM. Shared runtime/components go into split chunks.
   */
  private async buildClientBundles(
    pages: Array<{ file: string; route: string; node: any }>,
    compiler: ServerComponentCompiler,
  ): Promise<Map<string, string[]>> {
    /** For each page file, the URLs it loads at the start: its entry, then what that imports. */
    const entries = new Map<string, string[]>();
    if (pages.length === 0) return entries;

    const entryDir = path.join(this.ctx.config.root, '.sokudo/cache/entries');
    await $`mkdir -p ${entryDir}`;
    const entryNameToPage = new Map<string, string>();
    const entrypoints: string[] = [];

    const plainName = (route: string) => 'page-' + (route || 'index').replace(/[^a-zA-Z0-9_-]/g, '_');
    const used = pages.map(({ route }) => plainName(route));
    for (const page of pages) {
      let name = plainName(page.route);
      // blog/post and blog_post, or two names in another alphabet.
      if (used.indexOf(name) !== used.lastIndexOf(name)) name += `_${Bun.hash(page.route).toString(36)}`;
      const entryFile = path.join(entryDir, `${name}.js`);
      await Bun.write(
        entryFile,
        `import Page from ${JSON.stringify(page.file)};\n` +
          `import { hydrate } from 'sokudo/runtime/hydration';\n` +
          `hydrate(Page, document.getElementById('app'));\n`,
      );
      entrypoints.push(entryFile);
      entryNameToPage.set(name, page.file);
    }

    const assetsDir = path.join(this.outDir(), 'assets');
    const result = await Bun.build({
      entrypoints,
      outdir: assetsDir,
      target: 'browser',
      format: 'esm',
      splitting: true,
      minify: !!this.ctx.config.build.minify,
      // build.sourcemap: external .map files next to each asset, linked with a
      // sourceMappingURL comment (DevTools loads them on demand; pages never do).
      sourcemap: this.ctx.config.build.sourcemap ? 'linked' : 'none',
      // Removes the runtime's development checks and warnings.
      define: { 'process.env.NODE_ENV': '"production"' },
      naming: { entry: '[name]-[hash].[ext]', chunk: 'chunk-[hash].[ext]' },
      // An image is shown by pages in any folder, so its URL cannot be relative.
      publicPath: ASSETS,
      plugins: [sokudoPlugin(compiler)],
    });

    if (!result.success) {
      throw new Error(
        'Client bundle failed:\n' + result.logs.map((l) => String(l.message)).join('\n'),
      );
    }

    const transpiler = new Bun.Transpiler({ loader: 'js' });
    /** The files each output needs before it can run. One loaded with import() can wait. */
    const needs = new Map<string, string[]>();
    for (const output of result.outputs) {
      this.track(output.path);
      if (output.kind === 'sourcemap' || output.kind === 'asset') continue; // written by Bun.build; not compressed or counted
      const code = await output.text();
      const size = Buffer.byteLength(code);
      this.ctx.output.scripts.push({ path: ASSETS + path.basename(output.path), size });
      await this.compressFile(output.path, code);

      const base = path.basename(output.path);
      needs.set(base, transpiler.scanImports(code)
        .filter((i) => i.kind === 'import-statement' && i.path.startsWith(ASSETS)).map((i) => path.basename(i.path)));
      if (output.kind !== 'entry-point') continue;
      const entryName = base.replace(/-[a-z0-9]+\.js$/, '');
      const pageFile = entryNameToPage.get(entryName);
      if (!pageFile) continue;
      entries.set(pageFile, [base]);
    }

    for (const [pageFile, files] of entries) {
      // The list grows while it is read, until no file needs one that is not in it.
      for (const file of files) {
        for (const name of needs.get(file) ?? []) if (!files.includes(name)) files.push(name);
      }
      entries.set(pageFile, files.map((name) => ASSETS + name));
    }
    return entries;
  }

  /** Copy public/ to the root of the output. Returns a warning for each file the build has its own version of. */
  private copyPublicFiles(): string[] {
    if (isPublicDir(this.ctx.config)) return [];
    const from = path.resolve(this.ctx.config.root, this.ctx.config.publicDir), warnings: string[] = [];
    for (const name of publicFiles(from)) {
      const to = path.join(this.outDir(), name);
      if (this.written.has(to) || name === 'manifest.json' || (fs.existsSync(to) && fs.statSync(to).isDirectory())) {
        warnings.push(`${name} was not copied: the build writes its own ${name}. Rename yours${name === 'manifest.json' ? ', for example to site.webmanifest' : ''}.`);
        continue;
      }
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(from, name), to);
      this.track(to);
      this.copied.push(name);
    }
    if (this.copied.length) this.notes.push(`${count(this.copied.length, 'file')} copied from ${this.ctx.config.publicDir}`);
    return warnings;
  }

  /** Images, fonts and other files that code and CSS import: the name in assets/, and the file or what is in it. */
  private assets = new Map<string, string | Blob>();

  private asset(file: string): string {
    const hash = new Bun.CryptoHasher('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 8), { name, ext } = path.parse(file);
    const asset = `${name.replace(/[^\w-]+/g, '_')}-${hash}${ext}`;
    this.assets.set(asset, file);
    return ASSETS + asset;
  }

  /** Files from public/, relative to outDir. */
  private copied: string[] = [];

  /** Absolute paths of every file this build wrote into outDir. */
  private written = new Set<string>();

  private track(filePath: string) {
    this.written.add(path.resolve(filePath));
  }

  /** Hashed build assets (fallback when no record exists yet, e.g. dist from an older version). */
  private static readonly HASHED_ASSET = /^(page-[\w-]+|chunk)-[a-z0-9]{8}\.(js|css)(\.map)?(\.gz|\.br)?$/;

  private async removeStaleOutputs(): Promise<void> {
    const out = this.outDir();
    const recordPath = path.join(out, OUTPUT_RECORD), copied = copiedFiles(out);
    let previous: string[] | null = null;
    try {
      const parsed = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
      if (Array.isArray(parsed?.files)) previous = parsed.files.filter((f: unknown) => typeof f === 'string');
    } catch {
      previous = null;
    }
    const candidates: string[] = [];
    if (previous) {
      for (const rel of previous) {
        const abs = path.resolve(out, rel);
        // Never leave outDir, whatever the record says.
        if (!abs.startsWith(out + path.sep)) continue;
        // In a folder that is also publicDir, these are the user's own.
        if (copied.includes(rel) && isPublicDir(this.ctx.config)) continue;
        // A _headers file the user took over is theirs, even if an older build wrote it. Not a copy from public/.
        if (rel === '_headers' && !copied.includes(rel) && !this.ownsHeaders(abs)) continue;
        candidates.push(abs);
      }
    } else {
      const assets = path.join(out, 'assets');
      let names: string[] = [];
      try { names = fs.readdirSync(assets); } catch { names = []; }
      for (const name of names) {
        if (SokudoBundler.HASHED_ASSET.test(name)) candidates.push(path.join(assets, name));
      }
    }
    let removed = 0;
    for (const abs of candidates) {
      if (this.written.has(abs)) continue;
      try {
        fs.unlinkSync(abs);
        removed++;
      } catch {
        continue;
      }
      // Drop directories emptied by a removed page (never outDir itself).
      let dir = path.dirname(abs);
      while (dir.startsWith(out + path.sep)) {
        try { fs.rmdirSync(dir); } catch { break; }
        dir = path.dirname(dir);
      }
    }
    if (removed) this.notes.push(`${count(removed, 'file')} of the last build removed`);
    const files = [...this.written].map((f) => path.relative(out, f).split(path.sep).join('/')).sort();
    fs.writeFileSync(recordPath, JSON.stringify({ files, public: this.copied }, null, 2) + '\n');
  }

  /** Write a page's stylesheet. Returns its URL, or the CSS itself when optimization.inlineCSS puts it in the page. */
  private async writePageCss(route: string, css: string): Promise<PageCss> {
    if (!css) return {};
    if (this.ctx.config.build.minify) {
      try {
        const { transform } = await import('lightningcss');
        css = transform({ filename: 'page.css', code: Buffer.from(css), minify: true, targets: BROWSERS }).code.toString();
      } catch {
        // lightningcss unavailable: ship unminified
      }
    }
    const inline = inlineCssOptions(this.ctx.config);
    if (inline) {
      // The HTML parser turns CRLF into LF before the browser hashes the block.
      const text = css.replace(/\r\n?/g, '\n');
      const reason = keepLinkedReason(text, inline.maxSize);
      if (!reason) return { inline: text, hash: styleHash(text) };
      this.notes.push(`/${route}: CSS stays in a linked file: ${reason}`);
    }
    const hash = new Bun.CryptoHasher('sha256').update(css).digest('hex').slice(0, 8);
    const name = 'page-' + (route || 'index').replace(/[^a-zA-Z0-9_-]/g, '_');
    const file = path.join(this.outDir(), 'assets', `${name}-${hash}.css`);
    await $`mkdir -p ${path.dirname(file)}`;
    await Bun.write(file, css);
    await this.compressFile(file, css);
    const size = Buffer.byteLength(css);
    this.ctx.output.stats.cssSize += size;
    return { url: `/assets/${path.basename(file)}` };
  }

  private ownsHeaders(file: string): boolean {
    try { return fs.readFileSync(file, 'utf8').startsWith(HEADERS_MARKER); } catch { return false; }
  }

  /**
   * With optimization.inlineCSS: record each page's policy and write `_headers`.
   * Returns a warning when the user has to act.
   */
  private async writeHeaders(): Promise<string | null> {
    const base = inlineCssOptions(this.ctx.config)?.csp;
    if (!base) return null;
    const pages = [...this.ctx.output.pages.values()];
    for (const p of pages) p.csp = allowStyles(base, p.styleHash ? [p.styleHash] : []);
    const file = path.join(this.outDir(), '_headers');
    if (fs.existsSync(file) && !this.ownsHeaders(file)) {
      return 'dist/_headers is yours, so it was not changed. If it sets a Content-Security-Policy, add the style hashes from manifest.json (pages[].styleHash) to style-src, or those pages show without styles.'
        .replace('dist/', path.basename(this.outDir()) + '/');
    }
    const { text, rules } = headersFile(base, pages.map((p) => ({ path: p.path, hash: p.styleHash })));
    await Bun.write(file, text);
    this.track(file);
    this.notes.push(`_headers has a Content-Security-Policy based on "${base}"`);
    return rules > MAX_HEADER_RULES
      ? `_headers has ${rules} rules; Cloudflare Pages reads only ${MAX_HEADER_RULES}. Pages past the limit are sent without a Content-Security-Policy there.`
      : null;
  }

  private async compressFile(filePath: string, content: string): Promise<void> {
    this.track(filePath);
    if (
      this.ctx.config.optimization.compress &&
      this.compressor.shouldCompress(Buffer.byteLength(content))
    ) {
      const compressed = this.compressor.compress(
        content,
        this.ctx.config.optimization.compress,
      );
      if (compressed.gzip) {
        await Bun.write(filePath + '.gz', compressed.gzip);
        this.track(filePath + '.gz');
      }
      if (compressed.brotli) {
        await Bun.write(filePath + '.br', compressed.brotli);
        this.track(filePath + '.br');
      }
    }
  }

  private escapeHTML(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  private async generatePage(
    node: any,
    route: string,
    body: string,
    preloads: string[] = [],
    isStatic: boolean,
    css: PageCss,
  ): Promise<PageManifest> {
    // Only the document shell is minified. The server-rendered body is written
    // verbatim: whitespace / comments are part of the DOM that hydration walks.
    const minify = !!this.ctx.config.build.minify;
    const nl = minify ? '' : '\n';
    const [clientEntry] = preloads;
    const head = [
      '<meta charset="UTF-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
      `<title>${this.escapeHTML(node.name)}</title>`,
      css.inline !== undefined ? `<style>${css.inline}</style>` : css.url && `<link rel="stylesheet" href="${css.url}">`,
      ...preloads.map((url) => `<link rel="modulepreload" href="${url}">`),
    ]
      .filter(Boolean)
      .join(nl);
    const script = clientEntry
      ? `<script type="module" src="${clientEntry}"></script>`
      : '';
    const finalHTML =
      `<!DOCTYPE html>${nl}<html lang="en">${nl}<head>${nl}${head}${nl}</head>${nl}` +
      `<body>${nl}<div id="app">${body}</div>${nl}${script}${nl}</body>${nl}</html>${nl}`;

    const pagePath = path.join(
      this.outDir(),
      route === '' ? 'index.html' : path.join(route, 'index.html'),
    );

    await $`mkdir -p ${path.dirname(pagePath)}`;
    await Bun.write(pagePath, finalHTML);
    await this.compressFile(pagePath, finalHTML);

    return {
      path: '/' + route,
      html: finalHTML,
      isStatic,
      preloads,
      css: css.url ? [css.url] : [],
      styleHash: css.hash,
      size: Buffer.byteLength(finalHTML),
    };
  }

  private calculateStats(): void {
    const stats = this.ctx.output.stats;

    stats.staticPages = this.ctx.graph.staticPages.size;
    stats.interactivePages =
      this.ctx.graph.entryPoints.size - stats.staticPages;
    for (const { size } of this.ctx.output.scripts) stats.jsSize += size;

    for (const page of this.ctx.output.pages.values()) {
      stats.htmlSize += page.size;
    }

    stats.totalSize = stats.jsSize + stats.cssSize + stats.htmlSize;
  }

  private async writeManifest(): Promise<void> {
    const manifest: BuildManifest = {
      version: VERSION,
      buildTime: new Date().toISOString(),
      stats: this.ctx.output.stats,
      pages: Array.from(this.ctx.output.pages.values()).map((p) => ({
        path: p.path,
        isStatic: p.isStatic,
        size: p.size,
        scripts: p.preloads,
        styleHash: p.styleHash,
        csp: p.csp,
      })),
      scripts: this.ctx.output.scripts,
    };

    const manifestPath = path.join(this.outDir(), 'manifest.json');
    await Bun.write(manifestPath, JSON.stringify(manifest, null, 2));
    this.track(manifestPath);
  }
}

/** Build the site. Prints nothing: the result has the errors and warnings, and `progress` hears each step. */
export function build(config: SokudoConfig, progress?: Progress): Promise<BuildResult> {
  return new SokudoBundler(config, progress).build();
}
