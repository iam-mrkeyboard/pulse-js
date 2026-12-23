# Big ideas: how Sokudo gets ahead

**Updated** 2026-12-22. **Status** Research input, not final decisions. Ideas can change, merge or be dropped as experiments come in. Ideas 1 and 8 now have prototype results in [performance experiments](performance-experiments.md).

These come from the research in this folder: [benchmarks](benchmarks.md), [performance techniques](performance-techniques.md), [SEO and loading](seo-and-loading.md), [routing](routing.md), [competitive analysis](competitive-analysis.md) and [feature gaps](feature-gaps.md). Each idea gives the evidence, the expected gain, the cost, and how to prove it before committing.

**The thesis.** Rivals are adding features to their runtimes (Solid 2, Svelte 5) or to their build tools (Astro 7, TanStack Start). Sokudo can win by making its *compiler* know the whole site: what each page uses, which links exist, and what must be secured. Then the output carries only what is needed, is checked as a whole, and is secure without configuration. A content site built with Sokudo should be the fastest, smallest and most correct thing a user can deploy.

## Summary

| # | Idea | Gain | Cost | When |
| --- | --- | --- | --- | --- |
| 1 | Pay only for what a page uses | Counter page 4.6 → under 2.5 KB gzip | Medium | v0.20 |
| 2 | A size budget that fails the build | Size never regresses | Small | v0.20 |
| 3 | Instant navigation with zero router JavaScript | SPA-like speed on content sites, 0 KB router | Small | v0.22 |
| 4 | Islands that wake on first interaction | Near-zero startup JS on interactive pages | Large | 1.0 (islands), after 1.0 (wake on interaction) |
| 5 | SEO complete out of the box | Head, sitemap, structured data with no plugins | Medium | v0.22 |
| 6 | A build that checks the whole site | Broken links, missing titles and `alt` caught before deploy | Small | v0.21 |
| 7 | Security headers generated for the host | Strict CSP plus inline critical CSS, no setup | Medium | v0.22 |
| 8 | A faster, correct reactive core | Fixes #29–#31, less memory, stays under 1 KB | Medium | v0.19 |
| 9 | Typed routes without slow types | Typed links, no editor slowdown | Medium | v0.22 |
| 10 | Built for agents as well as people | Sokudo is the framework coding agents get right | Small | v0.21 |
| 11 | Watch Bun's bundle quality | Users' npm imports stay small | Small | Ongoing |
| 12 | A stability promise | Users trust upgrades | Small | v0.20 |
| 13 | Enter js-framework-benchmark with a clean entry | Public proof of speed, size and strict CSP together | Small | v0.20 |

## 1. Pay only for what a page uses

