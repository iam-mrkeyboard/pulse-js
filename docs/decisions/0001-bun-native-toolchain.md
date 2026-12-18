# 0001 Bun-native toolchain

**Status** Accepted since v0.6.0 (2025-01-15). Revisited in December 2026 by the [Bun versus Vite research](../research/bun-vs-vite.md); extended by [0014](0014-bun-now-vite-plugin-later.md), which keeps it until 1.0 and adds a Vite plugin after.

**Context.** A framework needs a dev server, a bundler, a TypeScript transpiler, a test runner and a package manager. On Node that usually means assembling Vite, Rollup or Rolldown, esbuild, Vitest and npm or pnpm. Bun provides all of them in one binary. Sokudo's rivals (Solid 2, Svelte 5, Astro 7) are all built on Vite.

**Decision.** Sokudo is built on Bun:

- `Bun.build` bundles each interactive page and the pages used for server rendering.
- `Bun.serve` runs the dev server and its WebSocket.
- `Bun.Transpiler` compiles TypeScript modules in development.
- `bun:test` runs the test suite.
- Bun workspaces hold the monorepo.

The compiler (acorn, estree-walker, lightningcss) and the browser runtime use no Bun APIs.

**Consequence.**

- Users need Bun to develop and build. The built site is plain static files that any host serves.
- Sokudo is the only framework in its comparison set that needs no Vite. It is also the only one that Node-only teams cannot try.
- Bun-specific calls are limited to the build, dev server and CLI. All of them are listed in the [research](../research/bun-vs-vite.md#what-depends-on-bun-today), which keeps a future Vite plugin a refactor rather than a rewrite.
- A minimum Bun version must be pinned and tested ([#22](https://github.com/iam-mrkeyboard/pulse-js/issues/22)).
