# 0014 Bun now, Vite plugin after 1.0

**Status** Proposed (2026-12-18). Awaiting the owner's decision ([roadmap open questions](../roadmap.md#open-questions)). Would extend [0001](0001-bun-native-toolchain.md).

**Context.** The owner's direction is "Bun first, Node later" ([product overview](../specs/00-overview.md#platform-scope)). The [research](../research/bun-vs-vite.md) compared three options:

- Bun only.
- Switching to Vite now. This means rewriting the build and dev server before 1.0, and Sokudo becomes one more Vite framework next to Solid 2, Svelte 5 and Astro 7.
- Bun now, with a Vite plugin later.

All Bun-specific calls sit in four files (`bundler/index.ts`, `server/ssr.ts`, `server/dev-server.ts`, `cli/index.ts`). The compiler and runtime use none.

**Decision.**

1. Keep Bun as the default and reference toolchain through 1.0.
2. Before 1.0, move every Bun call behind a small host interface: files, hashing, globbing, transpiling, bundling and serving. Add a test that fails if the compiler or runtime imports `bun`.
3. Build state-preserving hot reload ([#78](https://github.com/iam-mrkeyboard/pulse-js/issues/78)) on the `import.meta.hot` API shape that Bun and Vite share.
4. After 1.0, publish a Vite plugin that runs the same compiler, for Node users and the Vite plugin ecosystem.
5. Once the plugin exists, measure both toolchains on the docs site and record the results. Revisit the default only with numbers.

**Consequence.**

- Sokudo keeps the claim no rival can make (no Vite needed) and adds Node reach later without a fork.
- A small refactor in v0.19–v0.21, and a second integration to maintain after 1.0.
- The host interface covers only what Sokudo uses, so useful Bun features stay available in the Bun path.
