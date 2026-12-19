# Benchmarks: method and results

**Updated** 2026-12-19. Every number here was measured on this project's development machine unless a source is linked. Leaderboard numbers are never copied in as Sokudo results.

## Rules

1. **State the setup.** Every result gives its date, machine, browser or runtime, versions, and how it was run.
2. **Same run, same tools.** Compare frameworks only within one run, built with the same minifier and compression settings, or with each framework's own recommended production build, stated as such.
3. **Report what loses.** A result that makes Sokudo look worse is kept and explained, not dropped.
4. **Medians, after warm-up.** Micro benchmarks report the median of repeated runs after warm-up.
5. **No claims without a check.** Public claims (README, website) must link to a result in this file.

**Machine used below:** Intel Core i5-5300U (2 cores, 4 threads), Linux, Bun 1.4.5, Node for Vite builds, Vite 8.4.4. Compression: gzip level 9 and brotli quality 11 (`node:zlib`).

## Size: a counter in each framework

A button that counts clicks, built for production. Sokudo's counter is `examples/counter` (two buttons plus a derived value), built with `sokudo build`. It also includes the code that hydrates server-rendered HTML. The others render on the client only, so their hydration builds would be larger.

| Framework (version) | Build | Minified | gzip | brotli |
| --- | --- | ---: | ---: | ---: |
| Vanilla JS | Vite 8 | 172 B | 145 B | 87 B |
| **Sokudo** (0.18 + rename) | `sokudo build` (Bun) | 11,754 B | **4,642 B** | **4,116 B** |
| Preact 11.3.0 with hooks | Vite 8 | 12,949 B | 5,441 B | 4,956 B |
| Svelte 5.61.1 | Vite 8 + vite-plugin-svelte 7.3.3 | 27,612 B | 10,905 B | 9,986 B |
| Solid 2.0.5 | Vite 8 + vite-plugin-solid 3.0.0-next.27 | 28,412 B | 11,546 B | 10,581 B |
| Imba 2.0.0-alpha.254 | `imba build --web`, re-minified by Bun | 37,008 B | 12,353 B | 11,157 B |

**What it shows.**

- Sokudo's smallest interactive page is already the smallest of the five frameworks, even though it carries hydration code.
- Solid 2 and Svelte 5 now ship over 10 KB gzip for a counter. Both moved features into the core runtime: async handling and transitions in Solid 2, and the runes runtime in Svelte 5.
- Imba's runtime includes its router and CSS system whether a page uses them or not.

**The same apps built with `Bun.build` instead of Vite:**

| Framework | Vite 8 (Rolldown) gzip | Bun 1.4.5 gzip | Difference |
| --- | ---: | ---: | ---: |
| Preact | 5,441 B | 5,631 B | Bun +3% |
| Solid 2 | 11,546 B | 14,165 B | Bun +23% |
| Svelte 5 | 10,905 B | 22,189 B | Bun +103% |

