// ============================================================================
// FILE: src/server/sokudo-plugin.ts
// Shared Bun.build plugin: compiles components and resolves the runtime.
// Used by SSR (dev + production build) and by the production client bundles.
// ============================================================================

import path from 'node:path';
import { existsSync } from 'node:fs';
import type { BunPlugin } from 'bun';
import { COMPONENT_FILES } from '../bundler/component-files';
import type { ComponentCompiler, ServerCode } from './component-compiler';
import { cssAsData } from './css-as-data';

/** The runtime's TypeScript sources. The build and the dev server compile them into pages. */
export function runtimeDir(): string {
  // From src/server, from dist/cli and dist/compiler, and from dist/index.js.
  const dir = ['../runtime', '../../src/runtime', '../src/runtime'].map((dir) => path.resolve(import.meta.dir, dir)).find((dir) => existsSync(path.join(dir, 'core.ts')));
  if (!dir) throw new Error('The Sokudo runtime is missing from the installed package. Install sokudo again');
  return dir;
}

/** For a page's script (`define` of Bun): what the runtime only does while a page is built is left out. */
export const IN_BROWSER = { 'globalThis.__SOKUDO_SSR__': 'undefined' };

const SPECIFIER_TO_FILE: Record<string, string> = {
  sokudo: 'index',
  'sokudo/runtime': 'core',
  'sokudo/runtime/core': 'core',
  'sokudo/runtime/dom': 'dom',
  'sokudo/runtime/list': 'primitives/list',
  'sokudo/runtime/show': 'primitives/show',
  'sokudo/runtime/when': 'primitives/when',
  'sokudo/runtime/hydration': 'hydration',
};

/** Whether an import gives the runtime. In a page, `sokudo` is that too: the build and the server cannot run in a browser. */
export const isRuntime = (specifier: string) => Object.hasOwn(SPECIFIER_TO_FILE, specifier);

/** Where the dev server has it. */
export const runtimeUrl = (specifier: string) => `/runtime/${SPECIFIER_TO_FILE[specifier]}.js`;

export function runtimeFile(specifier: string): string | null {
  const name = SPECIFIER_TO_FILE[specifier] ?? /^\/runtime\/([a-z-]+(?:\/[a-z-]+)*)\.js$/.exec(specifier)?.[1];
  return name ? path.join(runtimeDir(), `${name}.ts`) : null;
}

/**
 * `server` is given for a page that is rendered now. `files` are entries that are not on the disk.
 * `done` keeps the code of each component for the next bundle.
 */
export function sokudoPlugin(compiler: ComponentCompiler, server?: (file: string) => ServerCode, files: Record<string, string> = {}, done?: Map<string, Promise<string>>): BunPlugin {
  return {
    name: 'sokudo',
    setup(build) {
      const compiled = new Map(Object.entries(files));
      cssAsData((file) => compiled.get(file)).setup(build);
      build.onResolve({ filter: /^sokudo(\/runtime(\/[a-z]+)?)?$/ }, (args) => {
        const file = runtimeFile(args.path);
        return file ? { path: file } : undefined;
      });
      build.onResolve({ filter: /^\/runtime\// }, (args) => {
        const file = runtimeFile(args.path);
        return file ? { path: file } : undefined;
      });
      build.onResolve({ filter: COMPONENT_FILES }, ({ path: name, importer, kind, resolveDir }) => {
        if (kind.startsWith('entry-point')) return;
        // Without a path, Bun 1.4 takes it for a file that does nothing by itself, and leaves out `import './save.soku'`.
        const file = compiler.sharedPath(name, importer, resolveDir, kind === 'dynamic-import');
        return file ? { path: file } : undefined;
      });
      // The page's stylesheet has the CSS (see css-files.ts), so a script has nothing to do with it.
      build.onLoad({ filter: /\.css$/ }, ({ path: file }) => {
        if (file.endsWith('.module.css')) throw new Error(`${path.basename(file)} is a CSS module, which Sokudo does not support. Write the CSS in the component's <style>, which is only for that component`);
        return { contents: '', loader: 'js' };
      });
      build.onLoad({ filter: COMPONENT_FILES }, async (args) => {
        let code = done?.get(args.path);
        if (!code) {
          code = Bun.file(args.path).text().then((content) => compiler.compile(args.path, content, server?.(args.path)));
          done?.set(args.path, code);
        }
        const contents = await code;
        if (contents.includes('.css')) compiled.set(args.path, contents);
        return { contents, loader: 'js' };
      });
    },
  };
}
