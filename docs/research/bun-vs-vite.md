# Build platform: Bun as the main toolchain, Vite later?

**Updated** 2026-12-18. **Question** Should Sokudo stay built on Bun, switch to Vite, or add Vite later? **Owner direction** Bun first, Node after 1.0 ([product overview](../specs/00-overview.md#platform-scope)).

**Sources.** Release posts and press releases linked inline. The Sokudo facts come from the v0.18.0 code on this branch. The timings were measured on the development machine on 2026-12-18 (Bun 1.4.5, Linux).

## Recommendation

**Keep Bun as the main toolchain through 1.0, and keep the compiler and runtime free of Bun so a Vite plugin can be added after 1.0.**

- Bun is what makes Sokudo different among its rivals. Solid 2, Svelte 5 and Astro 7 are all built on Vite, so a Vite-based Sokudo would be one more Vite framework.
- Vite is the way to reach Node users and the plugin ecosystem. That is the "Node later" part of the owner's direction, and it should arrive as an add-on, not a rewrite.
- Preparing for that costs little now. All Bun-specific code is in four files (see [what depends on Bun today](#what-depends-on-bun-today)). The compiler already runs on plain npm packages.

This becomes a decision record once the owner approves it (proposed [0014](../decisions/0014-bun-now-vite-plugin-later.md)).

## The landscape (December 2026)

| Tool | State | Source |
| --- | --- | --- |
| **Bun** | 1.4 released in July 2026: rewritten from Zig to Rust, with more Node.js compatibility, lower memory and CPU use, a built-in formatter in 1.4.4, and parallel `bun test`. Since 1.3 (October 2025) it has a full-stack dev server with hot module replacement, using an `import.meta.hot` API modeled on Vite's. Anthropic acquired Bun in December 2025, and it stays open source under MIT. | [Bun 1.4](https://bun.com/blog/bun-v1.4), [Bun 1.3](https://bun.com/blog/bun-v1.3), [HMR docs](https://bun.com/docs/bundler/hot-reloading.md), [Bun joins Anthropic](https://bun.sh/blog/bun-joins-anthropic), [Anthropic](https://www.anthropic.com/news/anthropic-acquires-bun-as-claude-code-reaches-usd1b-milestone) |
| **Vite** | Vite 8 has been stable since March 2026, with Rolldown, a Rust bundler, as its single bundler. Vite reports 10–30× faster production builds. Rolldown reached 1.0 in May 2026. Cloudflare acquired VoidZero, the company behind Vite, in June 2026; Vite, Vitest, Rolldown and Oxc stay MIT-licensed and vendor-agnostic. Vite has more than 130 million downloads a week. | [Vite 8](https://vite.dev/blog/announcing-vite8), [Rolldown 1.0](https://voidzero.dev/posts/announcing-rolldown-1-0), [Cloudflare press release](https://www.nasdaq.com/press-release/cloudflare-acquires-voidzero-build-future-ai-native-web-2026-06-04), [ITPro](https://www.itpro.com/business/acquisition/cloudflare-snaps-up-voidzero-to-expand-ai-native-developer-tools) |
| **Rivals** | Astro 7 (June 2026) runs on Vite 8 with a Rust compiler. SolidStart 2 moved to Vite's Environment API. SvelteKit is built on Vite. | [Astro 7](https://astro.build/blog/astro-7/), [SolidStart 2](https://www.infoq.com/news/2026/09/solid-start-v2/) |

Both toolchains are now Rust-based, backed by a large company, and MIT-licensed. Neither is a fringe choice.

## What depends on Bun today

The compiler (acorn, estree-walker, lightningcss) and the browser runtime use no Bun APIs. Bun is used only in the build, the dev server and the CLI:

| Bun API | Where | What replaces it on Node or Vite |
| --- | --- | --- |
| `Bun.build` + `BunPlugin` | `bundler/index.ts` (per-page client bundles), `server/ssr.ts` (bundling pages for SSR), `server/sokudo-plugin.ts` | Rolldown or Vite build, and a Vite plugin with the same `.pulse` transform |
| `Bun.serve` + WebSocket | `server/dev-server.ts`, `server/hmr.ts` | The Vite dev server and its HMR channel |
| `Bun.file`, `Bun.write` (24 calls) | build, dev server, preview | `node:fs/promises` |
| `Bun.Transpiler` | dev server (TypeScript modules) | Vite or esbuild transforms |
| `Bun.hash`, `Bun.CryptoHasher` | SSR cache key, CSS file hash | `node:crypto` |
| `$` (Bun shell), `Glob` | `mkdir -p`, `rm -rf`, finding `.pulse` files | `fs.mkdir({ recursive })`, `fs.rm`, `fs.glob` |
| `bun:test` | 20 test files | Can stay: tests are for contributors, not users |

## Option A: Bun as the only toolchain (today)

**Benefits**

- **One tool.** `bun install`, `sokudo dev`, `sokudo build` and `bun test` need nothing else. The framework package has five runtime dependencies. A Vite app starts from a much larger dependency tree.
- **Fast enough today without tuning.** The docs site, with 30 pages and 13 page bundles, builds, renders and compresses in 1.6 s wall time. `examples/counter` builds in about 115 ms (measured 2026-12-18).
- **Different from every rival.** In the comparison set (Solid 2, Svelte 5, Astro 7), Sokudo is the only framework that does not need Vite. "Bun-native" is a claim no rival can make.
- **Bun is heading Sokudo's way.** Its dev server already has HMR with a Vite-style `import.meta.hot` API, which Sokudo can use for state-preserving hot reload ([#78](https://github.com/iam-mrkeyboard/pulse-js/issues/78)) instead of writing its own. Node.js compatibility keeps improving with each release.

**Disadvantages**

- **Users must install Bun.** Many teams, CI images and hosting build steps assume Node. Today a Node-only developer cannot try Sokudo at all.
- **Smaller plugin ecosystem.** Vite plugins (MDX, image tools, PWA, framework integrations) do not run inside `Bun.build`. Every integration Sokudo needs has to be written or adapted.
- **Fewer and younger bundler hooks.** `Bun.build` has fewer plugin hooks than Rollup or Rolldown, and its failure behavior has already surprised us: it throws an `AggregateError` instead of returning `success: false` ([#19](https://github.com/iam-mrkeyboard/pulse-js/issues/19)).
- **Hosting integrations target Vite.** Netlify, Vercel and Cloudflare ship adapters for Vite frameworks. Sokudo output is static files, which every host serves, but server features such as on-demand rendering would need their own adapters.
- **Bun releases can be large.** 1.4 was a full rewrite and changed behavior (stricter TLS verification, YAML 1.2). Sokudo must pin a minimum Bun version and test against the latest in CI ([#22](https://github.com/iam-mrkeyboard/pulse-js/issues/22)).

## Option B: switch to Vite now

**Benefits**

- Runs on Node, Bun and Deno, which reaches every developer at once.
- Mature HMR, the SSR Environment API, a devtools integration, thousands of plugins, and deployment adapters on all major hosts.
- Familiar to most front-end developers, and Vitest for users' own tests.
- Vite 8 and Rolldown builds are fast, so speed is no longer a reason to avoid Vite.

**Disadvantages**

- **Loses the main difference.** Sokudo would be a smaller copy of what Solid, Svelte and Astro already offer on the same toolchain.
- **Rewrite before 1.0.** The build pipeline, SSR bundling, dev server and HMR would all be redone while the 1.0 features (router, islands, TypeScript, data loading) wait. The audit already lists about 80 open issues.
- **More dependencies and more setup.** It goes against "one tool" (principle 6 in the [overview](../specs/00-overview.md#product-principles)).
- **Another company's roadmap.** Vite is now steered from inside Cloudflare. This is the same kind of risk as Bun under Anthropic, so it does not favor either option. It only means switching does not remove that risk.

## Option C (recommended): Bun now, plus a Vite plugin after 1.0

Follow the Svelte model: a compiler package that knows nothing about any bundler, with thin integrations around it.

1. **Before 1.0:** move every Bun call behind one small host interface: read and write files, hash, glob, transpile, bundle and serve. Keep the compiler and runtime on plain npm packages, and add a test that fails if they import `bun`. This is a refactor, not a rewrite, of `bundler/index.ts`, `server/ssr.ts`, `server/dev-server.ts` and `cli/index.ts`.
2. **Before 1.0:** use Bun's own HMR (`import.meta.hot`) for [#78](https://github.com/iam-mrkeyboard/pulse-js/issues/78), so Sokudo's hot-reload code matches the Vite API from the start.
3. **After 1.0:** publish a Vite plugin, for example `@sokudo/vite`. It runs the same `.pulse` compiler and SSR on Node, so Node users and the Vite plugin ecosystem are covered without forking the framework.
4. **Measure, then decide.** Once the plugin exists, build the docs site both ways on the same machine and record build time, dev start time, HMR latency and output size. If Vite wins clearly, reconsider which toolchain is the default, with numbers instead of opinions.

**Cost and risk.** Step 1 takes about four files. The risk is a lowest-common-denominator design that hides useful Bun features. To avoid that, the interface covers only what Sokudo uses today, and Bun stays the reference implementation.

## How the options compare

| Criterion | A: Bun only | B: Vite now | C: Bun now, Vite after 1.0 |
| --- | --- | --- | --- |
| Difference from Solid, Svelte and Astro | Strong | None | Strong |
| Reach (Node users, CI, hosts) | Bun users only | Everyone | Bun users before 1.0, everyone after |
| Plugin ecosystem | Small | Large | Small, then large |
| Work before 1.0 | None | Large rewrite | Small refactor |
| Fits "one tool" | Yes | No | Yes by default; Vite is optional |
| Fits owner direction (Bun first, Node later) | Half | No | Yes |

## Open questions

- What is the minimum Bun version Sokudo supports, and how is it tested? ([#22](https://github.com/iam-mrkeyboard/pulse-js/issues/22), [#28](https://github.com/iam-mrkeyboard/pulse-js/issues/28))
- Can Bun's dev server HMR handle `.pulse` modules through a plugin, or does Sokudo keep its own server and only adopt the `import.meta.hot` API shape? This needs a prototype before #78 is specified.
- Does SSR keep using happy-dom ([#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75))? A string-based SSR would remove the last large dependency that the Vite and Node paths would have to carry.
