// ============================================================================
// FILE: src/server/sokudo-plugin.ts
// Shared Bun.build plugin: compiles .pulse files and resolves sokudo/runtime (and legacy pulse/runtime).
// Used by SSR (dev + production build) and by the production client bundles.
// ============================================================================

import path from 'node:path';
import { existsSync } from 'node:fs';
import type { BunPlugin } from 'bun';
import type { ComponentCompiler } from './component-compiler';

/** The runtime's TypeScript sources. The build and the dev server compile them into pages. */
export function runtimeDir(): string {
  // From src/server, from dist/cli and dist/compiler, and from dist/index.js.
  const dir = ['../runtime', '../../src/runtime', '../src/runtime'].map((dir) => path.resolve(import.meta.dir, dir)).find((dir) => existsSync(path.join(dir, 'core.ts')));
  if (!dir) throw new Error('The Sokudo runtime is missing from the installed package. Install sokudo again');
  return dir;
}

const SPECIFIER_TO_FILE: Record<string, string> = {
  'sokudo/runtime': 'core',
  'sokudo/runtime/core': 'core',
  'sokudo/runtime/dom': 'dom',
  'sokudo/runtime/list': 'primitives/list',
  'sokudo/runtime/show': 'primitives/show',
  'sokudo/runtime/hydration': 'hydration',
  // Legacy aliases (pre-rename package names)
  'pulse/runtime': 'core',
  'pulse/runtime/core': 'core',
  'pulse/runtime/dom': 'dom',
  'pulse/runtime/list': 'primitives/list',
  'pulse/runtime/show': 'primitives/show',
  'pulse/runtime/hydration': 'hydration',
  'pulse-framework/runtime': 'core',
  'pulse-framework/runtime/dom': 'dom',
  'pulse-framework/runtime/list': 'primitives/list',
  'pulse-framework/runtime/show': 'primitives/show',
  'pulse-framework/runtime/hydration': 'hydration',
};

export function runtimeFile(specifier: string): string | null {
  const name = SPECIFIER_TO_FILE[specifier] ?? /^\/runtime\/([a-z-]+(?:\/[a-z-]+)*)\.js$/.exec(specifier)?.[1];
  return name ? path.join(runtimeDir(), `${name}.ts`) : null;
}

export function sokudoPlugin(compiler: ComponentCompiler, onCompile?: (file: string) => void): BunPlugin {
  return {
    name: 'sokudo',
    setup(build) {
      build.onResolve({ filter: /^(sokudo|pulse|pulse-framework)\/runtime(\/[a-z]+)?$/ }, (args) => {
        const file = runtimeFile(args.path);
        return file ? { path: file } : undefined;
      });
      build.onResolve({ filter: /^\/runtime\// }, (args) => {
        const file = runtimeFile(args.path);
        return file ? { path: file } : undefined;
      });
      build.onLoad({ filter: /\.pulse$/ }, async (args) => {
        const content = await Bun.file(args.path).text();
        const contents = await compiler.compile(args.path, content);
        onCompile?.(path.resolve(args.path));
        return { contents, loader: 'js' };
      });
    },
  };
}
