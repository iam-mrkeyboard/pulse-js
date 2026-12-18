# Delivery roadmap

Sokudo reaches 1.0 through five milestones. Each one ends with an exit check and the [release review gate](#release-review-gate). Milestones describe completion criteria, not dates. What 1.0 must contain and the targets it must meet are set in the [product overview](specs/00-overview.md). Each open issue belongs to exactly one milestone, and the same milestones exist on [GitHub](https://github.com/iam-mrkeyboard/pulse-js/milestones).

## Where we are

**2026-12-18.** v0.18.0 shipped on 2026-10-05: the CSP-safe runtime and strict style CSP. The npm rename to Sokudo is merged but not released. The December audit filed issues #10 to #90 ([review](reviews/2026-12-audit.md)). Writing the specs added #91 to #94. The engineering docs are being rebuilt on branch `docs/professional-docs`.

- **What works today:**
  - `.pulse` components with signals, List and Show
  - server rendering at build time with adopt-and-bind hydration
  - zero JS for static pages
  - strict CSP in production
  - per-page stylesheets
  - a dev server with live reload
- **What blocks real use:**
  - the regex script parser ([#80](https://github.com/iam-mrkeyboard/pulse-js/issues/80)) and its five dependent bugs
  - event propagation ([#64](https://github.com/iam-mrkeyboard/pulse-js/issues/64))
  - component children ([#63](https://github.com/iam-mrkeyboard/pulse-js/issues/63))
  - the List hydration crash ([#88](https://github.com/iam-mrkeyboard/pulse-js/issues/88))
  - not being on npm ([#49](https://github.com/iam-mrkeyboard/pulse-js/issues/49))
- **Next:** v0.19 Correctness. Start with [#80](https://github.com/iam-mrkeyboard/pulse-js/issues/80), the script compiler, then the reactivity owner tree and scheduler ([#29](https://github.com/iam-mrkeyboard/pulse-js/issues/29), [#31](https://github.com/iam-mrkeyboard/pulse-js/issues/31)).

## Milestones

| Milestone | Outcome | Exit check |
| --- | --- | --- |
| **v0.19 Correctness** | Everything the specs say works today, works: script compiler, reactivity, events, lists, hydration, server output, scoped CSS, build errors. | Every gap in specs 01–05 linked to a v0.19 issue is Met and has a test. The docs site and `examples/counter` hydrate with 0 errors and 0 CSP violations in an automated browser test. The js-framework-benchmark geometric mean is no worse than v0.18's 1.14–1.16× vanilla on the same machine. |
| **v0.20 Published as Sokudo** | Anyone can run `bun create sokudo my-app`. No Pulse names remain except the `.pulse` extension. The docs site, README and SECURITY.md are true. CI is hardened and runs a real-browser test. | On a clean machine with only Bun installed: scaffold from npm, build, preview, and see the counter work. `grep -ri pulse` on the built output finds only `.pulse` file names. Every config option is honored or removed. |
| **v0.21 Developer experience** | TypeScript in `.pulse` with `sokudo check`, hot reload that keeps state, an error overlay for every compile error, and a working VS Code extension. | Edit a component while a counter shows 5: the change appears and the count stays 5. A type error in a page fails `sokudo check` with file and line, and shows in the editor. Every compile error from the [SFC spec](specs/01-sfc-format.md) shows in the overlay. |
| **v0.22 App features** | File-based routing with layouts and dynamic routes, build-time data loading, `<head>` management, and server rendering without fake browser globals. | The docs site's blog uses `[slug].pulse`, a layout, `load()` and per-page `<title>` and meta tags. `typeof window` is `'undefined'` during server rendering. |
| **1.0** | Islands, and the speed and size targets met. | Only interactive components hydrate, with `hydrate="visible"` working. js-framework-benchmark geomean at or below Solid 2's in the same run. All runtime modules together ≤ 6 KB gzip. The release review gate passes with no open bug of crash, data-loss or security severity. |

After 1.0: the Vite plugin and Node.js support ([research](research/bun-vs-vite.md)), client-side navigation, and the ecosystem.

## Issue plan

The milestone of every open issue. GitHub milestones mirror this list; when they differ, GitHub is updated to match this file.

### v0.19 Correctness (44)

- [#10](https://github.com/iam-mrkeyboard/pulse-js/issues/10) Production static styles use !important: runtime style writes and CSS animations break (dev/prod mismatch)
- [#11](https://github.com/iam-mrkeyboard/pulse-js/issues/11) Non-bubbling events (mouseenter, focus, scroll…) fire on ancestors via capture delegation
- [#12](https://github.com/iam-mrkeyboard/pulse-js/issues/12) Component 'style' prop is silently dropped
- [#13](https://github.com/iam-mrkeyboard/pulse-js/issues/13) Minor v0.18 follow-ups: 'undefined' class merge, silent binding errors, dev HMR hook
- [#14](https://github.com/iam-mrkeyboard/pulse-js/issues/14) Attribute bindings: disabled={false} stays disabled, null renders as "null"
- [#16](https://github.com/iam-mrkeyboard/pulse-js/issues/16) Compiler: state variables whose names start with 'set' (settings, setup…) are never unwrapped
- [#17](https://github.com/iam-mrkeyboard/pulse-js/issues/17) Compiler: transformExpression ignores scope — shorthand props and shadowing params break the build; ES2021+ syntax leaks accessor source into HTML
- [#18](https://github.com/iam-mrkeyboard/pulse-js/issues/18) Compiler: List row variable used only via spread (...row) is dropped from the closure and renders empty
- [#19](https://github.com/iam-mrkeyboard/pulse-js/issues/19) Build: client bundle errors are reported only as "Bundle failed" (Bun.build throws AggregateError)
- [#29](https://github.com/iam-mrkeyboard/pulse-js/issues/29) Reactivity: effects created inside an effect are never disposed (leak + duplicate runs)
- [#30](https://github.com/iam-mrkeyboard/pulse-js/issues/30) Reactivity: a throwing effect aborts notification of remaining subscribers and throws into the setter caller
- [#31](https://github.com/iam-mrkeyboard/pulse-js/issues/31) Reactivity scheduler: no dedup/topological order (redundant runs), self-writing effect overflows the stack, eager memos
- [#32](https://github.com/iam-mrkeyboard/pulse-js/issues/32) Signals cannot store functions (setter treats them as updaters) — undocumented
- [#33](https://github.com/iam-mrkeyboard/pulse-js/issues/33) List: row index is never updated when keyed rows move (stale {index} and handlers)
- [#34](https://github.com/iam-mrkeyboard/pulse-js/issues/34) Show: branch effects created after mount are unowned — leak after the row is removed, keep running while hidden
- [#35](https://github.com/iam-mrkeyboard/pulse-js/issues/35) Show re-inserts its branch on every truthy→truthy change (input loses focus, animations restart)
- [#36](https://github.com/iam-mrkeyboard/pulse-js/issues/36) Dev-only List duplicate-key check always runs in production (process undefined in browser, no NODE_ENV define)
- [#37](https://github.com/iam-mrkeyboard/pulse-js/issues/37) Constant template expressions ({1 + 1}, {'hi'}, {false}) are emitted as literal text with braces
- [#38](https://github.com/iam-mrkeyboard/pulse-js/issues/38) {null} / {undefined} render as the words "null" / "undefined" (SSR and client)
- [#39](https://github.com/iam-mrkeyboard/pulse-js/issues/39) SSR ignores bind:value / bind:checked — inputs, textareas and selects render empty until hydration
- [#40](https://github.com/iam-mrkeyboard/pulse-js/issues/40) SSR renders checked="" for checked={false} (checkbox appears checked before hydration)
- [#42](https://github.com/iam-mrkeyboard/pulse-js/issues/42) public/ directory is not copied to dist on build; dev serves it under /public/ instead of /
- [#47](https://github.com/iam-mrkeyboard/pulse-js/issues/47) Parser: unterminated {expression} is silently accepted and produces broken markup
- [#51](https://github.com/iam-mrkeyboard/pulse-js/issues/51) Script statements are silently dropped: top-level createEffect(), onMount(), and side effects never run
- [#52](https://github.com/iam-mrkeyboard/pulse-js/issues/52) Template cannot call functions declared in the script ({helper()} renders literally)
- [#54](https://github.com/iam-mrkeyboard/pulse-js/issues/54) sokudo build exits 0 when SSR throws (e.g. ReferenceError) — ships pages that fail at runtime
- [#60](https://github.com/iam-mrkeyboard/pulse-js/issues/60) Scoped CSS leaks into child components (descendant-selector scoping: parent 'p {}' styles child <p>)
- [#61](https://github.com/iam-mrkeyboard/pulse-js/issues/61) CSS scoper: :global() mid-selector left in output (invalid CSS); commas inside :is()/:where()/:not() split the selector
- [#62](https://github.com/iam-mrkeyboard/pulse-js/issues/62) @keyframes names are not scoped — same-named animations in different components collide
- [#63](https://github.com/iam-mrkeyboard/pulse-js/issues/63) Component children are broken: rendered as escaped HTML / "[object Text]", not reactive, and vanish in stateful components
- [#64](https://github.com/iam-mrkeyboard/pulse-js/issues/64) Event delegation stops at the first handler — ancestor on* handlers never run (no bubbling)
- [#65](https://github.com/iam-mrkeyboard/pulse-js/issues/65) Event handlers get e.currentTarget === document (delegation doesn't set currentTarget)
- [#66](https://github.com/iam-mrkeyboard/pulse-js/issues/66) bind:value on type=number/range stores a string ("5"), not a number
- [#69](https://github.com/iam-mrkeyboard/pulse-js/issues/69) Destructuring props as the docs teach (const { label, variant = 'primary' } = props) breaks: literal output or component fails to mount
- [#72](https://github.com/iam-mrkeyboard/pulse-js/issues/72) Unkeyed List drops duplicate primitive values (['x','y','x'] renders 2 rows); Set/iterables render nothing
- [#76](https://github.com/iam-mrkeyboard/pulse-js/issues/76) Signal initialized from an earlier const (const base = 5; createSignal(base)) crashes: 'Cannot access before initialization' — page blank
- [#79](https://github.com/iam-mrkeyboard/pulse-js/issues/79) Production source maps are on by default (sourcemap ?? true) — full source published unless opted out
- [#80](https://github.com/iam-mrkeyboard/pulse-js/issues/80) Script parser is regex-based — root cause of dropped statements, destructuring/helper/ordering bugs; 'state' is a magic variable name
- [#81](https://github.com/iam-mrkeyboard/pulse-js/issues/81) Components inside <table>/<tbody>/<ul> corrupt the page: <tr>/<td> stripped, rows hoisted out, sibling elements vanish (wrapper <div>)
- [#82](https://github.com/iam-mrkeyboard/pulse-js/issues/82) <List> inside <tbody> renders rows outside the table (<pulse-list> host is foster-parented); <select>/<Show> affected too
- [#88](https://github.com/iam-mrkeyboard/pulse-js/issues/88) List hydration crashes when client has more items than SSR (cache.get(k).node TypeError) → full-page re-render wipes user input
- [#92](https://github.com/iam-mrkeyboard/pulse-js/issues/92) bind: on a non-signal or an unsupported property is silently ignored
- [#93](https://github.com/iam-mrkeyboard/pulse-js/issues/93) onCleanup outside an effect is silently ignored, even inside createRoot
- [#94](https://github.com/iam-mrkeyboard/pulse-js/issues/94) Sanitize javascript: URLs in bound href/src attributes (SSR and runtime)

### v0.20 Published as Sokudo (24)

- [#15](https://github.com/iam-mrkeyboard/pulse-js/issues/15) Leftover Pulse names in runtime/markup after Sokudo rename
- [#20](https://github.com/iam-mrkeyboard/pulse-js/issues/20) Restructure packages/sokudo: split runtime / compiler / server / build / cli; move compiler out of src/server
- [#21](https://github.com/iam-mrkeyboard/pulse-js/issues/21) Unreferenced modules shipped in the package: dev/error-overlay-v2, dev/auto-fixer, llm/code-understanding
- [#22](https://github.com/iam-mrkeyboard/pulse-js/issues/22) package.json metadata: claims Node >=18 support (Bun-only), bogus bun peerDependency, @types/acorn in dependencies
- [#23](https://github.com/iam-mrkeyboard/pulse-js/issues/23) js-framework-benchmark runtime copy has drifted from packages/sokudo (dom, list, show differ)
- [#24](https://github.com/iam-mrkeyboard/pulse-js/issues/24) Docs site: remove scratch pages, add getting started, references (SFC, runtime API, config, CLI), SSR/hydration, CSP/deploy, migration
- [#25](https://github.com/iam-mrkeyboard/pulse-js/issues/25) Write a .pulse single-file component spec (syntax, expression rules, compiler↔runtime contract) with conformance tests
- [#26](https://github.com/iam-mrkeyboard/pulse-js/issues/26) Project docs: ARCHITECTURE.md, versioning/release policy, browser support matrix, RFC process, governance, 1.0 criteria
- [#27](https://github.com/iam-mrkeyboard/pulse-js/issues/27) Make ROADMAP actionable: milestones, project board, linked issues, area labels
- [#28](https://github.com/iam-mrkeyboard/pulse-js/issues/28) Tooling: lint/format, real-browser e2e (Playwright), coverage, CI matrix, release automation, vscode-extension in CI
- [#43](https://github.com/iam-mrkeyboard/pulse-js/issues/43) Config options are declared but ignored (target, splitting, defaultLayout, criticalCSS, prefetch, devServer.open, …)
- [#45](https://github.com/iam-mrkeyboard/pulse-js/issues/45) SECURITY.md is outdated (still Pulse, lists 0.17.x as supported, no scope)
- [#48](https://github.com/iam-mrkeyboard/pulse-js/issues/48) sokudo preview: index.html cached immutable for a year; compressed hashed assets uncached; no Vary header
- [#49](https://github.com/iam-mrkeyboard/pulse-js/issues/49) sokudo / create-sokudo are not published to npm — documented 'bun create sokudo' fails; names unclaimed
- [#50](https://github.com/iam-mrkeyboard/pulse-js/issues/50) create-sokudo: template lacks .gitignore/tsconfig; can't scaffold into '.', no --help, no prompts
- [#53](https://github.com/iam-mrkeyboard/pulse-js/issues/53) README documents nonexistent APIs (createStore, createResource, onMount, state façade, on: directives)
- [#74](https://github.com/iam-mrkeyboard/pulse-js/issues/74) CLI polish: NaN% cache rate, unknown flags silently ignored, stack trace on busy port, 'Fastest Web Framework' claim
- [#83](https://github.com/iam-mrkeyboard/pulse-js/issues/83) Emitted output still Pulse-branded: pulse-component-<name> class on every component, <pulse-list>/<pulse-show>, data-pulse-*, __pulse_* globals
- [#84](https://github.com/iam-mrkeyboard/pulse-js/issues/84) Docs site still says Pulse (logo, 'Getting Started with Pulse', landing page); landing page claims 0.8KB runtime (actual ~7 KB gzip)
- [#85](https://github.com/iam-mrkeyboard/pulse-js/issues/85) Compiler error docs link points to https://pulsejs.org — a domain the project does not appear to control
- [#86](https://github.com/iam-mrkeyboard/pulse-js/issues/86) Repo-level Pulse leftovers (LICENSE 'Pulse Team', benchmarks) + decide: .pulse extension, pulse-js repo name, legacy specifiers
- [#89](https://github.com/iam-mrkeyboard/pulse-js/issues/89) CI hardening: no permissions block, bun-version latest, actions not SHA-pinned, no concurrency/timeout/cache
- [#90](https://github.com/iam-mrkeyboard/pulse-js/issues/90) Accessibility: docs/examples have unlabeled inputs, nameless icon buttons, broken heading order; no compile-time a11y warnings
- [#91](https://github.com/iam-mrkeyboard/pulse-js/issues/91) Dev server prints 'Ready in 0ms': process.uptime() seconds labeled as milliseconds

### v0.21 Developer experience (11)

- [#46](https://github.com/iam-mrkeyboard/pulse-js/issues/46) Dev: page compile errors return HTTP 200 with "SSR Error: Bundle failed" instead of the error overlay
- [#55](https://github.com/iam-mrkeyboard/pulse-js/issues/55) VS Code extension: tree-sitter-html.wasm is not copied to server/out — language server fails to start (ENOENT)
- [#56](https://github.com/iam-mrkeyboard/pulse-js/issues/56) VS Code extension: all contributed settings (diagnostics.enabled, autocomplete.*, …) are ignored
- [#57](https://github.com/iam-mrkeyboard/pulse-js/issues/57) VS Code extension offers nonexistent APIs (createResource, onMount, For/Switch/Match) and misses real ones (List, batch, untrack…)
- [#58](https://github.com/iam-mrkeyboard/pulse-js/issues/58) VS Code validator: false 'not defined' errors for template literals in expressions
- [#59](https://github.com/iam-mrkeyboard/pulse-js/issues/59) VS Code extension manifest: placeholder repo URL, old Pulse naming, broken test/lint scripts, not in workspace/CI
- [#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68) TypeScript in .pulse <script> (annotations, lang="ts") fails the build
- [#70](https://github.com/iam-mrkeyboard/pulse-js/issues/70) Dynamic class/style: attribute interpolation (class="a {x}") is literal, style={{…}} is dropped, class={{…}} renders [object Object]
- [#73](https://github.com/iam-mrkeyboard/pulse-js/issues/73) Show fallback with markup (as documented: fallback={<p>…</p>}) fails the build — only text fallbacks work
- [#78](https://github.com/iam-mrkeyboard/pulse-js/issues/78) "HMR" is a full page reload for every .pulse edit (even style-only); hot-update client path is dead code
- [#87](https://github.com/iam-mrkeyboard/pulse-js/issues/87) VS Code extension still Pulse-branded throughout (language id, settings pulse.*, grammar scopes, diagnostics source, classes)

### v0.22 App features (5)

- [#41](https://github.com/iam-mrkeyboard/pulse-js/issues/41) No head management: page <title>/<meta> can't be set; <head> in a page lands inside <body>
- [#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44) Routing: dynamic routes, 404 page, _-prefixed non-page files, base path, layouts
- [#67](https://github.com/iam-mrkeyboard/pulse-js/issues/67) Inline <script type="application/ld+json"> in a template breaks the build and blanks the page (JSON braces parsed as expressions)
- [#71](https://github.com/iam-mrkeyboard/pulse-js/issues/71) No async data loading: top-level await in a page script fails SSR silently; no build-time loader API
- [#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75) SSR runs page code with fake browser globals (window, localStorage, navigator) — typeof window guards fail; HappyDOM UA / 1024px baked into HTML

### 1.0 (1)

- [#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77) "Islands architecture" claim: a page with one interactive component ships & hydrates the entire page (static markup duplicated in JS)

## Release review gate

A release ships only after a written review in `docs/reviews/<version>.md` shows that it passes:

| Area | Pass criteria |
| --- | --- |
| Functionality | Every requirement the milestone claims is Met in its spec, with a passing test or a recorded manual check |
| Automated tests | `bun test`, `bun run typecheck` and `bun run build` pass. The browser test of all docs pages and examples passes. |
| Security | 0 CSP violations under `default-src 'self'` on every production page, and under `script-src 'self'` in development. No open security advisory without a fix. |
| Performance | js-framework-benchmark run on the same machine against the previous release, Solid 2 and vanilla JS, recorded in [benchmarks](research/benchmarks.md). No test regresses more than 5%. |
| Size | All runtime modules bundled, minified and gzipped are measured and recorded. No growth over the previous release without a stated reason. |
| Docs | CHANGELOG entry with migration notes for every break ([decision 0013](decisions/0013-versioning-before-1-0.md)). Specs, README and docs site match the release. |
| Known issues | Every open bug is listed with its severity. None is crash, data loss or security severity. |

If the review fails, fix the failures and repeat the failed parts.

## Budgets

| Budget | 1.0 target | Now | Measured |
| --- | --- | --- | --- |
| js-framework-benchmark keyed geomean | ≤ Solid 2, same run | 1.16× vanilla (Solid 1.9.3: 1.13× in the same run) | 2026-09-24 |
| All runtime modules, min + gzip | ≤ 6 KB | 7,233 B (18,458 B minified) | 2026-12-18 |
| JS on a static page | 0 bytes | 0 bytes (17 of 30 docs pages) | 2026-12-18 |
| JS on `examples/counter`'s counter page | Tracked, no target | 11,754 B (4,657 B gzip) | 2026-12-18 |
| Docs site build time, 30 pages | Tracked, no target | 1.6 s | 2026-12-18 |

How each number is measured is in [benchmarks](research/benchmarks.md).

## Platform and browser matrix

| Platform | Support |
| --- | --- |
| Browsers | Chrome, Edge, Firefox and Safari (desktop and mobile) released in the last two years. Checked at each release against versions released since the same date two years earlier. |
| Output syntax | ES2022 ([BLD-FR-7](specs/05-build-output.md#output-layout)) |
| Bun | Latest stable in CI. The minimum supported version is pinned in `engines` in v0.20 ([#22](https://github.com/iam-mrkeyboard/pulse-js/issues/22)). |
| Node.js | Not supported before 1.0 |

## Engineering tracks (every milestone)

| Track | Rule |
| --- | --- |
| Specs first | A change to behavior updates its spec in the same pull request. A gap becomes Met only with a test. |
| Decisions | A change to the `.pulse` format, a public API, the compiler–runtime contract, security guarantees or the toolchain adds a [decision record](decisions/README.md). |
| Measurement | A change to the runtime, compiler output or scheduler runs the benchmark before merge. Numbers follow [principle 4](specs/00-overview.md#product-principles). |
| Security | CSP checks run on every pull request once the browser test exists ([#28](https://github.com/iam-mrkeyboard/pulse-js/issues/28)). Vulnerabilities are reported privately ([SECURITY.md](../SECURITY.md)). |
| Docs site | A user-visible feature gets a guide page on the docs site in the same release. |

## Risk register

| Risk | Impact | Mitigation | Resolved by |
| --- | --- | --- | --- |
| The scheduler fix (glitch-free, owned effects) slows the hot paths | Loses the speed lead it is meant to protect | Benchmark before merge; keep `createSelector` and direct DOM writes; study Solid 2 and Preact signals | v0.19 |
| Rewriting the script compiler (#80) breaks existing components | Regressions across the docs site | Compile every docs page and example before and after and compare the output; add conformance tests from spec 01 | v0.19 |
| Building SSR on happy-dom hides bugs (fake globals, foster parenting) | Server and client disagree | Decide string SSR vs DOM SSR before v0.22 ([#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75)) | v0.22 |
| Bun-only toolchain limits adoption | Node teams cannot try Sokudo | Keep compiler and runtime Bun-free; Vite plugin after 1.0 ([proposed 0014](decisions/0014-bun-now-vite-plugin-later.md)) | After 1.0 |
| A breaking Bun release | Builds fail for users | Pin a minimum; CI on minimum and latest | v0.20 |
| npm names `sokudo` and `create-sokudo` taken before publishing | Rename again | Claim both names early in v0.20 ([#49](https://github.com/iam-mrkeyboard/pulse-js/issues/49)) | v0.20 |
| Islands add JS and complexity per page | Larger pages, harder hydration | Islands only where interactive; measure page JS before and after on the docs site | 1.0 |
| One maintainer | Slow reviews, single point of failure | Specs, decisions and tests make the work transferable; CONTRIBUTING points to them | Ongoing |
| Scope growth | 1.0 never ships | Features outside the [1.0 scope](specs/00-overview.md#10-scope) wait until after 1.0 | Ongoing |

## Open questions

| Question | Decides | Needed by |
| --- | --- | --- |
| Keep, document or remove the legacy `state` object ([SFC spec](specs/01-sfc-format.md#script-block))? | Owner | v0.19 (#80 rewrite) |
| Islands: automatic for every interactive component, or opt-in? Which `hydrate=` values? | Owner, from the developer-flow mockups | 1.0 design, before v0.22 ends |
| `load()`: build time only, or also per request on a server? | Owner | v0.22 |
| Layouts by folder (`_layout.pulse`) or named per page? | Owner | v0.22 |
| Server rendering: keep happy-dom or move to string rendering ([#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75))? | Maintainers, with measurements | v0.22 |
| A strict-CSP mode for `sokudo dev` ([ST-FR-32](specs/04-styling-and-csp.md#csp-guarantees))? | Maintainers | v0.21 |
| Accept proposed decision 0014 (Bun now, Vite plugin after 1.0)? | Owner | v0.20 |