**Evidence.** The counter page is 4,642 B gzip, but the reactive core it needs is 406 B. Most of the rest is `dom.ts` (4,267 B alone), whose `mountPrimitives` carries List, Show, child-component and adoption code to every page. The dead islands loader also ships to every page ([benchmarks](benchmarks.md#size-runtime-modules)). Solid 2 and Svelte 5 show the opposite path: features in the core, 11 KB counters.

**Idea.** The compiler already knows which features each component uses. Split the runtime into small feature modules (`text`, `attr`, `events`, `list`, `show`, `component`, `adopt`) and import only those. Make it a rule that every future feature (stores, async, transitions, client router) is a module that costs nothing when unused. Add production-only stripping of development warnings and mangling of internal property names (Preact's method).

**Done in v0.20** ([#96](https://github.com/iam-mrkeyboard/pulse-js/issues/96)): the counter page is 2,913 B gzip and the whole runtime 5,580 B. What is left on that page is code it uses. The next step down is to ship only the interactive part of a page (islands, [#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77)).

**Prove it.** Counter page under 2.5 KB gzip, docs site total JS down at least 30%, all tests green.

## 2. A size budget that fails the build

**Evidence.** Sizes were measured by hand on 2026-12-19. Nothing stops them growing. Preact's small size is a habit, not an accident ([performance techniques](performance-techniques.md#how-preact-stays-small)).

**Idea.**

- Add `benchmarks/size/` to measure the runtime, the counter page and the rivals.
- In CI, fail any pull request that grows the counter page or runtime past the budget. **Done in v0.20**: `packages/sokudo/tests/page-size.test.ts`.
- `sokudo build` prints each page's JS and CSS size, gzip and brotli, and warns over a user-set budget.

**Prove it.** CI fails on a deliberate 200-byte regression.

## 3. Instant navigation with zero router JavaScript

**Evidence.** Content sites need fast page changes, not a client router. Speculation rules prerender the next page in Chrome and Edge, and other browsers ignore them safely. Cross-document view transitions animate page changes with one CSS rule ([SEO and loading](seo-and-loading.md#instant-navigation-without-a-client-router)).

**Idea.** `sokudo build` emits speculation rules as a JSON file plus the `Speculation-Rules` header (strict-CSP safe), and an opt-in view transition rule. Multi-page Sokudo sites then navigate like single-page apps while shipping 0 KB of router code.

**Prove it.** On the docs site in Chrome, hover-then-click navigation shows the next page in under 100 ms, with no JS added to static pages.

## 4. Islands that wake on first interaction

**Evidence.** Whole-page hydration replays every component. Astro solves it with islands, Qwik and Marko with resumability ([performance techniques](performance-techniques.md#startup-hydration-islands-and-resumability)). Sokudo already has three of resumability's four parts:

- one delegated listener on `document`
- handler references as strings in HTML
- server markers on every binding

**Idea.**

- **Step 1, for 1.0** ([#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77)). Only interactive components hydrate, and they can wait for idle or for visibility. Static markup is no longer duplicated in JS.
- **Step 2, after 1.0.** Also wait for interaction. On the first event, the delegated listener loads that component's chunk, restores its signal values from serialized state in the HTML, and runs the handler. Pages run no component code until the user acts.

**Prove it.** Docs pages: JS executed on load near zero, INP under 100 ms on a throttled mobile profile, first-click delay measured and kept under 50 ms after prefetch.

## 5. SEO complete out of the box

**Evidence.** Sokudo can't set a title ([#41](https://github.com/iam-mrkeyboard/pulse-js/issues/41)), JSON-LD breaks the build ([#67](https://github.com/iam-mrkeyboard/pulse-js/issues/67)), and there is no sitemap. Rivals cover these with integrations.

**Idea.** Build it all in:

- a `<head>` block in pages and layouts, merged and escaped
- a JSON-LD helper that serializes data safely
- `sitemap.xml` and `robots.txt` from the route tree when `site` is configured
- canonical URLs that follow one trailing-slash policy

**Prove it.** The docs site passes Lighthouse SEO at 100, with no plugin installed.

## 6. A build that checks the whole site

**Evidence.** Sokudo builds every page in one process, so it can see every page, link and image at once. No rival checks this by default.

**Idea.** `sokudo check` (also run by `sokudo build`):

- broken internal links and anchors
- missing or duplicate titles and descriptions
- missing `lang` or `alt`
- images without dimensions
- pages over the size budget
- inline code that would break the CSP

Warnings by default, errors with `--strict`, and JSON output for CI and agents.

**Prove it.** Run it on the docs site: it should find any broken links that exist today, and exit non-zero in strict mode when a page is broken on purpose.

## 7. Security headers generated for the host

**Evidence.** Strict CSP costs one render-blocking stylesheet: 190–320 ms of cold first paint ([0010](../decisions/0010-strict-style-csp.md)). On the docs site, inlining each page's CSS with a CSP hash nearly halved first paint on an emulated slow 4G phone (1,360 to 760 ms), with 0 violations on 26 pages. It breaks sites that also send today's header without the hash, so the generated header is part of the feature ([performance experiments](performance-experiments.md#inline-css-on-the-docs-site-under-strict-csp)). Users still have to write their own CSP header to benefit.

**Idea.** The build hashes any inlined critical CSS and writes the full header set for the target host: `_headers` for Netlify and Cloudflare, `vercel.json`, or a plain list. The set includes the CSP with exact hashes, `X-Content-Type-Options`, a referrer policy and the speculation rules header. Strict security plus inline critical CSS, with zero configuration.

**Prove it.** The docs site deployed with the generated headers scores A+ on a public header scanner, with cold first paint at least 150 ms faster.

## 8. A faster, correct reactive core

**Evidence.** The core uses a `Set` per node, runs effects synchronously and has no owner tree or glitch-free ordering ([#29](https://github.com/iam-mrkeyboard/pulse-js/issues/29), [#30](https://github.com/iam-mrkeyboard/pulse-js/issues/30), [#31](https://github.com/iam-mrkeyboard/pulse-js/issues/31), [#93](https://github.com/iam-mrkeyboard/pulse-js/issues/93)). Vue 3.6 rewrote its reactivity on the alien-signals algorithm ([performance techniques](performance-techniques.md#alien-signals-adopted-by-vue-36)).

**Idea.** Rewrite `core.ts` on a linked-list, push-pull graph with an owner tree, as part of the v0.19 correctness milestone instead of patching the current core.

**Prove it.** All reactivity specs met, micro benchmarks equal or faster, memory after 10,000 create and dispose cycles flat, core still under 1 KB gzip.

**Result (2026-12-22).** Built, see [decision 0015](../decisions/0015-reactive-core.md). The scheduling and ownership specs are met, it is as fast or faster, and memory stays flat after 80,000 rows. The size goal is missed: 1,629 B gzip.

## 9. Typed routes without slow types

**Evidence.** TanStack Router's types are the best in class but slow editors on large apps. Vue Router 5 generates types from files instead ([routing](routing.md)).

**Idea.** The build writes a flat route type file. `href()` checks paths and params. `load()` results are typed for their page. No inference over a route tree.

**Prove it.** A generated 1,000-route project type-checks in under 2 s and the editor stays responsive.

## 10. Built for agents as well as people

**Evidence.** Many apps are now written by coding agents. Astro 7 added a background dev server and JSON logs for them ([InfoQ](https://infoq.com/news/2026/08/astro-7-release-speed)). The `solid-js` 2.0.5 package ships a `CHEATSHEET.md` and a `skills/` folder in the npm package itself (seen in the installed package, 2026-12-19). A small framework that agents get wrong will not be adopted.

**Idea.**

- Ship `llms.txt` and a cheatsheet in the package.
- Give every compiler error a code, a fix hint and a docs link.
- Add `--json` output for `build`, `check` and `dev` logs.
- Keep the scaffold's `AGENTS.md` short and true.

**Prove it.** An agent given only the package docs builds a blog with a dynamic route and a counter island, with no errors, in one attempt. Run it as a test before each release.

## 11. Watch Bun's bundle quality

**Evidence.** The same Svelte app bundled by Bun 1.4.5 was twice the size of Vite 8's output, and Solid 2 was 23% larger ([benchmarks](benchmarks.md#size-a-counter-in-each-framework)). Sokudo's own runtime is unaffected, but users' npm dependencies are.

**Idea.**

- Add a CI check that bundles a few popular libraries with Bun and with Rolldown.
- Report the gaps to Bun with small reproductions.
- If the gap stays, the host interface of [0014](../decisions/0014-bun-now-vite-plugin-later.md) allows bundling client code with Rolldown while keeping Bun for everything else.

**Prove it.** A tracked table of the gap per Bun release.

## 12. A stability promise

**Evidence.** Churn is the top complaint about React Router, and every rival had a painful major release ([competitive analysis](competitive-analysis.md#root-causes-behind-the-problems)).

**Idea.**

- Freeze the names users write before 1.0: file conventions, `load`, `paths`, `href`, config keys and package names.
- After 1.0, a removed API gets one minor release of warnings and a codemod.
- Publish the promise in the docs.

**Prove it.** Every breaking change in v0.20–1.0 ships with a migration note, and every change after 1.0 with a codemod.

## 13. Enter js-framework-benchmark with a clean entry

**Evidence.** The benchmark measures CPU, memory, size and first paint, and flags entries that fail `default-src 'self'` (note #1139). 49 of 222 entries fail it, including Astro, Marko and Qwik. Sokudo's current entry is hand-written DOM code with its own delegation, so it would carry notes #772 and #801, and it was never submitted ([benchmarks](benchmarks.md#what-the-benchmarks-results-and-issues-teach)).

**Idea.** Rebuild the entry from `App.pulse` with the real compiler, check it with the benchmark's `rebuild-ci`, `isKeyed` and `checkCSP` tools, and submit it once the package is on npm. It would be the first framework on that table to combine server rendering and zero-JS pages with a small, fast, CSP-clean client.

**Prove it.** The entry is merged upstream with no notes. CPU ≤ 1.12×, memory ≤ 1.25× and compressed size ≤ 4 KB in the next official run.

## Suggested order

- **v0.19:** 8 (core rewrite, as part of correctness)
- **v0.20:** 1 and 2 (size), 12 (promise), 13 (benchmark entry)
- **v0.21:** 6 (`sokudo check`) and 10 (agents), alongside TypeScript and hot reload
- **v0.22:** 3, 5, 7 and 9, with the router and data loading
- **1.0:** 4 step 1 (islands)
- **After 1.0:** 4 step 2 (wake on interaction), the Vite plugin, request-time rendering with streaming

## Open questions

These stay open while the research continues.

1. Which ideas hold up when tested.
2. The size targets. The first proposal was a counter page under 2.5 KB gzip and a runtime under 6 KB. The [prototype](performance-experiments.md) suggests the counter can go lower.
3. Whether 1.0 needs a client router, or idea 3 is enough for navigation ([routing open questions](routing.md#open-questions-for-the-owner)).
