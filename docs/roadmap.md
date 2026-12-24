# Delivery roadmap

Sokudo reaches 1.0 through five milestones. Each one ends with an exit check and the [release review gate](#release-review-gate). Milestones describe completion criteria, not dates. A release does not wait for every issue in its milestone: what is not ready moves to a later one ([when to release](development/releasing.md#when-to-release)). What 1.0 must contain and the targets it must meet are set in the [product overview](specs/00-overview.md). Each open issue belongs to exactly one milestone, and the same milestones exist on [GitHub](https://github.com/iam-mrkeyboard/pulse-js/milestones).

## Where we are

**2026-12-24.** v0.20 is on npm: `bun create sokudo my-app`. v0.20.1 fixes pages with their own `<html>` or `<body>` ([review](reviews/0.20.1.md)). Components work inside tables and lists, their CSS stays inside, and the runtime is a third smaller ([review](reviews/0.20.0.md)). It is a little ahead of Solid 2 in js-framework-benchmark ([progress](#progress)).

- **What works today:**
  - `.pulse` components with signals, List and Show
  - server rendering at build time with adopt-and-bind hydration
  - zero JS for static pages
  - strict CSP in production
  - per-page stylesheets
  - a dev server with live reload
- **What blocks real use:**
  - no TypeScript in `.pulse` files ([#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68))
  - npm packages imported by name fail in `sokudo dev` ([#118](https://github.com/iam-mrkeyboard/pulse-js/issues/118))
  - no dynamic routes or layouts ([#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44))
- **Next:** v0.21, Developer experience. `sokudo check` and TypeScript in `.pulse` files ([#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68)) come first.

## Milestones

| Milestone | Outcome | Exit check |
| --- | --- | --- |
| **v0.19 Correctness** | Everything the specs say works today, works: script compiler, reactivity, events, lists, hydration, server output, build errors. | Every gap in specs 01–05 linked to a v0.19 issue is Met and has a test. The docs site and `examples/counter` hydrate with 0 errors and 0 CSP violations in an automated browser test. The js-framework-benchmark geometric mean is no worse than v0.18's in the same run (1.17× vanilla). |
| **v0.20 Published as Sokudo** | Components work inside tables and lists, and their CSS stays inside. Anyone can run `bun create sokudo my-app`. No Pulse names remain except the `.pulse` extension. The docs site, README and SECURITY.md are true. CI is hardened and runs a real-browser test. | On a clean machine with only Bun installed: scaffold from npm, build, preview, and see the counter work. `grep -ri pulse` on the built output finds only `.pulse` file names. Every config option is honored or removed. |
| **v0.21 Developer experience** | TypeScript in `.pulse` with `sokudo check`, hot reload that keeps state, an error overlay for every compile error, and a working VS Code extension. | Edit a component while a counter shows 5: the change appears and the count stays 5. A type error in a page fails `sokudo check` with file and line, and shows in the editor. Every compile error from the [SFC spec](specs/01-sfc-format.md) shows in the overlay. |
| **v0.22 App features** | File-based routing with layouts and dynamic routes, build-time data loading, `<head>` management, and server rendering without fake browser globals. | The docs site's blog uses `[slug].pulse`, a layout, `load()` and per-page `<title>` and meta tags. `typeof window` is `'undefined'` during server rendering. |
| **1.0** | Islands, and the speed and size targets met. | Only interactive components hydrate, with `hydrate="visible"` working. js-framework-benchmark geomean at or below Solid 2's in the same run. All runtime modules together ≤ 6 KB gzip. The release review gate passes with no open bug of crash, data-loss or security severity. |

After 1.0: the Vite plugin and Node.js support ([research](research/bun-vs-vite.md)), client-side navigation, and the ecosystem.

## Progress

Where we come from and where we are going, on the same benchmark. Every release adds its row before it ships ([release checklist](development/releasing.md#release-checklist)). Speed is the geometric mean of the nine js-framework-benchmark CPU tests, divided by plain JavaScript in the same run, so 1.00× is as fast as plain JavaScript and lower is better.

| Release | Speed | Solid, same run | All runtime modules, gzip | Counter page, gzip | How the entry was written |
| --- | --- | --- | --- | --- | --- |
| v0.15 runtime (2026-09-24) | 1.39× | 1.13× (1.9.3) | not recorded | not recorded | By hand, runtime API |
| v0.16 (2026-09-24) | 1.16× | 1.13× (1.9.3) | not recorded | not recorded | By hand, runtime API |
| v0.18 (2026-12-23) | 1.17× | 1.10× (2.0.0-rc.18) | 7,041 B | 4,657 B | By hand: its compiler could not put rows in a table |
| **v0.19** (2026-12-23) | **1.08×** | 1.10× (2.0.0-rc.18) | 8,660 B | 3,432 B | **A normal `.pulse` component**. The code written by hand for v0.18: 1.12× |
| **v0.20** (2026-12-23) | **1.05×**, v0.19 in the same run 1.07× | 1.08× (2.0.6) | 5,580 B | 2,913 B | **A normal `.pulse` component** |
| v0.21 and v0.22 | No test more than 5% slower than the release before | | No growth without a stated reason | Tracked | A normal `.pulse` component |
| **1.0 target** | **At or below Solid 2, same run** | | **≤ 6 KB** | Tracked | A normal `.pulse` component |

v0.20.1 has no row: its browser code is the same as in v0.20, byte for byte.

Compare the speed of two rows only when they were measured in the same run: Chrome and the machine's state change the ratios. v0.18 and v0.19 were, and so were v0.19 and v0.20. The results per test are in [benchmarks](research/benchmarks.md#js-framework-benchmark).

## Issue plan

The milestone of every open issue. GitHub milestones mirror this list; when they differ, GitHub is updated to match this file.

### v0.20 Published as Sokudo (0)

Every issue is fixed ([review](reviews/0.20.0.md)).

### v0.20.1 Fix for full-page HTML (0)

One bug that v0.20.0 introduced: [#162](https://github.com/iam-mrkeyboard/pulse-js/issues/162), fixed ([review](reviews/0.20.1.md)).

### v0.20.2 No silent losses (8)

Bugs that lose files, crash or give a wrong result, mostly without an error. Testing the beta of v0.20 found them.

- [#148](https://github.com/iam-mrkeyboard/pulse-js/issues/148) Whitespace next to `<output>` and other inline elements is dropped, so words run together
- [#151](https://github.com/iam-mrkeyboard/pulse-js/issues/151) Build and dev server keep every rendered page in memory: Bun crashes at ~4,800 pages, dev grows ~0.4 MB per request
- [#153](https://github.com/iam-mrkeyboard/pulse-js/issues/153) onCleanup at the top of a component prints "will not run" on every server render
- [#158](https://github.com/iam-mrkeyboard/pulse-js/issues/158) Two pages with the same route (`docs.pulse` and `docs/index.pulse`) both build, and one silently replaces the other
- [#163](https://github.com/iam-mrkeyboard/pulse-js/issues/163) A prop without a value (`<Card featured />`) is an empty string, so it reads as false
- [#164](https://github.com/iam-mrkeyboard/pulse-js/issues/164) Config check misses wrong values and nested keys: compress: 'zstd' silently turns compression off
- [#167](https://github.com/iam-mrkeyboard/pulse-js/issues/167) bind:value on a `<select>` turns a number signal into a string when the user picks an option
- [#168](https://github.com/iam-mrkeyboard/pulse-js/issues/168) sokudo build writes the site into srcDir when outDir points there; clean refuses it but build does not

### v0.21 Developer experience (17)

- [#28](https://github.com/iam-mrkeyboard/pulse-js/issues/28) Tooling: lint/format, real-browser e2e (Playwright), coverage, CI matrix, release automation, vscode-extension in CI
- [#46](https://github.com/iam-mrkeyboard/pulse-js/issues/46) Dev: page compile errors return HTTP 200 with "SSR Error: Bundle failed" instead of the error overlay
- [#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68) TypeScript in .pulse <script> (annotations, lang="ts") fails the build
- [#70](https://github.com/iam-mrkeyboard/pulse-js/issues/70) Dynamic class/style: attribute interpolation (class="a {x}") is literal, style={{…}} is dropped, class={{…}} renders [object Object]
- [#73](https://github.com/iam-mrkeyboard/pulse-js/issues/73) Show fallback with markup (as documented: fallback={<p>…</p>}) fails the build — only text fallbacks work
- [#78](https://github.com/iam-mrkeyboard/pulse-js/issues/78) "HMR" is a full page reload for every .pulse edit (even style-only); hot-update client path is dead code
- [#86](https://github.com/iam-mrkeyboard/pulse-js/issues/86) Repo-level Pulse leftovers (LICENSE 'Pulse Team', benchmarks) + decide: .pulse extension, pulse-js repo name, legacy specifiers
- [#90](https://github.com/iam-mrkeyboard/pulse-js/issues/90) Accessibility: docs/examples have unlabeled inputs, nameless icon buttons, broken heading order; no compile-time a11y warnings
- [#118](https://github.com/iam-mrkeyboard/pulse-js/issues/118) Dev server: importing an npm package by name stops the page from hydrating
- [#119](https://github.com/iam-mrkeyboard/pulse-js/issues/119) Compiler: `&quot;` and other character references in a quoted handler are not decoded
- [#134](https://github.com/iam-mrkeyboard/pulse-js/issues/134) A recursive component runs handlers of the children it passes to itself in the wrong copy
- [#149](https://github.com/iam-mrkeyboard/pulse-js/issues/149) Build prints raw parser errors with stack traces when a `<script>` has a syntax error
- [#152](https://github.com/iam-mrkeyboard/pulse-js/issues/152) Importing a .css file from a component: interactive pages fail to build, static pages drop it, dev page never hydrates
- [#156](https://github.com/iam-mrkeyboard/pulse-js/issues/156) Some build errors name no file or line (missing import, `<div>` in `<p>`, CSS parse errors)
- [#159](https://github.com/iam-mrkeyboard/pulse-js/issues/159) build.ssrErrors: 'warn' is ignored by sokudo dev, which shows the red SSR Error box instead
- [#160](https://github.com/iam-mrkeyboard/pulse-js/issues/160) Unknown event names (onDoubleClick) compile to handlers that never run, and handler errors are logged as effect errors
- [#166](https://github.com/iam-mrkeyboard/pulse-js/issues/166) tsconfig path aliases (@/components/...) fail the build with ENOENT and break hydration in dev

### v0.22 App features (9)

- [#41](https://github.com/iam-mrkeyboard/pulse-js/issues/41) No head management: page <title>/<meta> can't be set; <head> in a page lands inside <body>
- [#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44) Routing: dynamic routes, 404 page, _-prefixed non-page files, base path, layouts
- [#71](https://github.com/iam-mrkeyboard/pulse-js/issues/71) No async data loading: top-level await in a page script fails SSR silently; no build-time loader API
- [#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75) SSR runs page code with fake browser globals (window, localStorage, navigator) — typeof window guards fail; HappyDOM UA / 1024px baked into HTML
- [#154](https://github.com/iam-mrkeyboard/pulse-js/issues/154) A component in a hidden `<Show>` keeps running: timers fire, effects rerun, onCleanup never runs
- [#155](https://github.com/iam-mrkeyboard/pulse-js/issues/155) Spreading props onto an element (`<dt {...rest}>`) is not supported, and the error doesn't say so
- [#157](https://github.com/iam-mrkeyboard/pulse-js/issues/157) Static pages keep hydration markers (`<!--[-->`, `<!---->`, data-p-key) though they ship no JavaScript
- [#161](https://github.com/iam-mrkeyboard/pulse-js/issues/161) Values from .env render on the server, then vanish when the page hydrates; no documented way to use public env values
- [#165](https://github.com/iam-mrkeyboard/pulse-js/issues/165) Named slots: `<slot name>` is written out as a literal element and named content lands in the default slot, with no error

### 1.0 (4)

- [#20](https://github.com/iam-mrkeyboard/pulse-js/issues/20) Restructure packages/sokudo: split runtime / compiler / server / build / cli; move compiler out of src/server
- [#25](https://github.com/iam-mrkeyboard/pulse-js/issues/25) Write a .pulse single-file component spec (syntax, expression rules, compiler↔runtime contract) with conformance tests
- [#26](https://github.com/iam-mrkeyboard/pulse-js/issues/26) Project docs: ARCHITECTURE.md, versioning/release policy, browser support matrix, RFC process, governance, 1.0 criteria
- [#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77) "Islands architecture" claim: a page with one interactive component ships & hydrates the entire page (static markup duplicated in JS)

### VS Code extension (6)

It has its own version, so it does not hold up a release of the framework.

- [#55](https://github.com/iam-mrkeyboard/pulse-js/issues/55) VS Code extension: tree-sitter-html.wasm is not copied to server/out — language server fails to start (ENOENT)
- [#56](https://github.com/iam-mrkeyboard/pulse-js/issues/56) VS Code extension: all contributed settings (diagnostics.enabled, autocomplete.*, …) are ignored
- [#57](https://github.com/iam-mrkeyboard/pulse-js/issues/57) VS Code extension offers nonexistent APIs (createResource, onMount, For/Switch/Match) and misses real ones (List, batch, untrack…)
- [#58](https://github.com/iam-mrkeyboard/pulse-js/issues/58) VS Code validator: false 'not defined' errors for template literals in expressions
- [#59](https://github.com/iam-mrkeyboard/pulse-js/issues/59) VS Code extension manifest: placeholder repo URL, old Pulse naming, broken test/lint scripts, not in workspace/CI
- [#87](https://github.com/iam-mrkeyboard/pulse-js/issues/87) VS Code extension still Pulse-branded throughout (language id, settings pulse.*, grammar scopes, diagnostics source, classes)

## Release review gate

A release ships only after a written review in `docs/reviews/<version>.md` shows that it passes:

| Area | Pass criteria |
| --- | --- |
| Functionality | Every requirement the release claims is Met in its spec, with a passing test or a recorded manual check |
| Automated tests | `bun test`, `bun run typecheck` and `bun run build` pass. The browser test of all docs pages and examples passes. |
| Security | 0 CSP violations under `default-src 'self'` on every production page, and under `script-src 'self'` in development. No open security advisory without a fix. |
| Performance | js-framework-benchmark run on the same machine against the previous release, Solid 2 and vanilla JS, recorded in [benchmarks](research/benchmarks.md). No test regresses more than 5%. |
| Size | All runtime modules bundled, minified and gzipped are measured and recorded. No growth over the previous release without a stated reason. |
| Docs | CHANGELOG entry with migration notes for every break ([decision 0013](decisions/0013-versioning-before-1-0.md)). Specs, README and docs site match the release. |
| Known issues | Every open bug is listed with its severity. No crash, data loss or security problem is new since the last release. |

If the review fails, fix the failures and repeat the failed parts.

## Budgets

| Budget | 1.0 target | Now | Measured |
| --- | --- | --- | --- |
| js-framework-benchmark keyed geomean | ≤ Solid 2, same run | 1.08× vanilla (Solid 2.0.0-rc.18: 1.10× in the same run) | 2026-12-23 |
| All runtime modules, min + gzip | ≤ 6 KB | 5,580 B (13,447 B minified). v0.19: 8,660 B | 2026-12-23 |
| JS on a static page | 0 bytes | 0 bytes (17 of 30 docs pages) | 2026-12-18 |
| JS on `examples/counter`'s counter page | Tracked, no target | 6,958 B (2,913 B gzip) | 2026-12-23 |
| Docs site build time, 30 pages | Tracked, no target | 1.6 s | 2026-12-18 |

How each number is measured is in [benchmarks](research/benchmarks.md).

## Platform and browser matrix

| Platform | Support |
| --- | --- |
| Browsers | Chrome, Edge, Firefox and Safari (desktop and mobile) released in the last two years. Checked at each release against versions released since the same date two years earlier. |
| Output syntax | ES2022 ([BLD-FR-7](specs/05-build-output.md#output-layout)) |
| Bun | 1.4.0 or newer (`engines`). The full test suite fails on 1.3 and older: those versions drop a branch of our compiler. CI tests the minimum and one pinned newer version. |
| Node.js | Not supported before 1.0 |

## Engineering tracks (every milestone)

| Track | Rule |
| --- | --- |
| Specs first | A change to behavior updates its spec in the same pull request. A gap becomes Met only with a test. |
| Decisions | A change to the `.pulse` format, a public API, the compiler–runtime contract, security guarantees or the toolchain adds a [decision record](decisions/README.md). |
| Measurement | A change to the runtime, compiler output or scheduler runs the benchmark before merge. Numbers follow [principle 4](specs/00-overview.md#product-principles). |
| Security | CSP checks run on every pull request, on every page of the docs site and the example, in Chrome. Vulnerabilities are reported privately ([SECURITY.md](../SECURITY.md)). |
| Docs site | A user-visible feature gets a guide page on the docs site in the same release. |

## Risk register

| Risk | Impact | Mitigation | Resolved by |
| --- | --- | --- | --- |
| The scheduler fix (glitch-free, owned effects) slows the hot paths | Loses the speed lead it is meant to protect | Benchmark before merge; keep `createSelector` and direct DOM writes; study Solid 2 and Preact signals | v0.19 |
| Rewriting the script compiler (#80) breaks existing components | Regressions across the docs site | Compile every docs page and example before and after and compare the output; add conformance tests from spec 01 | v0.19 |
| Building SSR on happy-dom hides bugs (fake globals, foster parenting) | Server and client disagree | Decide string SSR vs DOM SSR before v0.22 ([#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75)) | v0.22 |
| Bun-only toolchain limits adoption | Node teams cannot try Sokudo | Keep compiler and runtime Bun-free; Vite plugin after 1.0 ([decision 0014](decisions/0014-bun-now-vite-plugin-later.md)) | After 1.0 |
| A breaking Bun release | Builds fail for users | CI runs on the minimum and on one pinned version. Moving to a new Bun is a pull request of its own | In place |
| Islands add JS and complexity per page | Larger pages, harder hydration | Islands only where interactive; measure page JS before and after on the docs site | 1.0 |
| One maintainer | Slow reviews, single point of failure | Specs, decisions and tests make the work transferable; CONTRIBUTING points to them | Ongoing |
| Scope growth | 1.0 never ships | Features outside the [1.0 scope](specs/00-overview.md#10-scope) wait until after 1.0 | Ongoing |

## Open questions

| Question | Decides | Needed by |
| --- | --- | --- |
| Islands: automatic for every interactive component, or opt-in? Which `hydrate=` values? | Owner, from the developer-flow mockups | 1.0 design, before v0.22 ends |
| `load()`: build time only, or also per request on a server? | Owner | v0.22 |
| Layouts by folder (`_layout.pulse`) or named per page? | Owner | v0.22 |
| Server rendering: keep happy-dom or move to string rendering ([#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75))? | Maintainers, with measurements | v0.22 |
| A strict-CSP mode for `sokudo dev` ([ST-FR-32](specs/04-styling-and-csp.md#csp-guarantees))? | Maintainers | v0.21 |
