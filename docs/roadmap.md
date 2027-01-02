# Delivery roadmap

Sokudo reaches 1.0 through five milestones. Each one ends with an exit check and the [release review gate](#release-review-gate). Milestones describe completion criteria, not dates. A release does not wait for every issue in its milestone: what is not ready moves to a later one ([when to release](development/releasing.md#when-to-release)). What 1.0 must contain and the targets it must meet are set in the [product overview](specs/00-overview.md). Each open issue belongs to exactly one milestone, and the same milestones exist on [GitHub](https://github.com/iam-mrkeyboard/pulse-js/milestones).

## Where we are

**2027-01-02.** v0.21 is on npm: state is a plain `let`, changes inside objects update the page, and components can be written in TypeScript, in files that end in `.soku` ([review](reviews/0.21.0.md)). `sokudo convert` moves an app to the new syntax, and `sokudo check` finds type errors in the script and in the HTML. In js-framework-benchmark it is ahead of Solid 2 ([progress](#progress)). v0.21.1 has fourteen fixes ([review](reviews/0.21.1.md)). v0.22 is ready: named slots, a name for the index of a list, and the issues that came in after v0.21.1 ([review](reviews/0.22.0.md)).

- **What works today:**
  - `.soku` components with plain state, shared state, `if` and List, in JavaScript or TypeScript
  - server rendering at build time, and zero JavaScript for static pages
  - npm packages, CSS, images and other files, and aliases
  - strict CSP in production, and a stylesheet per page
  - a dev server that reloads, with errors that name the file and line
- **What blocks real use:**
  - no pages with a parameter in their address ([#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44)), and no titles and meta tags per page ([#41](https://github.com/iam-mrkeyboard/pulse-js/issues/41))
  - no way to load data while the site is built ([#71](https://github.com/iam-mrkeyboard/pulse-js/issues/71))
  - one interactive component makes its whole page load as JavaScript ([#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77))
- **Next:** v0.23, complete websites.

## Milestones

| Milestone | Outcome | Exit check |
| --- | --- | --- |
| **v0.19 Correctness** | Everything the specs say works today, works: script compiler, reactivity, events, lists, hydration, server output, build errors. | Every gap in specs 01–05 linked to a v0.19 issue is Met and has a test. The docs site and `examples/counter` hydrate with 0 errors and 0 CSP violations in an automated browser test. The js-framework-benchmark geometric mean is no worse than v0.18's in the same run (1.17× vanilla). |
| **v0.20 Published as Sokudo** | Components work inside tables and lists, and their CSS stays inside. Anyone can run `bun create sokudo my-app`. No Pulse names remain except the `.pulse` extension. The docs site, README and SECURITY.md are true. CI is hardened and runs a real-browser test. | On a clean machine with only Bun installed: scaffold from npm, build, preview, and see the counter work. `grep -ri pulse` on the built output finds only `.pulse` file names. Every config option is honored or removed. |
| **v0.21 Developer experience** | State as plain variables instead of signals, component files that end in `.soku`, TypeScript in them with `sokudo check`, hot reload that keeps state, an error overlay for every compile error, and a working VS Code extension. | Edit a component while a counter shows 5: the change appears and the count stays 5. A type error in a page fails `sokudo check` with file and line, and shows in the editor. Every compile error from the [SFC spec](specs/01-sfc-format.md) shows in the overlay. |
| **v0.22 Named slots and fixes** | A component has a place for each part, a list names its index, and mistakes that were silent say what to write. Kept small on purpose (2027-01-02): three changes can affect an app, and those who wait for the fixes should not wait for v0.23. | Every issue that came in after v0.21.1 is fixed, with a test that fails without the fix. |
| **v0.23 Complete websites** | One file for many pages, data loaded while the site is built, `<head>`, server rendering without fake browser globals, and a router that learns from the others: state in the address, and parts that stay between pages. | The docs site's blog uses `[slug].soku`, a layout, `<script build>`, and a title and description for each page. `typeof window` is `'undefined'` while a page is built. A search in the address works with the back button, and a player goes on when another page opens, in Chrome, Firefox and Safari. |
| **1.0** | Islands, and the speed and size targets met. | Only interactive components hydrate, with `hydrate="visible"` working. js-framework-benchmark geomean at or below Solid 2's in the same run. All runtime modules together ≤ 6 KB gzip. The release review gate passes with no open bug of crash, data-loss or security severity. |

After 1.0: the Vite plugin and Node.js support ([research](research/bun-vs-vite.md)), and the ecosystem.

## Progress

Where we come from and where we are going, on the same benchmark. Every release adds its row before it ships ([release checklist](development/releasing.md#release-checklist)). Speed is the geometric mean of the nine js-framework-benchmark CPU tests, divided by plain JavaScript in the same run, so 1.00× is as fast as plain JavaScript and lower is better.

| Release | Speed | Solid, same run | All runtime modules, gzip | Counter page, gzip | How the entry was written |
| --- | --- | --- | --- | --- | --- |
| v0.15 runtime (2026-09-24) | 1.39× | 1.13× (1.9.3) | not recorded | not recorded | By hand, runtime API |
| v0.16 (2026-09-24) | 1.16× | 1.13× (1.9.3) | not recorded | not recorded | By hand, runtime API |
| v0.18 (2026-12-23) | 1.17× | 1.10× (2.0.0-rc.18) | 7,041 B | 4,657 B | By hand: its compiler could not put rows in a table |
| **v0.19** (2026-12-23) | **1.08×** | 1.10× (2.0.0-rc.18) | 8,660 B | 3,432 B | **A normal `.pulse` component**. The code written by hand for v0.18: 1.12× |
| **v0.20** (2026-12-23) | **1.05×**, v0.19 in the same run 1.07× | 1.08× (2.0.6) | 5,580 B | 2,913 B | **A normal `.pulse` component** |
| **v0.20.3** (2026-12-29) | **1.06×**, v0.20.2 in the same run 1.06× | 1.10× (2.0.6) | 5,629 B | 2,913 B | **A normal `.pulse` component** |
| **v0.20.4** (2026-12-30) | **1.07×**, v0.20.3 in the same run 1.06× | 1.12× (2.0.6) | 5,928 B | 2,934 B | **A normal `.pulse` component** |
| **v0.21** (2027-01-02) | **1.06×**, v0.20.4 in the same run 1.08× | 1.11× (2.0.6) | 7,517 B | 2,895 B | **A normal `.soku` component** |
| **v0.21.1** (2027-01-02) | **1.04×**, v0.21 in the same run 1.04× | 1.09× (2.0.6) | 7,536 B | 2,886 B | **A normal `.soku` component** |
| **v0.22** (2027-01-02) | **1.05×**, v0.21.1 in the same run 1.06× | 1.10× (2.0.6) | 7,498 B | 2,848 B | **A normal `.soku` component** |
| v0.23 | No test more than 5% slower than the release before | | No growth without a stated reason | Tracked | A normal `.soku` component |
| **1.0 target** | **At or below Solid 2, same run** | | **≤ 6 KB** | Tracked | A normal `.soku` component |

v0.20.1 and v0.20.2 have no row: the code of the benchmark is the same as in v0.20. It is the same in v0.20.3 too, so the step from 1.05× to 1.06× is chance. The step from 1.06× to 1.07× in v0.20.4 is smaller than the difference between two identical copies in that run, and a longer test of only the two versions found no test more than 1.1% apart. The step from 1.06× to 1.04× in v0.21.1 is the calmer laptop, and not the code: v0.21 is at 1.04× in that run too. The step back to 1.05× in v0.22 is chance again: v0.21.1 got 1.06× in that run.

Compare the speed of two rows only when they were measured in the same run: Chrome and the machine's state change the ratios. v0.18 and v0.19 were, and so were v0.19 and v0.20. The results per test are in [benchmarks](research/benchmarks.md#js-framework-benchmark).

## Issue plan

The milestone of every open issue. GitHub milestones mirror this list; when they differ, GitHub is updated to match this file.

### v0.20 Published as Sokudo (0)

Every issue is fixed ([review](reviews/0.20.0.md)).

### v0.20.1 Fix for full-page HTML (0)

One bug that v0.20.0 introduced: [#162](https://github.com/iam-mrkeyboard/pulse-js/issues/162), fixed ([review](reviews/0.20.1.md)).

### v0.20.2 No silent losses (0)

Eight bugs that lost files, used too much memory or gave a wrong result, mostly without an error, all fixed ([review](reviews/0.20.2.md)): [#148](https://github.com/iam-mrkeyboard/pulse-js/issues/148), [#151](https://github.com/iam-mrkeyboard/pulse-js/issues/151), [#153](https://github.com/iam-mrkeyboard/pulse-js/issues/153), [#158](https://github.com/iam-mrkeyboard/pulse-js/issues/158), [#163](https://github.com/iam-mrkeyboard/pulse-js/issues/163), [#164](https://github.com/iam-mrkeyboard/pulse-js/issues/164), [#167](https://github.com/iam-mrkeyboard/pulse-js/issues/167), [#168](https://github.com/iam-mrkeyboard/pulse-js/issues/168).

### v0.20.3 Imports work (0)

Three bugs that stopped npm packages, CSS files and `tsconfig.json` aliases from working, all fixed ([review](reviews/0.20.3.md)): [#118](https://github.com/iam-mrkeyboard/pulse-js/issues/118), [#152](https://github.com/iam-mrkeyboard/pulse-js/issues/152), [#166](https://github.com/iam-mrkeyboard/pulse-js/issues/166).

### v0.20.4 Fixes (0)

Twenty issues, all fixed ([review](reviews/0.20.4.md)): [#46](https://github.com/iam-mrkeyboard/pulse-js/issues/46), [#70](https://github.com/iam-mrkeyboard/pulse-js/issues/70), [#119](https://github.com/iam-mrkeyboard/pulse-js/issues/119), [#134](https://github.com/iam-mrkeyboard/pulse-js/issues/134), [#149](https://github.com/iam-mrkeyboard/pulse-js/issues/149), [#156](https://github.com/iam-mrkeyboard/pulse-js/issues/156), [#159](https://github.com/iam-mrkeyboard/pulse-js/issues/159), [#160](https://github.com/iam-mrkeyboard/pulse-js/issues/160), [#189](https://github.com/iam-mrkeyboard/pulse-js/issues/189), [#190](https://github.com/iam-mrkeyboard/pulse-js/issues/190), [#193](https://github.com/iam-mrkeyboard/pulse-js/issues/193), [#194](https://github.com/iam-mrkeyboard/pulse-js/issues/194), [#195](https://github.com/iam-mrkeyboard/pulse-js/issues/195), [#196](https://github.com/iam-mrkeyboard/pulse-js/issues/196), [#197](https://github.com/iam-mrkeyboard/pulse-js/issues/197), [#198](https://github.com/iam-mrkeyboard/pulse-js/issues/198), [#199](https://github.com/iam-mrkeyboard/pulse-js/issues/199), [#200](https://github.com/iam-mrkeyboard/pulse-js/issues/200), [#202](https://github.com/iam-mrkeyboard/pulse-js/issues/202), [#203](https://github.com/iam-mrkeyboard/pulse-js/issues/203).

### v0.21 Developer experience (1)

Plain JavaScript state ([0020](decisions/0020-plain-javascript-state.md)) comes first, because the types in #68 depend on it. `if` and `else` (#73), `let` and `const` as state, changes inside objects, `when` and shared state files (#191) are built, the build accepts TypeScript in components, and `sokudo check` finds type errors in them (#68). `sokudo convert` writes older components in the new syntax, with the name `.soku` ([0021](decisions/0021-soku-file-extension.md)), and ours are converted. `.pulse` files give a warning, and new apps are in TypeScript, with a `check` script. More tooling (#28), keeping state when a file is saved (#78) and accessibility warnings (#90) moved to 1.0 on 2027-01-01. An `if` ends what it hides (#154, [0022](decisions/0022-if-ends-what-it-hides.md)), and an effect is written `always` ([0023](decisions/0023-always.md)). Before the release, on 2027-01-01, half an hour went only into looking for problems and weaknesses, with about 170 small pages in Chrome. It found four in the unreleased work, which are fixed in v0.21, and six that are older, which are in v0.21.1.

- [#86](https://github.com/iam-mrkeyboard/pulse-js/issues/86) Repo-level Pulse leftovers (LICENSE 'Pulse Team', benchmarks) + decide: .pulse extension, pulse-js repo name, legacy specifiers

### v0.21.1 Fixes (0)

Six older problems that the test of v0.21 found, and one that the random tests found, all fixed ([review](reviews/0.21.1.md)): [#252](https://github.com/iam-mrkeyboard/pulse-js/issues/252), [#253](https://github.com/iam-mrkeyboard/pulse-js/issues/253), [#254](https://github.com/iam-mrkeyboard/pulse-js/issues/254), [#255](https://github.com/iam-mrkeyboard/pulse-js/issues/255), [#256](https://github.com/iam-mrkeyboard/pulse-js/issues/256), [#257](https://github.com/iam-mrkeyboard/pulse-js/issues/257). Seven more came in after v0.21 was out, and are fixed too: [#273](https://github.com/iam-mrkeyboard/pulse-js/issues/273), [#274](https://github.com/iam-mrkeyboard/pulse-js/issues/274), [#275](https://github.com/iam-mrkeyboard/pulse-js/issues/275), [#277](https://github.com/iam-mrkeyboard/pulse-js/issues/277), [#278](https://github.com/iam-mrkeyboard/pulse-js/issues/278), [#279](https://github.com/iam-mrkeyboard/pulse-js/issues/279), [#280](https://github.com/iam-mrkeyboard/pulse-js/issues/280).

### v0.22 Named slots and fixes (0)

All done ([review](reviews/0.22.0.md)): [#157](https://github.com/iam-mrkeyboard/pulse-js/issues/157), [#165](https://github.com/iam-mrkeyboard/pulse-js/issues/165), [#192](https://github.com/iam-mrkeyboard/pulse-js/issues/192), [#201](https://github.com/iam-mrkeyboard/pulse-js/issues/201), [#204](https://github.com/iam-mrkeyboard/pulse-js/issues/204), [#294](https://github.com/iam-mrkeyboard/pulse-js/issues/294), [#295](https://github.com/iam-mrkeyboard/pulse-js/issues/295), [#298](https://github.com/iam-mrkeyboard/pulse-js/issues/298), [#299](https://github.com/iam-mrkeyboard/pulse-js/issues/299), [#300](https://github.com/iam-mrkeyboard/pulse-js/issues/300), [#301](https://github.com/iam-mrkeyboard/pulse-js/issues/301), [#302](https://github.com/iam-mrkeyboard/pulse-js/issues/302), [#303](https://github.com/iam-mrkeyboard/pulse-js/issues/303), [#304](https://github.com/iam-mrkeyboard/pulse-js/issues/304), [#305](https://github.com/iam-mrkeyboard/pulse-js/issues/305), [#306](https://github.com/iam-mrkeyboard/pulse-js/issues/306), [#307](https://github.com/iam-mrkeyboard/pulse-js/issues/307), [#308](https://github.com/iam-mrkeyboard/pulse-js/issues/308).

### v0.23 Complete websites (9)

- [#41](https://github.com/iam-mrkeyboard/pulse-js/issues/41) No head management: page <title>/<meta> can't be set; <head> in a page lands inside <body>
- [#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44) Routing: dynamic routes, 404 page, _-prefixed non-page files, base path, layouts
- [#71](https://github.com/iam-mrkeyboard/pulse-js/issues/71) No async data loading: top-level await in a page script fails SSR silently; no build-time loader API
- [#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75) SSR runs page code with fake browser globals (window, localStorage, navigator) — typeof window guards fail; HappyDOM UA / 1024px baked into HTML
- [#155](https://github.com/iam-mrkeyboard/pulse-js/issues/155) Spreading props onto an element (`<dt {...rest}>`) is not supported, and the error doesn't say so
- [#161](https://github.com/iam-mrkeyboard/pulse-js/issues/161) Values from .env render on the server, then vanish when the page hydrates; no documented way to use public env values
- [#188](https://github.com/iam-mrkeyboard/pulse-js/issues/188) Large builds still run out of memory in 0.20.3: Bun crashes after about 4,300 pages (#151 is only fixed for dev)
- [#258](https://github.com/iam-mrkeyboard/pulse-js/issues/258) A way to get hold of an element of a component
- [#259](https://github.com/iam-mrkeyboard/pulse-js/issues/259) A way to show HTML from Markdown or a CMS

### 1.0 (7)

- [#20](https://github.com/iam-mrkeyboard/pulse-js/issues/20) Restructure packages/sokudo: split runtime / compiler / server / build / cli; move compiler out of src/server
- [#25](https://github.com/iam-mrkeyboard/pulse-js/issues/25) Write a .pulse single-file component spec (syntax, expression rules, compiler↔runtime contract) with conformance tests
- [#26](https://github.com/iam-mrkeyboard/pulse-js/issues/26) Project docs: ARCHITECTURE.md, versioning/release policy, browser support matrix, RFC process, governance, 1.0 criteria
- [#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77) "Islands architecture" claim: a page with one interactive component ships & hydrates the entire page (static markup duplicated in JS)
- [#28](https://github.com/iam-mrkeyboard/pulse-js/issues/28) Tooling: lint/format, real-browser e2e (Playwright), coverage, CI matrix, release automation, vscode-extension in CI
- [#78](https://github.com/iam-mrkeyboard/pulse-js/issues/78) "HMR" is a full page reload for every .pulse edit (even style-only); hot-update client path is dead code
- [#90](https://github.com/iam-mrkeyboard/pulse-js/issues/90) Accessibility: docs/examples have unlabeled inputs, nameless icon buttons, broken heading order; no compile-time a11y warnings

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
| js-framework-benchmark keyed geomean | ≤ Solid 2, same run | 1.05× vanilla (Solid 2.0.6: 1.10× in the same run) | 2027-01-02 |
| All runtime modules, min + gzip | ≤ 6 KB | 7,498 B (18,271 B minified). v0.21.1: 7,536 B. The limit is 7,600 B | 2027-01-02 |
| JS on a static page | 0 bytes | 0 bytes (29 of 38 docs pages) | 2027-01-02 |
| JS on `examples/counter`'s counter page | Tracked, no target | 6,790 B (2,848 B gzip) | 2027-01-02 |
| Docs site build time, 38 pages | Tracked, no target | 1.6 s (1.4 to 1.7 in 4 runs) | 2027-01-02 |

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
| Building SSR on happy-dom hides bugs (fake globals, foster parenting) | Server and client disagree | Decide string SSR vs DOM SSR before v0.23 ([#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75)) | v0.23 |
| Bun-only toolchain limits adoption | Node teams cannot try Sokudo | Keep compiler and runtime Bun-free; Vite plugin after 1.0 ([decision 0014](decisions/0014-bun-now-vite-plugin-later.md)) | After 1.0 |
| A breaking Bun release | Builds fail for users | CI runs on the minimum and on one pinned version. Moving to a new Bun is a pull request of its own | In place |
| Islands add JS and complexity per page | Larger pages, harder hydration | Islands only where interactive; measure page JS before and after on the docs site | 1.0 |
| One maintainer | Slow reviews, single point of failure | Specs, decisions and tests make the work transferable; CONTRIBUTING points to them | Ongoing |
| Scope growth | 1.0 never ships | Features outside the [1.0 scope](specs/00-overview.md#10-scope) wait until after 1.0 | Ongoing |

## Open questions

| Question | Decides | Needed by |
| --- | --- | --- |
| Islands: automatic for every interactive component, or opt-in? Which `hydrate=` values? | Owner, from the developer-flow mockups | 1.0 design, before v0.23 ends |
| `load()`: build time only, or also per request on a server? | Owner | v0.23 |
| Layouts by folder (`_layout.pulse`) or named per page? | Owner | v0.23 |
| Server rendering: keep happy-dom or move to string rendering ([#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75))? | Maintainers, with measurements | v0.23 |
| A strict-CSP mode for `sokudo dev` ([ST-FR-32](specs/04-styling-and-csp.md#csp-guarantees))? | Maintainers | v0.21 |