Bun's tree-shaking kept large parts of Svelte's runtime that Rolldown removed. This matters to Sokudo users who import npm libraries. It is tracked in [big ideas](big-ideas.md#11-watch-buns-bundle-quality) and in the [Bun-versus-Vite research](bun-vs-vite.md).

## Size: runtime modules

Each module bundled alone with `Bun.build --minify`:

| Module | Minified | gzip | Ships on |
| --- | ---: | ---: | --- |
| Sokudo `core`, all exports | 1,644 B | 789 B | Every interactive page |
| Sokudo `core`: `createSignal`, `createEffect`, `createMemo` only | 737 B | 406 B | — |
| Sokudo `dom` | 10,474 B | 4,267 B | Every interactive page |
| Sokudo `list` | 5,931 B | 2,709 B | Pages with `<List>` |
| Sokudo `show` | 1,777 B | 821 B | Pages with `<Show>` |
| Sokudo `hydration`, `hydrate()` only | 1,809 B | 914 B | Every interactive page |
| alien-signals 3.2.1, all exports | 5,525 B | 1,935 B | (reference) |
| @preact/signals-core 1.15.0, all exports | 6,757 B | 2,470 B | (reference) |
| Preact 11.3.0 core, all exports | 12,109 B | 5,077 B | (reference) |

**Where the counter's 4.6 KB goes.** The reactive core is under 1 KB. Most of the page is `dom.ts`: one `mountPrimitives` function that contains the List, Show, component-placeholder and hydration-adoption paths. It ships whole even on a page with no List, Show or child component. The counter bundle also contains the dead islands loader (`hydrateAll`, which runs on every page) and about ten development warning strings.

**Quick experiment on the shipped counter bundle (no source changes):**

| Change | gzip | Saving |
| --- | ---: | ---: |
| As shipped (Bun minify) | 4,642 B | — |
| terser, 3 compress passes | 4,354 B | −6% |
| terser + drop `console.*` in production | 4,072 B | −12% |

The structural fix (compile only the paths a page uses) is larger and is described in [performance techniques](performance-techniques.md#size).

## js-framework-benchmark

Sokudo has a keyed entry in `benchmarks/js-framework-benchmark` for [krausest/js-framework-benchmark](https://github.com/krausest/js-framework-benchmark).

| Run | Result |
| --- | --- |
| 2026-09-24, Chrome 151 headless, count 10, 9 CPU tests, same run as vanillajs, Solid 1.9.3 and Vue | Sokudo geometric mean **1.16×** vanilla. Solid 1.9.3 **1.13×** in the same run. |

Per-test ratios are in the [CHANGELOG v0.16.0 measurements](../../CHANGELOG.md). Slowest test: clear all rows (1.39×).

**Known problem.** The entry uses a vendored copy of the runtime that has drifted from `packages/sokudo` ([#23](https://github.com/iam-mrkeyboard/pulse-js/issues/23)). The September result is therefore not a measurement of today's runtime. Until #23 is fixed (build the entry from the workspace package), the README must not quote it as current.

**Next run must include:** Solid 2.0, Svelte 5, Preact 11 with signals, Vue 3.6 Vapor and vanillajs, with memory and startup tests as well as CPU.

## Micro benchmarks

`benchmarks/micro/run.mjs` loads `bench.html` in headless Chrome through Puppeteer and reports medians. Run with `bun run bench` from the repository root. Results are in [benchmarks/micro/RESULTS.md](../../benchmarks/micro/RESULTS.md). The decisions they settled:

| Question | Result | Decision |
| --- | --- | --- |
| Clone a `<template>` or call `createElement`? | `createElement` 2.9 ms, clone 3.4 ms per 1,000 rows | Clone for compiled markup ([0004](../decisions/0004-template-cloning-with-path-walk.md)) |
| Batch DOM writes on a microtask? | Batching was slower: 0.8 ms against 0.1 ms on a 10,000-row partial update | Direct writes ([0002](../decisions/0002-signals-and-direct-dom-updates.md)) |
| Which keyed reconcile? | Prefix and suffix skip with a Map: append 2.7 ms, against 5.9 ms always-insertBefore and 3.9 ms LIS | Prefix and suffix with a Map |
| Hydrate or remount 1,000 rows? | Hydrate 0.2 ms, remount 1.0 ms | Adopt ([0006](../decisions/0006-adopt-and-bind-hydration.md)) |

## Build speed

| Project | Pages | Time | Date |
| --- | ---: | ---: | --- |
| `examples/counter` | 2 | about 115 ms | 2026-12-18 |
| `apps/docs` | 30 (13 interactive) | 1.6 s wall | 2026-12-18 |

## Not yet measured

- **Real page loading:** LCP, INP and CLS on the docs site, under a throttled mobile profile, cold and warm.
- **Memory:** heap after creating and clearing 10,000 rows, and retained memory after unmounting (relates to owner disposal, [#29](https://github.com/iam-mrkeyboard/pulse-js/issues/29)).
- **Hydration cost per page:** time from script start to interactive on the docs pages.
- **Build-time scaling:** 100, 1,000 and 10,000 pages.
- **Size per added component:** how many bytes each extra component adds to a page. This is where compiled output either stays small or grows quickly.
- **The size script itself:** the measurements above were run from a scratch script. It should be added under `benchmarks/size/` and run in CI with a budget ([big ideas](big-ideas.md#2-a-size-budget-that-fails-the-build)).
