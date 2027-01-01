# Specs 00: Product overview, principles and glossary

**Status** Draft for owner review. **Updated** 2026-12-18. **Source** Owner interview on 2026-12-18, plus the v0.18.0 code and the [December 2026 audit](https://github.com/iam-mrkeyboard/pulse-js/issues?q=is%3Aissue+created%3A2026-12-18) (issues #10–#90).

## Vision

Write a page as HTML, and Sokudo ships it as HTML. A page with no interactive parts reaches the browser with no JavaScript at all. An interactive page gets only the code its components need: direct DOM updates driven by signals, with no virtual DOM. Every page runs under a strict Content Security Policy without any configuration. One Bun-native tool runs development, builds and tests.

Sokudo starts with content sites that have interactive parts. It grows into full web apps by 1.0.

## Who it is for

| Person | Situation | What they need |
| --- | --- | --- |
| Content site builder | Docs, blogs, marketing and shop pages that are mostly static, with forms, filters, carts or widgets | Fast pages with no JS where none is needed, good SEO, simple deployment as static files |
| App developer (by 1.0) | Dashboards and SaaS front ends with routing, data and shared state | Router and layouts, data loading, TypeScript, fast feedback in development |
| Security-conscious team | Banking, government, health, or any site with a strict CSP or a compliance audit | Output that passes `default-src 'self'` without nonces, hashes or `unsafe-*` exceptions |
| Bun developer | Already uses Bun as runtime and package manager | One tool for dev server, build, test and UI, with no Vite or Node toolchain to assemble |

## Where Sokudo must lead

The owner chose three areas where Sokudo must be clearly ahead of the frameworks it is measured against: **Solid 2**, **Svelte 5** and **Astro 7**. [`research/`](../research/) holds the comparison. Each target is measured with a documented, repeatable method (principle 4).

| Area | Target for 1.0 | Today (v0.18.0) |
| --- | --- | --- |
| **Speed** | js-framework-benchmark keyed geometric mean at or below Solid's, measured in the same run on the same machine | 1.16× vanilla. Solid 1.9.3 scored 1.13× in the same run (2026-09-24, Chrome 151, 10 iterations, [results](../../benchmarks/js-framework-benchmark/RESULTS.md)). Not yet measured against Solid 2. |
| **Size** | All client runtime modules together ≤ 6 KB gzip. Pages load only the modules they import. | 13,447 B minified / 5,580 B gzip (`bun benchmarks/runtime-size.ts`, measured 2026-12-23) |
| **Zero JS by default** | Static pages ship 0 bytes of JS. Interactive pages hydrate only their interactive components (islands, [#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77)). | Static pages ship 0 JS (17 of the 30 docs pages). An interactive page hydrates the whole page. |
| **Security by default** | Development and production output pass `default-src 'self'` with no configuration, and no nonce, hash, `unsafe-inline` or `unsafe-eval` | Production passes since v0.18.0 (30 of 30 docs pages, 0 violations). The dev server runs scripts under `script-src 'self'`. |

## 1.0 scope

1.0 ships when the targets above are met and these exist and are specified:

| Capability | Issue |
| --- | --- |
| File-based router with dynamic routes and shared layouts | [#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44) |
| Types of components (`<script lang="ts">`) checked while typing in an editor. The build accepts them and `sokudo check` checks them since v0.21. | [#68](https://github.com/iam-mrkeyboard/pulse-js/issues/68) |
| Data loading per page and `<head>` management | [#71](https://github.com/iam-mrkeyboard/pulse-js/issues/71), [#41](https://github.com/iam-mrkeyboard/pulse-js/issues/41) |
| Hot module replacement that keeps component state | [#78](https://github.com/iam-mrkeyboard/pulse-js/issues/78) |
| Islands: per-component hydration on interactive pages | [#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77) |
| Published on npm as `sokudo` and `create-sokudo` | Done in v0.20 ([#49](https://github.com/iam-mrkeyboard/pulse-js/issues/49)) |

Milestones and exit checks are in the [roadmap](../roadmap.md).

## Product principles

Every spec, decision record and code review is checked against these.

1. **HTML first.** A `.soku` file reads as HTML with a script and a style block. The build output is plain HTML, CSS and JS files that any static host can serve.
2. **Pay only for what you use.** No JavaScript unless the page needs it. Runtime modules are separate, so a page without `<List>` never loads list code.
3. **Secure without configuration.** No `eval` or `new Function` in the browser, no inline scripts or styles in production HTML, and every interpolated value escaped. A feature that needs to weaken the CSP is redesigned.
4. **Measured, not claimed.** Every speed or size number in the README, docs or release notes states its date, machine, browser and method, and can be reproduced from this repository. Numbers from other projects' leaderboards are never quoted as our own.
5. **Server and client agree.** The DOM produced by server rendering and the DOM that hydration expects are identical. A mismatch falls back to a client render; it never crashes the page ([#88](https://github.com/iam-mrkeyboard/pulse-js/issues/88)).
6. **One tool.** Bun runs the dev server, build, tests and CLI. No other build tool is needed.
7. **Fail loudly and precisely.** An error in a component fails the build with the file, line and reason, and the CLI exits with a non-zero code ([#19](https://github.com/iam-mrkeyboard/pulse-js/issues/19), [#54](https://github.com/iam-mrkeyboard/pulse-js/issues/54)).
8. **A written contract between compiler and runtime.** The markup, attributes and expression tables that compiled components hand to the runtime are specified in [architecture](../architecture/compiler-runtime-contract.md), and changed only with a decision record.

## Platform scope

| Platform | Support | When |
| --- | --- | --- |
| Bun (dev server, build, SSR, CLI) | Required: 1.4.0 or newer (`engines`), checked when `sokudo` starts. Developed on Bun 1.5.0. | Now |
| Node.js (build and dev) | Not supported. Planned after 1.0. | After 1.0 |
| Built site | Static files, served by any host or CDN | Now |
| Browsers | Evergreen browsers released in the last two years: Chrome, Edge, Firefox and Safari, desktop and mobile. Output syntax is pinned to ES2022 (today the build uses Bun's default `browser` target, which is not pinned). | Now |
| Native mobile, browser devtools extension | Not planned before 1.0 | Later |

## Naming

The framework, npm packages, CLI and config file are **Sokudo** ([decision 0012](../decisions/0012-rename-to-sokudo.md)). The owner decided on 2026-12-18, and on the file extension on 2026-12-29:

- Component files end in **`.soku`** ([decision 0021](../decisions/0021-soku-file-extension.md)). `.pulse` still works in v0.21, and not in the release after.
- The repository is renamed to `sokudo` ([#86](https://github.com/iam-mrkeyboard/pulse-js/issues/86)).
- The DOM wrapper tags `pulse-list` and `pulse-show` and the `pulse-component-*` classes are gone, because nothing is added around a component any more ([0019](../decisions/0019-no-wrapper-elements.md)). No other emitted name says `pulse` either.

## Versioning before 1.0

A minor release (`0.x.0`) may break public APIs. Every break is listed in the CHANGELOG with a migration note. A patch release (`0.x.y`) never breaks anything. The full policy is in [decision 0013](../decisions/0013-versioning-before-1-0.md).

## Glossary

- **Page.** A `.soku` file under `src/pages/`. Its path becomes its URL.
- **Component.** A `.soku` file imported by a page or another component. It compiles to a function that builds DOM.
- **Static page.** A page whose components have no state that changes, no effects, event handlers or `bind:`. It ships HTML and CSS only.
- **Interactive page.** Any other page. Today it loads one JS entry that hydrates the whole page.
- **Island** (planned). One interactive component on an otherwise static page. It is hydrated on its own.
- **State.** A `let` in a component that changes, or what is in an object. What shows it follows ([decision 0020](../decisions/0020-plain-javascript-state.md)). **Effect:** code that runs again when what it read has changed.
- **Signal.** What the compiler makes of state, inside. Components from before v0.21 write it themselves, with `createSignal`.
- **Binding.** One place in the DOM that a compiled expression keeps up to date: a text node, an attribute, a class, a style or a form value.
- **Expression table.** The list of closures the compiler emits for a component's template expressions. Markup refers to them by `tag:index`, so the browser never evaluates code from strings.
- **Primitive.** A built-in template element with runtime behavior: `<List>` (keyed list rendering), and in older components `<Show>`, where `if={…}` is now.
- **SSR.** Server-side rendering. The build runs each page's components once to produce its HTML.
- **SSR markers.** What the server adds to the HTML for hydration: comments around ranges, and `data-p-key` on List rows.
- **Hydration.** Attaching bindings and event handlers to server-rendered DOM, instead of building it again.

## Requirements for every feature

- **XCUT-1.** No `eval`, `new Function` or string-to-code evaluation in browser code.
- **XCUT-2.** Production HTML contains no inline `<script>`, no inline `<style>`, no `style=""` attributes and no inline event handlers.
- **XCUT-3.** A page whose components have no reactive code ships no JavaScript.
- **XCUT-4.** Every interpolated value is escaped for its context (text or attribute). There is no raw-HTML binding; adding one needs an explicit opt-in and a decision record. Bound URL attributes are checked for `javascript:` URLs ([rendering spec](03-rendering-and-hydration.md)).
- **XCUT-5.** Server-rendered DOM and hydrated DOM match. A mismatch is reported in development and recovered from in production.
- **XCUT-6.** Any compile, render or bundle error fails `sokudo build` with a non-zero exit code and a message that names the source file.
- **XCUT-7.** Every speed or size claim links to a dated measurement that can be reproduced in this repository.
- **XCUT-8.** Every change to a public API or to the compiler–runtime contract is listed in the CHANGELOG. A breaking change includes a migration note.

## Not goals

- A virtual DOM, or compatibility with React components.
- Running on Node.js before 1.0.
- Hosting, a CMS, or a backend framework. Sokudo builds the front end. Data comes from wherever the app gets it.
