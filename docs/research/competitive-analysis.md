# Competitive analysis

**Updated** 2026-12-19. Sokudo's direct rivals are Solid 2, Svelte 5 and Astro 7 (owner, 2026-12-18). Others are included for the ideas they bring. Sizes are measured ([benchmarks](benchmarks.md)); everything else is linked to its source.

## Direct rivals

| | Solid 2 | Svelte 5 | Astro 7 | Sokudo 0.18 |
| --- | --- | --- | --- | --- |
| **Released** | 2.0 stable November 2026 ([alternativeto](https://alternativeto.net/news/2026/11/solid-2-0-reaches-stable-after-five-years-rebuilding-async-into-its-reactive-core/)) | 5.0 in 2024; 5.61 measured here | June 2026 ([Astro](https://astro.build/blog/astro-7/)) | v0.18.0, 2026-10-05 |
| **Model** | JSX compiled to DOM, signals | `.svelte` files compiled to DOM, runes (signals) | `.astro` pages rendered on the server, islands of any UI framework | `.pulse` files compiled to DOM, signals |
| **Counter page, gzip** | 11,546 B | 10,905 B | Depends on the island framework; 0 B for a static page | 4,642 B (with hydration) |
| **Toolchain** | Vite | Vite (SvelteKit) | Vite 8, Rust compiler | Bun |
| **Newest direction** | Async, transitions and optimistic updates inside the reactive core | Experimental `await` in markup, remote functions, attachments ([docs](https://svelte.dev/docs/svelte/await-expressions)) | Speed: Rust `.astro` compiler, Rust Markdown pipeline, 15–61% faster builds reported, background dev server for agents ([InfoQ](https://infoq.com/news/2026/08/astro-7-release-speed)) | Correctness, publish to npm, then router, TypeScript, data and islands ([roadmap](../roadmap.md)) |
| **Reported costs** | Significant breaking changes from 1.x; some experimental features dropped | Runes were a large migration from Svelte 4; runtime baseline grew | Stricter HTML parsing broke some templates; two component models (`.astro` plus a UI framework) | Many correctness gaps; not on npm yet |

## Context frameworks

| Framework | Why it matters to Sokudo |
| --- | --- |
| **Preact 11** (2026-09-29: Hydration 2.0, ESM-only) | Proof that size discipline lasts: 5.4 KB for a counter. Techniques in [performance techniques](performance-techniques.md#how-preact-stays-small). |
| **Vue 3.6** (Vapor mode, alien-signals) | The largest framework moving to compiled DOM output and a faster signal algorithm. Validates [0002](../decisions/0002-signals-and-direct-dom-updates.md) and [0004](../decisions/0004-template-cloning-with-path-walk.md). Reports on whether 3.6 is stable conflict. |
| **React 19** with React Router 8 | The default most users compare against. React Router 8 requires React 19.2.7+. Lessons in [routing](routing.md). |
| **Qwik 2** (RC October 2026) | Resumability: no hydration, handler code loads on first interaction ([InfoQ](https://infoq.com/news/2026/11/quik-2-streaming)). |
| **Marko 6** (Tags API now the default) | Compiler decides what ships, resumable pages, out-of-order streaming ([newsletter](https://markojs.com/docs/newsletter/june-2026)). |
| **Imba 2** (still alpha: 2.0.0-alpha.254) | Memoized DOM, zero-garbage updates. Its counter is 12.4 KB because router and CSS engine always ship. |
| **TanStack Start 1.0** (2026-10-13) | Type-safe routing and server functions on Vite 8. |
| **Lit, Angular** | Lit for standard web components; Angular for signals arriving in a large enterprise framework. Not direct rivals for content sites. |

## Root causes behind the problems

Across these frameworks, the reported problems trace back to a few causes. Each maps to a Sokudo principle ([product overview](../specs/00-overview.md#product-principles)).

| Root cause | Seen in | Sokudo's answer |
| --- | --- | --- |
| **Hydration replays the whole page.** The browser runs every component again to attach behavior to HTML it already has. | SvelteKit, SolidStart, React | Zero JS for static pages today; islands for 1.0 ([#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77)); later, waking on first interaction ([big ideas](big-ideas.md#4-islands-that-wake-on-first-interaction)) |
| **Runtime baselines grow with features.** Async, transitions and stores move into the core, and every page pays. | Solid 2 (11.5 KB counter), Svelte 5 (10.9 KB) | New features are separate modules the compiler imports only when used ([big ideas](big-ideas.md#1-pay-only-for-what-a-page-uses)) |
| **Breaking churn.** Rewrites, package renames and API renames. | React Router v4 → v8, Svelte 4 → 5, Solid 1 → 2, Astro 7's stricter HTML | Names decided before 1.0, migration notes for every break ([0013](../decisions/0013-versioning-before-1-0.md)) |
| **Bundler version coupling.** A Vite major forces a framework major. | React Router 8 (Vite 7+), TanStack Start 1.0 (Vite 8), Astro 7 (Vite 8) | Compiler and runtime independent of any bundler; Bun behind a host interface ([0014](../decisions/0014-bun-now-vite-plugin-later.md)) |
| **Type systems that cost editor speed.** | TanStack Router on large trees | Generated, flat route types ([routing](routing.md#design-principles-for-sokudos-router)) |
| **Security left to configuration.** Inline scripts and styles need nonces or hashes, set up by the user. | Most frameworks with hydration | Strict CSP with no configuration ([0009](../decisions/0009-compiled-closures-instead-of-eval.md), [0010](../decisions/0010-strict-style-csp.md)) |

## Where Sokudo aims to lead

| Area | Target (1.0) | Today | Best rival today |
| --- | --- | --- | --- |
| Smallest interactive page | ≤ 2.5 KB gzip counter | 4.6 KB | Preact 5.4 KB |
| Whole runtime | ≤ 6 KB gzip | 7.2 KB | — |
| Update speed (js-framework-benchmark) | Faster than Solid in the same run | 1.16× vanilla vs Solid 1.9.3 at 1.13× (September 2026, stale copy) | Solid |
| Zero JS | Every non-interactive page and every static part of an interactive page | Static pages only | Astro (islands) |
| Strict CSP | `default-src 'self'` with no nonce, hash or config, in production and development | Production only | — |
| SEO completeness | Head, sitemap, structured data and link checks built in | Missing | Astro with integrations |

## What to watch

- Solid 2's ecosystem migration: the size of its counter may fall as tree-shaking is tuned.
- Whether Vue 3.6 Vapor reaches parity with Solid in js-framework-benchmark.
- Qwik 2 stable, and whether resumability reaches mainstream frameworks.
- Firefox and Safari support for speculation rules and cross-document view transitions, which decide how far Sokudo can go without a client router.
