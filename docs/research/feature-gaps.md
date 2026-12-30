# Feature gap matrix

**Updated** 2026-12-30. Rival columns describe what each framework (with its usual meta-framework: SvelteKit, SolidStart or Solid Router) offers out of the box. ✅ built in, ◐ partial or experimental, ❌ missing.

## Matrix

| Feature | Sokudo 0.20.4 | Solid 2 | Svelte 5 | Astro 7 | Sokudo issue |
| --- | --- | --- | --- | --- | --- |
| Fine-grained reactivity | ✅ | ✅ | ✅ | via island framework | — |
| Correct reactive core (ownership, glitch-free, error isolation) | ✅ | ✅ | ✅ | — | [Decision 0015](../decisions/0015-reactive-core.md); hidden Show branches: [#34](https://github.com/iam-mrkeyboard/pulse-js/issues/34) |
| TypeScript in components | ❌ | ✅ | ✅ | ✅ | [#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68) |
| Two-way binding | ◐ (signals, value and checked only) | ❌ by design | ✅ | — | [#92](https://github.com/iam-mrkeyboard/pulse-js/issues/92) |
| Deep reactive stores | ❌ | ✅ | ✅ (`$state` proxies) | — | None yet |
| Async in the reactive graph | ❌ | ✅ | ◐ | ✅ (top-level `await` in pages) | [#71](https://github.com/iam-mrkeyboard/pulse-js/issues/71) for build-time data |
| Transitions and animations | ❌ | ◐ | ✅ | ✅ (view transitions) | None yet |
| File-based routing | ◐ (static paths only) | ✅ | ✅ | ✅ | [#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44) |
| Layouts | ❌ | ✅ | ✅ | ✅ | [#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44) |
| Dynamic routes, 404 | ❌ | ✅ | ✅ | ✅ | [#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44) |
| Data loading per route | ❌ | ✅ | ✅ | ✅ | [#71](https://github.com/iam-mrkeyboard/pulse-js/issues/71) |
| Head and metadata | ❌ | ✅ | ✅ | ✅ | [#41](https://github.com/iam-mrkeyboard/pulse-js/issues/41) |
| Zero JS for static pages, automatic | ✅ | ❌ | ◐ (per-page opt-out) | ✅ | — |
| Islands (partial hydration) | ❌ | ❌ | ❌ | ✅ | [#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77) |
| Hot reload that keeps state | ❌ | ✅ | ✅ | ✅ | [#78](https://github.com/iam-mrkeyboard/pulse-js/issues/78) |
| Strict CSP with no configuration | ✅ production | ❌ | ❌ (configurable) | ❌ (configurable) | Development: [ST-FR-32](../specs/04-styling-and-csp.md#csp-guarantees) |
| Request-time rendering, deploy adapters | ❌ | ✅ | ✅ | ✅ | After 1.0 |
| Sitemap, SEO checks | ❌ | ❌ | ❌ | ◐ (integration) | None yet ([SEO](seo-and-loading.md)) |
| Published on npm | ✅ | ✅ | ✅ | ✅ | [#49](https://github.com/iam-mrkeyboard/pulse-js/issues/49), [#50](https://github.com/iam-mrkeyboard/pulse-js/issues/50) |
| Editor support | ◐ | ✅ | ✅ | ✅ | [#55](https://github.com/iam-mrkeyboard/pulse-js/issues/55), [#59](https://github.com/iam-mrkeyboard/pulse-js/issues/59) |
| Works without Vite | ✅ | ❌ | ❌ | ❌ | — |

## What blocks adoption first

The gaps a new user hits in the first hour, in the order they hit them:

1. **TypeScript fails the build** as soon as a type annotation is added ([#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68)).
2. **Can't set a page title** ([#41](https://github.com/iam-mrkeyboard/pulse-js/issues/41)).
3. **Every edit reloads the page** and loses state ([#78](https://github.com/iam-mrkeyboard/pulse-js/issues/78)).
4. **No `/blog/[slug]`** ([#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44)).

Items 1 and 3 are in v0.21 on the [roadmap](../roadmap.md), and items 2 and 4 in v0.22. Three gaps that were here are closed: the packages are on npm since v0.20, `bind:` and dropped statements give an error since v0.19, and the README no longer promises islands.

## What Sokudo has that rivals lack

- **Strict CSP with no configuration.** Production pages pass `default-src 'self'` with no nonce, hash or setting. Rivals offer CSP as a configuration task.
- **Zero JS decided automatically, with one component model.** Astro reaches zero JS with two models (`.astro` plus a UI framework); Sokudo uses one `.pulse` format for static and interactive parts and decides per page.
- **The smallest interactive page measured:** 4.6 KB gzip with hydration, against 5.4 KB (Preact), 10.9 KB (Svelte 5) and 11.5 KB (Solid 2) for client-only counters ([benchmarks](benchmarks.md#size-a-counter-in-each-framework)).
- **One tool.** Bun installs, builds, serves and tests, with five runtime dependencies.
